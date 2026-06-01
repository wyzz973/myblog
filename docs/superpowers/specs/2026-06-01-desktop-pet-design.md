# 桌面宠物（Desktop Pet）· 设计文档

- **状态**：设计已与用户确认，待写实现计划
- **日期**：2026-06-01
- **作者**：用户 + Claude（brainstorming 协作）
- **目标产品**：把 MyBlog 的网页 ASCII 宠物抽离、重做成一个 **macOS 原生 Swift 桌面宠物**——浮于一切之上、按用户点选实时互动、能抓取桌面上下文（选区/截图/文档/拖文件）并经 LLM 回复，QQ 宠物风的全局 AI 伙伴。
- **承载仓库**：本设计文档暂存于 MyBlog 的 `desktop-pet` 分支归档；实际 Swift app 在设计获批后于 `~/Desktop/project/` 下**新建独立目录 + 独立 git 仓库**，不混入博客仓库。

---

## 1. 目标与定位

把现有"网页宠物"做成一个 **macOS 原生桌面伙伴**，同时是：

1. **陪伴**：可爱、会反应、会聊天，对点击/双击/拖拽/空闲做出表情和回复（忠于原作 27 只 ASCII 角色与人设）。
2. **助理**：浮于一切之上，被唤起时"看懂你正在看/选的内容"——任意 App 的选区、截图 OCR、整篇文档、拖进来的文件——作为上下文喂给 LLM。

**成功标准（v1）**：
- 一只透明置顶的 ASCII 宠物常驻桌面，点击有 LLM 流式回复、有完整 idle/手势行为。
- 能在"几乎任何 App"里抓取当前上下文（靠截图+OCR 兜底）并据此回答。
- 一个"统一 LLM 配置入口"，能方便地接入任意主流厂商（含本地模型与自定义 OpenAI 兼容端点）。
- 首次启动 gacha 掷出一只伙伴；可重 roll/更换。
- 苹果 HIG 级的外壳/气泡/面板/动效质感。

---

## 2. 背景：从什么抽离 + 复用地图

源系统 = MyBlog 的宠物子系统（FastAPI 后端 + React 前端 + Postgres/Redis）。它本就是照着桌面宠物 `clawd-on-desk` 做的网页版（见 `src/components/AsciiPet.jsx` 顶部注释），故"做成桌面应用"是认祖归宗。

抽离接缝清晰——一个**基础设施干净的核心** + 一圈**博客胶水**：

| 源资产 | 处置 |
|---|---|
| `backend/app/services/pet_gateway.py`（PROVIDER_REGISTRY + 有序 fallback + 流式） | **移植成 Swift**（行为规格） |
| `pet_adapters/anthropic.py`、`openai_compat.py` | 移植成 Swift 两个适配器 |
| `pet_prompt.py`（build_system/build_messages/infer_mode/_SafeFormatter） | 移植：prompt 组装 + 安全格式化 |
| `pet_defaults.py`（BASE_INSTRUCTION、28 人设、行为旋钮、模式模板） | 搬成 **JSON/数据资源** |
| `pet_usage.py`（token 估算、每模式预算/温度）、`pet_archive.py`（脱敏正则） | 移植成 Swift 纯函数 |
| `pet_context.py`（短期窗口）、`pet_profiles.py`（长期画像 background_summary） | 移植 + 改本地存储 |
| `schemas/pet.py`、`schemas/pet_species.py`（PetConfig/SummonRequest/PetMode/物种 DTO） | 移植成 Swift 模型 |
| `src/components/AsciiPet.jsx`（14 态状态机、手势、idle、SSE 气泡） | **重实现为 SwiftUI**（行为规格） |
| `PET_ATLAS.md` + alembic `0016_pet_species_seed` | 转成打包内 `species.json` |
| 访客身份/cookie/IP·UA、Redis 限流/缓存、Postgres、JWT、admin、integrations 加密、event_log、`Reader.jsx` 阅读场景 | **丢弃**，桌面端用本地单用户模型 + 桌面上下文替代 |

---

## 3. 范围（Scope）

