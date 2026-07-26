"""往本地开发库灌一批仿真数据,让后台每个页面都有内容可评审。
只面向 dev 库(localhost:51832/myblog),可重复运行(id 冲突时覆盖/跳过)。
"""
import asyncio
import random
from datetime import UTC, date, datetime, timedelta
from io import BytesIO

from PIL import Image
from sqlalchemy import delete, select

from app.db import AsyncSessionLocal
from app.models import (
    Comment, Contact, EventLog, HitDaily, HitEvent, LikeEvent,
    Media, NowEntry, PetMessage, PetUsageEvent, PetVisitorProfile,
    Post, Tag,
)
from app.services import media as media_svc
from app.services import media_storage
from app.services.post_ingest import parse_or_infer_frontmatter, upsert_post

random.seed(42)
NOW = datetime.now(UTC)
TODAY = NOW.date()


# ── 文章 ────────────────────────────────────────────────────────────
def post_md(pid, n, title, subtitle, tag, d, lang, status, summary, tldr,
            body, extra=""):
    fm = [
        "---", f"id: {pid}", f'n: "{n}"', f'title: "{title}"',
        f'subtitle: "{subtitle}"', f"tag: {tag}", f"date: {d}",
        f"lang: {lang}", f"status: {status}", f'summary: "{summary}"',
        f'tldr: "{tldr}"',
    ]
    if extra:
        fm.append(extra)
    fm.append("---")
    return "\n".join(fm) + "\n\n" + body


BODY_ZH = """## 背景

在把 SSE 塞进生产环境之前,我以为这只是「换个 Response 类型」的事。真实情况是:**每一层缓冲都想咬你一口**。

## 三个必须关掉的缓冲

1. nginx 的 `proxy_buffering`
2. uvicorn 的响应压缩
3. CDN 的 edge cache

```python
async def stream():
    async for chunk in brain.tokens():
        yield f"data: {chunk}\\n\\n"
```

> 教训:先在 curl 里验证逐字节到达,再打开浏览器。

## 参数对照

| 层 | 参数 | 值 |
| --- | --- | --- |
| nginx | proxy_buffering | off |
| uvicorn | timeout_keep_alive | 65 |

收工。下一篇讲重连与 Last-Event-ID。
"""

BODY_SHORT = """## 要点

- 先复现,再修复
- 每个修复配一个回归测试
- 写下来,三个月后的你会感谢现在的你

```sh
git bisect start && git bisect bad HEAD
```
"""

POSTS = [
    ("sse-fastapi", "013", "把 SSE 流式响应塞进 FastAPI 的正确姿势", "踩坑 chunked framing 之后的完整方案",
     "backend", TODAY - timedelta(days=2), "zh", "draft",
     "反向代理与缓冲的斗争实录", "关掉三层缓冲,SSE 才能逐字到达。", BODY_ZH, ""),
    ("pet-provider-m2", "014", "桌面宠物 M2:零依赖 provider 抽象层", "一个 protocol、五家模型、45 个测试",
     "ai", TODAY - timedelta(days=4), "zh", "draft",
     "不引第三方 SDK 也能对接五家大模型", "", BODY_SHORT, ""),
    ("pgvector-notes", "015", "pgvector 实战笔记", "从 IVFFlat 到 HNSW 的检索调优",
     "ml", TODAY + timedelta(days=1), "zh", "scheduled",
     "召回率与延迟的权衡曲线", "HNSW 的 m 和 ef 不是越大越好。", BODY_ZH,
     f"scheduled_at: {(NOW + timedelta(days=1)).replace(hour=9, minute=0, second=0, microsecond=0).isoformat()}"),
    ("alembic-pits", "016", "Alembic 迁移的三个坑", "async engine、多头合并、幂等回滚",
     "backend", TODAY - timedelta(days=1), "zh", "published",
     "都是深夜部署教会我的", "迁移脚本也是代码,要 review 要测试。", BODY_ZH, "featured: true"),
    ("redis-ratelimit", "017", "用 Redis 做限流的五种写法", "固定窗口到令牌桶,附压测数据",
     "infra", TODAY - timedelta(days=8), "zh", "published",
     "INCR 一把梭之外的选择", "", BODY_ZH, ""),
    ("pet-scene-aware", "018", "ASCII 宠物是怎么读懂你在读什么的", "阅读场景感知与 prompt 注入防护",
     "ai", TODAY - timedelta(days=15), "zh", "published",
     "scene payload 的设计与防御", "把 DOM 状态变成结构化上下文。", BODY_ZH, ""),
    ("blog-perf-diary", "019", "博客性能日记:从 31.7% CPU 到 1.9%", "120Hz 常驻渲染的代价",
     "devtools", TODAY - timedelta(days=22), "zh", "published",
     "requestAnimationFrame 不是免费的", "", BODY_SHORT, ""),
    ("private-note", "020", "内部草稿:2026 下半年写作计划", "只有自己能看到",
     "notes", TODAY - timedelta(days=3), "zh", "published",
     "选题池与节奏", "", BODY_SHORT, "private: true"),
]

