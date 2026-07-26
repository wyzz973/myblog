from unittest.mock import AsyncMock, patch

import pytest

from app.services import pet_gateway

pytestmark = pytest.mark.asyncio


@pytest.fixture
def secrets():
    """Resolves provider name -> api key (with model in extra)."""
    return {
        "zhipu":     {"key": "zk", "model": None},
        "qwen":      {"key": "qk", "model": None},
        "doubao":    {"key": "dk", "model": "ep-xxx"},
        "anthropic": {"key": "ak", "model": None},
    }


async def test_first_provider_succeeds_short_circuits(secrets):
    with patch("app.services.pet_adapters.openai_compat.chat", new=AsyncMock(return_value="hi")) as oc, \
         patch("app.services.pet_adapters.anthropic.chat", new=AsyncMock(return_value="x")) as an:
        text, source = await pet_gateway.summon(
            providers=["zhipu", "qwen", "anthropic"],
            secrets=secrets,
            system="s", user="u",
            fallback_lines=["fb"],
        )
        assert (text, source) == ("hi", "zhipu")
        assert oc.call_count == 1
        assert an.call_count == 0


async def test_first_fails_second_succeeds(secrets):
    from app.services.pet_adapters.openai_compat import OpenAICompatError
    side = AsyncMock(side_effect=[OpenAICompatError("bad"), "ok"])
    with patch("app.services.pet_adapters.openai_compat.chat", new=side):
        text, source = await pet_gateway.summon(
            providers=["zhipu", "qwen"],
            secrets=secrets,
            system="s", user="u",
            fallback_lines=["fb"],
        )
        assert (text, source) == ("ok", "qwen")
        assert side.call_count == 2


async def test_all_fail_returns_fallback(secrets):
    from app.services.pet_adapters.openai_compat import OpenAICompatError
    with patch("app.services.pet_adapters.openai_compat.chat", new=AsyncMock(side_effect=OpenAICompatError("x"))), \
         patch("app.services.pet_adapters.anthropic.chat", new=AsyncMock(side_effect=Exception("x"))):
        text, source = await pet_gateway.summon(
            providers=["zhipu", "anthropic"],
            secrets=secrets,
            system="s", user="u",
            fallback_lines=["fb1", "fb2"],
        )
        assert text in ("fb1", "fb2")
        assert source == "fallback"


async def test_empty_providers_returns_fallback(secrets):
    text, source = await pet_gateway.summon(
        providers=[],
        secrets=secrets,
        system="s", user="u",
        fallback_lines=["fb"],
    )
    assert text == "fb"
    assert source == "fallback"


async def test_missing_secret_skips_provider(secrets):
    secrets_partial = {"qwen": {"key": "qk", "model": None}}  # zhipu missing
    with patch("app.services.pet_adapters.openai_compat.chat", new=AsyncMock(return_value="ok")) as oc:
        text, source = await pet_gateway.summon(
            providers=["zhipu", "qwen"],
            secrets=secrets_partial,
            system="s", user="u",
            fallback_lines=["fb"],
        )
        assert source == "qwen"
        assert oc.call_count == 1


async def test_doubao_uses_extra_model(secrets):
    captured = {}

    async def mock_chat(*, api_key, base_url, model, **kw):
        captured["model"] = model
        captured["base_url"] = base_url
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["doubao"],
            secrets=secrets,
            system="s", user="u",
            fallback_lines=["fb"],
        )
        assert captured["model"] == "ep-xxx"
        assert "ark.cn-beijing.volces.com" in captured["base_url"]


async def test_deepseek_forwards_extra_body(secrets):
    secrets_with_ds = {**secrets, "deepseek": {"key": "dsk", "model": None}}
    captured = {}

    async def mock_chat(*, api_key, base_url, model, system, messages, extra_body=None, **kw):
        captured["base_url"] = base_url
        captured["model"] = model
        captured["extra_body"] = extra_body
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        text, source = await pet_gateway.summon(
            providers=["deepseek"],
            secrets=secrets_with_ds,
            system="s", user="u",
            fallback_lines=["fb"],
        )
        assert source == "deepseek"
        assert captured["model"] == "deepseek-v4-flash"
        assert "api.deepseek.com" in captured["base_url"]
        assert captured["extra_body"] == {"thinking": {"type": "disabled"}}


# --- model selection -------------------------------------------------------
# Default model names live in one table (DEFAULT_MODELS) and every one of
# them is overridable per-site through Integration.extra_json["model"], which
# is what the admin 集成配置「模型(可选)」box writes.

async def test_registry_defaults_come_from_the_model_table():
    for name, cfg in pet_gateway.PROVIDER_REGISTRY.items():
        assert cfg["default_model"] == pet_gateway.DEFAULT_MODELS[name]