### v1（本次实现目标）
- 透明置顶 + 点击穿透的 ASCII 宠物浮窗；14 态状态机 + 帧动画 + idle→哈欠→睡 + 桌面漫游。
- 全套手势（单/双/连点/长按/拖拽+多屏吸附）；菜单栏托盘；全局热键；开机自启；拖文件。
- 大脑（Swift 移植）：多 provider 注册表（数据驱动）+ 有序 fallback + `URLSession.bytes` 流式 + prompt 流水线 + 离线罐头话兜底。
- 统一 LLM 配置入口（master/detail）。
- 上下文捕获子系统 v1：选区(AX) + 剪贴板(合成 Cmd-C) + 拖文件 + 截图 OCR(万能兜底) + PDF + docx + 完整隐私层（三级权限、隐私模式、黑名单、无痕跳过、本地处理）。
- **AgentWatch 子系统**：实时探测 Claude Code / Codex 等编码 agent 状态（本地事件总线 + hook/notify 推送 + 文件/进程兜底），映射成宠物表情（juggling/conducting/building/notification/happy/error）+ 系统通知（等待批准/完成/出错），一键安装配置。
- 本地存储（SQLite）：对话归档 / 短期上下文 / 单用户画像 / 用量账本（本地 USD 成本）。
- gacha 首次掷骰 + 重 roll / 更换 / 图鉴收集视图。
- macOS Keychain 存密钥；Developer ID 签名 + 公证；Sparkle 自动更新。

### 非目标 / 后续（Phase 2+）
- 浏览器扩展（Defuddle/Readability 抓整篇文章——最稳但有安装/原生消息/分发摩擦）。
- Pages 文档、Word 结构化（表格）深抽取。
- macOS 26 结构化文档 OCR（RecognizeDocumentsRequest）一等公民化。
- App Intents / Apple Intelligence 屏上下文（等其真正发布再接）。
- Windows 版（PetKit 域逻辑可大部分复用，外壳重写）。
- 声音 / TTS / 矢量皮肤升级（架构预留皮肤接口）。

---

## 4. 总体架构

三层 Swift 工程，关注点彻底分离；核心域无 UI、可单测。

```
┌─ PetApp（AppKit 外壳 / 系统集成）────────────────────────┐
│ OverlayWindowController：NSPanel · 透明 · 无边框 · .floating  │
│   · canJoinAllSpaces · 点击穿透(ignoresMouseEvents 动态切换)  │
│ StatusItemController：菜单栏托盘                              │
│ GlobalHotkey：RegisterEventHotKey / NSEvent 全局监听          │
│ Lifecycle：开机自启 · 多屏定位 · 拖文件接收 · 权限引导        │
└──────────────────────────┬────────────────────────────────┘
┌─ PetUI（SwiftUI 视图，苹果 HIG 级）──────────┴──────────────┐
│ PetView(ASCII 精灵+动画) · SpeechBubble(打字机) · ChatInput  │
│ ProfileCard · SettingsScene(Providers/General/Privacy/...)   │
│ ProvidersConfigView(统一配置) · CollectionView(图鉴/gacha)   │
│ ConsentView(隐私同意) · ContextPreview(抓到的上下文确认)     │
└──────────────────────────┬────────────────────────────────┘
┌─ PetKit（核心域 · 无 UI · 可单测）────────────┴──────────────┐
│ Engine：14 态状态机 · 空闲计时 · 手势→动作 (@Observable)     │
│ Brain：ProviderRegistry · OpenAICompatAdapter/AnthropicAdapter│
│   · 有序 fallback · 流式(AsyncStream<SummonEvent>)           │
│   · PromptBuilder(BASE+persona+mode) · SafeFormatter         │
│ Species：物种目录(species.json) · GachaRoller(加权+pity)     │
│ Memory：ShortTermContext · Profile · Archive · UsageLedger   │
│   （SQLite via GRDB）· Sanitizer(脱敏护栏)                   │
│ Context：ContextCoordinator + 5 providers + 权限/同意/脱敏   │
│ AgentWatch：本地事件总线 · 每 agent 适配器 · 状态归一/通知   │
│ Secrets：Keychain 封装　Usage：token 估算 + 成本             │
└──────────────────────────────────────────────────────────────┘
```

**关键原则**：`PetKit` 不依赖 SwiftUI/AppKit——大脑、记忆、物种、上下文回落逻辑都能脱离界面单测。UI 通过 `@Observable` 的 `Engine` 订阅状态。这样大脑移植正确性用单测锁死，界面独立打磨。

**一次"点击 → 回复"的流动**：
1. 用户点宠物 → `PetView` 手势识别（单/双/连点/长按）。
2. `Engine` 置 `thinking` → 调 `Brain.summon(mode, message, context)`。
3. `ContextCoordinator` 按需附上当前场景（前台 App 名 / 可选选区或截图 OCR / 时间）。
4. `PromptBuilder` 组 system（人设 + 模式模板）+ 历史（短期窗口）。
5. `ProviderRegistry` 按序试 provider；`URLSession.bytes` 解析 SSE。
6. `AsyncStream<SummonEvent>` 逐字回吐 → `SpeechBubble` 打字机渲染，态 `thinking → happy`。
7. 收尾：`Memory` 写归档 + 短期窗口 + 用量；`Sanitizer` 脱敏后落 SQLite。
8. 全程失败 → 本地 `localLine()` 罐头话（离线可用）。

