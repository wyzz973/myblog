"""Per-visitor short-term conversation context for the pet.

Keyed by visitor_hash (ip_hash[:16]); stored as a Redis list with a
2h sliding TTL and capped at 2*max_turns members. Newest first
(LPUSH); load() reverses to chronological order.

Failures during load/append are NOT propagated — Redis is a cache,
not a source of truth. Callers fall back to "fresh" state when load
fails, and skip remembering the latest turn when append fails.
The companion archive in pet_message (Postgres) is the durable record —
and when the Redis window is empty for a returning visitor,
backfill_from_archive() rebuilds a small prior window from it.
"""
from __future__ import annotations

import json

from redis.asyncio import Redis
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

KEY_PREFIX = "pet:ctx:"
DEFAULT_MAX_TURNS = 10
DEFAULT_TTL_SEC = 7200

# 归档回灌：短期上下文过期后，从 pet_message 取最近几轮真实对话回灌。
ARCHIVE_BACKFILL_LIMIT = 3
# 每条回灌内容的长度上限——归档里的 reply 没有单条长度约束，这里兜底。
ARCHIVE_TURN_MAX_CHARS = 400
# 前缀标记：让 prompt 能区分「上次对话的回忆」与本次会话的新鲜轮次。
ARCHIVE_PRIOR_PREFIX = "（上次对话）"
# 罐头回复不回灌——fallback／rate_limited／disabled 都不是宠物「说过的真话」，
# 回灌它们会让 LLM 把「pets 累了…」当成自己上次的发言。
_NO_BACKFILL_SOURCES = ("fallback", "rate_limited", "disabled")


def _key(visitor_hash: str) -> str:
    return f"{KEY_PREFIX}{visitor_hash}"


async def load(
    redis: Redis,
    visitor_hash: str,
    *,
    max_turns: int = DEFAULT_MAX_TURNS,
) -> list[dict]:
    """Return prior turns oldest-first, at most 2*max_turns members."""
    cap = max_turns * 2
    raw = await redis.lrange(_key(visitor_hash), 0, cap - 1)
    out: list[dict] = []
    for s in reversed(list(raw)):
        try:
            out.append(json.loads(s))
        except (TypeError, ValueError):
            continue
    return out


async def append(
    redis: Redis,
    visitor_hash: str,
    *,
    user_turn: dict,
    assistant_turn: dict,
    max_turns: int = DEFAULT_MAX_TURNS,
    ttl_sec: int = DEFAULT_TTL_SEC,
) -> None:
    """Atomically prepend user+assistant, trim, and reset TTL."""
    key = _key(visitor_hash)
    cap = max_turns * 2 - 1
    # The list is newest-first (LPUSH). Push user first, then assistant,
    # so assistant ends up at index 0 (most recent) and user at index 1.
    # load() reverses the list to yield chronological [user, assistant].
    pipe = redis.pipeline()
    pipe.lpush(key, json.dumps(user_turn, ensure_ascii=False))
    pipe.lpush(key, json.dumps(assistant_turn, ensure_ascii=False))
    pipe.ltrim(key, 0, cap)
    pipe.expire(key, ttl_sec)
    await pipe.execute()


async def clear(redis: Redis, visitor_hash: str) -> None:
    await redis.delete(_key(visitor_hash))


def _archived_user_content(row) -> str:
    """把一条归档消息还原成用户轮次的可读描述。"""
    if row.message:
        return str(row.message)
    if row.title:
        return f"（当时在读《{row.title}》，mode：{row.mode}）"
    return f"（mode：{row.mode}）"


async def backfill_from_archive(
    s: AsyncSession,
    visitor_hash: str,
    *,
    limit: int = ARCHIVE_BACKFILL_LIMIT,
    max_chars: int = ARCHIVE_TURN_MAX_CHARS,
) -> list[dict]:
    """Redis 短期上下文为空时，从 pet_message 归档回灌最近几轮对话。

    返回 oldest-first 的 prior 轮次（user/assistant 成对），用户轮次带
    「（上次对话）」前缀，让 prompt 能把它们与本次会话区分开。
    只取有 reply 的真实回复；罐头 source（fallback 等）一律跳过。
    调用方约定：只在 ctx 为空时使用，绝不与新鲜 ctx 混拼。
    """
    from app.models import PetMessage

    rows = (
        await s.execute(
            select(PetMessage)
            .where(
                PetMessage.visitor_hash == visitor_hash,
                PetMessage.reply != "",
                PetMessage.source.notin_(_NO_BACKFILL_SOURCES),
            )
            .order_by(desc(PetMessage.created_at), desc(PetMessage.id))
            .limit(limit)
        )
    ).scalars().all()
    out: list[dict] = []
    for row in reversed(rows):
        out.append({
            "role": "user",
            "content": f"{ARCHIVE_PRIOR_PREFIX}{_archived_user_content(row)}"[:max_chars],
        })
        out.append({"role": "assistant", "content": str(row.reply or "")[:max_chars]})
    return out
