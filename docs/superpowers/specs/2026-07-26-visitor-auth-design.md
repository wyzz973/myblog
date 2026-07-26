# MyBlog 访客登录技术方案

日期：２０２６－０７－２６
状态：设计定稿（待实施）
修订记录：**v2（２０２６－０７－２７）：吸收对抗审查 20 条 findings**——5 条高危全部改设计（state 双提交 cookie、邮箱哈希独立 pepper、auto_approve 降级为 admin 授予、pet_vid 合并改显式确认、magic-link 补 per-IP 限流），其余按"改设计／记为风险／驳回"逐条落位，明确不做的集中在新增 §10。v1 为初版综合。
输入：三份研究——【OAuth 接入研究】【邮箱 magic link 复用研究】【现有身份体系衔接研究】。本方案是三者的综合与裁决，所有端点／字段／官方行为均已在研究阶段对照官方文档或 main 分支代码核实。

---

## 目录

1. 目标与非目标
2. 账户与会话模型（表 DDL 草案、cookie 设计、与 admin 会话的隔离）
3. 三种登录方式的端到端流程
4. 与评论／点赞／宠物的衔接设计（合并策略与边界情况）
5. API 端点清单
6. 前端改动面清单
7. 安全与隐私
8. 分阶段实施计划
9. 用户需要自备的凭证清单
10. 已知风险与取舍（明确不做的事项及理由）

## 关键决策摘要

| # | 决策 | 一句话理由 |
|---|------|-----------|
| D1 | 登录方式＝邮箱 magic link＋GitHub＋Google，**不做密码** | 密码＝注册＋强度校验＋忘记密码（后者本身就是 magic link），两倍工作量换更差体验 |
| D2 | OAuth 用 **httpx 手写**，不引入 authlib | 只接两家、共 4 个 HTTP 调用、约 200 行；authlib 要挂 SessionMiddleware，与自建 JWT＋Redis 栈冲突 |
| D3 | **后端回调＋302 全页重定向**，不用 popup＋postMessage | 前后端同域（生产同源、dev 走 vite 代理），redirect 下 Set-Cookie 天然生效；popup 在移动端易被拦截 |
| D4 | 访客会话＝**不透明 Redis session cookie**（`visitor_session`，httpOnly），**不给访客签发 JWT** | 彻底消除“访客 JWT 冒充 admin（sub=1）”的攻击面；公共端点全部可选依赖，一次 Redis GET 的代价可忽略 |
| D5 | 新建 `visitor_accounts` 表，唯一键 **(provider, provider_id)**；**绝不复用 accounts 单例表** | accounts 有 CHECK(id=1) 且 admin 逻辑全部硬编码 id=1 假设 |
| D6 | 唯一标识：Google 用 **sub**、GitHub 用**数字 id**、邮箱用 **lower(email)**；email 永远不当主键 | 两家官方文档明确：email 可变、login 可改名 |
| D7 | 合并策略分层：评论**按 verified email 回溯认领**（v2：需用户确认，见 D13）；点赞**只向前合并**；宠物 **canonical 指针切换、不搬运归档** | 证据强度不同：verified email＞pet_vid 持有＞ip（ip 不合并） |
| D8 | magic link 邮件指向 **SPA 页面**，由页面 **POST 兑换** token | 防邮件客户端 link prefetch 提前消费一次性 token（admin 版直打 API 的坑，访客场景会真实踩到） |
| D9 | 里程碑：M1 账户基座＋邮箱 → M2 GitHub → M3 Google → M4 深度衔接 | M1 零外部凭证即可全链路跑通；GitHub 比 Google 少 OIDC 复杂度，先验证 OAuth 状态机 |
| D10 | Google consent screen 停留 **Testing** 即可上线 | 官方 production-readiness 文档确认：仅 openid/email/profile 时任何用户可登录、无 7 天过期、无审核 |
| D11（v2） | OAuth state **双提交**：Redis 记录＋`oauth_state` httpOnly cookie，回调两侧必须一致 | 只存 Redis 的 state 不与浏览器绑定，攻击者可用自己跑完的 code＋state 诱导受害者访问回调，把受害者 Set-Cookie 成攻击者账户（登录 CSRF／会话固定） |
| D12（v2） | 邮箱哈希改用**独立高熵 `EMAIL_HASH_PEPPER`＋HMAC**；`pet_vid` 签名换独立 `PET_VID_KEY`；`like_salt` 停止一钥多用 | 同表存 email 明文＋其摘要＝送出已知明文对，而 like_salt 仅要求 ≥16 字符且同时是 ip_hash 盐与 pet_vid HMAC 密钥，一次离线爆破可反解全站 ip_hash（IPv4 仅 2^32）并伪造任意 vid 签名 |
| D13（v2） | 一切**跨身份认领改为用户显式确认**：评论 claim、pet_vid 合并都先出候选列表，用户点按钮才执行 | 登录即自动全量认领＝任何人用他人邮箱发匿名评论就能反向"喂"给对方账户；pet_vid 是 `httponly=False` 的弱凭据，自动合并等于一次 cookie 泄露换走全部对话史，且 UNIQUE 抢注不可逆 |
| D14（v2） | auto_approve **不自动授予**，改 admin 手动授予（可随时撤销） | "≥2 条 approved"的证据可被匿名预先养成，且方案援引的"链接数／长度启发式"在现有 `services/comments.py` 中根本不存在 |
| D15（v2） | 所有携带 `visitor_session` 的写请求强制校验 **Origin／Sec-Fetch-Site**；cookie 加 `__Host-` 前缀（prod） | 仅靠 SameSite=Lax 一层，遇到 `allow_credentials=True` 的 CORS 配置扩容或某处把 cookie 调成 SameSite=None 就全面裸奔 |
| D16（v2） | **M1 就交付账户删除与导出**（`DELETE`／`GET /api/auth/me/export`），并写死数据保留期 | v1 通篇假设"账户删除存在"却无该端点；GDPR 式删除是账户体系的准入门槛，不是 M4 的可选项 |

---

## 1. 目标与非目标

### 1.1 目标

- 访客可用**邮箱 magic link、GitHub、Google** 三种方式登录，三者收敛为同一账户模型（`visitor_accounts`）。
- 登录后获得**30 天滚动免登**的长期会话（httpOnly cookie），跨设备身份一致。
- 与三套现有匿名机制衔接：
  - **评论**：登录后免填昵称／邮箱，自动带 name／avatar；历史匿名评论按 verified email **列出候选、由用户确认后**认领（v2，不再自动全量认领）；免审核由 admin 手动授予（v2）。
  - **点赞**：登录后按账户去重（每帖一人一赞、跨设备幂等）。
  - **宠物**：登录后记忆跟随账户，换设备可恢复画像与上下文。
- 复用现有资产：magic link 的原子一次性消费模式、SMTP＋ARQ 邮件链路、rate_limit 原语、Redis 会话风格、event_log 审计。
- token 全程不落前端 JS：provider 的 access_token／id_token 只存在后端请求内存中，用完即弃。

### 1.2 非目标

- **不做密码登录**（含注册表单、密码策略、忘记密码流）。
- **不做多 provider 账户互绑 UI**（同一人分别用 GitHub 和 Google 登录会得到两个账户；按 email 自动合并有预抢注风险，v1 不做，未来如做必须"已登录状态下手动绑定＋verified email"）。
- **不改 admin 认证**（accounts 单例、TOTP、API token 全部原样；仅可选加固）。
- **不做 IP 维度的历史数据合并**（NAT 下 ip_hash 代表多人，回溯合并会并入他人行为——此条写死，防后人"优化"）。
- **不接第 5 家 provider／OIDC 动态发现**（届时再评估 authlib）。
- **不迁移 pet_message 归档**（查询时按 canonical 聚合，永不搬运；v2 收紧了聚合口径，见 §4.3d）。
- **不做评论内容启发式反垃圾**（链接数／长度／相似度）——现有代码里并不存在，v1 也不新建；因此 auto_approve 不能自动授予（D14、§10.3）。
- **不做 IP／UA 指纹式风控**（验证码、设备指纹、行为评分）——见 §10.6。

其余"看起来该做但本版明确不做"的事项、以及接受的残余风险，集中列在 **§10 已知风险与取舍**，实施时不得视为遗漏而自行"优化"。

---

## 2. 账户与会话模型

### 2.1 表 DDL 草案

遵循现有惯例：`models/base.py` 的 Base＋TimestampMixin、alembic 编号顺延（当前最新 **0021**，本方案新 migration 从 **0022** 起）、String 长度显式、约束命名 `ck_*`／`uq_*`／`ix_*`。

#### 新表 1：`visitor_accounts`（访客账户）

```sql
CREATE TABLE visitor_accounts (
    id              BIGSERIAL PRIMARY KEY,
    provider        VARCHAR(32)  NOT NULL,   -- 'email' | 'github' | 'google'
    provider_id     VARCHAR(320) NOT NULL,   -- email: lower(email)（RFC 上限 320）；github: 数字 id 字符串；google: sub
    email_enc       BYTEA,                   -- v2：secret_box 加密后的 email 原文（services/secret_box.py）；不再明文落库
    email_domain    VARCHAR(255),            -- v2：明文只留域名，供 admin 排查／统计，不含 local part
    email_verified  BOOLEAN      NOT NULL DEFAULT FALSE,
    email_hash      VARCHAR(64),             -- v2：HMAC-SHA256(EMAIL_HASH_PEPPER, lower(email))，桥接匿名评论
    email_hash_legacy VARCHAR(64),           -- v2：过渡列，sha256(lower(email)+'|'+LIKE_SALT)，与历史 comments.email_hash 对齐（见 §7 双写）
    name            VARCHAR(64)  NOT NULL,   -- 显示名，对齐 comments.who 的 64 上限；入库前按 §2.1.1 归一化
    avatar_url      VARCHAR(1024),           -- v2：provider 头像 URL 可超 512；超长或非白名单域一律置 NULL
    status          VARCHAR(16)  NOT NULL DEFAULT 'active',   -- ck_visitor_accounts_status: active|blocked
    auto_approve    BOOLEAN      NOT NULL DEFAULT FALSE,      -- 评论免审核，仅 admin 手动授予（D14）
    auto_approve_by VARCHAR(32),             -- v2：授予来源，v1 恒为 'admin'（留列以便日后审计）
    pet_visitor_hash VARCHAR(16),            -- canonical 宠物档案指针（→ pet_visitor_profile.visitor_hash）
    last_login_at   TIMESTAMPTZ,
    created_at / updated_at      -- TimestampMixin
);
ALTER TABLE visitor_accounts
    ADD CONSTRAINT uq_visitor_accounts_provider UNIQUE (provider, provider_id);
CREATE INDEX ix_visitor_accounts_email_hash ON visitor_accounts (email_hash);
CREATE INDEX ix_visitor_accounts_email_hash_legacy ON visitor_accounts (email_hash_legacy);
```

