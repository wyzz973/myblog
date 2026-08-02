"""Pet public endpoint — multi-provider gateway with article context."""
from __future__ import annotations

import asyncio
import json
import random
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from redis.asyncio import Redis
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import AsyncSessionLocal, get_session
from app.models import PetMessage, PetSpecies, PetUsageEvent, PetVisitorProfile, Post, SiteMeta, Tag
from app.redis import get_redis
from app.schemas.pet import (
    PetConfig,
    PetMode,
    PublicPetConfig,
    QuietRequest,
    QuietResponse,
    SpeciesChooseRequest,
    SummonRequest,
)
from app.schemas.pet_species import PetSpeciesOut
from app.services import integrations as integrations_svc
from app.services import (
    pet_archive,
    pet_assignment,
    pet_cache,
    pet_context,
    pet_gateway,
    pet_identity,
    pet_profiles,
    pet_prompt,
    pet_usage,
    rate_limit,
    secret_box,
)
from app.services.client_ip import client_ip_from, client_ip_key_part
from app.services.event_log import write_event
from app.services.hashing import ip_hash

log = structlog.get_logger(__name__)
router = APIRouter()

_ZERO_USAGE: dict[str, int] = {
    "estimated_input_tokens": 0,
    "estimated_output_tokens": 0,
    "estimated_total_tokens": 0,
}


async def _load_pet_config(s: AsyncSession) -> PetConfig:
    site = (await s.execute(select(SiteMeta).where(SiteMeta.id == 1))).scalar_one()
    raw = site.pet_config or {}
    return PetConfig(**{**PetConfig().model_dump(), **raw})


def _set_vid_cookie(response: Response | StreamingResponse, signed_vid: str) -> None:
    response.set_cookie(
        key=pet_identity.COOKIE_NAME,
        value=signed_vid,
        max_age=pet_identity.COOKIE_MAX_AGE,
        path="/",
        samesite="lax",
        httponly=False,
    )


def _client_locale(req: SummonRequest) -> str | None:
    return req.client_context.locale if req.client_context else None


def _feature_disabled(cfg: PetConfig, mode: str) -> bool:
    if mode in ("free_chat", "follow_up") and not cfg.enable_free_chat:
        return True
    if mode in ("article_finished", "reading_assist", "code_assist") and not cfg.enable_proactive:
        return True
    return False


def _fallback_level(source: str, *, cache_hit: bool = False) -> str:
    if cache_hit:
        return "L1"
    if source == "fallback":
        return "L3"
    if source == "rate_limited":
        return "L3"
    if source == "disabled":
        return "L2"
    return "none"


def _clean_context(req: SummonRequest) -> dict | None:
    if not req.client_context:
        return None
    return pet_prompt.serialize_context(req.client_context)


async def _resolve_species(s: AsyncSession, request: Request) -> str:
    """The visitor's buddy: signed cookie first, deterministic reroll otherwise.

    Refreshes the pet_species snapshot first so both paths judge against the
    catalogue the owner currently has, not the one this worker booted with.
    """
    await pet_assignment.ensure_catalog(s)
    return pet_assignment.verify_cookie(
        request.cookies.get(pet_assignment.COOKIE_NAME)
    ) or pet_assignment.assign_species(
        ip=client_ip_from(request),
        user_agent=request.headers.get("user-agent"),
    )


def _resolve_mode(cfg: PetConfig, req: SummonRequest) -> tuple[str | None, str | None, PetMode]:
    """(post_id, selection, mode). With article context off we force greet and
    drop the page payload entirely rather than half-using it."""
    if not cfg.enable_article_context:
        return None, None, "greet"
    mode = req.mode or pet_prompt.infer_mode(
        post_id=req.post_id,
        selection=req.selection,
        message=req.message,
        client_context=req.client_context,
    )
    return req.post_id, req.selection, mode


async def _load_post_meta(
    s: AsyncSession, post_id: str | None
) -> tuple[str | None, str | None, str | None]:
    """(title, tag_slug, summary) for the post, all None when there isn't one."""
    if not post_id:
        return None, None, None
    post = (await s.execute(select(Post).where(Post.id == post_id))).scalar_one_or_none()
    if post is None:
        return None, None, None
    tag_label = None
    if post.tag_id is not None:
        t = (await s.execute(select(Tag).where(Tag.id == post.tag_id))).scalar_one_or_none()
        tag_label = t.slug if t else None
    return post.title, tag_label, post.summary