---

## 5. 宠物体验与外壳（PetApp + Engine + PetUI）

- **浮窗**：`NSPanel`（`.nonactivatingPanel` 风格，不抢焦点），`level = .floating`（或 `.statusBar`），`collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]`，透明背景、无标题栏、无阴影。`orderFrontRegardless()`。
- **点击穿透**：精灵命中区可交互，透明区域 `ignoresMouseEvents = true` 透到下层 App；进入/离开精灵时切换（或 ~60fps 光标命中测试）。诚实记录：`sharingType = .none` 只能挡旧版截屏 API，ScreenCaptureKit/Zoom/OBS 仍可见——UI 不承诺"录屏隐身"。
- **状态机**：移植 `AsciiPet.jsx` 的 14 态（idle/thinking/typing/building/happy/error/sleeping/yawning/startled/notification…）+ 2 帧呼吸动画 + `{E}` 眼睛字形替换 + 视线跟踪（鼠标移动）+ 60s idle→哈欠→睡、靠近惊醒。
- **手势**（移植 `handleClick` + pointer 逻辑）：单击=召唤说话；双击=戳一下；连点 4+=暴走甩动；长按 650ms=资料卡；拖拽=移动 + 多屏边缘吸附 mini。
- **桌面漫游**：v1 原生 idle 行为——沿屏幕边缘 / Dock 一带缓慢走动的动画（网页版没有）。
- **托盘 `NSStatusItem`**：显示/隐藏宠物、抓取当前内容、隐私模式开关、切换/重 roll 宠物、打开设置、退出。
- **全局热键**：唤起"抓取当前内容并对话"。
- 视觉到苹果 HIG 级（SF 字体、材质/vibrancy、弹簧动画）——最终视觉经 Stitch/Claude design 出稿（见配套 prompt 文档），本设计只定信息架构与行为。

---

## 6. 大脑（Swift 移植）

### 6.1 Provider 模型（数据驱动）
把源码硬编码的 `PROVIDER_REGISTRY` 迁成**数据**。一个 provider：

```
Provider {
  id, name,
  type: .openAICompat | .anthropic,
  baseURL, apiKeyRef(Keychain 句柄), org/headers?,
  models: [String], defaultModel,
  costInPerM, costOutPerM,
  extraBody: [String: Any],   // 厂商怪癖：deepseek 关思考 / Hunyuan 大小写
  enabled
}
```

- 两个适配器按 `type` 分派，覆盖 2026 全部主流厂商（OpenAI 兼容是"窄腰"标准）。
- **OpenAICompatAdapter**：`POST {baseURL}/chat/completions`，Bearer 鉴权，SSE `data:` 行 + `[DONE]` 终止，`URLSession.bytes(for:)` 原生流式解析。
- **AnthropicAdapter**：`/v1/messages` 原生（唯一 schema 异类）。
- **有序 fallback**：按 enabled provider 顺序尝试，中途流式失败可降级，全失败 → 本地罐头话。

### 6.2 内置预设（base_url + 默认模型 + 单价，全部用户可编辑）
OpenAI（`https://api.openai.com/v1`，gpt-5.4）· xAI Grok（`https://api.x.ai/v1`，grok-4.3）· Google Gemini（OpenAI 兼容端点 `https://generativelanguage.googleapis.com/v1beta/openai`）· DeepSeek（`https://api.deepseek.com`）· Moonshot/Kimi（`https://api.moonshot.ai/v1`）· MiniMax · Tencent Hunyuan（`https://api.hunyuan.cloud.tencent.com/v1`）· OpenRouter（可选，`https://openrouter.ai/api/v1`）· 本地 Ollama（`http://localhost:11434/v1`）/ LM Studio（`http://localhost:1234/v1`）· **"OpenAI 兼容/自定义"万能入口**。Anthropic Claude 走原生适配器。
> 注：模型名/价格变动极快（如 DeepSeek 旧名 2026-07-24 弃用），故 base_url/模型/单价**一律用户可编辑**，setup 时再核。

### 6.3 Prompt 流水线（移植 `pet_prompt.py` + `pet_defaults.py`）
- `BASE_INSTRUCTION` + 物种人设 + 行为旋钮 + 每模式模板 → `system`；历史（短期窗口）+ 当前 user turn（含 `[SCENE]/[TASK]/[VISITOR_MESSAGE]/[UNTRUSTED_SELECTION]` 块）→ `messages`。
- **SafeFormatter** 移植：未知占位符保留字面、挡掉 `{x.__class__}`/索引/OOM 格式串——同时也是注入防御（捕获的桌面内容是不可信输入，进 `[UNTRUSTED_SELECTION]`）。
- `output_budget_for(mode)`、`temperature_for_mode(mode)` 移植。

