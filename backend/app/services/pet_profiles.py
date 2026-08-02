"""Low-sensitivity anonymous visitor profile updates for pet memory."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PetVisitorProfile

# memory_summary 的刷新节奏：每 5 次互动一次，或距上次摘要超过 24 小时。
MEMORY_SUMMARY_EVERY = 5
MEMORY_SUMMARY_STALE = timedelta(hours=24)
# 摘要引用的数量上限：标签取频次 TOP3，文章标题取最近 3 篇。
_SUMMARY_TOP_TAGS = 3
_SUMMARY_RECENT_TITLES = 3
# extra_json.tag_counts 最多保留的标签数，防止 JSONB 无限膨胀。
_TAG_COUNTS_CAP = 20


def infer_language(*, message: str | None = None, locale: str | None = None) -> str | None:
    text = message or ""
    if any("\u4e00" <= ch <= "\u9fff" for ch in text):
        return "zh"
    if locale:
        low = locale.lower()
        if low.startswith("zh"):
            return "zh"
        if low.startswith("en"):
            return "en"
    if text:
        return "en"
    return None


def _append_unique(values: list[str] | None, item: str | None, *, cap: int) -> list[str]:
    out = [str(v) for v in (values or []) if v]
    if item:
        item = str(item)
        out = [v for v in out if v != item]
        out.insert(0, item)
    return out[:cap]


def _style_from_message(message: str | None, existing: str | None) -> str | None:
    if not message:
        return existing
    hints: list[str] = []
    if any(word in message.lower() for word in ("code", "cleanup", "bug", "hook", "api", "函数", "代码")):
        hints.append("喜欢代码解释")
    if any(word in message for word in ("总结", "核心", "重点", "summary")):
        hints.append("喜欢短总结")
    if any(word in message for word in ("继续", "为什么", "举个例子", "why", "example")):
        hints.append("会连续追问")
    if not hints:
        return existing
    merged = []
    for part in [*(existing or "").split("；"), *hints]:
        part = part.strip()
        if part and part not in merged:
            merged.append(part)
    return "；".join(merged[:5])[:500]


async def touch(
    s: AsyncSession,
    *,
    visitor_hash: str,
    species: str,
    locale: str | None = None,
    now: datetime | None = None,
) -> PetVisitorProfile:
    now = now or datetime.now(UTC)
    row = await s.get(PetVisitorProfile, visitor_hash)
    if row is None:
        row = PetVisitorProfile(
            visitor_hash=visitor_hash,
            species=species,
            locale=locale,
            preferred_language=infer_language(locale=locale),
            last_seen_at=now,
        )
        s.add(row)
    else:
        row.species = species
        row.locale = locale or row.locale
        row.last_seen_at = now
        if locale and not row.preferred_language:
            row.preferred_language = infer_language(locale=locale)
    return row


def _bump_tag_counts(extra: dict, tag: str | None) -> dict[str, int]:
    """兴趣标签的累计频次——memory_summary 的 TOP3 依据。

    interest_tags 只是去重后的「最近出现」列表，没有频次信息，
    所以在 extra_json.tag_counts 里单独计数（有上限，防膨胀）。
    """
    counts: dict[str, int] = {}
    for k, v in (extra.get("tag_counts") or {}).items():
        try:
            counts[str(k)] = int(v)
        except (TypeError, ValueError):
            continue
    if tag:
        tag = str(tag)
        counts[tag] = counts.get(tag, 0) + 1
    if len(counts) > _TAG_COUNTS_CAP:
        kept = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:_TAG_COUNTS_CAP]
        counts = dict(kept)
    return counts


def _last_summary_at(extra: dict) -> datetime | None:
    raw = extra.get("memory_summary_at")
    if not raw:
        return None
    try:
        return datetime.fromisoformat(str(raw))
    except ValueError:
        return None


def _should_refresh_summary(*, count: int, last_at: datetime | None, now: datetime) -> bool:
    """每 MEMORY_SUMMARY_EVERY 次互动刷新一次；已有摘要的老访客回访时，
    距上次摘要超过 24 小时也刷新（避免长期访客的摘要停在很久以前）。"""
    if count > 0 and count % MEMORY_SUMMARY_EVERY == 0:
        return True
    if last_at is not None and now - last_at > MEMORY_SUMMARY_STALE:
        return True
    return False


async def _recent_post_titles(
    s: AsyncSession, post_ids: list[str], *, limit: int
) -> list[str]:
    ids = [str(p) for p in (post_ids or [])[:limit] if p]
    if not ids:
        return []
    from app.models import Post

    rows = (await s.execute(select(Post.id, Post.title).where(Post.id.in_(ids)))).all()
    by_id = {pid: title for pid, title in rows}
    return [by_id[i] for i in ids if by_id.get(i)]


async def build_memory_summary(
    s: AsyncSession,
    row: PetVisitorProfile,
    *,
    tag_counts: dict[str, int] | None = None,
    now: datetime | None = None,
) -> str:
    """纯规则拼装 ≤500 字的访客画像摘要——不调用任何 LLM。

    内容：兴趣标签频次 TOP3、最近读过的文章标题（recent_post_ids 联
    posts 表取 title）、偏好语言、互动风格、总互动次数与首次/最近时间。
    """
    now = now or datetime.now(UTC)
    parts: list[str] = []
    counts = tag_counts if tag_counts is not None else _bump_tag_counts(row.extra_json or {}, None)
    top = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:_SUMMARY_TOP_TAGS]
    if top:
        parts.append("常看标签：" + "、".join(f"{t}×{n}" for t, n in top))
    elif row.interest_tags:
        parts.append("常看标签：" + "、".join(row.interest_tags[:_SUMMARY_TOP_TAGS]))
    titles = await _recent_post_titles(s, row.recent_post_ids or [], limit=_SUMMARY_RECENT_TITLES)
    if titles:
        parts.append("最近读过：" + "、".join(f"《{t}》" for t in titles))
    if row.preferred_language:
        parts.append(f"偏好语言：{row.preferred_language}")
    if row.style_summary:
        parts.append(f"互动风格：{row.style_summary}")
    first_seen = (row.created_at or now).strftime("%Y-%m-%d")
    last_seen = (row.last_interaction_at or now).strftime("%Y-%m-%d")
    parts.append(f"共互动 {row.interaction_count or 0} 次；首次 {first_seen}，最近 {last_seen}")
    return "；".join(parts)[:500]


async def record_interaction(
    s: AsyncSession,
    *,
    visitor_hash: str,
    species: str,
    mode: str,
    post_id: str | None,
    tag: str | None,
    message: str | None,
    locale: str | None,
    now: datetime | None = None,
) -> PetVisitorProfile:
    now = now or datetime.now(UTC)
    row = await touch(s, visitor_hash=visitor_hash, species=species, locale=locale, now=now)
    row.interaction_count = (row.interaction_count or 0) + 1
    row.last_interaction_at = now
    lang = infer_language(message=message, locale=locale)
    if lang:
        row.preferred_language = lang
    row.interest_tags = _append_unique(row.interest_tags, tag, cap=12)
    row.recent_post_ids = _append_unique(row.recent_post_ids, post_id, cap=10)
    row.style_summary = _style_from_message(message, row.style_summary)
    extra = {**(row.extra_json or {}), "last_mode": mode}
    counts = _bump_tag_counts(row.extra_json or {}, tag)
    if counts:
        extra["tag_counts"] = counts
    if _should_refresh_summary(
        count=row.interaction_count, last_at=_last_summary_at(extra), now=now
    ):
        row.memory_summary = await build_memory_summary(s, row, tag_counts=counts, now=now)
        extra["memory_summary_at"] = now.isoformat()
    row.extra_json = extra
    return row


def background_summary(profile: PetVisitorProfile | None) -> str | None:
    if profile is None:
        return None
    parts: list[str] = []
    if profile.preferred_language:
        parts.append(f"preferred_language: {profile.preferred_language}")
    if profile.interest_tags:
        parts.append(f"recent_interest_tags: {', '.join(profile.interest_tags[:6])}")
    if profile.recent_post_ids:
        parts.append(f"recent_posts: {', '.join(profile.recent_post_ids[:5])}")
    if profile.style_summary:
        parts.append(f"interaction_style: {profile.style_summary}")
    if profile.memory_summary:
        parts.append(f"memory_summary: {profile.memory_summary[:260]}")
    if profile.interaction_count:
        parts.append(f"interaction_count: {profile.interaction_count}")
    return "\n".join(parts)[:500] if parts else None
