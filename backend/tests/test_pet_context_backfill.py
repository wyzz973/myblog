"""Task W2-2: 归档回灌——Redis 短期上下文过期后从 pet_message 找回记忆。

只在 ctx 为空且 profile.interaction_count>0 时回灌最近 3 条有 reply 的
归档，转成带「（上次对话）」前缀的 prior 轮次；罐头回复（fallback 等）
不回灌；有新鲜 ctx 时绝不混拼。
"""
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, update

from app.db import AsyncSessionLocal
from app.models import PetMessage, SiteMeta
from app.schemas.pet import PetConfig
from app.services import pet_context, pet_gateway


@pytest.fixture(autouse=True)
async def _reset_pool():
    """本文件混着纯 DB 单元测试与 client 集成测试——连接池跨 event loop
    复用会炸，前后各 dispose 一次（同 test_pet_species_router）。"""
    from app import db as _db
    await _db.engine.dispose()
    yield
    await _db.engine.dispose()


@pytest.fixture(autouse=True)
async def reset_pet_config(request, _reset_pool):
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
    calls: list[dict] = []

    async def _fake_summon(**kwargs):
        calls.append(kwargs)
        return ("hello world", "zhipu")

    monkeypatch.setattr(pet_gateway, "summon", _fake_summon)
    return calls


async def _clear_ctx(redis):
    keys = [k async for k in redis.scan_iter(match=f"{pet_context.KEY_PREFIX}*")]
    for k in keys:
        await redis.delete(k)


# --- unit: backfill_from_archive --------------------------------------------

VH = "backfilltest0001"


@pytest.fixture
async def archived_rows():
    now = datetime.now(UTC)

    def _msg(i, *, reply, source, message=None, title=None, mode="free_chat"):
        return PetMessage(
            visitor_hash=VH, species="cat", mode=mode, message=message,
            title=title, system_prompt="sys", prior_turns=[], reply=reply,
            source=source, created_at=now + timedelta(seconds=i),
        )

    rows = [
        _msg(0, reply="旧到取不到", source="zhipu", message="第 0 句"),
        _msg(1, reply="回答一", source="zhipu", message="问题一"),
        _msg(2, reply="pets 累了…", source="rate_limited"),
        _msg(3, reply="compiling thoughts...", source="fallback"),
        _msg(4, reply="", source="zhipu", message="流断了没有回复"),
        _msg(5, reply="回答二", source="cache", title="Pet Test", mode="summary_react"),
        _msg(6, reply="回答三", source="zhipu", message="问题三"),
    ]
    async with AsyncSessionLocal() as s:
        s.add_all(rows)
        await s.commit()
    yield rows
    async with AsyncSessionLocal() as s:
        await s.execute(delete(PetMessage).where(PetMessage.visitor_hash == VH))
        await s.commit()


async def test_backfill_takes_last_three_real_replies_oldest_first(archived_rows):
    async with AsyncSessionLocal() as s:
        prior = await pet_context.backfill_from_archive(s, VH)
    # 3 条归档 → 3 对 user/assistant 轮次。
    assert [t["role"] for t in prior] == ["user", "assistant"] * 3
    replies = [t["content"] for t in prior if t["role"] == "assistant"]
    assert replies == ["回答一", "回答二", "回答三"]


async def test_backfill_marks_user_turns_with_prior_conversation_prefix(archived_rows):
    async with AsyncSessionLocal() as s:
        prior = await pet_context.backfill_from_archive(s, VH)
    user_turns = [t["content"] for t in prior if t["role"] == "user"]
    assert all(t.startswith("（上次对话）") for t in user_turns)
    # 有 message 用 message；没有 message 用当时的阅读场景。
    assert "问题一" in user_turns[0]
    assert "《Pet Test》" in user_turns[1]


async def test_backfill_skips_canned_and_empty_replies(archived_rows):
    async with AsyncSessionLocal() as s:
        prior = await pet_context.backfill_from_archive(s, VH)
    contents = [t["content"] for t in prior]
    assert not any("pets 累了" in c for c in contents)
    assert not any("compiling thoughts" in c for c in contents)
    assert "" not in [t["content"] for t in prior if t["role"] == "assistant"]


async def test_backfill_empty_for_unknown_visitor():
    async with AsyncSessionLocal() as s:
        assert await pet_context.backfill_from_archive(s, "nobody0000000000") == []


# --- endpoint: expired ctx gets refilled from the archive --------------------

async def test_expired_ctx_is_backfilled_into_messages(client, captured_calls, redis):
    await client.post("/api/pet/summon", json={})
    await _clear_ctx(redis)  # 模拟 2h TTL 过期
    await client.post("/api/pet/summon", json={})

    msgs = captured_calls[1]["messages"]
    assert len(msgs) == 3  # 回灌的一对 + 当前轮
    assert msgs[0]["role"] == "user"
    assert msgs[0]["content"].startswith("（上次对话）")
    assert msgs[1] == {"role": "assistant", "content": "hello world"}
    assert not msgs[2]["content"].startswith("（上次对话）")


async def test_fresh_ctx_is_never_mixed_with_archive(client, captured_calls, redis):
    await client.post("/api/pet/summon", json={})
    await client.post("/api/pet/summon", json={})  # ctx 还新鲜
    msgs = captured_calls[1]["messages"]
    assert not any(m["content"].startswith("（上次对话）") for m in msgs)


async def test_first_visit_has_nothing_to_backfill(client, captured_calls):
    await client.post("/api/pet/summon", json={})
    assert len(captured_calls[0]["messages"]) == 1


async def test_fallback_reply_is_not_backfilled(client, redis, monkeypatch):
    async def _fallback(**kwargs):
        return ("compiling thoughts...", "fallback")

    calls: list[dict] = []

    async def _capture(**kwargs):
        calls.append(kwargs)
        return ("hello world", "zhipu")

    monkeypatch.setattr(pet_gateway, "summon", _fallback)
    await client.post("/api/pet/summon", json={})  # 归档 source=fallback，ctx 不写
    monkeypatch.setattr(pet_gateway, "summon", _capture)
    await client.post("/api/pet/summon", json={})

    # interaction_count>0 且 ctx 为空，但归档里只有 fallback → 不回灌。
    assert len(calls[0]["messages"]) == 1


async def test_stream_endpoint_backfills_too(client, redis, monkeypatch):
    calls: list[dict] = []

    async def _fake_summon(**kwargs):
        return ("hello world", "zhipu")

    async def _fake_stream(**kwargs):
        calls.append(kwargs)
        yield {"type": "chunk", "text": "again"}
        yield {"type": "done", "source": "zhipu"}

    monkeypatch.setattr(pet_gateway, "summon", _fake_summon)
    monkeypatch.setattr(pet_gateway, "summon_stream", _fake_stream)

    await client.post("/api/pet/summon", json={})
    await _clear_ctx(redis)
    async with client.stream("POST", "/api/pet/summon/stream", json={}) as r:
        assert r.status_code == 200
        async for _ in r.aiter_text():
            pass

    msgs = calls[0]["messages"]
    assert msgs[0]["content"].startswith("（上次对话）")
    assert msgs[1] == {"role": "assistant", "content": "hello world"}