### 6.4 流式契约
沿用源 SSE 事件词汇作为本地流式契约：`AsyncStream<SummonEvent>`，`SummonEvent = .meta | .chunk(text) | .done(source) | .fallback(text) | .error`。UI 逐字渲染气泡。

---

## 7. 统一 LLM 配置入口（ProvidersConfigView）

沿用 11 个主流 AI 桌面应用收敛出的 **master/detail** 范式（信息架构；最终视觉经 Stitch）：

- **左栏**：provider 列表，每条带启用开关 + 状态点（测试成功转绿）；底部"＋ 添加 Provider"。
- **添加流**：预设（OpenAI/Claude/Gemini/Grok/DeepSeek/Kimi/MiniMax/Hunyuan/OpenRouter + 本地 Ollama/LM Studio）一键预填 base_url + 默认模型；外加"OpenAI 兼容/自定义"万能入口。
- **详情页三件套**：
  1. **API Key**（掩码；支持逗号分隔多 key 轮询；本地服务可留空）→ 存 Keychain，UI 只持句柄。
  2. **Base URL**（接受根 host 或带 `/v1`）+ **实时解析预览**显示 `{base}/chat/completions`（防 `/v1` 拼接踩坑，Gemini 的 base 以 `/openai` 结尾尤需）。
  3. **模型**：「拉取模型列表」按钮（`GET {base}/models`）+ 拉不到时手填模型 ID + 默认模型选择器。
- **测试连接**：真实往返（`/models` 或 1-token chat），内联成功/错误。
- **高级**：`extra_body`（厂商怪癖可编辑）、单价 in/out per 1M（可改）。
- 单用户：扁平列表 + 一个全局默认模型即可发布；命名 profile 留待后续。

---

## 8. 上下文捕获子系统（Context）

### 8.1 结构
一个 `ContextProvider` 协议 + `ContextCoordinator`。每个 provider 返回类型化 `CapturedContext`（text + 可选结构 + 来源元数据 + 置信度），并声明所需权限层。被唤起时：识别前台 App（`NSWorkspace.frontmostApplication.bundleIdentifier`）→ 按 App 类型选有序 provider 链 → 首个高置信结果短路 → 总是附上廉价元数据（bundle id + 窗口标题 + 当前剪贴板）。

五个 provider：
1. **SelectionProvider**（Accessibility）：`AXUIElementCreateSystemWide` → `kAXFocusedUIElementAttribute` → `kAXSelectedTextAttribute`。原生 Cocoa/Safari 稳；Chromium/Electron/Word/Adobe/JetBrains 残缺。
2. **ClipboardProvider**（`NSPasteboard`）+ 合成 Cmd-C 回退：选区拿不到时 `CGEvent` 合成 Cmd-C → 读剪贴板 → **还原**用户原剪贴板（必须）。亦作零权限独立 provider。
3. **ScreenshotOCRProvider**（ScreenCaptureKit + Vision）：万能兜底。`SCShareableContent` → 取前台窗 `SCWindow` → `SCContentFilter(desktopIndependentWindow:)`（或区域 `sourceRect`）→ `SCScreenshotManager.captureImage` → `CGImage` → Vision OCR。macOS 26 用 `RecognizeDocumentsRequest`（结构化）；14/15 用 `VNRecognizeTextRequest`(.accurate, 语言 `zh-Hans/zh-Hant/en-US`, `usesLanguageCorrection`)，按 boundingBox 重建阅读顺序。**不用** `CGWindowListCreateImage`（macOS 15+ 不可用）。
4. **DocumentProvider**（整篇文档，按来源分支）：浏览器整篇 → 浏览器扩展（Defuddle/Readability，**Phase 2**）；PDF → PDFKit `PDFDocument.string` 逐页，空页 Vision OCR；Word `.docx` → `NSAttributedString(.officeOpenXML)` / DocReader。
5. **DraggedFileProvider**（`NSItemProvider` / `onDrop`）：一等入口。按 `UTType` 派发：文本/代码 → `String(contentsOf:)`；`.pdf` → PDFKit(+OCR)；`.docx` → officeOpenXML；图片 → Vision OCR。注意 file-reference URL（`file:///.file/id=...`）。

