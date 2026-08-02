"""Task W2-5: proactive 阈值配置化 + code 双模式放开 markdown。

proactive_thresholds 带默认值向后兼容旧配置，随 GET /pet/config 公开
下发；code_assist / selection_explain 模板允许行内码与短代码块，
输出预算 100→280。
"""
import pytest
from pydantic import ValidationError
from sqlalchemy import update

from app.db import AsyncSessionLocal
from app.models import SiteMeta
from app.schemas.pet import PetConfig, ProactiveThresholds
from app.services.pet_defaults import BASE_INSTRUCTION, DEFAULT_TEMPLATES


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


# --- schema ------------------------------------------------------------------

def test_thresholds_defaults():
    t = PetConfig().proactive_thresholds
    assert t.max_per_visit == 4
    assert t.code_dwell_s == 20
    assert t.end_progress == 98
    assert t.home_dwell_s == 20


def test_thresholds_backwards_compatible_with_old_jsonb():
    """旧持久化配置里没有 proactive_thresholds——加载时自动补默认值。"""
    old = {"providers": ["zhipu"], "per_ip_per_min": 6}
    merged = PetConfig(**{**PetConfig().model_dump(exclude={"proactive_thresholds"}), **old})
    assert merged.proactive_thresholds == ProactiveThresholds()


def test_thresholds_bounds_enforced():
    with pytest.raises(ValidationError):
        ProactiveThresholds(end_progress=101)
    with pytest.raises(ValidationError):
        ProactiveThresholds(code_dwell_s=0)
    with pytest.raises(ValidationError):
        ProactiveThresholds(max_per_visit=-1)


def test_markdown_modes_get_bigger_output_budget():
    budgets = PetConfig().per_mode_output_budget
    assert budgets["code_assist"] == 280
    assert budgets["selection_explain"] == 280
    # 其他模式不受影响。
    assert budgets["free_chat"] == 100
    assert budgets["greet"] == 40


def test_markdown_allowed_only_in_the_two_code_modes():
    for mode in ("code_assist", "selection_explain"):
        assert "Markdown IS allowed" in DEFAULT_TEMPLATES[mode]
        assert "fenced code block" in DEFAULT_TEMPLATES[mode]
    for mode in ("greet", "summary_react", "free_chat", "selection_qa"):
        assert "Markdown IS allowed" not in DEFAULT_TEMPLATES[mode]
    # 全局规则保留禁 markdown 基调，但给 task 段留了豁免口子。
    assert "unless the task section" in BASE_INSTRUCTION


# --- public config -----------------------------------------------------------

async def test_public_config_exposes_thresholds(client):
    r = await client.get("/api/pet/config")
    assert r.status_code == 200
    body = r.json()
    assert body["proactive_thresholds"] == {
        "max_per_visit": 4,
        "code_dwell_s": 20,
        "end_progress": 98,
        "home_dwell_s": 20,
    }
    assert "proactive_muted_until" in body


async def test_public_config_reflects_owner_tuned_thresholds(client):
    cfg = PetConfig().model_dump()
    cfg["proactive_thresholds"] = {
        "max_per_visit": 2, "code_dwell_s": 45, "end_progress": 90, "home_dwell_s": 60,
    }
    async with AsyncSessionLocal() as s:
        await s.execute(update(SiteMeta).where(SiteMeta.id == 1).values(pet_config=cfg))
        await s.commit()
    r = await client.get("/api/pet/config")
    assert r.json()["proactive_thresholds"]["code_dwell_s"] == 45
    assert r.json()["proactive_thresholds"]["max_per_visit"] == 2


async def test_admin_config_roundtrips_thresholds(client):
    """admin schema 透传：GET 返回默认，PUT 自定义后原样读回。"""
    r = await client.post(
        "/api/admin/auth/login", json={"email": "hi@wangyang.dev", "password": "changeme"}
    )
    assert r.status_code == 200, r.text
    headers = {"Authorization": f"Bearer {r.json()['access']}"}

    got = await client.get("/api/admin/pet", headers=headers)
    assert got.json()["proactive_thresholds"]["end_progress"] == 98

    cfg = got.json()
    cfg["proactive_thresholds"]["end_progress"] = 92
    put = await client.put("/api/admin/pet", json=cfg, headers=headers)
    assert put.status_code == 200, put.text
    again = await client.get("/api/admin/pet", headers=headers)
    assert again.json()["proactive_thresholds"]["end_progress"] == 92