**v2 变更说明**：

- 删除 `salt_version` 列。它给的是**假安全感**：`comments.email_hash`／`like_events.ip_hash` 既无版本列也无明文可重算，`like_salt` 事实上不可轮换（§10.1）；v1 §7 写的"轮换时用旧 salt 重算"方向本身就是反的。真正的可轮换性交给独立 `EMAIL_HASH_PEPPER` ＋双写过渡期（§7）。
- `email` 明文列改为 `email_enc`（`secret_box` 加密）＋`email_domain`。这样"数据库快照泄露＝全部读者邮箱泄露"不再成立，同时保留登录所需的可解密能力（换 provider 邮箱变更、导出、admin 支持）。仍需在登录页明示关联关系，见 §7 与 §10.4。
- `email_hash` 由"字符串拼接 sha256＋like_salt"改为 **HMAC-SHA256＋独立 pepper**。拼接式 sha256 本身还有长度扩展与已知明文对的问题，HMAC 是正确构造。

#### 2.1.1 入库前字段归一化（v2 新增，防 provider 数据撑爆列宽直接 500）

`login_or_register` 在写库前统一走 `normalize_profile()`，规则写死：

| 字段 | provider 实际情况 | 归一化规则 |
|------|------------------|-----------|
| `name` | GitHub／Google 的 name 可达 255，也可能为空或全空白 | 空→回落 GitHub `login`／邮箱 local part→仍空则 `"访客"`；strip 控制字符与零宽字符；按**字符数**截断 64（不是字节） |
| `provider_id` | google sub ≤255；github id 为数字；email 为 lower(email) 最长 320 | 列宽放宽到 320；超长（畸形数据）→ 拒绝登录 302 `error=provider`，不截断（截断会导致不同账户撞唯一键） |
| `email` | RFC 上限 320，Google 常见 ≤254 | lower()＋strip；超 320 视为畸形拒绝；`email_domain` 取 `@` 后部分截断 255 |
| `avatar_url` | Google picture 带尺寸参数可超 512 | 只接受 `https` scheme 且 host ∈ 白名单（见 §4.1 展示层）；超 1024 或不合规→ NULL（前端回落默认头像，不影响登录） |

**原则：归一化失败只降级、不中断登录**（唯一例外是 `provider_id` 畸形，因为它是身份主键）。

#### 新表 2：`visitor_identity_links`（账户↔匿名指纹，一对多；既是合并台账也是幂等锁）

```sql
CREATE TABLE visitor_identity_links (
    id           BIGSERIAL PRIMARY KEY,
    account_id   BIGINT      NOT NULL REFERENCES visitor_accounts(id) ON DELETE CASCADE,
    kind         VARCHAR(16) NOT NULL,   -- 'pet_vid' | 'email_hash'（不做 'ip_hash'，见 §7）
    hash_value   VARCHAR(64) NOT NULL,   -- visitor_hash(16hex) 或 email_hash(64hex)
    claimed_at   TIMESTAMPTZ NOT NULL,
    claimed_ip   VARCHAR(64),            -- v2：认领时的 ip_hash（审计用，绝不参与身份判定）
    claimed_ua   VARCHAR(256),           -- v2：认领时 UA 截断（审计用）
    source       VARCHAR(24)  NOT NULL,  -- v2：'user_confirm' | 'admin_rebind'；v1 的隐式自动认领已取消
    revoked_at   TIMESTAMPTZ,            -- v2：解绑时间；非空即视为无效链接
    CONSTRAINT uq_identity_links_kind_hash UNIQUE (kind, hash_value)   -- 一个指纹只能被一个"生效中"账户认领
);
CREATE INDEX ix_identity_links_account ON visitor_identity_links (account_id);
```

**v2 变更说明（对应"合并不可逆""认领凭据太弱"两条）**：

- 增 `claimed_ip`／`claimed_ua`／`source` 三列做**认领审计**。出现纠纷（"我的宠物记忆被别人认领了"）时 admin 有据可查。`claimed_ip` 存的是 ip_hash 而非明文，且**只用于事后审计，永远不参与身份判定**（§7 硬约束不变）。
- 增 `revoked_at` 使认领**可逆**。v1 的 `uq_identity_links_kind_hash` 是全局独占且无解绑路径，意味着"同一人先 GitHub 后 Google"会让先到的账户**永久**占住 email_hash，后到者再也认领不回自己的历史评论——这是一个用户不知情就做出的不可逆决策。
- 唯一键语义随之调整：UNIQUE 仍作用于 `(kind, hash_value)` 全表，**撤销时物理 DELETE 该行**（同时写 `event_log`），而非留 `revoked_at` 占位——否则唯一键会挡住重新认领。`revoked_at` 列保留给"软撤销＋冷静期"的未来演进，v1 只写不读。
- **撤销的连带效应必须原子**：撤销 `kind='email_hash'` link 时，同事务把该账户认领来的评论 `visitor_account_id` 回退 NULL（评论退回 who 快照的匿名形态）；撤销 `kind='pet_vid'` link 时，若它正是 canonical 则同时置空 `pet_visitor_hash`。

#### 新表 3：`visitor_magic_links`（访客魔法链接）

结构照抄 admin 的 `magic_links`（token_hash 主键、sha256 存库、原子一次性消费），但**不 FK 账户、改存 email**——账户在**兑换时**才 upsert（首次点击即完成注册），避免任何人输入任意邮箱就产生垃圾账户行。`pending_email_change` 已证明"复制模式"优于泛化，这里沿用。

```sql
CREATE TABLE visitor_magic_links (
    token_hash   VARCHAR(64) PRIMARY KEY,    -- sha256(token)，明文不落库
    email        VARCHAR(255) NOT NULL,      -- lower() 后存
    next_path    VARCHAR(512),               -- 已校验的站内相对路径
    expires_at   TIMESTAMPTZ NOT NULL,       -- settings.magic_link_ttl（默认 900s）
    consumed_at  TIMESTAMPTZ,
    requested_ip VARCHAR(64),
    user_agent   VARCHAR(256),
    created_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX ix_visitor_magic_links_expires ON visitor_magic_links (expires_at);  -- housekeeping 清理用
```

consume 沿用核心资产——单条原子 UPDATE（并发安全的 DB 级一次性消费）：

```sql
UPDATE visitor_magic_links
   SET consumed_at = now()
 WHERE token_hash = :h AND consumed_at IS NULL AND expires_at > now()
RETURNING email, next_path;
```

#### 既有表最小改动（只加列、不改主键）

1. `comments` ＋ `visitor_account_id BIGINT NULL REFERENCES visitor_accounts(id) ON DELETE SET NULL`；局部索引 `ix_comments_visitor_account (visitor_account_id) WHERE visitor_account_id IS NOT NULL`。登录发评论仍写 `who=account.name`、`email_hash=account.email_hash` 快照——账户删除后评论自动退回现在的匿名形态（who NOT NULL 保证可显示）。
2. `like_events` ＋ `visitor_account_id BIGINT NULL`；新增部分唯一索引 `uq_like_events_post_account UNIQUE(post_id, visitor_account_id) WHERE visitor_account_id IS NOT NULL`（登录赞＝每帖一人一赞、无 day 维度、跨设备幂等）。匿名路径的 `(post_id, ip_hash, day)` 原约束**一字不动**。
3. `pet_visitor_profile`／`pet_message`：**零改动**。账户与宠物记忆的关联全部走 `visitor_identity_links(kind='pet_vid')`＋`visitor_accounts.pet_visitor_hash` 指针。

Migration 计划：`0022_visitor_accounts.py`（三张新表）＋`0023_comments_like_events_visitor_fk.py`（两列两索引）。

### 2.2 会话设计：不透明 Redis session（决策 D4）

**不给访客签发 JWT。** 两份研究在此有分歧：邮箱研究建议复用 JWT＋`aud='visitor'`＋`vrefresh:` 前缀；衔接研究建议独立不透明 cookie。裁决采用后者，理由：

- 现有 `deps.current_admin` 按 `int(sub)` 查 Account 且 JWT 无 role/aud 声明——只要访客拿到同 secret 的 JWT，`sub=1` 冒充 admin 就是一个"必须永远记得防"的地雷。不发 JWT，则该攻击面**结构性不存在**，而非靠校验代码兜底。
- 博客公共端点绝大多数请求是匿名的，"可选依赖"模式下用 cookie 直查远比前端管理 Bearer 头＋内存 access token＋refresh 时序简单。
- 代价仅为每个带 cookie 的请求一次 Redis GET，与现有 refresh 查询同量级。

设计：

- **Cookie**：`visitor_session`，值＝`secrets.token_urlsafe(32)`；`HttpOnly`＋`Secure`（prod）＋`SameSite=Lax`＋`Path=/`＋`Max-Age=30 天`。
  - **v2：prod 下 cookie 名加 `__Host-` 前缀**（`__Host-visitor_session`），浏览器强制其必须 `Secure`＋`Path=/`＋无 `Domain`，从而**锁死子域写入**——否则任何一个 staging 子域被拿下都能给主站种会话 cookie。dev（http://localhost）不满足 `Secure` 前提，按环境切换名字，读取端两个名字都认，写入端只写当前环境该写的那个。
- **Redis**：`visitor:sess:{sha256(token)} → JSON{account_id, created_at}`（存哈希不存明文，与 refresh token 的 sha256 模式同构）；TTL 30 天**滚动**——每次命中且剩余 TTL＜15 天时 EXPIRE 续期。
- **v2：反向索引**`visitor:sess:acct:{account_id}` → SET of `sha256(token)`，与会话键同步增删，TTL 取成员最大值＋1 天兜底。它是下面三件事的前提，v1 缺了它导致三者都做不了。
- **v2：绝对寿命上限 180 天**。会话值里记 `created_at`，命中时若 `now - created_at > 180 天` 则拒绝并删键，强制重新认证。v1 的"30 天滚动"意味着**每月用一次即永久有效**——账户被盗后攻击者可以无限期续命，这不是长期会话，是永久凭据。
- **v2：`POST /api/auth/logout-all`**——按反向索引 DEL 该账户全部会话键并清当前 cookie。账户被盗时用户手上必须有这个开关（配合 §5 的 `/auth/me` 展示活跃会话数）。
- **v2：`status='blocked'` 立即生效**。v1 的 blocked 形同虚设：`current_visitor_optional` 只是把请求**降级为匿名**，被封的人照样能匿名发评论、点赞、撩宠物，admin 唯一的处罚手段没有任何约束力。改为 admin 置 blocked 时同事务／同步做三件事：① 按反向索引**清空该账户全部会话键**；② 把其 `identity_links` 的 hash 与 `email_hash` 记入拒绝名单 `visitor:blocked:{hash}`；③ 该账户再次走任何登录流程时直接 302 `/login?error=blocked`，不签发会话。
  - 文档写明：**blocked ≠ 禁言**。它只切断"该账户身份"，被封的人换个邮箱或以匿名身份仍可发评论——真正的禁言要靠内容审核与 IP 层另做，本方案不提供（§10.6）。