### 8.2 回落链（"用我当前的内容"）
- **通用文字**：AX 选区 → 合成 Cmd-C+剪贴板(还原) → 截图+OCR → 元数据。
- **浏览器整篇**：扩展(Phase 2) → 截图+OCR；浏览器选区走通用链（Chromium AX 选区不稳）。
- **PDF**：PDFKit → 扫描页 OCR → 截图+OCR。
- **Word .docx**：直接解析 → AX 可见文本 → 截图+OCR。
- **Electron/Chromium/Adobe/JetBrains/终端**：AX 不可靠 → 合成 Cmd-C → 截图+OCR → 元数据。
- **拖文件**：按 UTType 确定性派发，未知类型才回落 OCR。
- 诚实降级：DRM 画面黑屏 → 明确提示"看不到受保护内容"；无屏幕录制 → 停在剪贴板+元数据；无辅助功能 → 跳过选区。

### 8.3 触发模型
**严格按需**：点击宠物 / 全局热键 / "抓取当前内容"按钮 / 拖文件。每次触发跑**一次**回落链。**绝不**后台轮询截图/OCR/AX/剪贴板（明确拒绝 Rewind 式连拍）。

### 8.4 权限分层（即用即请，只能检测+深链设置页，无法代授）
- **Tier 0 零权限**：前台 App 名、当前剪贴板、拖入文件、时间。装好即用。
- **Tier 1 辅助功能**：AX 选区、完整窗口标题、合成 Cmd-C。需**非沙盒** App；`AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt: true])`；授权后需重启。
- **Tier 2 屏幕录制**：截图+OCR。`CGPreflightScreenCaptureAccess()` 预检、`CGRequestScreenCaptureAccess()` 触发；授权后需重启；Sequoia+ 约每月再提示。

### 8.5 隐私
一次性同意屏（"只在你唤起时看，无后台录制，OCR/解析全本地"）；每个 TCC 提示前有白话理由卡 + 深链设置页；**隐私/暂停模式**（一键挂起所有 provider）；**App 黑名单**（密码/银行 App，并用 `SCContentFilter` 排除项在合成层剔除）；无痕/隐私浏览窗自动跳过并提示；**本地处理**——原始内容只进用户发起的那次 prompt，最近一次捕获仅内存缓存、默认不落盘；低置信 OCR(<~0.4–0.5) 标注为不确定。

---

## 9. AgentWatch 子系统（实时 agent 状态探测）

新增 v1 功能：实时探测本地编码 agent（v1 主攻 Claude Code / Codex，Hermes 等后续）的状态，映射成宠物表情 + 系统通知。与原作状态机的 `juggling agents` / `conducting` / `building` 天然契合。
> 关于 Hermes：经查 = Nous Research 的 **Hermes Agent**（2026-02 开源），是通用自主 agent（非编码 CLI），可监测性最弱（无对外事件契约）；它会委派 Claude Code 干编码活，故其编码状态多经 Claude Code 适配器即可见。列为 best-effort 后续。

### 9.1 结构（PetKit 内）
三层：
- **本地事件总线**：pet 绑定 loopback HTTP（`127.0.0.1:PORT`）+ Unix domain socket（`~/Library/Application Support/<App>/bus.sock`，低延迟、无端口冲突、无防火墙弹窗）。所有输入归一为统一 schema：`{agent, event, session_id, cwd, repo, tool_name?, message?, error_type?, ts}`。**观察型，总返回 200**（Claude Code 的 http hook 把非 2xx 当非阻塞错误 → AgentWatch 永不卡住 agent）。
- **每 agent 适配器**：声明能力集 `{push|poll, can-detect-permission/idle/done}`，UI 据此对"推断"状态显示更柔和/不确定的表情。
- **协调/兜底层**：push 缺失或中途启动时用 pull 自愈，归一进单一状态存储，去重/防抖后驱动宠物动画 + `UNUserNotificationCenter`。

检测策略 **push 为主、pull 兜底**：
1. **push（真相源）**：agent 原生 hook/notify 把事件 POST 到总线（亚秒级、带 session_id+cwd，多 agent 归属免费）。
2. **pull（自愈）**：FSEvents 监听 `~/.claude/projects`、`~/.codex/sessions`；轮询 `~/.claude/sessions/<pid>.json`（`status` busy|idle + `updatedAt`）；~2s 进程扫描 + `kill -0` 校验（sessions 文件退出不删，必须查活+时效，防 ghost 会话）。
- MCP **不**作骨干（请求/响应式，看不到 turn-complete/idle/permission/death）。

