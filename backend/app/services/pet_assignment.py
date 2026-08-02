"""Deterministic per-visitor pet species assignment.

Each visitor is tied to one species via HMAC-SHA256 over (ip, user_agent)
keyed by the server-side `like_salt`. Same fingerprint always produces
the same species, so clearing localStorage / cookies / private mode does
NOT re-roll. Different browsers or networks DO re-roll, by design.

Tier weights mirror the previous client-side roll (common 50, uncommon 25,
rare 15, epic 7, legendary 3) so spotting a legendary still feels rare.

The catalogue itself lives in the `pet_species` table (owner-editable via
the admin CRUD). This module keeps a process-local snapshot of it — see
`ensure_catalog` / `invalidate_catalog` below — because assignment runs on
every pet request and must not pay a query each time. `SPECIES_BY_RARITY`
is only the bootstrap fallback used before the first DB read succeeds.
"""
from __future__ import annotations

import hashlib
import hmac
import random
import time
from dataclasses import dataclass

import structlog
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import PetSpecies

log = structlog.get_logger(__name__)

RARITY_WEIGHT: dict[str, int] = {
    "common":    50,
    "uncommon":  25,
    "rare":      15,
    "epic":      7,
    "legendary": 3,
}

# Bootstrap fallback only — the live catalogue comes from `pet_species`
# (see ensure_catalog). Used when the DB hasn't been read yet, when the
# read fails, and by unit tests that call assign_species() without a
# session. Mirrors the seed migration.
SPECIES_BY_RARITY: dict[str, list[str]] = {
    "common":    ["duck", "goose", "blob", "cat", "rabbit"],
    "uncommon":  ["penguin", "owl", "turtle", "capybara"],
    "rare":      ["mushroom", "ghost", "snail", "cactus", "chonk"],
    "epic":      ["octopus", "jellyfish", "axolotl", "robot"],
    "legendary": ["dragon", "phoenix", "fox", "shiba", "mochi",
                  "panda", "hamster", "bee", "otter"],
}

DEFAULT_SPECIES = "cat"

# Catalogue cache TTL. Explicit invalidation (invalidate_catalog) covers the
# worker that served the admin write; the TTL is what makes *other* workers
# converge, so it doubles as the upper bound on staleness after a CRUD edit.
CATALOG_TTL_SECONDS = 300.0


@dataclass(frozen=True, slots=True)
class _Catalog:
    """A snapshot of pet_species.

    `by_rarity` holds only visible rows — hidden species must not be handed
    out to new visitors. `known` holds every row including hidden ones, so a
    visitor whose cookie carries a species the owner has since hidden keeps
    their buddy instead of being re-rolled.
    """
    by_rarity: dict[str, list[str]]
    known: frozenset[str]


_FALLBACK_CATALOG = _Catalog(
    by_rarity=SPECIES_BY_RARITY,
    known=frozenset(s for pool in SPECIES_BY_RARITY.values() for s in pool),
)

_catalog: _Catalog | None = None
_catalog_at: float = 0.0


def _fresh_catalog() -> _Catalog | None:
    if _catalog is None:
        return None
    if time.monotonic() - _catalog_at >= CATALOG_TTL_SECONDS:
        return None
    return _catalog


def current_catalog() -> _Catalog:
    """The catalogue the sync helpers below read. Falls back to the built-in
    table whenever the cache is cold or stale."""
    return _fresh_catalog() or _FALLBACK_CATALOG


def invalidate_catalog() -> None:
    """Drop the cached snapshot. Call after any pet_species write."""
    global _catalog, _catalog_at
    _catalog = None
    _catalog_at = 0.0


async def load_catalog(s: AsyncSession) -> _Catalog:
    """Read pet_species and replace the cached snapshot."""
    global _catalog, _catalog_at
    rows = (
        await s.execute(
            select(PetSpecies.id, PetSpecies.rarity, PetSpecies.visible)
            .order_by(asc(PetSpecies.sort_order), asc(PetSpecies.id))
        )
    ).all()
    by_rarity: dict[str, list[str]] = {}
    known: set[str] = set()
    for species_id, rarity, visible in rows:
        known.add(species_id)
        if visible and rarity in RARITY_WEIGHT:
            by_rarity.setdefault(rarity, []).append(species_id)
    if not by_rarity:
        # Empty or all-hidden table — keep the fallback rather than assign
        # everyone DEFAULT_SPECIES.
        return _FALLBACK_CATALOG
    _catalog = _Catalog(by_rarity=by_rarity, known=frozenset(known))
    _catalog_at = time.monotonic()
    return _catalog


