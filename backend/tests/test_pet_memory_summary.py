"""Task W2-1: rule-based memory_summary written by record_interaction.

每 5 次互动（或距上次摘要超过 24 小时）用纯规则拼一段 ≤500 字的访客
画像写入 profile.memory_summary——不调用任何 LLM。background_summary
的现有注入逻辑不变即可受益。
"""
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete

from app.db import AsyncSessionLocal
from app.models import PetVisitorProfile
from app.services import pet_profiles

VH = "memorysum0000001"  # 16 chars — column is String(16)


@pytest.fixture(autouse=True)
async def _reset_pool():
    """纯 DB 测试（不经 client fixture）：连接池跨 event loop 复用会炸，
    前后各 dispose 一次。与 test_pet_species_router 的做法一致。"""
    from app import db as _db
    await _db.engine.dispose()
    yield
    await _db.engine.dispose()


@pytest.fixture(autouse=True)
async def _cleanup_profile(_reset_pool):
    yield
    async with AsyncSessionLocal() as s:
        await s.execute(delete(PetVisitorProfile).where(PetVisitorProfile.visitor_hash == VH))
        await s.commit()


async def _interact(s, *, tag=None, post_id=None, message=None, now=None):
    return await pet_profiles.record_interaction(
        s, visitor_hash=VH, species="cat", mode="free_chat",
        post_id=post_id, tag=tag, message=message, locale="zh-CN", now=now,
    )


async def test_no_summary_before_fifth_interaction():
    async with AsyncSessionLocal() as s:
        for _ in range(4):
            row = await _interact(s, tag="devtools")
        assert row.interaction_count == 4
        assert row.memory_summary is None
        await s.commit()


async def test_fifth_interaction_writes_rule_based_summary(fake_post_id):
    async with AsyncSessionLocal() as s:
        await _interact(s, tag="devtools", post_id=fake_post_id, message="这段代码是什么意思？")
        await _interact(s, tag="devtools")
        await _interact(s, tag="react")
        await _interact(s, tag="devtools")
        row = await _interact(s, tag="vue")
        await s.commit()

    assert row.interaction_count == 5
    summary = row.memory_summary
    assert summary is not None
    assert len(summary) <= 500
    # 兴趣 tag 频次 TOP3：devtools×3 排第一。
    assert "devtools×3" in summary
    # 最近读过的文章标题——从 recent_post_ids 联 posts 表取 title。
    assert "《Pet Test》" in summary
    # 偏好语言 + 互动风格 + 总次数。
    assert "偏好语言：zh" in summary
    assert "喜欢代码解释" in summary
    assert "共互动 5 次" in summary
    # 首次/最近时间（YYYY-MM-DD）。
    assert datetime.now(UTC).strftime("%Y-%m-%d") in summary
    # 摘要时间戳记录在 extra_json，供 24h 规则使用。
    assert row.extra_json.get("memory_summary_at")


async def test_summary_not_rewritten_between_multiples_when_fresh():
    async with AsyncSessionLocal() as s:
        for _ in range(5):
            row = await _interact(s, tag="devtools")
        first = row.memory_summary
        assert first is not None
        row = await _interact(s, tag="devtools")  # count=6，摘要还新鲜
        assert row.memory_summary == first
        await s.commit()


async def test_stale_summary_refreshes_after_24h():
    async with AsyncSessionLocal() as s:
        for _ in range(5):
            row = await _interact(s, tag="devtools")
        stale_at = (datetime.now(UTC) - timedelta(hours=25)).isoformat()
        row.extra_json = {**row.extra_json, "memory_summary_at": stale_at}
        row.memory_summary = "旧摘要"
        await s.commit()

    async with AsyncSessionLocal() as s:
        row = await _interact(s, tag="devtools")  # count=6，但已隔 25h
        await s.commit()
    assert row.memory_summary != "旧摘要"
    assert "共互动 6 次" in row.memory_summary


async def test_summary_reaches_background_injection():
    """background_summary 不改——memory_summary 一旦写入就会被注入。"""
    async with AsyncSessionLocal() as s:
        for _ in range(5):
            row = await _interact(s, tag="devtools")
        background = pet_profiles.background_summary(row)
        assert "memory_summary:" in background
        assert "devtools×5" in background
        await s.rollback()


async def test_tag_counts_capped_in_extra_json():
    async with AsyncSessionLocal() as s:
        row = None
        for i in range(25):
            row = await _interact(s, tag=f"tag-{i:02d}")
        assert len(row.extra_json["tag_counts"]) <= 20
        await s.rollback()