### 9.2 适配器
- **Claude Code（最完整，push 为主）**：一键幂等合并 hooks 到 `~/.claude/settings.json`，优先 `type:"http"` POST 到 `127.0.0.1`（v2.1.141+，原生无 shell；`allowedEnvVars`+header 带 token），旧版回落 `type:"command"` curl/nc 到 UDS。注册 `Notification`(matcher `""` 同时拿 permission_prompt 与 idle_prompt)、`Stop`/`SubagentStop`、`StopFailure`(error_type)、`PreToolUse`/`PostToolUse`(tool_name)、`UserPromptSubmit`、`SessionStart`/`SessionEnd`、`PreCompact`/`PostCompact`。reconciliation 读 `sessions/<pid>.json` + transcript JSONL mtime。能力：push +permission +idle +done。
- **Codex（两档）**：always-on `notify` 写 `~/.codex/config.toml`（root key，须置于 `[tables]` 前；项目级被忽略，必须 user 级），argv[1] 单 JSON `{type:"agent-turn-complete", thread-id, turn-id, cwd, last-assistant-message}`——**只报完成**。opt-in `features.hooks=true` + `~/.codex/hooks.json` 注册 `PermissionRequest`(=等待批准) + `Stop`。零配置回落：tail `~/.codex/sessions/.../rollout-*.jsonl`（活动/turn 边界，但拿不到批准）。
- **Hermes（best-effort，后续）**：gateway PID 探活（在/不在=在线/离线）+ SQLite session 表新行=活动启发式；可选 in-tree builtin hook/plugin 推总线（实验性）。

### 9.3 统一状态模型
每会话状态机：`SESSION_START → RUNNING(thinking) → TOOL_RUNNING → {AWAITING_PERMISSION | AWAITING_INPUT} → DONE/IDLE`；外加 `COMPACTING`、`ERROR`、`OFFLINE`。会话记录 `{agent, session_id, cwd, repo, state, tool_name?, message?, pid, lastUpdated}`。
诚实规则：`AWAITING_PERMISSION` 仅 Claude Code（总是）/ Codex（仅 hooks 开）可靠 push，transcript/rollout 尾随**推不出**；Claude 的 `Stop` ≠ 任务完成且 Ctrl-C 不触发 → `Stop` 配合 `Notification(idle_prompt)`。能力标志决定 UI 哪些转移可信、哪些是推断。

### 9.4 映射到宠物状态 + 系统通知
- `SESSION_START` → conducting（无通知）
- `RUNNING` → thinking（环境态，无通知）
- `TOOL_RUNNING` → building（可标 tool_name，无通知）
- **多会话并行 → juggling**（宠物杂耍 N 个球 = N 个活跃 agent）
- `COMPACTING` → building 的"整理"节拍
- **`AWAITING_PERMISSION` → notification(紧急) + 系统通知"Claude/Codex 需要你批准运行 <tool>"带声音**（最高价值；点击聚焦来源终端，按 `TERM_PROGRAM`/`CURSOR_TRACE_ID` 设激活 bundle-id）
- `AWAITING_INPUT` → notification(温和) + "Claude 在等你下一条"
- `DONE` → happy/庆祝 + 通知"完成：<片段>"（`Stop`+`idle_prompt` 防抖合一）
- `ERROR` → error + 通知（带 error_type：rate_limit/authentication_failed/billing_error/server_error…）
- `OFFLINE` → 从杂耍撤一个球；最后一个则回 idle；意外崩溃软提示
- 通知用 `UNUserNotificationCenter`；**onboarding 必须请求并校验通知权限**（否则横幅静默失败）。

### 9.5 安装 UX（粘贴零次）
"连接我的编码 agent"一键：幂等**合并**配置（绝不覆盖用户已有 hooks；多 hook 并存；总 exit 0 / 返回 200；不阻塞）；提供"卸载"只删 pet 自己的条目；自检（触发假事件确认总线收到）；缺通知权限则深链系统设置。Codex 若已有 notify 程序则警告（只允许一个）并提供串联。happy path 无需手动粘贴；手动 snippet 仅作回落。

### 9.6 范围与边界
- **v1**：Claude Code 全生命周期（http hook + 兜底）+ 事件总线 + 状态映射 + 通知 + Codex 两档（notify always + hooks opt-in，后者 gated 在"更丰富的 Codex 状态(实验)"开关后）。
- **后续**：Hermes（PID/DB）· opencode（SSE `/event`，无需注入，易接）· Gemini CLI / Qwen Code · 通用 `pet run -- <cmd>` 包装 · Codex app-server host 模式（仅当 pet 自己起会话）· 远程/SSH（反向端口转发或 ntfy 中继）。
- **边界**：纯本地/单机（远程会话不可见）；hook/notify 非默认开启（靠安装器注入）；版本漂移（已对齐 Claude Code 2.1.159 / Codex 0.134.0，适配器须容忍字段缺失、不硬失败）；并发多会话需总线去重/防抖防通知风暴（按 session_id+cwd 标识）。