@dataclass(slots=True)
class _Turn:
    """The per-request facts every bookkeeping write needs.

    Built as soon as the visitor is identified (so even a rate-limited call
    can be archived against a real species), then completed by `bind` once
    the mode and post are known. `summary`/`selection` hold the archive
    copies — capped to the owner's configured limits — while prompt building
    keeps using the raw text.
    """

    visitor_hash: str
    species: str
    actor: str
    mode: str
    locale: str | None = None
    post_id: str | None = None
    title: str | None = None
    tag_label: str | None = None
    summary: str | None = None
    selection: str | None = None
    message: str | None = None
    intent: str | None = None
    client_context: dict | None = None

    def bind(
        self,
        cfg: PetConfig,
        *,
        mode: str,
        post_id: str | None,
        title: str | None,
        tag_label: str | None,
        summary: str | None,
        selection: str | None,
    ) -> None:
        self.mode = mode
        self.post_id = post_id
        self.title = title
        self.tag_label = tag_label
        self.summary = pet_archive.sanitize_text(summary, max_chars=cfg.summary_max_chars)
        self.selection = pet_archive.sanitize_text(selection, max_chars=cfg.max_context_chars)


def _new_turn(req: SummonRequest, request: Request, *, visitor_hash: str, species: str) -> _Turn:
    return _Turn(
        visitor_hash=visitor_hash,
        species=species,
        actor=ip_hash(client_ip_from(request))[:12],
        # Placeholder until the real mode is known — a call refused by the
        # global rate limiter never gets one.
        mode="rate_limited",
        locale=_client_locale(req),
        message=req.message,
        intent=req.intent,
        client_context=_clean_context(req),
    )


async def _persist_turn(
    turn: _Turn,
    *,
    log_key: str,
    system: str,
    reply: str,
    source: str,
    mode: str | None = None,
    prior: list[dict] | None = None,
    messages: list[dict] | None = None,
    cache_hit: bool = False,
    record_profile: bool = True,
    event_meta: dict | None = None,
    session: AsyncSession | None = None,
) -> None:
    """Write one summon's bookkeeping — visitor profile, pet_message archive,
    pet_usage_event, and optionally the event-log row — in one transaction.

    Never raises: losing the ledger must not cost the visitor their reply.

    Pass `session` to join the request's transaction. Omit it and we open our
    own, which the streaming path needs: the dependency-managed session is
    closed before the generator finishes flushing chunks.

    Token usage is estimated from `messages`; the no-LLM-call paths
    (rate-limited, mode-limited, feature-disabled) pass none and bank zeros.
    """
    mode = mode or turn.mode
    prior = prior or []
    usage = (
        pet_usage.estimate_turn_tokens(system=system, messages=messages, reply=reply)
        if messages is not None
        else dict(_ZERO_USAGE)
    )
    fallback_level = _fallback_level(source, cache_hit=cache_hit)

    async def _write(s: AsyncSession) -> None:
        if record_profile:
            await pet_profiles.record_interaction(
                s, visitor_hash=turn.visitor_hash, species=turn.species, mode=mode,
                post_id=turn.post_id, tag=turn.tag_label, message=turn.message,
                locale=turn.locale,
            )
        s.add_all([
            PetMessage(
                visitor_hash=turn.visitor_hash,
                species=turn.species,
                mode=mode,
                post_id=turn.post_id,
                title=turn.title,
                tag_slug=turn.tag_label,
                summary=pet_archive.sanitize_text(turn.summary, max_chars=1000),
                selection=pet_archive.sanitize_text(turn.selection, max_chars=4000),
                message=pet_archive.sanitize_text(turn.message, max_chars=500),
                intent=turn.intent,
                client_context=turn.client_context,
                system_prompt=pet_archive.sanitize_text(system, max_chars=4000) or system,
                prior_turns=pet_archive.sanitize_turns(prior, max_chars=800),
                reply=reply,
                source=source,
                estimated_input_tokens=usage["estimated_input_tokens"],
                estimated_output_tokens=usage["estimated_output_tokens"],
                estimated_total_tokens=usage["estimated_total_tokens"],
                cache_hit=cache_hit,
                fallback_level=fallback_level,
            ),
            PetUsageEvent(
                visitor_hash=turn.visitor_hash,
                mode=mode,
                provider=(
                    source
                    if source not in ("fallback", "rate_limited", "disabled", "cache")
                    else None
                ),
                source=source,
                estimated_input_tokens=usage["estimated_input_tokens"],
                estimated_output_tokens=usage["estimated_output_tokens"],
                estimated_total_tokens=usage["estimated_total_tokens"],
                cache_hit=cache_hit,
                fallback_level=fallback_level,
            ),
        ])
        if event_meta is not None:
            await write_event(s, type="pet.summoned", actor=turn.actor, meta=event_meta)
        await s.commit()

    try:
        if session is not None:
            await _write(session)
        else:
            async with AsyncSessionLocal() as owned:
                await _write(owned)
    except Exception as e:  # noqa: BLE001
        log.warning(log_key, error=repr(e))
        if session is not None:
            # Leave the caller a usable session — it still has a response to
            # finish (and, on the non-streaming path, cookies to set).
            try:
                await session.rollback()
            except Exception:  # noqa: BLE001
                pass