TAGS = [
    ("backend", "后端", "#6fa8e8", 1),
    ("ai", "AI", "#a98be8", 2),
    ("ml", "机器学习", "#e5a54b", 3),
    ("infra", "基础设施", "#e06c55", 4),
    ("notes", "随笔", "#8a8e97", 5),
]

VISITOR_QA = [
    ("这篇文章里的 proxy_buffering 是什么意思?", "简单说,nginx 默认会把后端的响应攒一批再发给你~ 对 SSE 来说这就是灾难,因为我们要的就是一个字一个字地流出来嘛!"),
    ("博主平时用什么编辑器?", "看仓库提交记录的话,应该是重度终端用户哦。不过我只是只小猫,只能看到博客里写的东西喵~"),
    ("HNSW 的 ef 参数怎么选?", "文章里的经验是:先用默认值跑基线,再按「召回率每提高 1% 延迟涨多少」画曲线找拐点。盲目调大只会白烧 CPU~"),
    ("你是真的猫吗?", "我是 ASCII 猫!由几行字符组成,但好奇心是真的 (=^･ω･^=)"),
]


async def main():
    async with AsyncSessionLocal() as s:
        # 标签
        existing = {t.slug for t in (await s.execute(select(Tag))).scalars()}
        max_order = 10
        for slug, name, color, order in TAGS:
            if slug not in existing:
                s.add(Tag(slug=slug, name=name, color=color, sort_order=max_order + order))
        await s.flush()

        # 文章(走正式导入管线,body_json/word_count 自动生成)
        for pid, n, title, subtitle, tag, d, lang, status, summary, tldr, body, extra in POSTS:
            md = post_md(pid, n, title, subtitle, tag, d, lang, status, summary, tldr, body, extra)
            fm, body_md = await parse_or_infer_frontmatter(s, raw=md, file_path=None, default_tag=None)
            await upsert_post(s, fm=fm, body_md=body_md, overwrite=True)
        await s.flush()

        # 评论(清掉旧 demo 再插,避免重复)
        await s.execute(delete(Comment))
        c_rows = [
            # (post, who, body, status, days_ago, flag)
            ("alembic-pits", "小林", "多头合并那段救了我,昨天刚在 CI 里碰到 multiple heads。", "approved", 1.2, False),
            ("alembic-pits", "Kenji", "async engine 那个坑我踩过,+1。补充:offline 模式也要单独测。", "approved", 0.9, False),
            ("redis-ratelimit", "阿禾", "令牌桶的 Lua 脚本能贴个完整版吗?", "approved", 6.0, False),
            ("pet-scene-aware", "visitor_9f2", "prompt 注入那节非常硬核,收藏了。", "approved", 12.0, False),
            ("blog-perf-diary", "Momo", "同样被 rAF 烧过 CPU 的路过……", "approved", 20.0, False),
            ("alembic-pits", "匿名用户", "第三个坑没看懂,幂等回滚是指 downgrade 可以重复执行吗?", "pending", 0.15, False),
            ("redis-ratelimit", "Leo", "想问下压测用的什么工具?", "pending", 0.4, False),
            ("pet-scene-aware", "编程初学者", "请问宠物的源码开源吗?", "pending", 0.08, True),
            ("alembic-pits", "spam-bot-88", "点击链接领取免费 VPS >>> bit.ly/xxxx", "spam", 0.5, False),
            ("redis-ratelimit", "casino_777", "在线娱乐城注册就送……", "spam", 2.2, False),
        ]
        id_map = {}
        for post_id, who, body, status, days_ago, flag in c_rows:
            row = Comment(
                post_id=post_id, who=who, email_hash=f"deadbeef{random.randint(1000,9999)}",
                body=body, status=status, flag=flag, actor="public",
                created_at=NOW - timedelta(days=days_ago),
            )
            s.add(row)
            await s.flush()
            id_map[who] = row.id
        # 博主回复一条(actor=admin, parent_id 指向被回复评论)
        s.add(Comment(
            post_id="redis-ratelimit", parent_id=id_map["阿禾"],
            who="王阳", email_hash=None, body="好主意,我整理一下贴到文末附录,这两天更新。",
            status="approved", flag=False, actor="admin",
            created_at=NOW - timedelta(days=5.5),
        ))

        # 访问数据:近 30 天 hit_daily + 今天 hit_events
        await s.execute(delete(HitDaily))
        await s.execute(delete(HitEvent))
        paths = ["/", "/p/alembic-pits", "/p/redis-ratelimit", "/p/pet-scene-aware",
                 "/p/blog-perf-diary", "/p/vps"]
        refs = ["github.com", "google.com", "x.com", "v2ex.com", "juejin.cn"]
        countries = ["CN", "US", "JP", "SG", "DE", "HK"]
        for i in range(30, 0, -1):
            d = TODAY - timedelta(days=i)
            growth = 1.0 + (30 - i) * 0.06
            weekend = 0.55 if d.weekday() >= 5 else 1.0
            base = int(random.randint(26, 44) * growth * weekend)
            weights = [0.34, 0.22, 0.16, 0.12, 0.09, 0.07]
            for p, w in zip(paths, weights):
                hits = max(0, int(base * w + random.randint(-2, 3)))
                if hits == 0:
                    continue
                rt = [{"r": r, "n": max(1, hits // (k + 2))} for k, r in enumerate(random.sample(refs, 3))]
                ct = [{"c": c, "n": max(1, hits // (k + 2))} for k, c in enumerate(random.sample(countries, 3))]
                s.add(HitDaily(
                    date=d, path=p, hits=hits,
                    post_id=p.removeprefix("/p/") if p.startswith("/p/") else None,
                    referrers_top=rt, countries_top=ct,
                ))
        for j in range(52):  # 今天的实时事件
            p = random.choices(paths, weights=[34, 22, 16, 12, 9, 7])[0]
            s.add(HitEvent(
                path=p, referrer=random.choice(refs + [None, None]),
                country=random.choice(countries),
                post_id=p.removeprefix("/p/") if p.startswith("/p/") else None,
                created_at=NOW - timedelta(minutes=random.randint(1, 600)),
            ))

        # 点赞
        await s.execute(delete(LikeEvent))
        for post_id, count in [("alembic-pits", 31), ("redis-ratelimit", 87),
                               ("pet-scene-aware", 156), ("blog-perf-diary", 42), ("vps", 12)]:
            for k in range(count):
                dt = NOW - timedelta(days=random.uniform(0, 28))
                s.add(LikeEvent(post_id=post_id, ip_hash=f"ip{post_id[:4]}{k:04d}",
                                day=dt.date(), created_at=dt))

        # 近况
        cur = (await s.execute(select(NowEntry).where(NowEntry.is_current))).scalars().all()
        for c in cur:
            c.is_current = False
        s.add(NowEntry(
            body_md="在给博客后台做**重设计**,顺便把桌面宠物 M3 的动画系统想清楚。",
            listening="Nujabes — Aruarian Dance", reading="《A Philosophy of Software Design》",
            is_current=True, created_at=NOW - timedelta(hours=6),
        ))
        s.add(NowEntry(
            body_md="给宠物接了第五家模型供应商,顺手写了篇踩坑记。",
            listening="坂本龙一 — Merry Christmas Mr. Lawrence", reading="《SQL Performance Explained》",
            is_current=False, created_at=NOW - timedelta(days=9),
        ))

        # 联系方式
        if not (await s.execute(select(Contact))).scalars().first():
            for i, (label, value, href) in enumerate([
                ("GitHub", "wyzz973", "https://github.com/wyzz973"),
                ("Email", "wyzz975@agentmail.to", "mailto:wyzz975@agentmail.to"),
                ("X", "@wyzz973", "https://x.com/wyzz973"),
                ("RSS", "/feed.xml", "/feed.xml"),
            ]):
                s.add(Contact(label=label, value=value, href=href, visible=True, sort_order=i))

        # 宠物:访客画像 + 多轮对话 + 用量
        await s.execute(delete(PetMessage))
        await s.execute(delete(PetUsageEvent))
        await s.execute(delete(PetVisitorProfile))
        visitors = [
            ("v8f2c1d0a9b3", "cat", "zh-CN", ["backend", "infra"], 14, "偏好简短技术向回答,常在深夜阅读", "问过限流和迁移相关的问题;对 Lua 脚本感兴趣"),
            ("v33e7aa01f45", "fox", "en-US", ["ai"], 6, "英文提问,喜欢追问原理", "关注宠物本身的实现,问过场景感知"),
            ("v054390b2bd1", "cat", "zh-CN", ["ml"], 22, "高频访客,提问密集", "pgvector 调参讨论了很多轮"),
        ]
        for vh, species, locale, tags_, cnt, style, mem in visitors:
            s.add(PetVisitorProfile(
                visitor_hash=vh, species=species, locale=locale,
                preferred_language=locale.split("-")[0], interest_tags=tags_,
                recent_post_ids=["alembic-pits", "redis-ratelimit"],
                interaction_count=cnt,
                last_seen_at=NOW - timedelta(hours=random.randint(1, 40)),
                last_interaction_at=NOW - timedelta(hours=random.randint(1, 40)),
                style_summary=style, memory_summary=mem,
            ))
            for k, (q, a) in enumerate(VISITOR_QA):
                created = NOW - timedelta(days=random.uniform(0, 6), minutes=k * 7)
                itok, otok = random.randint(400, 900), random.randint(80, 220)
                s.add(PetMessage(
                    visitor_hash=vh, species=species, mode="chat",
                    post_id="redis-ratelimit" if k % 2 else "alembic-pits",
                    title="用 Redis 做限流的五种写法" if k % 2 else "Alembic 迁移的三个坑",
                    tag_slug="infra" if k % 2 else "backend",
                    message=q, reply=a, intent="question",
                    source="cache_hit" if k % 3 == 0 else "provider",
                    system_prompt="(seed) 你是博客的 ASCII 宠物助手,用中文简短回答。",
                    estimated_input_tokens=itok, estimated_output_tokens=otok,
                    estimated_total_tokens=itok + otok,
                    cache_hit=bool(k % 3 == 0), fallback_level="none",
                    created_at=created,
                ))
                s.add(PetUsageEvent(
                    visitor_hash=vh, mode="chat", provider=random.choice(["anthropic", "deepseek"]),
                    source="cache_hit" if k % 3 == 0 else "provider", estimated_input_tokens=itok,
                    estimated_output_tokens=otok, estimated_total_tokens=itok + otok,
                    cache_hit=bool(k % 3 == 0), fallback_level="none", created_at=created,
                ))

        # 活动日志补几类事件
        events = [
            ("post.published", "wyzz973@gmail.com", "alembic-pits", 1.0),
            ("comment.created", "deadbeef4821", "6", 0.15),
            ("post.liked", "a01dfe3c9b12", "pet-scene-aware", 0.6),
            ("media.uploaded", "wyzz973@gmail.com", "cover-sse.png", 2.1),
            ("integration.github.synced", "system", "wyzz973", 0.3),
            ("pet.summoned", "v054390b2bd1", None, 0.05),
        ]
        for typ, actor, target, days_ago in events:
            s.add(EventLog(type=typ, actor=actor, target=target, meta={},
                           created_at=NOW - timedelta(days=days_ago)))

        await s.commit()

    # 媒体:生成 4 张渐变示意图走正式存储管线
    async with AsyncSessionLocal() as s:
        have = {m.filename for m in (await s.execute(select(Media))).scalars()}
        palettes = [
            ("cover-sse.png", (87, 217, 147), (11, 12, 15)),
            ("cover-redis.png", (224, 108, 85), (18, 20, 26)),
            ("cover-pgvector.png", (229, 165, 75), (11, 12, 15)),
            ("pet-sketch.png", (169, 139, 232), (18, 20, 26)),
        ]
        for name, c1, c2 in palettes:
            if name in have:
                continue
            img = Image.new("RGB", (640, 400))
            for x in range(640):
                t = x / 639
                col = tuple(int(a * (1 - t) + b * t) for a, b in zip(c1, c2))
                for y in range(400):
                    img.putpixel((x, y), col)
            buf = BytesIO()
            img.save(buf, format="PNG")
            res = await media_storage.save(buf.getvalue(), declared_mime="image/png", original_name=name)
            await media_svc.create(s, save_result=res, original_filename=name)
        await s.commit()

    print("seeded ok")


asyncio.run(main())