---

## 10. 本地存储与记忆（Memory，SQLite via GRDB）

塌缩"多匿名访客" → **单一本地 profile**（首次启动生成 UUID，无 cookie/IP）。

- **conversation_archive**（源 `pet_message` 形状，去 `visitor_hash`/`post_id`）：每轮快照（mode、system、prior、reply、source、token、fallback_level）。
- **short_term_context**：10 轮滑动窗口（移植 `pet_context` load/append/clear 逻辑，内存 deque + 落库）。
- **profile**（单行，源 `pet_visitor_profile`）：语言/兴趣/风格推断 + 保留 `background_summary()` 拼装（重定为 App/话题语境）。
- **usage_ledger**（源 `pet_usage_event`）：每次调用 token/来源/缓存/fallback；**本地实现 USD 成本公式**（源 `petUsageChart.js::rowCostUSD`，后端原本没有）。
- **Sanitizer**（移植 `pet_archive` 脱敏正则）：落盘前删密钥、限长——写入护栏。

---

## 11. 物种与养成（Species + Gacha）

- 27 物种从 `PET_ATLAS.md` + alembic `0016` 种子 → 打包 `species.json`（bundle 资源；单一事实源，去掉源系统的 4 处同步负担）。每条：slug、中文名、稀有度、颜色、称号、性格、口头禅、ASCII frames（含 `{E}`）、stats、行为旋钮、描述、相处建议。
- **GachaRoller**：首次启动**本地加权掷骰**（稀有度权重 common 50 / uncommon 25 / rare 15 / epic 7 / legendary 3，可选 pity 保底），结果落本地。**重新设计**源 IP/UA 哈希分配（桌面无此输入）。
- 设置内：重 roll / 自由更换 / **图鉴收集**视图（PET_ATLAS 内容直接当展示；稀有度/心情分组）。传说首遇庆祝特效移植。

---

## 12. 错误处理与离线降级

- **大脑**：provider 链按序试 → 全失败回本地 `localLine()` 罐头话（完全离线可用）。流式中途断 → 已收 chunk 保留 + 标记 fallback。
- **权限缺失**：优雅降级到可用层（见 §8.2/8.4）。
- **冷路径**：DRM 黑屏提示；低置信 OCR 标注；合成 Cmd-C 还原剪贴板失败兜底；网络错误本地兜底；provider key 缺失/失效内联报错（配置页）。

---

## 13. 安全与隐私

- API key 存 **macOS Keychain**（Keychain Services），UI/存储只持句柄，绝不明文落盘。
- 非沙盒 + 单一签名 .app bundle（TCC 责任进程归属对裸二进制/helper/exec 子进程会失效；macOS 26.1 裸二进制甚至从屏幕录制列表消失）——**所有捕获在 bundle 内进行，绝不 shell 出 `screencapture`**。
- 捕获内容本地处理、按需、可观测（系统橙色指示 + 应用内捕获确认）。
- 注入防御：捕获的桌面文本是不可信输入，经 SafeFormatter 进 `[UNTRUSTED_SELECTION]`。

---

## 14. 测试策略

- **PetKit 纯域单测（重心）**：
  - 大脑移植正确性：`PromptBuilder` 输出对齐 Python `pet_prompt`（黄金样例）、provider 分派、fallback 顺序、SafeFormatter 边界、token/成本估算。
  - 适配器：对**录制的 SSE 夹具**回放（OpenAI 兼容 + Anthropic）。
  - GachaRoller：权重分布统计测试 + pity。
  - Sanitizer：脱敏正则用例。
  - ContextCoordinator：各 App 类型的回落链选择（mock provider）。
  - AgentWatch：适配器对**录制的 hook/notify 事件**回放（Claude Code http hook JSON、Codex notify argv[1]）；状态机归一 + 去重/防抖；安装器幂等合并与卸载。
- **UI**：SwiftUI 预览 + 关键交互快照（气泡打字机、手势、配置页）。
- **集成冒烟**：上下文 provider 对各 App 类型的手动清单（Safari/Chrome/Preview/Word/VSCode/终端）。

---

## 15. 分发与打包

- Developer ID 签名 + 公证，DMG 直接下载。非沙盒（AX 要求）→ 不上 Mac App Store（至少 AX 版）。
- **Sparkle** 自动更新。
- 单一 .app bundle（含全部捕获能力，不外挂 helper）。

---

## 16. 工程布局（新独立仓库）