def _muted_until_iso(profile: PetVisitorProfile | None) -> str | None:
    """静音截止时间的公开表示——未静音或已过期一律 null，前端不用自己算。"""
    if profile is None or profile.proactive_muted_until is None:
        return None
    until = profile.proactive_muted_until
    if until.tzinfo is None:
        until = until.replace(tzinfo=UTC)
    if until <= datetime.now(UTC):
        return None
    return until.isoformat()


async def _action_minute_limited(
    redis: Redis, *, ip_key: str, action: str, limit: int
) -> bool:
    """设置类动作（quiet／species 切换）的每分钟限流。

    复用 check_pet 的 per_ip_per_min 限值，但用独立计数键——调设置
    不该消耗召唤的日配额，也不该被召唤挤掉。"""
    key = f"rl:pet:{action}:{ip_key}:1m"
    pipe = redis.pipeline()
    pipe.incr(key)
    pipe.expire(key, 60, nx=True)
    count, _ = await pipe.execute()
    return int(count) > limit


async def _touch_profile(
    s: AsyncSession, *, visitor_hash: str, species: str, locale: str | None, log_prefix: str
) -> PetVisitorProfile | None:
    try:
        profile = await pet_profiles.touch(
            s, visitor_hash=visitor_hash, species=species, locale=locale
        )
        await s.commit()
        return profile
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.profile_touch_failed", error=repr(e))
        return None


async def _load_prior(
    redis: Redis,
    cfg: PetConfig,
    visitor_hash: str,
    *,
    s: AsyncSession,
    profile: PetVisitorProfile | None,
    log_prefix: str,
) -> list[dict]:
    """短期上下文优先；Redis 为空（miss／过期）且访客有历史互动时，
    从 pet_message 归档回灌最近几轮。只在 ctx 空时回灌，绝不混拼。"""
    try:
        prior = await pet_context.load(redis, visitor_hash, max_turns=cfg.context_window_turns)
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.ctx_load_failed", error=repr(e))
        prior = []
    if prior:
        return prior
    if profile is None or not (profile.interaction_count or 0):
        return prior
    try:
        return await pet_context.backfill_from_archive(s, visitor_hash)
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.ctx_backfill_failed", error=repr(e))
        return []


async def _cached_reply(redis: Redis, *, mode: str, key: str, log_prefix: str) -> str | None:
    if not pet_cache.mode_cacheable(mode):
        return None
    try:
        return await pet_cache.get(redis, key)
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.cache_get_failed", error=repr(e))
        return None


async def _remember_turn(
    redis: Redis,
    cfg: PetConfig,
    *,
    log_prefix: str,
    visitor_hash: str,
    mode: str,
    source: str,
    reply: str,
    user_turn: dict,
    cache_key: str,
    selection: str | None,
    message: str | None,
) -> None:
    """Post-reply Redis writes: remember the exchange for the next turn, and
    cache it when the answer came from the quoted text rather than from who
    was asking. Canned lines are neither remembered nor cached."""
    if not reply or source in ("fallback", "rate_limited"):
        return
    try:
        await pet_context.append(
            redis, visitor_hash,
            user_turn=user_turn,
            assistant_turn={"role": "assistant", "content": reply},
            max_turns=cfg.context_window_turns,
            ttl_sec=cfg.context_ttl_seconds,
        )
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.ctx_append_failed", error=repr(e))
    try:
        if pet_cache.mode_cacheable(mode) and pet_cache.cacheable(
            source=source, reply=reply, selection=selection, message=message,
        ):
            await pet_cache.set(redis, cache_key, reply)
    except Exception as e:  # noqa: BLE001
        log.warning(f"{log_prefix}.cache_set_failed", error=repr(e))