async def test_every_provider_has_a_model_entry():
    assert set(pet_gateway.DEFAULT_MODELS) == set(pet_gateway.PROVIDER_REGISTRY)


async def test_resolve_model_falls_back_to_the_default():
    assert pet_gateway.resolve_model("zhipu", None) == pet_gateway.DEFAULT_MODELS["zhipu"]
    assert pet_gateway.resolve_model("zhipu", "") == pet_gateway.DEFAULT_MODELS["zhipu"]
    assert pet_gateway.resolve_model("zhipu", "   ") == pet_gateway.DEFAULT_MODELS["zhipu"]


async def test_resolve_model_prefers_the_site_override():
    assert pet_gateway.resolve_model("zhipu", "glm-4-plus") == "glm-4-plus"


async def test_doubao_has_no_default_and_demands_an_endpoint_id():
    """Doubao models are account-specific endpoint ids — we can't ship one."""
    assert pet_gateway.DEFAULT_MODELS["doubao"] is None
    with pytest.raises(RuntimeError, match="no model configured"):
        pet_gateway.resolve_model("doubao", None)
    assert pet_gateway.resolve_model("doubao", "ep-xxx") == "ep-xxx"


async def test_override_from_integration_extra_json_reaches_the_provider(secrets):
    """End of the chain the admin box feeds: extra_json.model → secrets →
    the model actually requested."""
    captured = {}

    async def mock_chat(*, model, **kw):
        captured["model"] = model
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["zhipu"],
            secrets={"zhipu": {"key": "zk", "model": "glm-4-plus"}},
            system="s", user="u", fallback_lines=["fb"],
        )
    assert captured["model"] == "glm-4-plus"


async def test_no_override_requests_the_default_model(secrets):
    captured = {}

    async def mock_chat(*, model, **kw):
        captured["model"] = model
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["zhipu"], secrets=secrets,
            system="s", user="u", fallback_lines=["fb"],
        )
    assert captured["model"] == pet_gateway.DEFAULT_MODELS["zhipu"]


async def test_anthropic_override_reaches_the_provider():
    captured = {}

    async def mock_chat(*, model, **kw):
        captured["model"] = model
        return "ok"

    with patch("app.services.pet_adapters.anthropic.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["anthropic"],
            secrets={"anthropic": {"key": "ak", "model": "claude-opus-5"}},
            system="s", user="u", fallback_lines=["fb"],
        )
    assert captured["model"] == "claude-opus-5"


async def test_missing_model_skips_the_provider_rather_than_failing_the_request(secrets):
    """Doubao configured without an endpoint id must not take the visitor's
    reply down with it — the next provider gets a turn."""
    calls = []

    async def mock_chat(*, model, **kw):
        calls.append(model)
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        text, source = await pet_gateway.summon(
            providers=["doubao", "zhipu"],
            secrets={"doubao": {"key": "dk", "model": None}, "zhipu": {"key": "zk"}},
            system="s", user="u", fallback_lines=["fb"],
        )
    assert (text, source) == ("ok", "zhipu")
    assert calls == [pet_gateway.DEFAULT_MODELS["zhipu"]]


# --- conversation passthrough ---------------------------------------------

async def test_summon_forwards_the_whole_conversation():
    """Non-streaming summon used to flatten history into a single user
    string; the JSON endpoint needs the prior turns to reach the model."""
    captured = {}

    async def mock_chat(*, messages, **kw):
        captured["messages"] = messages
        return "ok"

    convo = [
        {"role": "user", "content": "first"},
        {"role": "assistant", "content": "reply"},
        {"role": "user", "content": "second"},
    ]
    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["zhipu"], secrets={"zhipu": {"key": "zk"}},
            system="s", messages=convo, fallback_lines=["fb"],
        )
    assert captured["messages"] == convo


async def test_summon_still_accepts_a_bare_user_string():
    """The admin smoke test and older callers pass user=."""
    captured = {}

    async def mock_chat(*, messages, **kw):
        captured["messages"] = messages
        return "ok"

    with patch("app.services.pet_adapters.openai_compat.chat", new=mock_chat):
        await pet_gateway.summon(
            providers=["zhipu"], secrets={"zhipu": {"key": "zk"}},
            system="s", user="ping", fallback_lines=["fb"],
        )
    assert captured["messages"] == [{"role": "user", "content": "ping"}]


async def test_summon_requires_a_prompt():
    with pytest.raises(ValueError, match="either `messages` or `user`"):
        await pet_gateway.summon(
            providers=["zhipu"], secrets={"zhipu": {"key": "zk"}},
            system="s", fallback_lines=["fb"],
        )