设计获批后于 `~/Desktop/project/DesktopPet/`（名称待定）`git init`：

```
DesktopPet/
  Package.swift 或 DesktopPet.xcodeproj
  Sources/
    PetKit/        # 核心域，无 UI，可单测
      Engine/  Brain/  Species/  Memory/  Context/  Secrets/  Usage/
    PetUI/         # SwiftUI 视图
    PetApp/        # AppKit 外壳 + main
  Resources/
    species.json   # 27 物种（PET_ATLAS + 0016 种子）
    prompts/       # BASE_INSTRUCTION / personas / mode templates（数据）
  Tests/
    PetKitTests/   # 含 SSE 夹具、prompt 黄金样例
  docs/            # 本设计文档 + 实现计划 + 设计 prompt 副本
```

---

## 17. 风险与待验证（来自研究）

- **AX 选区在 Chromium/Electron/Word/Adobe/JetBrains/终端不可靠** → 这些 App 直接走截图+OCR。
- **合成 Cmd-C 会改剪贴板** → 必须保存并还原；仅作回退。
- **屏幕录制授权后需重启** + 预检可能短暂报 false + Sequoia+ 约每月再提示 → 处理"授权后重启"流并优雅降级。
- **TCC 责任进程归属** → 单一签名 .app bundle 内捕获，不外挂 helper。
- **ScreenCaptureKit 抓合成帧** → DRM 画面黑屏 → 明确提示。
- **`sharingType=.none` 只挡旧版 API** → 不承诺录屏隐身。
- **OCR 在手写/极小/低对比/多栏会退化** → 原生 scaleFactor 抓取、macOS 26 结构化 OCR、低置信标注。
- **AXWebArea 取不到整篇文章** → 整篇文章 gate 在浏览器扩展（Phase 2）。
- **非沙盒** → 不上 MAS；同意屏说明 + 本地处理 + 零权限模式。
- **Apple Intelligence 屏上下文延期（~macOS 26.4，可能再滑）** → 不依赖其作核心，仅接 App Intents 做 Siri 可唤起。
- **加 provider 不是纯数据**（源 `integrations` 表有 CheckConstraint）——在 Swift 重构里直接用自由 provider 数据表，规避此约束（仅影响移植，不影响新设计）。

---

## 18. 关键参考（研究取证，节选）

- OpenAI 兼容是 2026 "窄腰"标准（LMCache 2026-05）；LiteLLM `openai_compatible` 文档；Gemini 官方 OpenAI 兼容端点；xAI/DeepSeek/Moonshot 文档。
- 配置入口范式：Cherry Studio 自定义 provider 文档、Cline OpenAI-compatible 文档。
- 上下文捕获：Apple `kAXSelectedTextAttribute` / `SCScreenshotManager`（WWDC23）/ Vision `RecognizeDocumentsRequest`（WWDC25）/ `VNRecognizeTextRequest` / PDFKit OCR(`saveTextFromOCROption`) / `NSAttributedString.officeOpenXML` / Safari·Chrome 原生消息 / Defuddle vs Readability / PopClip 失败清单 / Rewind 拆解（被否的连拍范式）/ macOS Sequoia 屏幕录制提示频率 / TCC 责任进程踩坑（macOS Tahoe）。
- 密钥：keyring-rs（v4 拆分）/ Electron safeStorage（仅作对照）。
- AgentWatch：Claude Code hooks 官方文档（`code.claude.com/docs/en/hooks`）· Codex notify/hooks（`developers.openai.com/codex`）· Hermes Agent 仓库（`github.com/NousResearch/hermes-agent`）· 社区监视器 gmr/claude-status、usedhonda/cc-status-bar、armandsalle/claude-notify、c9watch（min-chen-lee）。
- 完整引用见 brainstorming 期间四轮研究工作流的输出（系统理解、LLM 厂商/外壳、macOS 上下文捕获、agent 状态探测）。

---

## 19. 待办（实现前）
- 产品命名（仓库/App 名）。
- 最低 macOS 版本（建议 macOS 14+，macOS 26 走结构化 OCR 增强路径）。
- 配套**设计 prompt 文档**（给 Stitch/Claude design）见同目录 `2026-06-01-desktop-pet-design-prompts.md`。
- v1 范围较大但内聚（单一 App）。实现计划应拆成里程碑分步交付与验证，建议顺序：M1 外壳浮窗+状态机+手势 → M2 大脑移植+配置入口（可对话）→ M3 本地存储+记忆 → M4 上下文捕获子系统+隐私 → M5 AgentWatch（agent 状态探测+通知）→ M6 物种/gacha/图鉴 → M7 漫游/打包公证。