@router.get("/pet/species", response_model=list[PetSpeciesOut])
async def public_pet_species(
    s: AsyncSession = Depends(get_session),
) -> list[PetSpeciesOut]:
    """Visible-only species catalogue. Replaces the hardcoded JS species list
    once the frontend swap (21e) lands; AsciiPet reads frames+behavior from
    here and applies its STATE_EYE substitution to {E} markers."""
    from sqlalchemy import asc
    rows = (
        await s.execute(
            select(PetSpecies)
            .where(PetSpecies.visible.is_(True))
            .order_by(asc(PetSpecies.sort_order), asc(PetSpecies.id))
        )
    ).scalars().all()
    return [PetSpeciesOut.model_validate(r) for r in rows]


@router.get("/pet/config", response_model=PublicPetConfig)
async def public_pet_config(
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
) -> PublicPetConfig:
    cfg = await _load_pet_config(s)
    signed_vid, visitor_hash, is_new_vid = pet_identity.ensure_signed_vid(
        request.cookies.get(pet_identity.COOKIE_NAME)
    )
    if is_new_vid:
        _set_vid_cookie(response, signed_vid)
    await pet_assignment.ensure_catalog(s)
    assigned = pet_assignment.verify_cookie(
        request.cookies.get(pet_assignment.COOKIE_NAME)
    )
    if assigned is None:
        assigned = pet_assignment.assign_species(
            ip=client_ip_from(request),
            user_agent=request.headers.get("user-agent"),
        )
        response.set_cookie(
            key=pet_assignment.COOKIE_NAME,
            value=pet_assignment.sign_cookie(assigned),
            max_age=pet_assignment.COOKIE_MAX_AGE,
            path="/",
            samesite="lax",
            httponly=False,
        )
    profile = await _touch_profile(
        s, visitor_hash=visitor_hash, species=assigned,
        locale=request.headers.get("accept-language", "")[:32] or None,
        log_prefix="pet_config",
    )
    return PublicPetConfig(
        species=cfg.species,
        assigned_species=assigned,
        hat=cfg.hat, tint=cfg.tint,
        enabled=cfg.enabled, visitor_can_change=cfg.visitor_can_change,
        proactive_thresholds=cfg.proactive_thresholds,
        proactive_muted_until=_muted_until_iso(profile),
    )


