"""pet_cache: what gets cached, under which key, and for how long.

The cache exists to stop the site paying an LLM call twice for the same
quoted paragraph. That makes two properties load-bearing: the key must
separate different questions, and only text-derived modes may be served
from it — a cached `greet` would hand one visitor another's reply.
"""
import json

import pytest

from app.services import pet_cache


def _key(**kw) -> str:
    base = {"mode": "selection_explain", "post_id": "p1", "selection": "sel", "message": None}
    return pet_cache.cache_key(**{**base, **kw})


# --- key shape -------------------------------------------------------------

def test_cache_key_is_stable_for_the_same_question():
    assert _key() == _key()


def test_cache_key_is_namespaced():
    assert _key().startswith("pet:cache:")


@pytest.mark.parametrize("field,value", [
    ("mode", "selection_qa"),
    ("post_id", "p2"),
    ("selection", "other selection"),
    ("message", "explain please"),
])
def test_cache_key_separates_different_questions(field, value):
    assert _key(**{field: value}) != _key()


def test_cache_key_does_not_leak_the_quoted_text():
    """Selection/message go in hashed — Redis keys land in logs and
    `KEYS pet:cache:*` dumps, neither of which should carry article text."""
    key = _key(selection="a secret paragraph", message="a secret question")
    assert "secret" not in key


def test_cache_key_tolerates_missing_post_and_selection():
    assert _key(post_id=None, selection=None, message=None)


# --- hit / miss ------------------------------------------------------------

async def test_get_is_a_miss_when_key_was_never_written(redis):
    assert await pet_cache.get(redis, _key()) is None


async def test_set_then_get_returns_the_same_reply(redis):
    await pet_cache.set(redis, _key(), "缓存的回答")
    assert await pet_cache.get(redis, _key()) == "缓存的回答"


async def test_a_different_question_does_not_hit(redis):
    await pet_cache.set(redis, _key(), "answer for sel")
    assert await pet_cache.get(redis, _key(selection="another")) is None


async def test_get_is_a_miss_on_unparseable_payload(redis):
    await redis.set(_key(), "not json at all")
    assert await pet_cache.get(redis, _key()) is None


async def test_get_is_a_miss_when_payload_has_no_reply(redis):
    await redis.set(_key(), json.dumps({"text": "wrong field"}))
    assert await pet_cache.get(redis, _key()) is None


async def test_get_is_a_miss_on_empty_reply(redis):
    await redis.set(_key(), json.dumps({"reply": ""}))
    assert await pet_cache.get(redis, _key()) is None


# --- TTL -------------------------------------------------------------------

async def test_set_expires_the_entry(redis):
    """Entries must not outlive the article they quote — an edited post
    would otherwise keep serving the old explanation forever."""
    await pet_cache.set(redis, _key(), "reply")
    ttl = await redis.ttl(_key())
    assert 0 < ttl <= pet_cache.CACHE_TTL_SECONDS


async def test_ttl_is_twenty_minutes(redis):
    await pet_cache.set(redis, _key(), "reply")
    assert await redis.ttl(_key()) == pet_cache.CACHE_TTL_SECONDS == 20 * 60


async def test_entry_is_a_miss_once_it_expires(redis):
    await pet_cache.set(redis, _key(), "reply")
    await redis.expire(_key(), 0)  # fast-forward past the TTL
    assert await pet_cache.get(redis, _key()) is None


async def test_rewriting_a_key_refreshes_both_reply_and_ttl(redis):
    await pet_cache.set(redis, _key(), "old")
    await redis.expire(_key(), 5)
    await pet_cache.set(redis, _key(), "new")
    assert await pet_cache.get(redis, _key()) == "new"
    assert await redis.ttl(_key()) > 5


# --- which modes may be cached --------------------------------------------

def test_only_text_derived_modes_are_cacheable():
    assert pet_cache.CACHEABLE_MODES == {"selection_explain", "selection_qa", "code_assist"}


@pytest.mark.parametrize("mode", sorted(pet_cache.CACHEABLE_MODES))
def test_cacheable_modes_pass(mode):
    assert pet_cache.mode_cacheable(mode) is True


@pytest.mark.parametrize("mode", [
    "greet", "idle_monologue", "summary_react", "free_chat", "follow_up",
    "article_finished", "reading_assist", "recommend_next", "pet_care",
    "rate_limited", "",
])
def test_conversational_modes_are_never_cacheable(mode):
    """These depend on who is asking (or on nothing at all) — sharing one
    visitor's reply with the next would be both wrong and creepy."""
    assert pet_cache.mode_cacheable(mode) is False


# --- which replies may be cached ------------------------------------------

def _cacheable(**kw) -> bool:
    base = {"source": "zhipu", "reply": "a fine reply", "selection": "sel", "message": None}
    return pet_cache.cacheable(**{**base, **kw})


def test_a_real_provider_reply_is_cacheable():
    assert _cacheable() is True


@pytest.mark.parametrize("source", ["fallback", "rate_limited", "cache"])
def test_canned_and_already_cached_replies_are_not_recached(source):
    assert _cacheable(source=source) is False


def test_empty_reply_is_not_cacheable():
    assert _cacheable(reply="") is False


def test_overlong_reply_is_not_cacheable():
    assert _cacheable(reply="x" * 501) is False
    assert _cacheable(reply="x" * 500) is True


def test_input_carrying_a_secret_is_not_cacheable():
    """If the visitor pasted a key, the reply may quote it — don't persist
    it under a key any other visitor can hit."""
    assert _cacheable(selection="api_key = abcd1234efgh") is False
    assert _cacheable(selection=None, message="sk-" + "a" * 24) is False
