from typing import get_args

import pytest

from app.schemas.pet import PetConfig, PetMode
from app.services.pet_usage import (
    check_mode_daily_limit,
    estimate_text_tokens,
    estimate_turn_tokens,
)


def test_estimate_text_tokens_handles_english_and_cjk_conservatively():
    assert estimate_text_tokens("hello world " * 10) >= 25
    assert estimate_text_tokens("这是一段中文内容" * 10) >= 40
    assert estimate_text_tokens("cleanup 这段代码为什么需要 cleanup") >= 8


def test_estimate_turn_tokens_counts_system_messages_and_reply():
    usage = estimate_turn_tokens(
        system="system prompt",
        messages=[{"role": "user", "content": "hello"}, {"role": "assistant", "content": "old"}],
        reply="new reply",
    )
    assert usage["estimated_input_tokens"] > 0
    assert usage["estimated_output_tokens"] > 0
    assert usage["estimated_total_tokens"] == (
        usage["estimated_input_tokens"] + usage["estimated_output_tokens"]
    )


# --- per-mode daily quota --------------------------------------------------
# A limit of 0 means "this mode is switched off". That's a real owner choice,
# so the guard below has to keep working — but it must never be what a fresh
# site ships with, which is exactly the bug these tests pin down.

@pytest.mark.parametrize("mode", sorted(get_args(PetMode)))
def test_no_shipped_mode_starts_out_disabled(mode):
    """Regression: pet_care shipped at 0, so check_mode_daily_limit reported
    mode_disabled and the settings panel's「pet」button could only ever
    return tired_lines. Every mode in PetMode needs real default quota."""
    assert PetConfig().per_mode_daily_limit.get(mode, 0) > 0, (
        f"{mode} defaults to 0, which disables it out of the box"
    )


async def test_pet_care_is_answerable_on_a_default_site(redis):
    breach = await check_mode_daily_limit(
        redis, visitor_hash="v-pet-care", mode="pet_care",
        limits=PetConfig().per_mode_daily_limit,
    )
    assert breach is None


async def test_zero_limit_still_disables_a_mode(redis):
    """The 0 = off semantics stay — owners switch modes off from the admin."""
    breach = await check_mode_daily_limit(
        redis, visitor_hash="v-off", mode="pet_care", limits={"pet_care": 0},
    )
    assert breach == "mode_disabled"


async def test_unlisted_mode_is_treated_as_disabled(redis):
    breach = await check_mode_daily_limit(
        redis, visitor_hash="v-unlisted", mode="greet", limits={},
    )
    assert breach == "mode_disabled"


async def test_quota_trips_only_after_the_limit_is_spent(redis):
    limits = {"greet": 2}
    for _ in range(2):
        assert await check_mode_daily_limit(
            redis, visitor_hash="v-quota", mode="greet", limits=limits,
        ) is None
    assert await check_mode_daily_limit(
        redis, visitor_hash="v-quota", mode="greet", limits=limits,
    ) == "mode_daily_limit"


async def test_quota_is_counted_per_visitor_and_per_mode(redis):
    limits = {"greet": 1, "free_chat": 1}
    assert await check_mode_daily_limit(
        redis, visitor_hash="v-a", mode="greet", limits=limits,
    ) is None
    # Same mode, different visitor — untouched budget.
    assert await check_mode_daily_limit(
        redis, visitor_hash="v-b", mode="greet", limits=limits,
    ) is None
    # Same visitor, different mode — also its own budget.
    assert await check_mode_daily_limit(
        redis, visitor_hash="v-a", mode="free_chat", limits=limits,
    ) is None
    assert await check_mode_daily_limit(
        redis, visitor_hash="v-a", mode="greet", limits=limits,
    ) == "mode_daily_limit"