@router.post("/pet/quiet", response_model=QuietResponse)
async def public_pet_quiet(
    req: QuietRequest,
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> QuietResponse:
    """访客自助静音：minutes=5..1440 设置 proactive 静音，0 解除。

    以 pet_identity 解析访客身份，写 profile.proactive_muted_until；
    服务端持久化让静音跨设备、跨标签页生效（同一 pet_vid）。"""
    cfg = await _load_pet_config(s)
    if await _action_minute_limited(
        redis, ip_key=client_ip_key_part(request), action="quiet", limit=cfg.per_ip_per_min
    ):
        raise HTTPException(status_code=429, detail="太频繁了，稍后再试")
    signed_vid, visitor_hash, is_new_vid = pet_identity.ensure_signed_vid(
        request.cookies.get(pet_identity.COOKIE_NAME)
    )
    if is_new_vid:
        _set_vid_cookie(response, signed_vid)
    assigned = await _resolve_species(s, request)
    profile = await pet_profiles.touch(
        s, visitor_hash=visitor_hash, species=assigned,
        locale=request.headers.get("accept-language", "")[:32] or None,
    )
    profile.proactive_muted_until = (
        None if req.minutes == 0 else datetime.now(UTC) + timedelta(minutes=req.minutes)
    )
    await s.commit()
    return QuietResponse(proactive_muted_until=_muted_until_iso(profile))


@router.post("/pet/species/choose", response_model=PetSpeciesOut)
async def public_pet_species_choose(
    req: SpeciesChooseRequest,
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> PetSpeciesOut:
    """访客主动更换物种（仅当 owner 打开 visitor_can_change）。

    species=null 表示随机重抽：沿用稀有度权重但换真随机种子，
    且保证不会抽回当前同款。指定 species 时必须在可见目录内。
    写 profile.species 并刷新 pet_id cookie，返回新物种完整信息。"""
    cfg = await _load_pet_config(s)
    if not cfg.visitor_can_change:
        raise HTTPException(status_code=403, detail="站长未开放访客更换物种")
    if await _action_minute_limited(
        redis, ip_key=client_ip_key_part(request), action="species", limit=cfg.per_ip_per_min
    ):
        raise HTTPException(status_code=429, detail="太频繁了，稍后再试")
    signed_vid, visitor_hash, is_new_vid = pet_identity.ensure_signed_vid(
        request.cookies.get(pet_identity.COOKIE_NAME)
    )
    current = await _resolve_species(s, request)
    if req.species is None:
        chosen = pet_assignment.reroll_species(exclude=current)
        if chosen is None:
            raise HTTPException(status_code=409, detail="目录里没有可更换的其它物种")
    else:
        chosen = req.species
    row = (
        await s.execute(
            select(PetSpecies).where(PetSpecies.id == chosen, PetSpecies.visible.is_(True))
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=400, detail="species 不在可见目录内")
    profile = await pet_profiles.touch(
        s, visitor_hash=visitor_hash, species=chosen,
        locale=request.headers.get("accept-language", "")[:32] or None,
    )
    profile.species = chosen
    await s.commit()
    if is_new_vid:
        _set_vid_cookie(response, signed_vid)
    # 换宠即换 cookie——后续 summon／config 都以 pet_id cookie 为准。
    response.set_cookie(
        key=pet_assignment.COOKIE_NAME,
        value=pet_assignment.sign_cookie(chosen),
        max_age=pet_assignment.COOKIE_MAX_AGE,
        path="/",
        samesite="lax",
        httponly=False,
    )
    return PetSpeciesOut.model_validate(row)


async def _resolve_secrets(s: AsyncSession, providers: list[str]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for name in providers:
        row = await integrations_svc.get(s, name=name)
        if row is None:
            continue
        out[name] = {
            "key": secret_box.decrypt(row.secret_encrypted),
            # Owner-set model from 集成配置; None falls back to
            # pet_gateway.DEFAULT_MODELS.
            "model": (row.extra_json or {}).get("model"),
        }
    return out


@router.post("/pet/summon")
async def public_pet_summon(
    req: SummonRequest,
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> dict:
    """Non-streaming summon. Same context pipeline as /pet/summon/stream —
    profile memory, prior turns, answer cache — just delivered in one shot.
    The CLI and most tests drive this one."""
    cfg = await _load_pet_config(s)
    ip_key = client_ip_key_part(request)
    signed_vid, visitor_hash, is_new_vid = pet_identity.ensure_signed_vid(
        request.cookies.get(pet_identity.COOKIE_NAME)
    )
    if is_new_vid:
        _set_vid_cookie(response, signed_vid)

    assigned = await _resolve_species(s, request)
    turn = _new_turn(req, request, visitor_hash=visitor_hash, species=assigned)

    breach = await rate_limit.check_pet(
        redis, ip=ip_key,
        per_ip_per_min=cfg.per_ip_per_min,
        per_ip_per_day=cfg.per_ip_per_day,
        global_per_day=cfg.global_per_day,
        unlimited=cfg.unlimited,
        hard_ceiling_per_day=cfg.hard_ceiling_per_day,
    )
    if breach is not None:
        quip = random.choice(cfg.tired_lines)
        await _persist_turn(
            turn, session=s, log_key="pet_summon.archive_failed_rl",
            system="(rate-limited; no LLM call)", reply=quip, source="rate_limited",
            record_profile=False,
            event_meta={"source": "rate_limited", "breach": breach},
        )
        return {"quip": quip, "source": "rate_limited", "mode": "rate_limited"}

    post_id, selection, mode = _resolve_mode(cfg, req)
    title, tag_label, summary = await _load_post_meta(s, post_id)
    turn.bind(
        cfg, mode=mode, post_id=post_id, title=title,
        tag_label=tag_label, summary=summary, selection=selection,
    )

    if _feature_disabled(cfg, mode):
        quip = random.choice(cfg.fallback_lines)
        await _persist_turn(
            turn, session=s, log_key="pet_summon.archive_failed_disabled",
            system="(feature disabled; no LLM call)", reply=quip, source="disabled",
            event_meta={"source": "disabled", "mode": mode},
        )
        return {"quip": quip, "source": "disabled", "mode": mode}

    mode_breach = await pet_usage.check_mode_daily_limit(
        redis, visitor_hash=visitor_hash, mode=mode, limits=cfg.per_mode_daily_limit
    )
    if mode_breach is not None:
        quip = random.choice(cfg.tired_lines)
        await _persist_turn(
            turn, session=s, log_key="pet_summon.archive_failed_mode_rl",
            system="(mode-limited; no LLM call)", reply=quip, source="rate_limited",
            record_profile=False,
            event_meta={"source": "rate_limited", "breach": mode_breach, "mode": mode},
        )
        return {"quip": quip, "source": "rate_limited", "mode": mode}

    profile = await _touch_profile(
        s, visitor_hash=visitor_hash, species=assigned,
        locale=turn.locale, log_prefix="pet_summon",
    )
    system = pet_prompt.build_system(
        cfg, species=assigned, mode=mode,
        title=title, tag=tag_label, summary=summary, selection=selection,
        client_context=req.client_context,
        visitor_background=(
            pet_profiles.background_summary(profile) if cfg.enable_long_term_memory else None
        ),
    )
    prior = await _load_prior(
        redis, cfg, visitor_hash, s=s, profile=profile, log_prefix="pet_summon"
    )
    messages = pet_prompt.build_messages(
        cfg, mode=mode, title=title, tag=tag_label, summary=summary,
        selection=selection, message=req.message, intent=req.intent,
        client_context=req.client_context, prior=prior,
    )
    current_user_turn = messages[-1].copy()
    archive_prior = pet_archive.sanitize_turns(prior, max_chars=cfg.max_context_chars)
    cache_key = pet_cache.cache_key(
        mode=mode, post_id=post_id, selection=selection, message=req.message
    )

    cached = await _cached_reply(redis, mode=mode, key=cache_key, log_prefix="pet_summon")
    if cached:
        await _persist_turn(
            turn, session=s, log_key="pet_summon.archive_failed_cache",
            system=system, prior=archive_prior, messages=messages,
            reply=cached, source="cache", cache_hit=True,
        )
        return {"quip": cached, "source": "cache", "mode": mode}

    if not cfg.enabled or not cfg.providers:
        quip = random.choice(cfg.fallback_lines)
        source = "fallback"
    else:
        secrets = await _resolve_secrets(s, cfg.providers)
        quip, source = await pet_gateway.summon(
            providers=cfg.providers,
            secrets=secrets,
            system=system,
            messages=messages,
            fallback_lines=cfg.fallback_lines,
            max_tokens=pet_usage.output_budget_for(mode, cfg.per_mode_output_budget),
            temperature=pet_usage.temperature_for_mode(mode),
        )

    await _remember_turn(
        redis, cfg, log_prefix="pet_summon",
        visitor_hash=visitor_hash, mode=mode, source=source, reply=quip,
        user_turn=current_user_turn, cache_key=cache_key,
        selection=selection, message=req.message,
    )
    await _persist_turn(
        turn, session=s, log_key="pet_summon.archive_failed",
        system=system, prior=archive_prior, messages=messages,
        reply=quip, source=source,
        event_meta={"source": source, "mode": mode, "species": assigned},
    )
    return {"quip": quip, "source": source, "mode": mode}


def _sse(payload: dict) -> str:
    """Format a dict as a single SSE 'data:' frame."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@router.post("/pet/summon/stream")
async def public_pet_summon_stream(
    req: SummonRequest,
    request: Request,
    s: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> StreamingResponse:
    """Streaming variant of /pet/summon. Emits SSE frames:

      data: {"type":"meta","mode":"...","species":"..."}
      data: {"type":"chunk","text":"..."}        (one or more)
      data: {"type":"done","source":"<provider>"}
      data: {"type":"fallback","text":"...","source":"fallback"}
      data: {"type":"rate_limited","text":"...","breach":"..."}

    Front-end accumulates `chunk.text` and replaces with `fallback.text`
    or `rate_limited.text` when those terminal events arrive.
    """
    # Front-load all DB reads; the streaming body must not depend on `s`
    # because the dependency-managed session may be closed before the
    # generator finishes flushing chunks.
    cfg = await _load_pet_config(s)
    ip_key = client_ip_key_part(request)

    breach = await rate_limit.check_pet(
        redis, ip=ip_key,
        per_ip_per_min=cfg.per_ip_per_min,
        per_ip_per_day=cfg.per_ip_per_day,
        global_per_day=cfg.global_per_day,
        unlimited=cfg.unlimited,
        hard_ceiling_per_day=cfg.hard_ceiling_per_day,
    )
    signed_vid, visitor_hash, is_new_vid = pet_identity.ensure_signed_vid(
        request.cookies.get(pet_identity.COOKIE_NAME)
    )
    # Resolve assigned species early so rate-limited archive carries real species
    # rather than "unknown".
    assigned = await _resolve_species(s, request)
    turn = _new_turn(req, request, visitor_hash=visitor_hash, species=assigned)

    def _respond(gen) -> StreamingResponse:
        resp = StreamingResponse(gen, media_type="text/event-stream")
        if is_new_vid:
            _set_vid_cookie(resp, signed_vid)
        return resp

    if breach is not None:
        quip = random.choice(cfg.tired_lines)
        await _persist_turn(
            turn, log_key="pet_summon_stream.archive_failed_rl",
            system="(rate-limited; no LLM call)", reply=quip, source="rate_limited",
            record_profile=False,
            event_meta={"source": "rate_limited", "breach": breach},
        )

        async def rate_limited_stream():
            yield _sse({"type": "rate_limited", "text": quip, "breach": breach})

        return _respond(rate_limited_stream())

    post_id, selection, mode = _resolve_mode(cfg, req)
    title, tag_label, summary = await _load_post_meta(s, post_id)
    turn.bind(
        cfg, mode=mode, post_id=post_id, title=title,
        tag_label=tag_label, summary=summary, selection=selection,
    )

    if _feature_disabled(cfg, mode):
        quip = random.choice(cfg.fallback_lines)
        await _persist_turn(
            turn, log_key="pet_summon_stream.archive_failed_disabled",
            system="(feature disabled; no LLM call)", reply=quip, source="disabled",
            event_meta={
                "source": "disabled", "mode": mode, "species": assigned, "stream": True,
            },
        )

        async def disabled_mode_stream():
            yield _sse({"type": "meta", "mode": mode, "species": assigned, "fallback_level": "L2"})
            yield _sse({"type": "fallback", "text": quip, "source": "disabled"})

        return _respond(disabled_mode_stream())

    mode_breach = await pet_usage.check_mode_daily_limit(
        redis, visitor_hash=visitor_hash, mode=mode, limits=cfg.per_mode_daily_limit
    )
    if mode_breach is not None:
        quip = random.choice(cfg.tired_lines)
        await _persist_turn(
            turn, log_key="pet_summon_stream.archive_failed_mode_rl",
            system="(mode-limited; no LLM call)", reply=quip, source="rate_limited",
            record_profile=False,
            event_meta={"source": "rate_limited", "breach": mode_breach, "mode": mode},
        )

        async def mode_limited_stream():
            yield _sse({"type": "rate_limited", "text": quip, "breach": mode_breach})

        return _respond(mode_limited_stream())

    profile = await _touch_profile(
        s, visitor_hash=visitor_hash, species=assigned,
        locale=turn.locale, log_prefix="pet_summon_stream",
    )
    system = pet_prompt.build_system(
        cfg, species=assigned, mode=mode,
        title=title, tag=tag_label, summary=summary, selection=selection,
        client_context=req.client_context,
        visitor_background=(
            pet_profiles.background_summary(profile) if cfg.enable_long_term_memory else None
        ),
    )
    prior = await _load_prior(
        redis, cfg, visitor_hash, s=s, profile=profile, log_prefix="pet_summon_stream"
    )
    messages = pet_prompt.build_messages(
        cfg, mode=mode,
        title=title, tag=tag_label, summary=summary, selection=selection,
        message=req.message, intent=req.intent, client_context=req.client_context,
        prior=prior,
    )
    archive_prior = pet_archive.sanitize_turns(prior, max_chars=cfg.max_context_chars)
    # Capture for post-stream Redis append (last item is current user turn).
    current_user_turn = messages[-1].copy()
    cache_key = pet_cache.cache_key(
        mode=mode, post_id=post_id, selection=selection, message=req.message
    )

    cached_reply = await _cached_reply(
        redis, mode=mode, key=cache_key, log_prefix="pet_summon_stream"
    )
    if cached_reply:
        await _persist_turn(
            turn, log_key="pet_summon_stream.archive_failed_cache",
            system=system, prior=archive_prior, messages=messages,
            reply=cached_reply, source="cache", cache_hit=True,
        )

        async def cache_stream():
            yield _sse({"type": "meta", "mode": mode, "species": assigned, "fallback_level": "L1"})
            yield _sse({"type": "cache_hit"})
            yield _sse({"type": "chunk", "text": cached_reply})
            yield _sse({"type": "done", "source": "cache"})

        return _respond(cache_stream())

    if not cfg.enabled or not cfg.providers:
        quip = random.choice(cfg.fallback_lines)
        await _persist_turn(
            turn, log_key="pet_summon_stream.archive_failed_fallback",
            system=system, prior=archive_prior, messages=messages,
            reply=quip, source="fallback",
            event_meta={
                "source": "fallback", "mode": mode, "species": assigned, "stream": True,
            },
        )

        async def disabled_stream():
            yield _sse({"type": "meta", "mode": mode, "species": assigned})
            yield _sse({"type": "fallback", "text": quip, "source": "fallback"})

        return _respond(disabled_stream())

    secrets = await _resolve_secrets(s, cfg.providers)
    # Capture immutables for the generator; dropping `s` so we don't depend
    # on session lifetime during chunked send.
    providers = list(cfg.providers)
    fallback_lines = list(cfg.fallback_lines)

    async def event_stream():
        terminal_source = "fallback"
        accumulated_chunks: list[str] = []
        fallback_text: str | None = None
        try:
            yield _sse({"type": "meta", "mode": mode, "species": assigned})
            async for evt in pet_gateway.summon_stream(
                providers=providers,
                secrets=secrets,
                system=system,
                messages=messages,
                fallback_lines=fallback_lines,
                max_tokens=pet_usage.output_budget_for(mode, cfg.per_mode_output_budget),
                temperature=pet_usage.temperature_for_mode(mode),
            ):
                if evt.get("type") == "chunk":
                    accumulated_chunks.append(evt.get("text", ""))
                elif evt.get("type") == "fallback":
                    fallback_text = (evt.get("text") or "").strip()
                yield _sse(evt)
                if evt.get("type") in ("done", "fallback"):
                    terminal_source = evt.get("source", "fallback")
                    break
        except Exception as e:  # noqa: BLE001
            log.warning("pet_summon_stream.error", error=repr(e))
            yield _sse({"type": "error", "message": "stream failed"})

        full_reply = "".join(accumulated_chunks).strip()

        async def _flush():
            await _remember_turn(
                redis, cfg, log_prefix="pet_summon_stream",
                visitor_hash=visitor_hash, mode=mode, source=terminal_source,
                reply=full_reply, user_turn=current_user_turn, cache_key=cache_key,
                selection=selection, message=req.message,
            )
            # Archive every turn (including fallback) to pet_message.
            if full_reply or terminal_source == "fallback":
                await _persist_turn(
                    turn, log_key="pet_summon_stream.archive_failed",
                    system=system, prior=archive_prior, messages=messages,
                    reply=full_reply or fallback_text or random.choice(fallback_lines),
                    source=terminal_source,
                    event_meta={
                        "source": terminal_source, "mode": mode,
                        "species": assigned, "stream": True,
                    },
                )

        try:
            await asyncio.shield(_flush())
        except asyncio.CancelledError:
            # Already shielded — only propagates if shield itself cancelled twice.
            pass

    return _respond(event_stream())


@router.post("/pet/forget")
async def public_pet_forget(
    request: Request,
    response: Response,
    s: AsyncSession = Depends(get_session),
    redis: Redis = Depends(get_redis),
) -> dict:
    signed = request.cookies.get(pet_identity.COOKIE_NAME)
    visitor_hash = pet_identity.visitor_hash_from_parts(
        signed_vid=signed,
        ip=client_ip_from(request),
    )
    await s.execute(delete(PetVisitorProfile).where(PetVisitorProfile.visitor_hash == visitor_hash))
    await s.commit()
    try:
        await pet_context.clear(redis, visitor_hash)
    except Exception as e:  # noqa: BLE001
        log.warning("pet_forget.ctx_clear_failed", error=repr(e))
    response.delete_cookie(pet_identity.COOKIE_NAME, path="/")
    return {"forgotten": True}
