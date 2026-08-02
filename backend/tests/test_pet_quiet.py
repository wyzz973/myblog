"""Task W2-3: POST /pet/quiet——服务端持久化的 proactive 静音。

minutes=5..1440 设静音，0 解除；以 pet_identity 解析访客写
profile.proactive_muted_until；GET /pet/config 下发 ISO 或 null。
"""
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from app.db import AsyncSessionLocal
from app.models import SiteMeta
from app.schemas.pet import PetConfig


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


async def test_quiet_sets_muted_until_about_n_minutes_ahead(client):
    r = await client.post("/api/pet/quiet", json={"minutes": 60})
    assert r.status_code == 200
    until = datetime.fromisoformat(r.json()["proactive_muted_until"])
    delta = until - datetime.now(UTC)
    assert timedelta(minutes=58) < delta < timedelta(minutes=61)


async def test_config_exposes_muted_until_for_the_same_visitor(client):
    r0 = await client.get("/api/pet/config")
    assert r0.json()["proactive_muted_until"] is None

    r1 = await client.post("/api/pet/quiet", json={"minutes": 30})
    assert r1.status_code == 200
    r2 = await client.get("/api/pet/config")
    got = r2.json()["proactive_muted_until"]
    assert got is not None
    assert datetime.fromisoformat(got) == datetime.fromisoformat(
        r1.json()["proactive_muted_until"]
    )


async def test_minutes_zero_unmutes(client):
    await client.post("/api/pet/quiet", json={"minutes": 30})
    r = await client.post("/api/pet/quiet", json={"minutes": 0})
    assert r.status_code == 200
    assert r.json()["proactive_muted_until"] is None
    r2 = await client.get("/api/pet/config")
    assert r2.json()["proactive_muted_until"] is None


@pytest.mark.parametrize("minutes", [1, 3, 4, 1441, -1])
async def test_out_of_range_minutes_rejected(client, minutes):
    r = await client.post("/api/pet/quiet", json={"minutes": minutes})
    assert r.status_code == 422


async def test_quiet_reuses_per_ip_per_min_limit(client):
    """默认 per_ip_per_min=6：第 7 次 quiet 429，但不烧召唤的分钟配额。"""
    for _ in range(6):
        r = await client.post("/api/pet/quiet", json={"minutes": 10})
        assert r.status_code == 200
    r = await client.post("/api/pet/quiet", json={"minutes": 10})
    assert r.status_code == 429
    # 召唤配额独立——quiet 刷满后 summon 依然可用。
    r2 = await client.post("/api/pet/summon", json={})
    assert r2.status_code == 200
    assert r2.json()["source"] != "rate_limited"