async def ensure_catalog(s: AsyncSession) -> _Catalog:
    """Return the catalogue, reading the DB only when the cache is cold.

    Never raises: a DB hiccup degrades to the built-in table rather than
    failing the visitor's request.
    """
    cached = _fresh_catalog()
    if cached is not None:
        return cached
    try:
        return await load_catalog(s)
    except Exception as e:  # noqa: BLE001
        log.warning("pet_assignment.catalog_load_failed", error=repr(e))
        return _FALLBACK_CATALOG

# Cookie-persisted assignment so a buddy survives IP drift (mobile data ↔
# wifi, VPN toggles). Cookie value is `<species>|<hmac8>` where hmac8 is
# the first 16 hex chars of HMAC-SHA256(salt, species). Tampered values
# fail verification → fall back to (ip, ua) reroll.
COOKIE_NAME = "pet_id"
COOKIE_MAX_AGE = 60 * 60 * 24 * 365  # 1 year


def _all_species() -> frozenset[str]:
    return current_catalog().known


def sign_cookie(species: str) -> str:
    """Return `<species>|<hmac>` ready to be set as the pet_id cookie value."""
    salt = get_settings().like_salt.encode()
    tag = hmac.new(salt, species.encode(), hashlib.sha256).hexdigest()[:16]
    return f"{species}|{tag}"


def verify_cookie(value: str | None) -> str | None:
    """Return the species name iff the cookie value is well-formed,
    HMAC-valid, and points to a species in the catalog. Else None."""
    if not value or "|" not in value:
        return None
    species, _, tag = value.partition("|")
    if species not in _all_species():
        return None
    expected = sign_cookie(species).split("|", 1)[1]
    if not hmac.compare_digest(tag, expected):
        return None
    return species


def _stable_hash(ip: str, user_agent: str) -> int:
    """64-bit unsigned int derived from (ip, user_agent) via HMAC-SHA256."""
    salt = get_settings().like_salt.encode()
    msg = f"{ip}|{user_agent}".encode()
    digest = hmac.new(salt, msg, hashlib.sha256).digest()
    return int.from_bytes(digest[:8], "big")


def assign_species(ip: str, user_agent: str | None) -> str:
    """Return the species key this fingerprint should always get.

    Deterministic: same (ip, ua) → same species. Different inputs roll
    independently (so changing browser or IP changes the result).
    """
    ua = user_agent or ""
    h = _stable_hash(ip, ua)
    by_rarity = current_catalog().by_rarity

    total_weight = sum(RARITY_WEIGHT.values())
    tier_roll = h % total_weight  # 0 .. total_weight-1
    acc = 0
    chosen_tier = "common"
    for tier, weight in RARITY_WEIGHT.items():
        acc += weight
        if tier_roll < acc:
            chosen_tier = tier
            break

    pool = by_rarity.get(chosen_tier) or []
    if not pool:
        # The owner may have emptied a whole tier. Slide to the next tier
        # that still has members (deterministically) instead of dumping
        # everyone on DEFAULT_SPECIES.
        for tier in RARITY_WEIGHT:
            if by_rarity.get(tier):
                pool = by_rarity[tier]
                break
    if not pool:
        return DEFAULT_SPECIES
    # Use a different slice of the same hash for within-tier selection so
    # the tier roll and the within-tier roll aren't perfectly correlated.
    inner_roll = (h >> 32) % len(pool)
    return pool[inner_roll]


def reroll_species(*, exclude: str | None = None, rng: random.Random | None = None) -> str | None:
    """访客主动重抽：沿用稀有度权重，但用真随机种子（非指纹哈希）。

    与 assign_species 的确定性抽取不同——这里每次调用结果都可能不同，
    且保证不会抽回 `exclude`（当前同款）。可见目录里只剩 exclude 一个
    物种时无法重抽，返回 None。
    """
    rng = rng or random.SystemRandom()
    by_rarity = current_catalog().by_rarity
    tiers: list[str] = []
    weights: list[int] = []
    for tier, weight in RARITY_WEIGHT.items():
        pool = [sp for sp in by_rarity.get(tier, []) if sp != exclude]
        if pool:
            tiers.append(tier)
            weights.append(weight)
    if not tiers:
        return None
    chosen_tier = rng.choices(tiers, weights=weights, k=1)[0]
    pool = [sp for sp in by_rarity[chosen_tier] if sp != exclude]
    return rng.choice(pool)
