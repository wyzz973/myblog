"""The non-streaming /pet/summon runs the same context pipeline as the
streaming one.

It used to hardcode `prior=[]`, never read the answer cache, never write the
Redis context, and never feed the visitor's long-term profile into the system
prompt — so a visitor talking to the pet through the CLI (or any client that
doesn't stream) got a goldfish. These tests pin the two endpoints together.
"""
import json

import pytest
from sqlalchemy import update

from app.db import AsyncSessionLocal
from app.models import SiteMeta
from app.schemas.pet import PetConfig
from app.services import pet_cache, pet_context, pet_gateway


@pytest.fixture(autouse=True)
async def reset_pet_config(request):
    if "client" not in request.fixturenames:
        yield
        return
    async with AsyncSessionLocal() as s:
        await s.execute(
            update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=PetConfig().model_dump())
        )
        await s.commit()
    yield


@pytest.fixture
def captured_calls(monkeypatch):
    """Capture pet_gateway.summon kwargs and reply with a fixed line."""
    calls: list[dict] = []

    async def _fake_summon(**kwargs):
        calls.append(kwargs)
        return ("hello world", "zhipu")

    monkeypatch.setattr(pet_gateway, "summon", _fake_summon)
    return calls


SELECTION_BODY = {
    "mode": "selection_explain",
    "selection": "useEffect(() => {}, [])",
}


# --- prior turns -----------------------------------------------------------

async def test_first_call_sends_only_the_current_turn(client, captured_calls):
    r = await client.post("/api/pet/summon", json={})
    assert r.status_code == 200
    msgs = captured_calls[0]["messages"]
    assert len(msgs) == 1
    assert msgs[0]["role"] == "user"


async def test_second_call_replays_the_first_exchange(client, captured_calls):
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/summon", json={})
    msgs = captured_calls[1]["messages"]
    assert len(msgs) == 3
    assert msgs[0]["role"] == "user"
    assert msgs[1] == {"role": "assistant", "content": "hello world"}
    assert msgs[2]["role"] == "user"


async def test_the_exchange_lands_in_redis(client, captured_calls, redis):
    await client.post("/api/pet/summon", json={})
    keys = [k async for k in redis.scan_iter(match=f"{pet_context.KEY_PREFIX}*")]
    assert len(keys) == 1
    stored = [json.loads(v) for v in await redis.lrange(keys[0], 0, -1)]
    assert {"role": "assistant", "content": "hello world"} in stored


async def test_a_canned_fallback_is_not_remembered(client, redis, monkeypatch):
    """Fallback lines are the pet shrugging — replaying them as if they were
    conversation would poison every later prompt."""
    async def _fallback(**kwargs):
        return ("compiling thoughts...", "fallback")

    monkeypatch.setattr(pet_gateway, "summon", _fallback)
    await client.post("/api/pet/summon", json={})
    keys = [k async for k in redis.scan_iter(match=f"{pet_context.KEY_PREFIX}*")]
    assert keys == []


async def test_forget_clears_the_history_the_next_call_would_replay(
    client, captured_calls, redis,
):
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/forget")
    await client.post("/api/pet/summon", json={})
    assert len(captured_calls[-1]["messages"]) == 1


# --- answer cache ----------------------------------------------------------

async def test_a_repeated_selection_question_is_served_from_cache(
    client, captured_calls,
):
    first = await client.post("/api/pet/summon", json=SELECTION_BODY)
    assert first.json()["source"] == "zhipu"
    second = await client.post("/api/pet/summon", json=SELECTION_BODY)
    assert second.json() == {
        "quip": "hello world", "source": "cache", "mode": "selection_explain",
    }
    # The provider was paid once, not twice.
    assert len(captured_calls) == 1


async def test_cache_hit_is_recorded_as_a_cached_turn(client, captured_calls):
    from sqlalchemy import delete, select

    from app.models import PetMessage

    async with AsyncSessionLocal() as s:  # other tests in this module archive too
        await s.execute(delete(PetMessage))
        await s.commit()

    await client.post("/api/pet/summon", json=SELECTION_BODY)
    await client.post("/api/pet/summon", json=SELECTION_BODY)
    async with AsyncSessionLocal() as s:
        rows = (await s.execute(select(PetMessage))).scalars().all()
        cached = [r for r in rows if r.source == "cache"]
        assert len(cached) == 1
        assert cached[0].cache_hit is True
        assert cached[0].fallback_level == "L1"
        for r in rows:
            await s.delete(r)
        await s.commit()


async def test_a_chatty_mode_is_never_served_from_cache(client, captured_calls, redis):
    """greet is per-visitor; two visitors asking must both reach the model."""
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/summon", json={})
    assert len(captured_calls) == 2
    assert [k async for k in redis.scan_iter(match="pet:cache:*")] == []


async def test_a_different_selection_is_a_different_cache_entry(
    client, captured_calls,
):
    await client.post("/api/pet/summon", json=SELECTION_BODY)
    await client.post("/api/pet/summon", json={**SELECTION_BODY, "selection": "const x = 1"})
    assert len(captured_calls) == 2


