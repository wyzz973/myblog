"""Pet species assignment is deterministic and tier-weighted."""
from __future__ import annotations

from collections import Counter

import pytest

from app.services import pet_assignment


def test_same_fingerprint_yields_same_species():
    a = pet_assignment.assign_species("1.2.3.4", "Mozilla/5.0 Chrome/120")
    b = pet_assignment.assign_species("1.2.3.4", "Mozilla/5.0 Chrome/120")
    assert a == b


def test_different_ip_changes_species_distribution():
    """Smoke check: spread across 200 IPs hits more than one species."""
    seen = {pet_assignment.assign_species(f"10.0.0.{i}", "ua") for i in range(200)}
    assert len(seen) >= 5  # we have 27 species; should cover several


def test_different_user_agent_changes_species_distribution():
    seen = {pet_assignment.assign_species("1.2.3.4", f"ua-{i}") for i in range(200)}
    assert len(seen) >= 5


def test_assigned_species_is_always_in_catalog():
    catalog = {s for pool in pet_assignment.SPECIES_BY_RARITY.values() for s in pool}
    for i in range(500):
        s = pet_assignment.assign_species(f"10.0.{i // 256}.{i % 256}", "ua")
        assert s in catalog


def test_empty_user_agent_is_fine():
    s1 = pet_assignment.assign_species("1.2.3.4", None)
    s2 = pet_assignment.assign_species("1.2.3.4", "")
    catalog = {s for pool in pet_assignment.SPECIES_BY_RARITY.values() for s in pool}
    assert s1 in catalog
    assert s2 in catalog
    assert s1 == s2  # both normalize to ""


def test_cookie_round_trip():
    signed = pet_assignment.sign_cookie("panda")
    assert pet_assignment.verify_cookie(signed) == "panda"


def test_cookie_rejects_tampered_hmac():
    signed = pet_assignment.sign_cookie("panda")
    # flip a char in the hmac portion
    bad = signed[:-1] + ("0" if signed[-1] != "0" else "1")
    assert pet_assignment.verify_cookie(bad) is None


def test_cookie_rejects_unknown_species():
    # An attacker who knows the salt could in theory sign their own value,
    # but verify_cookie still rejects species not in the catalog.
    assert pet_assignment.verify_cookie("godzilla|deadbeefdeadbeef") is None


def test_cookie_rejects_malformed():
    assert pet_assignment.verify_cookie(None) is None
    assert pet_assignment.verify_cookie("") is None
    assert pet_assignment.verify_cookie("panda") is None  # no |
    assert pet_assignment.verify_cookie("|abc") is None
    assert pet_assignment.verify_cookie("panda|") is None


def test_cookie_substitution_attack_fails():
    """Attacker takes a legitimate panda cookie and swaps panda → dragon —
    the HMAC was over 'panda', so the value no longer verifies."""
    signed_panda = pet_assignment.sign_cookie("panda")
    _, _, panda_tag = signed_panda.partition("|")
    forged = f"dragon|{panda_tag}"
    assert pet_assignment.verify_cookie(forged) is None


@pytest.mark.parametrize("trials", [5000])
def test_tier_distribution_roughly_matches_weights(trials):
    """Over many random fingerprints, tier frequency tracks RARITY_WEIGHT."""
    counts: Counter[str] = Counter()
    species_to_tier = {
        s: tier for tier, pool in pet_assignment.SPECIES_BY_RARITY.items() for s in pool
    }
    for i in range(trials):
        s = pet_assignment.assign_species(f"10.{i // 65536}.{(i // 256) % 256}.{i % 256}", "ua")
        counts[species_to_tier[s]] += 1

    total_weight = sum(pet_assignment.RARITY_WEIGHT.values())
    for tier, weight in pet_assignment.RARITY_WEIGHT.items():
        expected_frac = weight / total_weight
        observed_frac = counts[tier] / trials
        # Generous bound — we just want to catch obvious skew, not assert
        # exact percentages on a 5000-sample run.
        assert abs(observed_frac - expected_frac) < 0.05, (
            f"{tier}: expected ~{expected_frac:.2%}, got {observed_frac:.2%}"
        )


# --- catalogue from the DB (Task: kill the hand-maintained species table) ---
# assign_species used to read a dict that had to be edited in lockstep with
# the pet_species table. It now reads a cached snapshot of that table; these
# tests cover the snapshot's lifecycle, including the failure modes that
# would otherwise strand every visitor on DEFAULT_SPECIES.

@pytest.fixture(autouse=True)
async def _drop_catalog_snapshot():
    """Assignment is process-global state — never leak a snapshot between
    tests (or into the endpoint tests that run after this module). The pool
    dispose is the usual per-loop cleanup other DB modules do."""
    from app import db as _db

    pet_assignment.invalidate_catalog()
    await _db.engine.dispose()
    yield
    pet_assignment.invalidate_catalog()
    await _db.engine.dispose()