- **轮换**：每次登录成功签发**全新 token**（不复用登录前任何会话标识）；登出 DEL 键＋从反向索引移除＋清 cookie。
- **依赖注入**：`deps.py` 新增
  - `current_visitor_optional(request) -> VisitorAccount | None`——公共端点用，无 cookie／无效／过期／`status='blocked'` 一律返回 None，照旧匿名；
  - `current_visitor(request) -> VisitorAccount`——需登录端点用（`/auth/me` 的 PATCH 等），失败 401。
  - **v2：`require_same_origin(request)`**——所有携带会话 cookie 的**写**请求（POST／PATCH／DELETE）强制校验来源，见 §7 CSRF 一条。

### 2.3 与 admin 会话的隔离

| 维度 | Admin | 访客 | 隔离机制 |
|------|-------|------|---------|
| 凭证载体 | `Authorization: Bearer <JWT>` 头＋refresh cookie | `visitor_session` cookie | **不同信道**：访客永无 Bearer，admin 分支永不读 visitor cookie |
| cookie 名／path | `myblog_refresh`，path=`/api/admin/auth` | `visitor_session`，path=`/` | 名字空间＋path 双隔离，互不下发 |
| 凭证格式 | JWT（HS256）／`tk_` API token | 不透明随机串 | 访客凭证结构上无法通过 JWT 解码，`current_admin` 天然拒绝 |
| Redis 前缀 | `refresh:{sub}:{jti}` | `visitor:sess:{hash}` | 命名空间独立 |
| 存储表 | `accounts`（CHECK id=1） | `visitor_accounts` | 物理隔离 |

可选加固（低成本，建议 M1 顺手做）：admin JWT 加 `aud='admin'` 声明，`current_admin` 校验之——对现有 token 兼容期用"缺 aud 视为旧 admin token"过渡。

---

## 3. 三种登录方式的端到端流程

### 3.0 共用组件