async def test_the_stream_endpoint_reuses_what_the_json_endpoint_cached(
    client, captured_calls,
):
    """Same question, either transport — one paid call. The two endpoints
    share a cache key, which is the point of aligning them."""
    await client.post("/api/pet/summon", json=SELECTION_BODY)
    events = []
    async with client.stream("POST", "/api/pet/summon/stream", json=SELECTION_BODY) as r:
        assert r.status_code == 200
        buffer = ""
        async for chunk in r.aiter_text():
            buffer += chunk
            while "\n\n" in buffer:
                frame, buffer = buffer.split("\n\n", 1)
                for line in frame.split("\n"):
                    if line.startswith("data: "):
                        events.append(json.loads(line[6:]))
    assert {"type": "cache_hit"} in events
    assert {"type": "chunk", "text": "hello world"} in events


# --- long-term memory ------------------------------------------------------

async def test_visitor_background_reaches_the_system_prompt(client, captured_calls):
    """Second call: the profile written by the first one shows up as
    background the model can use."""
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/summon", json={})
    assert "interaction_count" in captured_calls[1]["system"]


async def test_long_term_memory_switch_is_honoured(client, captured_calls):
    async with AsyncSessionLocal() as s:
        cfg = PetConfig().model_dump()
        cfg["enable_long_term_memory"] = False
        await s.execute(update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=cfg))
        await s.commit()
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/summon", json={})
    assert "interaction_count" not in captured_calls[1]["system"]


# --- cacheable-mode wiring -------------------------------------------------

def test_router_and_cache_agree_on_which_modes_are_cacheable():
    """The router used to keep its own copy of this set."""
    assert pet_cache.CACHEABLE_MODES == {"selection_explain", "selection_qa", "code_assist"}


# --- the ledger ------------------------------------------------------------
# Six terminal paths (rate-limited, feature-disabled, mode-limited, cache,
# fallback, normal) used to repeat the same bookkeeping block. They now share
# one helper, so what each of them banks is worth pinning down.

async def _usage_rows():
    from sqlalchemy import select

    from app.models import PetUsageEvent
    async with AsyncSessionLocal() as s:
        return (await s.execute(select(PetUsageEvent))).scalars().all()


async def _clear_ledger():
    from sqlalchemy import delete

    from app.models import PetMessage, PetUsageEvent
    async with AsyncSessionLocal() as s:
        await s.execute(delete(PetUsageEvent))
        await s.execute(delete(PetMessage))
        await s.commit()


async def _set_pet_config(**overrides):
    cfg = PetConfig().model_dump()
    cfg.update(overrides)
    async with AsyncSessionLocal() as s:
        await s.execute(update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=cfg))
        await s.commit()


async def test_a_normal_turn_is_banked_with_its_provider(client, captured_calls):
    await _clear_ledger()
    await client.post("/api/pet/summon", json={})
    rows = await _usage_rows()
    assert len(rows) == 1
    assert (rows[0].source, rows[0].provider) == ("zhipu", "zhipu")
    assert rows[0].estimated_total_tokens > 0
    assert rows[0].fallback_level == "none"


async def test_a_rate_limited_call_is_banked_too(client, captured_calls):
    """It costs no tokens, but the owner still wants to see it in usage."""
    await _clear_ledger()
    for _ in range(6):  # per_ip_per_min default
        await client.post("/api/pet/summon", json={})
    r = await client.post("/api/pet/summon", json={})
    assert r.json()["source"] == "rate_limited"

    refused = [row for row in await _usage_rows() if row.source == "rate_limited"]
    assert len(refused) == 1
    assert refused[0].provider is None
    assert refused[0].estimated_total_tokens == 0
    assert refused[0].fallback_level == "L3"


async def test_a_disabled_feature_is_banked_as_l2(client, captured_calls):
    await _set_pet_config(enable_free_chat=False)
    await _clear_ledger()
    r = await client.post(
        "/api/pet/summon", json={"message": "这篇文章最关键的风险是什么？"}
    )
    assert r.json()["source"] == "disabled"
    rows = await _usage_rows()
    assert len(rows) == 1
    assert (rows[0].source, rows[0].fallback_level) == ("disabled", "L2")
    assert captured_calls == []  # no provider was called


async def test_an_exhausted_mode_quota_is_banked(client, captured_calls):
    limits = dict(PetConfig().per_mode_daily_limit)
    limits["greet"] = 0  # 0 = owner switched the mode off
    await _set_pet_config(per_mode_daily_limit=limits)
    await _clear_ledger()
    r = await client.post("/api/pet/summon", json={})
    assert r.json()["source"] == "rate_limited"
    rows = await _usage_rows()
    assert len(rows) == 1
    assert (rows[0].mode, rows[0].source) == ("greet", "rate_limited")
    assert captured_calls == []