@pytest.fixture
async def temp_species():
    """Insert rows into pet_species and take them out again afterwards."""
    from datetime import UTC, datetime

    from sqlalchemy import delete

    from app.db import AsyncSessionLocal
    from app.models import PetSpecies

    created: list[str] = []

    async def _add(species_id: str, *, rarity: str = "legendary", visible: bool = True) -> str:
        now = datetime.now(UTC)
        async with AsyncSessionLocal() as s:
            s.add(PetSpecies(
                id=species_id, name=species_id, rarity=rarity, color="#fff",
                frames=[], behavior={}, stats={}, visible=visible,
                sort_order=990, created_at=now, updated_at=now,
            ))
            await s.commit()
        created.append(species_id)
        pet_assignment.invalidate_catalog()
        return species_id

    yield _add

    async with AsyncSessionLocal() as s:
        await s.execute(delete(PetSpecies).where(PetSpecies.id.in_(created)))
        await s.commit()
    pet_assignment.invalidate_catalog()


def test_cold_cache_falls_back_to_the_builtin_table():
    """No DB read yet — assignment still works, using the shipped table."""
    assert pet_assignment.current_catalog().by_rarity is pet_assignment.SPECIES_BY_RARITY
    assert pet_assignment.assign_species("1.2.3.4", "ua")


async def test_ensure_catalog_reads_the_species_table():
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        catalog = await pet_assignment.ensure_catalog(s)
    # The seed migration ships the same roster the fallback hardcodes.
    seeded = {s for pool in pet_assignment.SPECIES_BY_RARITY.values() for s in pool}
    assert seeded.issubset(catalog.known)


async def test_owner_added_species_becomes_assignable(temp_species):
    """The whole point of the change: adding a row in the admin UI is enough,
    no redeploy of a Python dict."""
    from app.db import AsyncSessionLocal

    new_id = await temp_species("t-catalog-new", rarity="legendary")
    async with AsyncSessionLocal() as s:
        catalog = await pet_assignment.ensure_catalog(s)
    assert new_id in catalog.known
    assert new_id in catalog.by_rarity["legendary"]


async def test_hidden_species_is_not_handed_to_new_visitors(temp_species):
    from app.db import AsyncSessionLocal

    hidden = await temp_species("t-catalog-hidden", visible=False)
    async with AsyncSessionLocal() as s:
        catalog = await pet_assignment.ensure_catalog(s)
    assert all(hidden not in pool for pool in catalog.by_rarity.values())


async def test_hidden_species_keeps_its_existing_cookie_valid(temp_species):
    """visible=false parks a species without re-rolling the visitors who
    already have it — that's the documented admin contract."""
    from app.db import AsyncSessionLocal

    hidden = await temp_species("t-catalog-parked", visible=False)
    async with AsyncSessionLocal() as s:
        await pet_assignment.ensure_catalog(s)
    assert pet_assignment.verify_cookie(pet_assignment.sign_cookie(hidden)) == hidden


async def test_unknown_species_cookie_still_rejected_against_db_catalog():
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        await pet_assignment.ensure_catalog(s)
    assert pet_assignment.verify_cookie(pet_assignment.sign_cookie("godzilla")) is None


async def test_second_call_is_served_from_cache_without_touching_the_db():
    """One query per TTL window, not one per pet request."""
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        first = await pet_assignment.ensure_catalog(s)

    class _ExplodingSession:
        async def execute(self, *a, **kw):
            raise AssertionError("cache miss: hit the DB when a snapshot was warm")

    second = await pet_assignment.ensure_catalog(_ExplodingSession())
    assert second is first


async def test_invalidate_forces_the_next_call_to_reread():
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        await pet_assignment.ensure_catalog(s)
        pet_assignment.invalidate_catalog()
        assert pet_assignment.current_catalog().by_rarity is pet_assignment.SPECIES_BY_RARITY
        again = await pet_assignment.ensure_catalog(s)
    assert again.known


async def test_stale_snapshot_expires_after_the_ttl(monkeypatch):
    from app.db import AsyncSessionLocal

    async with AsyncSessionLocal() as s:
        await pet_assignment.ensure_catalog(s)
    assert pet_assignment.current_catalog().by_rarity is not pet_assignment.SPECIES_BY_RARITY

    # Age the snapshot past its TTL. The TTL is what makes workers that
    # didn't serve the admin write converge on the owner's edit.
    aged = pet_assignment._catalog_at - pet_assignment.CATALOG_TTL_SECONDS - 1
    monkeypatch.setattr(pet_assignment, "_catalog_at", aged)
    assert pet_assignment.current_catalog().by_rarity is pet_assignment.SPECIES_BY_RARITY


async def test_db_failure_degrades_to_the_builtin_table():
    """A visitor must still get a pet when Postgres hiccups."""
    class _BrokenSession:
        async def execute(self, *a, **kw):
            raise RuntimeError("db down")

    catalog = await pet_assignment.ensure_catalog(_BrokenSession())
    assert catalog.by_rarity is pet_assignment.SPECIES_BY_RARITY
    assert pet_assignment.assign_species("1.2.3.4", "ua")


def test_empty_tier_slides_to_a_populated_one(monkeypatch):
    """An owner who hides an entire tier shouldn't dump everyone who rolls
    into it on DEFAULT_SPECIES."""
    only_common = pet_assignment._Catalog(
        by_rarity={"common": ["duck"]}, known=frozenset({"duck"}),
    )
    monkeypatch.setattr(pet_assignment, "current_catalog", lambda: only_common)
    assert {pet_assignment.assign_species(f"10.0.0.{i}", "ua") for i in range(50)} == {"duck"}