- **`next` 校验**（开放重定向防护）：只接受站内相对路径——必须以单个 `/` 开头；拒绝 `//`、`/\`、含 scheme 的绝对 URL、URL 编码绕过（先解码再校验）；非法值一律回落 `/`。`redirect_uri` 本身硬编码于服务端配置，永不从请求参数拼装。
- **OAuth 临时态**：`state = secrets.token_urlsafe(32)`；Redis 键 `oauth:state:{sha256(state)} → JSON{provider, next, nonce, code_verifier}`，TTL 600s，回调时 **GETDEL 一次性消费**。缺失／不匹配／过期一律 302 `/login?error=state`。
- **v2：state 双提交 cookie（D11，修复高危登录 CSRF）**。仅存 Redis 的 state **不与任何浏览器绑定**：攻击者可以自己走完 GitHub／Google 授权拿到一对有效的 `code+state`，再诱导受害者访问 `/api/auth/*/callback?code=…&state=…`——受害者的浏览器就被 `Set-Cookie` 成**攻击者的账户**。此后受害者写的评论、点的赞、跟宠物说的每一句话都落进攻击者账户，并可被其随时登录读取。这是会话固定（session fixation）在 OAuth 上的标准形态，靠 state 的"随机性"完全防不住，因为 state 本来就是攻击者自己生成的。
  - 修法：`/login` 阶段除写 Redis 外，再下发 `oauth_state` cookie——`HttpOnly`＋`SameSite=Lax`＋`Secure`（prod）＋`Path=/api/auth`＋`Max-Age=600`，值为**同一个 state 的原文**（Redis 侧存 sha256，cookie 侧存原文，两边不同形态互为校验）。
  - callback 必须**三向一致**才继续：`sha256(query.state)` 命中 Redis 键、`query.state == cookie.oauth_state`、Redis 记录里的 `provider` 与当前回调路由一致。任一不满足一律 302 `/login?error=state`，并清 `oauth_state` cookie。
  - 成功消费后立即删除 `oauth_state` cookie（与 Redis GETDEL 同步），避免残留 state 被复用。
  - 效果：攻击者无法把自己的 cookie 写进受害者浏览器（`HttpOnly` 且同站限制），所以受害者浏览器上的 cookie 与攻击者塞来的 query state 必然对不上。
- **v2：回调与写接口的来源校验（D15）**：见 §7 CSRF 行。OAuth callback 是 GET 且天然跨站（从 provider 302 回来），**不适用** Origin 白名单，它的防线是上面的 state 双提交；Origin 校验只施加于携带 `visitor_session` 的写请求。
- **PKCE S256**：两家都开（Google discovery 声明支持；GitHub 官方 strongly recommended 且只收 S256）。`code_verifier = secrets.token_urlsafe(64)`，`code_challenge = base64url(sha256(verifier))`，标准库三行。
- **HTTP 客户端**：httpx（现 dev 依赖，挪进主依赖），超时 10s，不引入 authlib（D2）。
- **账户 upsert 事务**：三种方式殊途同归，最终都调用同一个 `services/visitor_auth.py::login_or_register(provider, provider_id, email, email_verified, name, avatar_url, db)`——单事务内：字段归一化（§2.1.1）→ upsert `visitor_accounts`（`ON CONFLICT (provider, provider_id)` 更新 name/avatar/last_login_at）→ 建立 email_hash link（仅当 `email_verified==true`）→ 签发 session。
  - **v2：签名变化与职责收窄**。参数去掉 `device_pet_vid`——登录**不再触碰**宠物记忆与历史评论的归属，这两件事移到用户显式确认的独立端点（D13、§4.1／§4.3）。`login_or_register` 只负责"这个人是谁"，不负责"过去哪些数据算他的"。
  - 登录响应里返回**待确认项的计数**（可认领评论数、是否有可合并的设备档案），由前端引导用户去 `/auth/me` 处理。所有认领／合并结果写 `event_log(type='visitor.claim')`。
- **失败路径**：任何一步失败都 302 到 `/login?error=<短错误码>`（`state`／`exchange`／`email_unverified`／`blocked`／`provider`），不透传 provider 原始错误。

### 3.1 邮箱 magic link（M1）

```
① 前端  POST /api/auth/magic-link  {email, next?}
② 后端  校验 email 格式、next 路径；三层限流（v2 重排，见下）：
          rl:vmlink:{email}    3 次/小时     ← 保护单个收件人
          rl:vmlink:ip:{ip}    5 次/小时     ← v2 新增，保护全局配额与出站信誉
          全局日计数            软阈值告警    ← v2 改为不硬拒
③ 后端  token = token_urlsafe(32)；INSERT visitor_magic_links(sha256(token), lower(email), next, ttl 900s)
        无论如何等时响应 202（复用 admin 端点的 dummy sha256 ＋ sleep 防枚举模式——
        虽然访客场景任何邮箱都"存在"，等时仍防限流状态探测）
④ 邮件  send_visitor_magic_link()（services/email.py 新函数，照抄 send_magic_link 改文案）
        → ARQ enqueue send_email_task（重试 3 次；SMTP 未配置时 dev 降级 structlog）
        链接指向前端页：{public_site_base_url}/auth/verify?token=<raw>   ← 不打 API（D8）
        enqueue 失败不再静默吞：返回 202 但记 error 级日志＋计数告警
⑤ 用户  点击邮件 → SPA /auth/verify 页加载 → 页面挂载即抹掉地址栏 token（v2，见下）
        → 用户点"继续登录"按钮（显式交互，防会执行 JS 的预取器）
⑥ 前端  POST /api/auth/magic-link/verify  {token(内存变量)}
⑦ 后端  原子 UPDATE 消费（§2.1）→ 失效/已用 → 401 {error:"expired"}
        成功 → login_or_register(provider='email', provider_id=lower(email),
                email_verified=True, name=email 局部前缀默认值, ...)
        → Set-Cookie visitor_session → 200 {user, next, claimable?}
⑧ 前端  跳转 next（默认 /）；若 claimable 非空，在 /auth/me 提示可认领的历史评论（§4.1）
```

**v2：限流分层的理由（修复高危 DoS＋邮件放大）**。v1 只有 `rl:vmlink:{email}` 3 次/时 加一个**全局 200/日 硬上限**，缺 per-IP 维度：攻击者只要不断更换收件地址，几十秒就能打满全局配额——**全局上限本身成了 DoS 开关**，当天所有真实用户都无法用邮箱登录；同时博客变成向任意地址发信的**邮件放大器**，很快会毁掉发信域名的信誉。改法三条：

1. 新增 `rl:vmlink:ip:{ip}` 5 次/小时（IP 取现有 `client_ip_key_part`，已处理可信代理）。这是真正拦住"换邮箱轰炸"的那一层。
2. 全局日配额从**硬拒改为滑动窗口＋只告警**：超阈值时记 error 日志并触发告警，请求照常放行。硬上限重新设在**远高于正常量的水位**（如 2000/日）作为最后的熔断，且熔断时告警必须能叫醒站长。
3. 同一 `(email, ip)` 组合的重复请求返回同一封信的等时响应，不重复发信。

**驳回**：审查建议的"UA／行为校验"不采纳。UA 是攻击者完全可控的自报字段，加它只会拦住老实的脚本、给防线一个虚假的厚度，同时误伤小众浏览器与邮件客户端的真实用户。真正的下一层应该是验证码，而验证码属于 §10.6 明确不做的范围。

**v2：magic link token 的地址栏泄露**。raw token 停在 `/auth/verify?token=<raw>` 且 D8 要求用户先看到页面再点按钮，这段停留期内页面加载的任何外链资源都可能通过 `Referer` 头把 token 带出去，token 还会进浏览器历史、被同步到其它设备、并可能被前端错误上报打包送走。处置：

- `/auth/verify` 页面**挂载第一行**就 `history.replaceState` 抹掉 query，token 只留在内存变量里；
- 该路由响应头下发 `Referrer-Policy: no-referrer`；
- 该页面不加载任何第三方资源；前端错误上报对该路由的 URL 与 state 做脱敏。
- 残余风险（token 已进邮件、邮箱被盗即登录被盗）属邮箱登录的固有属性，记入 §10.5。

### 3.2 GitHub OAuth（M2）

GitHub 不是 OIDC：无 id_token、无 nonce，靠 state＋PKCE。OAuth App 只能登记**一个** callback URL（官方原文），故 dev／prod 建两个 App。

```
① 前端  location.href = /api/auth/github/login?next=/posts/xxx
② 后端  生成 state＋code_verifier → 存 Redis → 302 至
        https://github.com/login/oauth/authorize
          ?client_id=…&redirect_uri=<硬编码>&scope=user:email
          &state=…&code_challenge=<S256>&code_challenge_method=S256
③ 用户  GitHub 授权 → 302 回 /api/auth/github/callback?code&state
④ 后端  GETDEL 校验 state → POST https://github.com/login/oauth/access_token
          （Accept: application/json，否则返回 form-encoded！）
          body: client_id, client_secret, code, redirect_uri, code_verifier
        校验响应 scope 包含 user:email（用户可在授权页缩减 scope）→ 缺失则 error=provider
⑤ 后端  GET https://api.github.com/user            (Bearer) → id(数字，唯一键)、login、name、avatar_url
        GET https://api.github.com/user/emails      → 只取 primary==true && verified==true 的地址
          （/user 的 email 字段用户设 private 时为空，不能依赖）
        无 verified primary email → email=None, email_verified=False（可登录，但不做评论回溯认领）
⑥ 后端  login_or_register(provider='github', provider_id=str(id), name=name or login, ...)
        access_token 用完即弃（不入库、不进日志；OAuth App token 长期有效、无 refresh，登录场景一次性）
⑦ 后端  Set-Cookie → 302 到已校验的 next；前端落地后调 /api/auth/me 刷新导航态
```

### 3.3 Google OIDC（M3）

授权码流，端点固定硬编码（授权 `https://accounts.google.com/o/oauth2/v2/auth`，令牌 `https://oauth2.googleapis.com/token`）。

```
① 前端  location.href = /api/auth/google/login?next=…
② 后端  生成 state＋nonce＋code_verifier → 存 Redis → 302 至授权端点
          ?response_type=code&client_id=…&redirect_uri=<硬编码，与 Console 登记精确匹配>
          &scope=openid email profile      ← 最小集，必须以 openid 开头
          &state=…&nonce=…&code_challenge=<S256>&code_challenge_method=S256
          不加 access_type=offline（登录不需要 Google refresh token）
③ 用户  Google 授权 → 302 回 /api/auth/google/callback?code&state
④ 后端  GETDEL 校验 state → POST token 端点
          body: code, client_id, client_secret, redirect_uri, grant_type=authorization_code, code_verifier
        响应取 id_token（登录只用它，不调 userinfo）
⑤ 后端  校验 id_token（v2 重写验签取数方式，见下）：
          - 验签：httpx 异步拉 JWKS（URL 硬编码）＋进程内 TTL 缓存，PyJWT 只做纯 CPU 的签名校验
          - iss ∈ {https://accounts.google.com, accounts.google.com}；aud == client_id
          - exp／iat（60s 时钟偏移余量，iat 不得为未来）；azp 若存在则 == client_id
          - nonce == Redis 存值（防 id_token 重放）
        claims：sub（唯一键，官方明确不要用 email 当键）、email、email_verified、name、picture
        email_verified != true → 该 email 不用于回溯认领（仍可登录，email_verified=False 入库）
⑥⑦ 同 GitHub ⑥⑦，provider='google', provider_id=sub
```

**v2：不用 `PyJWKClient`（修复登录链路上的同步阻塞外部依赖）**。v1 一边说"Google 端点全部硬编码"，一边用 `PyJWKClient` 去拉 `jwks_uri`——那个 URL 从哪来没写；更要命的是 `PyJWKClient` 是**同步阻塞 IO**，放进 async 回调里会卡住整个事件循环（Google 慢一秒，全站慢一秒），且 v1 没规定超时、缓存 TTL 和拉取失败时的行为，等于给登录链路挂了一个不可控的外部同步依赖。改法：

- JWKS 端点**硬编码** `https://www.googleapis.com/oauth2/v3/certs`（与授权／令牌端点同一处配置，不做 discovery）。
- 用项目已有的 httpx **异步**拉取，超时 5s；结果放**进程内带 TTL 的缓存**（TTL 6 小时，遵守响应 `Cache-Control` 的较小值）；缓存未命中且拉取失败时，**降级用过期缓存**（stale-while-error，Google 密钥轮换周期以天计，用旧密钥验签在几分钟内是安全的）。
- 过期缓存也没有（冷启动即失败）→ 302 `/login?error=provider`，记 error 日志。**绝不跳过验签**。
- 遇到 `kid` 在缓存里找不到时，允许**每 5 分钟一次**的强制刷新（防密钥轮换后一直用旧缓存），刷新本身也受限流保护，避免伪造 kid 打成对 Google 的放大请求。
- PyJWT 只负责签名与 claims 校验这一段纯 CPU 工作，不碰网络。

---

## 4. 与评论／点赞／宠物的衔接设计

现状四套身份互不打通（评论 email_hash／点赞 ip_hash／宠物 visitor_hash／admin 单例），三套匿名 hash **目前**同由 `LIKE_SALT` 派生但输出空间互不相通——这是隐私设计意图（v2 起三者改用各自独立的密钥，见 §7 密钥分离）。登录衔接按**证据强度分层**打通：verified email＞pet_vid 持有＞ip（不合并）。

**v2 的两处口径调整**：① 合并**不再全部发生在登录时**——只有"provider 已验证的事实"（如 email_hash link）在 `login_or_register` 单事务内自动建立，凡是要动**既有数据归属**的动作（认领历史评论、并入宠物记忆）一律改为用户在 `/auth/me` 显式确认后执行（D13）；② 幂等仍由 `uq_identity_links_kind_hash` 兜底，但认领**不再是不可逆的**（links 可撤销＋admin 可改绑，§2.1／§4.4）。

### 4.1 评论：用户确认后认领＋admin 授予免审（v2 改）

- **回溯认领：v2 改为"候选列表＋用户显式确认"（D13，修复身份冒用）**。v1 的认领是**无条件、全量、每次登录都跑**的 UPDATE，而匿名评论的 email **从来没有被验证过**——任何人都可以拿受害者的邮箱到处发评论，受害者一登录，这些评论就自动变成"他本人发的"，还挂上他的头像、昵称与 verified 标识。这是把陌生人的言论安在用户头上，属于必须由用户本人拍板的事。改法：
  - 登录时**只建立 link、不改评论归属**：若 `email_verified==true`，计算 email_hash → `INSERT visitor_identity_links(kind='email_hash', source='user_confirm')`（这一步仍是自动的，因为它只表示"这个邮箱归我"，是 provider 已验证的事实）。
  - 认领本身走新端点 `GET /api/auth/me/claimable` 列出候选（文章标题、时间、正文摘要 120 字），用户在 `/auth/me` 勾选或"全部认领"后 `POST /api/auth/me/claim` 才执行 UPDATE。
  - **单次认领上限 200 条**，超出分批；每次认领写 `event_log(type='visitor.claim')`。
  - 被认领的评论**保留原 `who` 快照**（新增 `claimed_who` 列存原始自报昵称）并标记来源 `claim_source='email_match'`，前端在这类评论上显示"由邮箱匹配认领"的弱提示——让读者能分辨"当时自报的名字"与"现在的账户名"。
  - admin 侧提供**一键撤销**：撤销 link 的同时把 `visitor_account_id` 批量回退 NULL（§2.1 links 的连带效应）。
  - UNIQUE 冲突且属他账户 → 拒绝认领、写 event_log、评论保持匿名（不回滚其余步骤）；用户可走 §4.4 的申诉／admin 改绑路径。
- **登录发评论**：`who`＝account.name 快照、`email_hash`＝account.email_hash 快照、`visitor_account_id` 落库；前端免填昵称／邮箱。schema 层因 `extra="forbid"`，把 `CommentCreate` 的 who／email 改 Optional＋服务端规则：匿名请求两者必填（缺→422），登录请求忽略入参、用账户快照覆盖——单端点、向后兼容。
- **免审核：v2 降级为 admin 手动授予（D14，修复垃圾评论直通车）**。v1 的"≥2 条 approved 自动授予"可以被**预先养成**：任何人先匿名用自备邮箱发两条人畜无害的评论、等站长审核通过，再用同一邮箱走 magic link 登录、认领一次，就白拿到免审直发权——整个过程零成本、可批量。更糟的是 v1 声称的兜底"链接数／长度启发式"在现有代码里**根本不存在**（`services/comments.py` 只有 `create_pending`，没有任何内容检查），等于免审之后完全没有第二道闸。改法：
  - `auto_approve` 只能由 admin 在后台**手动授予**（`auto_approve_by='admin'`），默认 FALSE，可随时撤销＋用现有 `bulk_set_status` 批量回收。
  - 若未来要恢复自动授予，前置条件写死两条：① 只统计**创建时就带 `visitor_account_id` 且 `created_at > account.created_at`** 的 approved 评论（即"登录后本人发的"，无法用匿名评论预先养成）；② 内容启发式**先真正实现**再谈自动。两条不齐不得自动授予。
  - **v2：补账户维度限流** `rl:comment:acct:{id}` 10 条/小时。现状只有 `rl:comment:{ip}` 3 次/分，一个登录用户切换移动网络换 IP 即可无限发；有了免审通道，这个缺口必须堵上。IP 限流保持不变，两层同时生效。
  - **v2：免审评论的通知降噪**。现有实现**每条评论都给站长发一封通知邮件**，免审之后仍逐条发信会让站长邮箱不可用。改为：待审评论仍即时发信（需要站长动作）；免审评论**聚合发送**（按小时窗口合并成一封摘要，窗口内无新评论则不发）。
- **显示**：读接口 `LEFT JOIN visitor_accounts` 取 live name／avatar_url（改名换头像旧评论跟随）；账户删除后 `visitor_account_id` 置 NULL，自动回落 who 快照。`PublicCommentItem` 增可选 `avatar_url`／`verified` 字段。
- **v2：展示层防冒充**。`avatar_url` 直接取自 provider 并被前端当 `img src` 渲染、`PATCH /auth/me` 的 name 没有任何保留词校验——访客可以把显示名改成站长同名、配上头像和 verified 标识，在评论区**冒充站长**。三条处置：
  - **头像**：只接受 `https` scheme 且 host ∈ 白名单（`avatars.githubusercontent.com`、`*.googleusercontent.com`），其余一律置 NULL 回落默认头像（归一化规则见 §2.1.1）。后端代理缓存不做，理由见 §10.7。
  - **显示名**：保留词校验（站长昵称、`admin`／`站长`／`官方`／`管理员` 及其常见变体），并对站长昵称做**相似度校验**（去除空白／大小写／同形字后比对）；命中一律 422，提示换一个。改名同样受限流（`rl:rename:acct:{id}` 3 次/天）。
  - **verified 文案**：前端标识改为**"已验证邮箱"**而非裸的"verified"——后者极易被读成"官方认证"。admin 回复继续用 `actor='admin'` 的独立样式（不同底色＋"站长"角标）与访客评论区分，这是唯一的官方身份标识。

### 4.2 点赞：只向前合并，绝不回溯

- **历史匿名赞（ip_hash 键）不做任何 UPDATE**——ip 不是个人证据（NAT／办公网），回溯会把他人行为并入账户并破坏 `(post_id, ip_hash, day)` 去重语义。**此条为硬约束。**
- **登录后点赞**：`likes.record_like` 加账户分支——写 `visitor_account_id`，`ON CONFLICT` 用新部分唯一索引 `(post_id, visitor_account_id)`，语义变为"每帖一人一赞、无 day 维度、跨设备幂等"。匿名路径完全不动。
- **~~收敛重复（可选优化）~~：v2 删除此优化，且写死为不得再引入**。v1 建议"登录点赞时顺带查当日 `(post_id, ip_hash, day)`，已存在则跳过插入"——这与 §1.2／§7 写死的"**ip 永不用于身份合并**"**直接冲突**：在 NAT／办公网／校园网下，它会把**同网他人**今天的匿名赞当成"我已经赞过了"，静默吞掉登录用户的真实点赞，而用户完全看不出发生了什么。服务端**绝不跨身份读取 ip_hash**。
  - 代价：同一人登录前匿名赞过、登录后再赞同一篇，计数会是 2。这是事件累计语义的固有结果，**接受**（§10.2）。
  - 若确实想要观感上的收敛，只在**前端本地态**做（本地记过"我赞过这篇"就不再显示未赞态），不涉及任何跨身份的服务端查询。
- **前端可感知**：登录态下列表／详情接口可返回 `liked_by_me`（按 account 查，跨设备一致），替代现在的纯本地乐观态。

### 4.3 宠物：canonical profile＋指针切换，不搬运归档

关键约束：服务端只存 `visitor_hash`＝HMAC(vid)[:16]，**vid 原文不可逆推、不可重发回 cookie**。因此换设备恢复记忆的唯一正确路径是**解析优先级切换**，而非改写 cookie。

- **解析顺序改动**（`summon`／`config` 等入口）：有 `visitor_session` 且 `account.pet_visitor_hash` 非空 → 一律用 canonical hash；否则维持 `ensure_signed_vid(cookie)` 现逻辑。`pet_vid` cookie 继续下发（登出后回退匿名身份）。
- **v2：合并不再在登录时自动发生（D13，修复高危身份冒用）**。认领宠物记忆的唯一凭据是 `pet_vid` cookie，而它 `httponly=False`（方案自己承认）——一次 XSS 或一次 cookie 注入，攻击者就能把受害者的 canonical profile 连同全部对话历史并进自己账户；更糟的是 `uq_identity_links_kind_hash` 让**抢注不可逆**，受害者本人此后永远认领不回自己的记忆。宠物聊天记录是全站最私密的数据，不能由一个 JS 可读的 cookie 单独决定归属。改法：
  - 登录时**只探测、不合并**：算出 device_hash，若它可被合并则在 `/auth/me` 与宠物面板上出一个**显式确认入口**——"把这台设备的宠物记忆并入账户"按钮，附带可辨识信息（首次互动时间、互动次数、最近话题标签），让用户确认这确实是自己的记忆。
  - 用户点按钮 → `POST /api/pet/merge-device`（需登录＋Origin 校验）才执行下面的 a/b/c。写 link 时记 `source='user_confirm'`＋`claimed_ip`／`claimed_ua` 审计列。
  - 提供**解绑路径**：用户可在 `/auth/me` 解绑任一 pet_vid link（DELETE 该行；若是 canonical 则同时置空 `pet_visitor_hash`）；admin 侧有对应的纠纷处理入口。
- **v2：合并的输入必须是签名 cookie，不接受任何兜底**（修复"ip 桶被当作 pet_vid 认领"）。现有 `services/pet_identity.py::visitor_hash_from_parts()` 在没有 cookie 时会**兜底返回 `ip_hash(ip)[:16]`**（`/pet/forget` 现在就是这么用的）。合并路径若图省事复用这个 helper 取 device_hash，账户就会把**一个 NAT 出口 IP 桶**当作 pet_vid 认领下来，此后同网所有无 cookie 访客都在读写这份 canonical 记忆——"ip 绝不合并"这条硬约束就从代码保证退化成了口头约定。写死三条：
  - 合并路径**只接受 `verify_vid()` 成功**的签名 cookie 得到的 `hash_vid(vid)`，**不得调用 `visitor_hash_from_parts()`**；
  - 无 cookie／签名不合法 → **跳过合并**（不新建 vid、不兜底、不报错，只是没有可合并项）；
  - 写 links 前**断言** hash 来源为 vid（代码层加显式断言或独立函数签名区分，让违反在测试里就炸，而不是上线后靠人记得）。
- **合并动作本身**（用户确认后执行），取当前设备 pet_vid → device_hash：
  - a) 账户无 canonical（首次绑定）：INSERT link(kind='pet_vid')，`SET pet_visitor_hash=device_hash`。当前 profile 原地成为账户记忆，**零拷贝**。
  - b) device_hash == canonical：no-op。
  - c) 换设备（device_hash ≠ canonical）：登录会话生效后 summon 自动走 canonical，新设备立即恢复全部记忆。用户确认后 INSERT device_hash 进 links（记账＋防他账户认领）；若新设备 profile `interaction_count>0`，做**字段级合并**进 canonical：interaction_count 相加、interest_tags／recent_post_ids 按 `_append_unique` 语义去重合并（cap 12/10）、`extra_json.tag_counts` 相加、last_interaction_at 取 max、species 以 canonical 为准；合并后**必须走 `build_memory_summary` 重建**（两份规则拼装文本直接拼接会超 500 上限且语义重复）；然后 DELETE 次 profile 行＋清次 hash 的 Redis `pet:ctx:*`（防"换设备后宠物接着别的对话说话"串台）。
  - d) **pet_message 永不迁移；v2 收紧聚合口径**：查询"账户宠物历史"只按 **canonical** —— `pet_message WHERE visitor_hash = account.pet_visitor_hash`。v1 写的"按 links 集合聚合"意味着**一次 pet_vid 抢注就能读走对方全部历史对话**，把一个弱凭据的影响面从"未来"扩大到"全部过去"。旧设备的历史因此在合并后**不可读**（记忆已通过字段级合并进入 canonical profile，逐条消息不再回溯展示）——这是有意的取舍，见 §10.8。
- **登出**：回退 cookie 匿名身份（旧 device_hash profile 已删则 touch 重建空档，可接受）。
- **`/pet/forget` 登录态语义**：必须同时 DELETE 该账户全部 `kind='pet_vid'` links＋置空 `pet_visitor_hash`，否则"忘记我"后下次登录记忆复活（GDPR 观感极差）。
- **v2：归档保留期不再是"待定项"**。v1 把"账户删除时 pet_message 是否连删"留作待定，等于把一个 GDPR 问题挂在空中。现在写死：
  - `DELETE /api/auth/me`（账户删除）→ **连带删除** canonical 及全部已认领 hash 下的 `pet_message` 归档。用户删号就是要清干净，"保留归档"没有可辩护的理由。
  - 匿名态 `/pet/forget` 维持现语义（删 profile，归档按下面的保留期自然过期）。
  - **保留期写死**：`pet_message` 归档 **180 天**滚动清理；`visitor_magic_links` 已消费或已过期行 **7 天**后删除（其中含 email＋IP＋UA）；OAuth state 键靠 Redis TTL 600s 自然消失；`event_log` 中的 claim 记录 **365 天**。全部挂 `workers/tasks/housekeeping.py`，**每日**执行，不再是"未定义节奏"。

### 4.4 边界情况与并发

| 场景 | 处理 |
|------|------|
| 两设备同时登录同一账户 | 后到的 link INSERT 冲突：已属本账户＝视为成功（幂等）；属他人＝跳过该项合并，其余照常 |
| A／B 两账户抢同一 device_hash | `uq_identity_links_kind_hash` 唯一仲裁，后到者跳过宠物合并、不回滚事务其它步骤；**v2**：合并已需用户确认，抢注窗口大幅收窄，且可解绑 |
| email_hash 已被他账户认领 | 拒绝认领＋event_log，评论保持匿名（防二次认领；首次抢注由"只信 verified email"防） |
| **v2：同一人先 GitHub 后 Google（同一 verified email）** | 得到两个账户，先到者持有 email_hash link。后到账户在 `/auth/me` 看到"该邮箱的历史评论已被另一账户认领"提示＋**申诉入口**；admin 通过 `POST /api/admin/visitors/{id}/rebind-email` **改绑**（原 link 物理 DELETE＋原账户已认领评论回退 NULL＋新账户重新认领），全过程写 event_log。自助跨 provider 互绑仍不做（§10.9） |
| GitHub 无 verified email | 可登录，`email_verified=False`，不做评论认领；后续版本可加"补充验证邮箱"流 |
| 用户在授权页缩减 GitHub scope | 换码响应校验 scope 含 user:email，缺失 → `error=provider` |
| 账户 `status='blocked'` | **v2**：立即清空该账户全部会话键＋写入拒绝名单；再次登录直接 302 `/login?error=blocked`，不签发会话；`current_visitor_optional` 返回 None。注意 blocked ≠ 禁言（§2.2） |
| **v2：pet_vid 无签名 cookie（含 `/pet/forget` 那条兜底路径）** | 合并侧一律跳过，绝不用 `ip_hash` 兜底充当 device_hash（§4.3） |
| **v2：OAuth state cookie 缺失但 Redis 命中** | 视为登录 CSRF 攻击，302 `/login?error=state`＋记 warn 日志（正常用户不会缺这个 cookie） |
| 所有 claim 结果 | 写 `event_log(type='visitor.claim', meta={kind, result})` 供 admin 审计 |

---

## 5. API 端点清单

全部挂在 public router（前缀 `/api`），新文件 `backend/app/routers/public/auth.py`。admin auth 在 `/api/admin/auth` 下，无路径冲突。

| 方法 | 路径 | 入参 | 出参 | 限流／说明 |
|------|------|------|------|-----------|
| POST | `/api/auth/magic-link` | body `{email: EmailStr, next?: str}` | `202 {}`（恒定响应，防枚举） | **v2**：`rl:vmlink:{email}` 3 次/时 ＋ `rl:vmlink:ip:{ip}` 5 次/时 ＋ 全局日**软**阈值（告警不拒）；等时响应 |
| POST | `/api/auth/magic-link/verify` | body `{token: str}` | `200 {user, next, claimable_count}` ＋ Set-Cookie；`401 {error:"expired"}` | 原子一次性消费；5 次/分/IP；响应头 `Referrer-Policy: no-referrer` |
| GET | `/api/auth/github/login` | query `next?` | `302` → GitHub 授权页 ＋ Set-Cookie `oauth_state` | 生成 state＋PKCE 存 Redis（TTL 600s）＋**v2 下发 state cookie** |
| GET | `/api/auth/github/callback` | query `code, state` ＋ cookie `oauth_state` | `302` → next 或 `/login?error=…` ＋ Set-Cookie | **v2**：state 三向校验（Redis GETDEL＋cookie 双提交＋provider 匹配）；换码＋/user＋/user/emails |
| GET | `/api/auth/google/login` | query `next?` | `302` → Google 授权页 ＋ Set-Cookie `oauth_state` | state＋nonce＋PKCE＋**v2 state cookie** |
| GET | `/api/auth/google/callback` | query `code, state` ＋ cookie `oauth_state` | `302` → next 或 `/login?error=…` ＋ Set-Cookie | **v2**：state 三向校验；id_token 验签（异步 JWKS＋缓存）＋iss/aud/exp/iat/azp/nonce |
| GET | `/api/auth/me` | cookie | `200 {user: {id, name, avatar_url, provider, email?, auto_approve, sessions_count, pet_merge_candidate?} \| null}` | 未登录返回 `{user: null}`（不 401，免控制台噪音）；滚动续期触发点；**v2** 增活跃会话数与待确认合并项 |
| PATCH | `/api/auth/me` | body `{name: str(1..64)}` | `200 {user}` | 需登录；**v2** 保留词／相似度校验＋`rl:rename:acct:{id}` 3 次/天＋Origin 校验 |
| **GET** | **`/api/auth/me/claimable`**（v2） | cookie | `200 {items: [{id, post_title, created_at, excerpt}], total}` | **M1**；列出可认领的历史匿名评论候选，不产生任何副作用 |
| **POST** | **`/api/auth/me/claim`**（v2） | body `{comment_ids: [int] \| "all"}` | `200 {claimed: n}` | **M1**；用户显式确认才改归属；单次上限 200；写 event_log |
| **GET** | **`/api/auth/me/export`**（v2） | cookie | `200 {account, links, comments, likes, pet_profile, pet_messages}` | **M1**；GDPR 数据导出，JSON；`rl:export:acct:{id}` 2 次/天 |
| **DELETE** | **`/api/auth/me`**（v2） | body `{confirm: true}` | `204` ＋ 清 cookie | **M1**；级联删账户＋links＋全部会话键＋pet profile 与归档；评论按 `ON DELETE SET NULL` 退回匿名（who 快照仍在）；写 event_log |
| **POST** | **`/api/auth/logout-all`**（v2） | cookie | `204` ＋ 清 cookie | 按 `visitor:sess:acct:{id}` 反向索引 DEL 全部会话 |
| **POST** | **`/api/pet/merge-device`**（v2） | cookie ＋ `pet_vid` | `200 {merged: bool}` | **M4**；用户显式确认才合并宠物记忆（§4.3）；只接受 `verify_vid()` 通过的 cookie |
| **DELETE** | **`/api/auth/me/links/{id}`**（v2） | cookie | `204` | 解绑 pet_vid／email_hash link＋连带回退（§2.1） |
| POST | `/api/auth/logout` | cookie | `204` ＋ 清 cookie | DEL Redis 键＋移出反向索引 |

新增 admin 端点（v2）：

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/admin/visitors/{id}/auto-approve` | 手动授予／撤销免审（D14）；撤销时可选批量回收该账户评论 |
| POST | `/api/admin/visitors/{id}/block` | 置 blocked：清会话＋写拒绝名单（§2.2） |
| POST | `/api/admin/visitors/{id}/rebind-email` | email_hash link 改绑（§4.4 冲突场景） |

既有端点行为变化（路径不变）：

| 端点 | 变化 |
|------|------|
| POST `/api/posts/{post_id}/comments`（**v2 修正路径**：实际实现是 `{post_id}` 不是 `{slug}`，见 `routers/public/comments.py`） | `who`／`email` 变 Optional：匿名必填（缺→422）；登录态忽略入参、写账户快照＋`visitor_account_id`；`auto_approve` 账户直接 `approved`；**v2** 增 `rl:comment:acct:{id}` 10 条/时＋Origin 校验；免审评论走聚合通知 |
| GET 评论列表 | item 增可选 `avatar_url`／`verified`（文案"已验证邮箱"）／`claim_source`；LEFT JOIN 取 live name |
| POST `/api/posts/{post_id}/like`（**v2 修正路径**同上） | 登录态走 `(post_id, account)` 幂等分支；响应增 `liked_by_me`；**不做**任何 ip_hash 收敛查询（§4.2） |
| GET 文章详情／列表 | 登录态返回 `liked_by_me`（可选，M4） |
| `/api/pet/summon`／`config` 等 | visitor_hash 解析优先级：session canonical＞cookie |
| `/api/pet/forget` | 登录态额外解绑 links＋清 canonical 指针 |

---

## 6. 前端改动面清单

前后端同域：生产 `wyzz973.cc` 同源；dev 下 vite 已把 `/api` 代理到 51820，OAuth 回调填 `http://localhost:5173/api/auth/...` 走代理，与生产同构。cookie 同源自动携带，fetch 无需改 credentials 配置（同源默认带）。

1. **全局会话态**：应用启动调一次 `GET /api/auth/me`，结果放全局 store（`user | null`）；OAuth 302 落地／magic link 兑换成功后刷新之。
2. **登录页 `/login`**：邮箱输入框＋"发送登录链接"按钮（提交后进"查收邮件"态）；GitHub／Google 两个按钮（`location.href` 全页跳转，**不是** fetch）；读取 `?error=` 短错误码展示友好文案（state 过期→"登录超时，请重试"等）。
3. **兑换页 `/auth/verify`**：**挂载第一件事是 `history.replaceState` 抹掉 query**，token 转存内存变量（v2，防 Referer／历史泄露）→ 展示"继续登录"按钮 → 点击后 POST verify → 成功跳 next、失败展示"链接已失效，重新发送"。该页不加载任何第三方资源。
4. **导航栏**：未登录显示"登录"入口（携带当前路径作 next）；已登录显示头像＋名字下拉（改名、登出、**登出全部设备**、账户设置）。
5. **账户页 `/auth/me`（v2 新增，M1 交付）**：这是所有显式确认与自助操作的落点——
   - **待认领的历史评论**：候选列表（文章标题／时间／摘要）＋逐条勾选或"全部认领"，清楚说明"认领后这些评论将显示为你的账户身份"；
   - **待合并的宠物记忆**：显示该设备档案的可辨识信息（首次互动、互动次数、最近话题），"并入账户"按钮；
   - **已绑定的身份**：links 列表＋解绑按钮（含 email_hash 被他人占用时的申诉入口）；
   - **数据与隐私**：导出（JSON 下载）、删除账户（二次确认，说明连带删除范围）、活跃会话数＋登出全部设备。
6. **评论区**：登录态隐藏昵称／邮箱输入框，显示"以 {name} 的身份评论"＋头像；`auto_approve` 账户显示"评论将直接发布"，否则维持"待审核"提示；列表渲染 avatar_url／**"已验证邮箱"**标识（v2 文案，不用裸的 verified）；被认领评论显示弱提示"由邮箱匹配认领"；未登录时表单原样不动（向后兼容）。
7. **点赞按钮**：登录态用接口返回的 `liked_by_me` 替代本地乐观态（跨设备一致）；未登录行为不变。若需要"登录前后重复计数"的观感收敛，**只在前端本地态做**（v2，§4.2）。
8. **宠物**：登录后记忆跟随账户（后端解析切换）；**v2 增一处 UI**——检测到本设备有可合并档案时，在宠物面板出一次性的确认卡片（同 `/auth/me` 的合并入口），用户不点就永不合并。可选彩蛋：宠物问候语带账户 name。
9. **登录页隐私说明（v2）**：登录按钮下方必须写明——"登录后，你的评论（含你确认认领的历史评论）将与该邮箱账户关联；你可以随时导出或删除账户数据。"这是 §4.1 认领与 §7 隐私边界的用户侧告知，不是可选文案。
10. **错误与降级**：所有登录入口在 `/api/auth/me` 网络失败时静默降级为匿名态，不阻塞页面。

---

## 7. 安全与隐私

研究 security 清单逐项落位：

| 项 | 落位 |
|----|------|
| state 校验 | `token_urlsafe(32)`；Redis 存 `sha256(state)→{provider,next,nonce,verifier}`，TTL 600s，GETDEL 一次性；**v2 追加 `oauth_state` httpOnly cookie 双提交＋provider 匹配，三向一致才继续**（D11，§3.0）；任一不符 302 `/login?error=state` |
| PKCE S256 | 两家全开，confidential client 也开（防授权码注入）；verifier 随 state 存 Redis，不放 cookie（§3.0） |
| nonce | 仅 Google：随授权请求发送、校验 id_token.nonce 与 Redis 值一致，防重放；GitHub 无此机制，靠 state＋PKCE（§3.3） |
| 开放重定向 | next 只收站内相对路径（单 `/` 开头，拒 `//`、`/\`、绝对 URL、编码绕过）；redirect_uri 服务端硬编码（§3.0） |
| email_verified | Google 必须 `email_verified==true` 才用于认领；GitHub 只取 primary＋verified；拿不到则可登录但不认领（§4.1、§4.4）——防"用未验证他人邮箱冒领历史评论"的抢注 |
| 唯一键 | `(provider, provider_id)`：Google sub、GitHub 数字 id、邮箱 lower(email)；email 永不当跨 provider 合并键；跨 provider 合并留给未来"登录态手动绑定" |
| token 不落前端 | provider token 只存在回调处理内存中，取完即弃（不入库、不进日志）；绝不进 302 的 query／fragment；自家会话走 httpOnly cookie（D4） |
| id_token 校验 | **v2**：httpx 异步拉 JWKS（URL 硬编码）＋进程内 TTL 缓存＋stale-while-error 降级，PyJWT 只做纯 CPU 验签（**不用同步阻塞的 PyJWKClient**）；校验 iss／aud／exp／**iat**／**azp**（60s 偏移）＋nonce；GitHub 换码响应校验 scope 含 user:email（§3.2／3.3） |
| 密钥分离 | **v2**：`EMAIL_HASH_PEPPER`（邮箱哈希，HMAC）／`PET_VID_KEY`（vid 签名）／`like_salt`（仅 ip_hash）三把独立密钥，任何一把都不得复用；新增哈希用途必须配新 key（D12） |
| secret 管理 | 四个 client id/secret 走 env（pydantic SecretStr），不进 git、不进前端 bundle |
| 节流 | **v2**：magic-link 三层（3 次/时/邮箱 ＋ 5 次/时/IP ＋ 全局日软阈值告警）；verify 5 次/分/IP；评论 3 次/分/IP ＋ 10 条/时/账户；改名 3 次/天/账户；导出 2 次/天/账户；OAuth login/callback 复用 login_lockout 思路按 IP 节流；错误只回短码 |
| 会话轮换 | 登录即发全新 session token；SameSite 用 **Lax** 而非 Strict（Strict 会导致 OAuth 302 回来首个请求不带 cookie，登录态闪断） |
| 会话寿命 | **v2**：30 天滚动 ＋ **180 天绝对上限**（超过强制重新认证）；反向索引支撑 logout-all；blocked 即时清空全部会话（§2.2） |
| CSRF | **v2 两层**：① 会话 cookie `SameSite=Lax`＋prod 加 `__Host-` 前缀（锁死 `Secure`／`Path=/`／无 `Domain`，子域无法写入）；② **所有携带 `visitor_session` 的写请求（POST／PATCH／DELETE）强制校验来源**——`Sec-Fetch-Site ∈ {same-origin, same-site}`，或 `Origin` 属于自站白名单（与 `cors_origins` **分开**维护，不随 CORS 配置扩容而放宽）；两者都缺失或跨站一律 **403**。单靠 SameSite 一层的问题：项目 CORS 已是 `allow_credentials=True` ＋ 可配置 origin 列表（`app/main.py`），一旦有人把 staging／子域加进 `cors_origins`、或某处为兼容把 cookie 调成 `SameSite=None`，全部 cookie 认证的写操作立刻裸奔 |
| OAuth 回调的 CSRF | callback 是从 provider 302 回来的跨站 GET，**不适用** Origin 白名单；其防线是 state 三向校验（上方 state 行） |

补充风险与对策（衔接研究 risks 逐项）：

- **v2：密钥分离——`like_salt` 停止一钥多用（D12，修复高危）**。v1 把 `email_hash`／`ip_hash`／`visitor_hash`／`pet_vid` 签名**全部**挂在同一个 `like_salt` 上，而这把钥匙的强度只要求 `min_length=16`（`config.py`），并且新表还打算在**同一行**里同时存 email 明文和它的摘要——等于直接交出一对(明文, 摘要)供离线爆破。一旦爆出 `like_salt`，攻击者可以：反解全站 `ip_hash`（IPv4 只有 2^32，穷举是分钟级）、字典反解**所有历史评论**的邮箱、**伪造任意 `pet_vid` 签名**（因为它同时是 HMAC 密钥）。处置：
  - 新增 **`EMAIL_HASH_PEPPER`**（≥32 字节随机，独立 env，`SecretStr`），邮箱哈希改 **`HMAC-SHA256(pepper, lower(email))`**，不再是字符串拼接 sha256；
  - 新增 **`PET_VID_KEY`**（≥32 字节随机，独立 env）作 `pet_vid` 签名密钥，`services/pet_identity.py::_salt()` 改读它；
  - `like_salt` 只保留 `ip_hash`／点赞去重这一个用途，配置注释里写明其余用途已迁出；
  - 三把钥匙**任何一把都不得再被复用**，新增 hash 用途必须配新 key——这是本方案的硬约束。
- **v2：密钥迁移与"`like_salt` 不可轮换"的坦白（修复 `salt_version` 假安全感）**。v1 用一个 `salt_version` 列制造了"可以轮换"的错觉，但事实是：`comments.email_hash`／`like_events.ip_hash` 既没有版本列、也没有明文可重算，一旦真轮换 `like_salt`，存量匿名评论**永远认领不回**、点赞去重语义断裂、所有 `pet_vid` 签名同时失效（等于全站宠物记忆一次性清零）。而 v1 §7 写的"用旧 salt 重算"方向本身就是反的（要重算成新 salt 才有意义）。处置：
  - 删除 `salt_version` 列（§2.1）；
  - 在 `config.py` 注释与运维文档里**明确声明 `like_salt` 不可轮换**（要换只能接受上述全部后果，属于一次数据事件而非配置变更）；
  - 可轮换性只由新的 `EMAIL_HASH_PEPPER` 承担，机制是**双写过渡**：`email_hash`（新 pepper）与 `email_hash_legacy`（旧 like_salt 口径，用于匹配历史 `comments.email_hash`）并存一个周期，认领查询两列都查；未来若轮换 pepper，同样走"新旧两列并存一个周期→回填→退役旧列"，不靠版本号猜。
  - `PET_VID_KEY` 首次启用时，存量 `pet_vid` 签名会全部失效（老 cookie 验签不过 → 视为新访客）。这是一次性的、**有意接受**的代价，选在 M1 上线（宠物合并尚未启用、影响最小）时一并切换，见 §10.1。
- **pet_vid cookie `httponly=False`**：XSS 可窃取 vid；匿名时代低危，绑定后升级为"污染他人账户宠物长期记忆／注入误导上下文进 prompt"。对策：绑定后 canonical 解析**以 httpOnly 的 visitor_session 为准**，pet_vid 降级为未登录兜底；`visitor_session` 严禁 httponly=False；**v2 追加**：合并需用户显式确认（§4.3）、历史查询只按 canonical、links 有审计列与解绑路径——把"cookie 泄露＝永久失去记忆归属"降为"cookie 泄露＝可被察觉且可撤销"。
- **visitor_hash 仅 16 hex（64bit 截断）**：作匿名 key 够用；作绑定 key 后碰撞／穷举价值上升。本站体量下 64bit 生日界实际风险可接受（记录决策，见 §10.10）；links 表 hash_value 预留 64 长度，未来 pet 侧若升全长 hash 可平滑迁移。
- **auto_approve＝垃圾评论直通车**：v2 已把它从"自动授予"降级为 **admin 手动授予**（D14、§4.1），并补账户维度限流；免审仍可一键撤销＋`bulk_set_status` 批量回收。**不再声称存在"链接数／长度启发式"**——代码里没有这东西，这类兜底属 §10.3 明确不做。
- **v2：隐私边界的诚实表述**。必须承认：新表**实质改变了**现有"评论只存 email_hash"的匿名承诺——登录发评论后 `comments.visitor_account_id → visitor_accounts` 是一跳直连的实名映射，被认领的历史匿名评论同样被追溯实名化。v1 只在此处一句"email 原文仅存于 visitor_accounts（实名语义）"带过，不足以支撑这个改变。处置三条：
  - **加密存储**：email 原文改 `email_enc`（`secret_box`）＋只留 `email_domain` 明文（§2.1），数据库快照泄露不再等于读者邮箱名单泄露；
  - **明确告知**：登录页与隐私说明写清"登录后你的评论（含你确认认领的历史评论）将与邮箱账户关联"（§6.9）；
  - **给出退出选项**：认领是显式的、可以不做（D13），因此"只用昵称、不认领历史"天然可用；`/auth/me` 上把它写成一个明确选择而不是默认动作。
  - 其余不变：匿名用户体验零变化（不登录一切照旧）；magic link 表存 email 但 7 天清理；ip 永不用于身份合并；`/pet/forget` 登录态连带解绑（§4.3）。
- **数据清理（v2 给出具体数字与节奏）**：housekeeping **每日**执行——`visitor_magic_links` 已消费／过期行保留 7 天；`pet_message` 归档保留 180 天；`event_log` 的 claim 记录保留 365 天；过期 OAuth state 与会话键靠 Redis TTL 自然消失；admin 的 `magic_links` 顺手一并纳入。（`workers/tasks/housekeeping.py` 已有先例可挂。）

---

## 8. 分阶段实施计划

排序依据：依赖关系（基座先行）、外部凭证成本（M1 零凭证）、复杂度递增（GitHub 无 OIDC＜Google OIDC）、风险后置（宠物合并最难验收，放最后）。

### M1　账户基座＋邮箱 magic link＋评论衔接

- Migration 0022／0023；`services/visitor_session.py`（Redis session＋**反向索引＋绝对过期**）＋`deps.current_visitor(_optional)`＋**`require_same_origin`**；`services/visitor_auth.py`（login_or_register＋claim 事务骨架）。
- **v2 密钥分离先行**：`EMAIL_HASH_PEPPER`／`PET_VID_KEY` 两个新 env 与 `pet_identity` 改造必须**在 M1 一次做完**（此时宠物合并还没启用，`pet_vid` 签名失效的代价最小）。
- `services/visitor_magic_link.py`（issue/consume，照抄 magic_link.py）；`send_visitor_magic_link`；`routers/public/auth.py` 的 magic-link／verify／me／logout／**logout-all**。
- **v2：GDPR 端点进 M1**——`DELETE /api/auth/me`＋`GET /api/auth/me/export`＋housekeeping 保留期任务。理由：v1 通篇假设"账户删除存在"（§4.1 明写"账户删除后 visitor_account_id 置 NULL 自动回落匿名"）却没有该端点；一个收集邮箱的账户体系**不能先上线再补删除**，那期间收的每一条数据都是没有退出路径的。
- 评论衔接：schema 改 Optional＋账户快照＋**候选列表与显式认领**（`/auth/me/claimable`＋`/auth/me/claim`）；前端登录页／兑换页／导航态／**账户页 `/auth/me`**／评论区登录态。
- **理由**：全链路（token 生成／原子消费／SMTP＋ARQ／限流／防枚举）已在 admin 侧生产验证，零外部凭证即可端到端跑通并交付用户价值（评论免填＋认领）；把表结构、会话、claim 事务这三块地基在最简 provider 上打牢。
- 验收：dev 无 SMTP 时日志降级可走通；两浏览器同账户评论认领幂等；**删除账户后评论退回匿名且会话全失效**；**跨站 POST 被 403**；**会话超 180 天被拒**。

### M2　GitHub OAuth

- OAuth 共用组件（state **双提交 cookie**／PKCE／next 校验／Redis 临时态）＋GitHub 三个 HTTP 调用＋两个 App（dev／prod）凭证接入。
- **理由**：GitHub 无 id_token／nonce／验签，是最薄的 OAuth——用它先验证 302 状态机、Redis 临时态、错误路径；M3 只需在此骨架上加 OIDC 层。
- 验收：scope 缩减、state 过期、无 verified email 三条异常路径行为正确。

### M3　Google OIDC

- Google login／callback＋id_token 验签（**httpx 异步 JWKS＋TTL 缓存**，不用 PyJWKClient）＋nonce／iat／azp；consent screen 停留 Testing 直接上线（D10）。
- **理由**：复用 M2 骨架，增量只有 OIDC 校验层；Google 凭证配置项最多，放在 OAuth 骨架稳定之后。
- 验收：JWKS 拉取失败时走 stale 缓存、冷启动失败时 302 `error=provider` 且**不跳过验签**。

### M4　深度衔接与运营面

- 点赞账户去重分支＋`liked_by_me`（**不含**任何 ip_hash 收敛查询）；宠物 canonical 合并全流程（**用户显式确认入口**＋profile 字段级合并＋summary 重建＋ctx 清理＋forget 解绑＋解绑路径）；admin 面板的 auto_approve 授予／撤销、block、email 改绑三个入口；访客列表管理页；（可选）admin JWT 加 aud 加固。
- **理由**：这些都依赖"账户已稳定存在"且宠物合并是全案风险最高、最难验收的部分（并发、串台、记忆复活），放在会话与 OAuth 全部验证过之后。
- 注意：**housekeeping 保留期任务与 GDPR 端点已提前到 M1**，不在本阶段。

---

## 9. 用户需要自备的凭证清单

**Google（4 步）**

1. console.cloud.google.com 建（或复用）项目 → Google Auth Platform → Branding 填 App 名称、User support email、开发者联系邮箱；Audience 选 External。
2. 发布状态可停留 Testing：只请求 openid/email/profile 时任何 Google 用户都能登录、无需 test users、无 7 天过期、无 unverified 警告（官方 production-readiness 文档确认）；想去掉"测试中"观感可直接 Publish，基本 sign-in scope 不触发验证审核。
3. Clients → Create Client → Web application → Authorized redirect URIs 精确添加两条（scheme／尾斜杠严格一致）：`https://wyzz973.cc/api/auth/google/callback` 和 `http://localhost:5173/api/auth/google/callback`（dev 走 vite 代理；localhost 允许 http；同一 client 可挂多条 redirect URI，dev/prod 共用一个 client）。
4. 保存 client_id／client_secret → 后端 `.env`：`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`（SecretStr）；`.env.example` 加占位。

**GitHub（3 步）**

1. Settings → Developer settings → OAuth Apps → New OAuth App；因 OAuth App 只允许一个 callback URL，**建两个 App**：prod 版 Homepage=`https://wyzz973.cc`、callback=`https://wyzz973.cc/api/auth/github/callback`；dev 版 callback=`http://localhost:5173/api/auth/github/callback`。
2. 每个 App Generate a new client secret，两套凭证分别进 prod/dev 的 `.env`：`GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`。
3. 无审核流程；scope 不在 App 设置里配，授权 URL 动态传 `user:email` 即可；Device Flow 保持关闭。

**邮箱（M1，无新凭证）**：SMTP 配置沿用现有 `smtp_*` 环境变量（`.env.example` 已有模板）；dev 未配置时自动降级为日志输出，不阻塞开发。

---

## 10. 已知风险与取舍

本章记录**审查提出但本版明确不做**的事项，以及**已知会存在的残余风险**。写在这里不是遗漏，是有意的决定——实施者不得把其中任何一条当作"待优化项"自行补上，要改先改本章。

**10.1　`like_salt` 不可轮换；启用 `PET_VID_KEY` 会一次性作废存量宠物身份**
`comments.email_hash` 与 `like_events.ip_hash` 无明文可重算、无版本列，`like_salt` 事实上是**永久密钥**。方案不提供轮换机制，只在配置注释与运维文档写死这条约束。同时，把 `pet_vid` 签名迁到独立 `PET_VID_KEY` 会让所有存量签名 cookie 验签失败——老访客被当作新访客，匿名宠物档案变成孤儿行（由 180 天保留期自然清理）。**接受理由**：这是从"一钥多用的高危单点"走向"密钥分离"的必要一次性代价，且选在 M1（宠物合并尚未启用）执行时影响面最小；相比之下，继续用一把 ≥16 字符的钥匙同时保护 IP 哈希、邮箱哈希和身份签名，是不可接受的。

**10.2　登录前后的点赞会重复计数**
同一人匿名赞过、登录后再赞同一篇，计数为 2。**不修**——唯一的服务端修法是跨身份读 `ip_hash`，那会在 NAT 下静默吞掉真实用户的点赞（§4.2），错误的方向比多算一个赞严重得多。前端本地态可以做观感收敛。

**10.3　不做评论内容启发式反垃圾**
链接数／长度／相似度检测在现有代码里不存在，本版也不新建。**代价**：`auto_approve` 因此**不能自动授予**（D14），免审只能由 admin 手动开给信任的人。**接受理由**：一个博客的评论量级下，人工审核加白名单比维护一套误伤率不明的启发式更划算；把不存在的兜底写进方案（v1 的做法）才是真正的风险。

**10.4　账户体系必然削弱现有的评论匿名性**
`comments.visitor_account_id → visitor_accounts` 是一跳可达的实名映射，这是"登录后免填昵称／跨设备一致"这个需求的**固有代价**，无法在保留功能的前提下消除。已做的缓解：email 加密存储、只留域名明文、认领改显式确认、登录页明确告知、提供导出与删除（§7）。**残余风险**：拿到数据库＋应用密钥的攻击者可以把评论关联到邮箱。

**10.5　邮箱即账户：邮箱被盗＝账户被盗**
magic link 没有第二因素，token 会进入用户邮箱、浏览器历史（已用 `replaceState` 缓解）与邮件服务商的日志。**不做 TOTP／二次确认**——访客登录的价值就在于低摩擦，给博客读者加 2FA 是需求错配。缓解仅限于：token TTL 900s、一次性消费、`Referrer-Policy: no-referrer`、`logout-all`。

**10.6　不做验证码、设备指纹与行为风控**
包括审查建议的 UA 校验（**驳回**：UA 完全由攻击者控制，只拦老实脚本、误伤小众客户端，给防线虚假厚度）。限流只到 IP＋邮箱＋账户三个维度。**代价**：有决心的攻击者用代理池仍可绕过 magic-link 限流；`blocked` 只能封账户身份，封不住人（§2.2）。**接受理由**：个人博客的威胁模型下，这些手段的隐私成本与维护成本高于收益；真被打了再上 CDN 层的防护，而不是在应用里自建。

**10.7　头像不做后端代理缓存**
只做 scheme＋域名白名单（§4.1）。**残余风险**：读者浏览评论区时会向 `githubusercontent.com`／`googleusercontent.com` 发起请求，向第三方泄露读者 IP 与访问时间。**接受理由**：代理缓存要引入图片抓取、存储、刷新与 SSRF 防护一整套东西，收益（隐藏读者 IP）与成本明显不匹配；白名单已经挡住了"任意 URL 当 img src"的注入与冒充面。

**10.8　合并宠物记忆后，旧设备的逐条对话历史不再可读**
历史查询口径收紧为只按 canonical（§4.3d）。**代价**：换设备合并后，旧设备那段逐条消息在 UI 上不再回溯展示（画像、兴趣标签、互动次数已通过字段级合并保留）。**接受理由**：v1 的"按 links 集合聚合"意味着一次 `pet_vid` 抢注就能读走受害者**全部过去**的私密对话，把弱凭据的影响面从未来放大到历史——这个洞的严重性远超"看不到旧消息列表"的体验损失。

**10.9　不做自助的跨 provider 账户互绑**
同一人用 GitHub 和 Google 分别登录仍得到两个账户（延续 v1 非目标）。v2 只补了**兜底**：冲突时给出明确提示与申诉入口，admin 可手动改绑 email_hash（§4.4），使这个决策**不再不可逆**。**不做自助互绑的理由**：自动按 email 合并有预抢注风险，手动互绑 UI 需要一整套二次验证流程，与 v1 的规模不匹配。

**10.10　`visitor_hash` 只有 64 bit**
作为绑定键，碰撞与穷举的价值高于纯匿名时代。本站体量下生日界风险可接受；`links.hash_value` 预留 64 字符，未来升全长哈希可平滑迁移。

**10.11　`blocked` 不等于禁言**
被封账户仍可匿名评论、点赞、与宠物对话。真正的禁言需要内容审核或 IP 层能力，本方案不提供（见 10.6）。文档与 admin 面板必须写清这一点，避免站长误以为封号＝清场。

---

## 附：新增配置项汇总（config.py）

```
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (SecretStr)
GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET (SecretStr)
EMAIL_HASH_PEPPER (SecretStr, min_length=32)   # v2：邮箱哈希专用，HMAC key，绝不复用
PET_VID_KEY       (SecretStr, min_length=32)   # v2：pet_vid 签名专用，绝不复用
visitor_session_ttl_days: int = 30
visitor_session_absolute_days: int = 180       # v2：绝对寿命上限
oauth_state_ttl_seconds: int = 600
visitor_magic_link_daily_soft_cap: int = 200   # v2：软阈值，超过只告警不拒绝
visitor_magic_link_daily_hard_cap: int = 2000  # v2：熔断水位，触发必须告警
visitor_magic_link_ip_hourly: int = 5          # v2：per-IP 限流
comment_account_hourly: int = 10               # v2：账户维度评论限流
pet_message_retention_days: int = 180          # v2：归档保留期
visitor_magic_link_retention_days: int = 7     # v2：含 email/IP/UA，短保留
# 复用既有：magic_link_ttl、public_site_base_url、public_api_base_url、smtp_*
# like_salt：v2 起仅用于 ip_hash／点赞去重，且【不可轮换】（§10.1）
```
