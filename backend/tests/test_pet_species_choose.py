"""Task W2-4: POST /pet/species/choose——访客自助换宠。

仅当 visitor_can_change 打开才允许；species=null 走加权随机重抽
（不能抽回当前同款）；指定 species 必须在可见目录内；写 profile.species
并刷新 pet_id cookie；返回新物种完整信息。
"""
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, update

from app.db import AsyncSessionLocal
from app.models import PetSpecies, SiteMeta
from app.schemas.pet import PetConfig
from app.services import pet_assignment
from app.services.pet_assignment import _Catalog


@pytest.fixture(autouse=True)
async def reset_pet_config(request):
    if "client" not in request.fixturenames:
        yield
        return
    async with AsyncSessionLocal() as s:
        await s.execute(
            update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=PetConfig().model_dump())
        )
        await s.commit()
    yield


async def _allow_visitor_change():
    cfg = PetConfig().model_dump()
    cfg["visitor_can_change"] = True
    async with AsyncSessionLocal() as s:
        await s.execute(update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=cfg))
        await s.commit()


# --- unit: reroll_species ----------------------------------------------------

def test_reroll_never_returns_the_excluded_species(monkeypatch):
    monkeypatch.setattr(pet_assignment, "_catalog", None)
    monkeypatch.setattr(pet_assignment, "_catalog_at", 0.0)
    known = pet_assignment.current_catalog().known
    for _ in range(200):
        got = pet_assignment.reroll_species(exclude="cat")
        assert got != "cat"
        assert got in known


def test_reroll_is_random_not_deterministic():
    seen = {pet_assignment.reroll_species(exclude=None) for _ in range(120)}
    assert len(seen) > 1


def test_reroll_returns_none_when_only_the_current_species_exists(monkeypatch):
    only_cat = _Catalog(by_rarity={"common": ["cat"]}, known=frozenset({"cat"}))
    monkeypatch.setattr(pet_assignment, "current_catalog", lambda: only_cat)
    assert pet_assignment.reroll_species(exclude="cat") is None
    assert pet_assignment.reroll_species(exclude=None) == "cat"


# --- endpoint ----------------------------------------------------------------

async def test_choose_forbidden_when_owner_keeps_it_off(client):
    r = await client.post("/api/pet/species/choose", json={"species": "duck"})
    assert r.status_code == 403


async def test_choose_explicit_species_updates_cookie_and_profile(client):
    await _allow_visitor_change()
    r = await client.post("/api/pet/species/choose", json={"species": "duck"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["id"] == "duck"
    # 返回的是目录里的完整信息。
    assert body["name"]
    assert "rarity" in body and "frames" in body
    # pet_id cookie 已刷新——后续 config 以它为准。
    assert client.cookies.get("pet_id", "").startswith("duck|")
    r2 = await client.get("/api/pet/config")
    assert r2.json()["assigned_species"] == "duck"


async def test_choose_unknown_species_rejected(client):
    await _allow_visitor_change()
    r = await client.post("/api/pet/species/choose", json={"species": "not-a-real-pet"})
    assert r.status_code == 400


async def test_choose_hidden_species_rejected(client):
    await _allow_visitor_change()
    now = datetime.now(UTC)
    async with AsyncSessionLocal() as s:
        s.add(PetSpecies(
            id="t-w2-hidden", name="隐藏款", rarity="common", visible=False,
            frames=[], behavior={}, stats={}, created_at=now, updated_at=now,
        ))
        await s.commit()
    pet_assignment.invalidate_catalog()
    try:
        r = await client.post("/api/pet/species/choose", json={"species": "t-w2-hidden"})
        assert r.status_code == 400
    finally:
        async with AsyncSessionLocal() as s:
            await s.execute(delete(PetSpecies).where(PetSpecies.id == "t-w2-hidden"))
            await s.commit()
        pet_assignment.invalidate_catalog()


async def test_reroll_returns_a_different_species_each_time(client):
    await _allow_visitor_change()
    current = (await client.get("/api/pet/config")).json()["assigned_species"]
    for _ in range(4):
        r = await client.post("/api/pet/species/choose", json={"species": None})
        assert r.status_code == 200, r.text
        got = r.json()["id"]
        assert got != current  # 不能抽回当前同款
        current = got


async def test_choose_reuses_per_ip_per_min_limit(client):
    await _allow_visitor_change()
    for _ in range(6):
        r = await client.post("/api/pet/species/choose", json={"species": "duck"})
        assert r.status_code == 200
    r = await client.post("/api/pet/species/choose", json={"species": "duck"})
    assert r.status_code == 429
