# Desktop Pet — M2（大脑 + 统一配置入口）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **✅ 状态：M2 已完成（2026-06-02）。** 实现前做了 OSS 调研（结论：零运行时依赖、全部手写；修复 SSE 字节分行 bug）。在 DesktopPet 仓库新增 14 个提交（总 25），验收：**45 个测试全绿**、`swift build` 全包通过、两个适配器确用 `bytes.allLines`、零外部依赖（无 `.package(`/`Package.resolved`）、PetApp 启动冒烟无崩溃、`main` 未动。
> **唯一未自动验**：点击宠物的**真实端到端流式回复需用户自备 API key**（无 key/失败的本地兜底路径已被 `GatewayTests` 自动覆盖）。
> **环境偏差**：沿用 M1 的 Swift Testing + `./run-tests.sh`；Swift 6 严格并发下给 `AppDelegate`/`SettingsWindowController`/`ProvidersConfigModel` 加 `@MainActor`、入口用 `MainActor.assumeIsolated`（均在主线程，符合 idiom，未改公开 API）。

**Goal:** 把宠物"大脑"从 Python 移植成 Swift，配一个最小但真实的"统一 LLM 配置入口"，使**点击宠物 → 调用用户配置的 provider → 流式 LLM 回复渲染进对话气泡**（替换 M1 的 `happy` 占位）。

**Architecture:** 在既有 `~/Desktop/project/DesktopPet/` 仓库的 `PetKit` 里新增 `Brain` 子域：provider 数据模型 + 两个适配器（OpenAI 兼容 / Anthropic，纯 SSE 解析可单测 + URLSession.bytes 网络）+ 有序 fallback 网关（`AsyncStream<SummonEvent>`）+ 提示词流水线（`SafeFormatter` + `PromptBuilder` + 数据化的 BASE_INSTRUCTION/模式模板）+ Keychain 密钥 + 本地 provider 配置存储。`PetApp` 加最小配置界面 + 流式气泡，并把点击接到 `Brain.summon`。短期/长期记忆是 M3，本里程碑单轮（history 为空）。

**Tech Stack:** Swift 6, SwiftPM, Foundation `URLSession.bytes(for:)`（原生 SSE 流式）, AppKit/SwiftUI, Security/Keychain, Swift Testing（`import Testing`/`@Test`/`#expect`，经仓库 `./run-tests.sh` 运行——本环境无 XCTest）。

**Dependencies:** **零运行时 SwiftPM 依赖**（OSS 调研结论：单用户/macOS-only/面小，八个组件全部手写最优；MacPaw/OpenAI、SwiftOpenAI、AIProxySwift、SwiftAnthropic、KeychainAccess 的多租户/密钥保护/广度我们都不需要，且 pre-1.0 churn 大。macai(Apache-2.0) 验证了两适配器结构）。唯一**仅测试**的备选依赖 `dfed/swift-testing-expectation`(MIT) 只有在 Gateway/Brain 出现 `confirmation()` 覆盖不了的"延后回调"时才加（M2 用不到）。规模增长的逃生口：工具调用/Responses/Realtime → SwiftOpenAI；iCloud 密钥同步/Touch-ID → Valet。

> 关联设计：`MyBlog:docs/superpowers/specs/2026-06-01-desktop-pet-design.md` §6（大脑）、§7（统一配置入口）；视觉方向见 `-design-prompts.md` §1（气泡）、§2（Providers 配置页）。M2 做功能与最小界面；精美视觉待 Stitch/Claude design 出稿后精修。
> **接续 M1**：仓库已存在，`PetKit`/`PetApp`/`Tests` 与 `run-tests.sh`/`Package.swift`（Swift Testing 配置）就绪。所有新测试沿用 Swift Testing。

---

## 文件结构（在既有仓库内新增/修改）

```
Sources/PetKit/
  Brain/
    Provider.swift            # Provider 数据模型 + ProviderType
    ChatMessage.swift         # 角色/内容
    SummonEvent.swift         # 流式事件 enum
    PetMode.swift             # 对话模式
    SafeFormatter.swift       # 硬化的占位符填充（移植 _SafeFormatter）
    PromptAssets.swift        # BASE_INSTRUCTION 常量 + 模式模板（数据）
    PromptBuilder.swift       # 组 system / messages
    LLMAdapter.swift          # 适配器协议
    OpenAISSEParser.swift     # OpenAI 兼容 SSE 解析（纯函数）
    OpenAICompatAdapter.swift # POST /chat/completions + 流式
    AnthropicSSEParser.swift  # Anthropic SSE 解析（纯函数）
    AnthropicAdapter.swift    # POST /v1/messages + 流式
    Gateway.swift             # 有序 fallback → AsyncStream<SummonEvent>
    Keychain.swift            # 密钥存取（协议 + 真实实现 + 内存假实现）
    ProviderConfigStore.swift # provider 列表本地 JSON 持久化
    Brain.swift               # 门面：summon(species,mode,message) → AsyncStream
  PetController.swift         # 修改：注入 Brain，点击触发 summon，发布气泡文本
Sources/PetApp/
  SpeechBubble.swift          # SwiftUI 流式气泡
  ProvidersConfigView.swift   # 最小 master/detail 配置界面
  SettingsWindow.swift        # 承载配置界面的窗口 + 菜单项/快捷键
  PetRootView.swift           # 修改：渲染气泡
  AppDelegate.swift           # 修改：构造 Brain 注入 PetController；加设置窗
Tests/PetKitTests/
  ProviderTests.swift
  SafeFormatterTests.swift
  PromptBuilderTests.swift
  OpenAISSEParserTests.swift
  AnthropicSSEParserTests.swift
  GatewayTests.swift
  ProviderConfigStoreTests.swift
```

职责边界：`Brain/` 全部不依赖 UI。网络只在 `*Adapter` 的 `stream` 方法里；**SSE 解析抽成纯函数**单测（不打网络）。`Gateway` 用协议 `LLMAdapter`，测试用 mock 适配器验 fallback 顺序。

---

## Task 1: Provider 模型

**Files:**
- Create: `Sources/PetKit/Brain/Provider.swift`
- Test: `Tests/PetKitTests/ProviderTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/ProviderTests.swift`:
```swift
import Testing
import Foundation
@testable import PetKit

@Suite struct ProviderTests {
    @Test func decodesAndRoundTrips() throws {
        let json = """
        {"id":"openai","name":"OpenAI","type":"openai_compat",
         "baseURL":"https://api.openai.com/v1","defaultModel":"gpt-5.4",
         "models":["gpt-5.4"],"enabled":true,
         "costInPerM":2.5,"costOutPerM":15,"extraBodyJSON":null}
        """
        let p = try JSONDecoder().decode(Provider.self, from: Data(json.utf8))
        #expect(p.id == "openai")
        #expect(p.type == .openAICompat)
        #expect(p.defaultModel == "gpt-5.4")
        let data = try JSONEncoder().encode(p)
        let p2 = try JSONDecoder().decode(Provider.self, from: data)
        #expect(p2 == p)
    }
    @Test func anthropicType() throws {
        let json = #"{"id":"claude","name":"Claude","type":"anthropic","baseURL":"https://api.anthropic.com","defaultModel":"claude-opus-4-8","models":[],"enabled":true,"costInPerM":0,"costOutPerM":0,"extraBodyJSON":null}"#
        let p = try JSONDecoder().decode(Provider.self, from: Data(json.utf8))
        #expect(p.type == .anthropic)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter ProviderTests`
Expected: FAIL（`Provider`/`ProviderType` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/Provider.swift`:
```swift
import Foundation

public enum ProviderType: String, Codable, Sendable {
    case openAICompat = "openai_compat"
    case anthropic
}

/// 一个 LLM 厂商配置项（数据驱动；密钥不在此，按 id 存 Keychain）。
public struct Provider: Codable, Sendable, Identifiable, Equatable {
    public var id: String
    public var name: String
    public var type: ProviderType
    public var baseURL: String
    public var defaultModel: String
    public var models: [String]
    public var enabled: Bool
    public var costInPerM: Double
    public var costOutPerM: Double
    /// 厂商怪癖（如 deepseek 关思考 / Hunyuan 大小写）。存原始 JSON 对象字符串，发请求时合并。
    public var extraBodyJSON: String?

    public init(id: String, name: String, type: ProviderType, baseURL: String,
                defaultModel: String, models: [String] = [], enabled: Bool = true,
                costInPerM: Double = 0, costOutPerM: Double = 0, extraBodyJSON: String? = nil) {
        self.id = id; self.name = name; self.type = type; self.baseURL = baseURL
        self.defaultModel = defaultModel; self.models = models; self.enabled = enabled
        self.costInPerM = costInPerM; self.costOutPerM = costOutPerM; self.extraBodyJSON = extraBodyJSON
    }

    /// 解析出的 base，去掉尾部 "/"（适配器据此拼接路径）。
    public var normalizedBaseURL: String {
        baseURL.hasSuffix("/") ? String(baseURL.dropLast()) : baseURL
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter ProviderTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
cd ~/Desktop/project/DesktopPet
git add Sources/PetKit/Brain/Provider.swift Tests/PetKitTests/ProviderTests.swift
git commit -m "feat(brain): Provider data model (openai_compat/anthropic)"
```

---

## Task 2: 消息/事件/模式类型

**Files:**
- Create: `Sources/PetKit/Brain/ChatMessage.swift`
- Create: `Sources/PetKit/Brain/SummonEvent.swift`
- Create: `Sources/PetKit/Brain/PetMode.swift`

> 这三个是简单值类型，单测价值低；用编译 + 后续任务的测试覆盖。

- [ ] **Step 1: 写 ChatMessage**

`Sources/PetKit/Brain/ChatMessage.swift`:
```swift
public struct ChatMessage: Sendable, Equatable {
    public enum Role: String, Sendable, Equatable { case system, user, assistant }
    public var role: Role
    public var content: String
    public init(role: Role, content: String) { self.role = role; self.content = content }
}
```

- [ ] **Step 2: 写 SummonEvent**

`Sources/PetKit/Brain/SummonEvent.swift`:
```swift
/// 流式召唤事件（沿用网页版 SSE 词汇作为本地流式契约）。
public enum SummonEvent: Sendable, Equatable {
    case meta(model: String, provider: String)
    case chunk(String)
    case done(source: String)
    case fallback(String)
    case error(String)
}
```

- [ ] **Step 3: 写 PetMode**

`Sources/PetKit/Brain/PetMode.swift`:
```swift
public enum PetMode: String, Sendable, CaseIterable, Equatable {
    case greet
    case freeChat = "free_chat"
    case idleMonologue = "idle_monologue"
}
```

- [ ] **Step 4: 编译确认**

Run: `swift build --target PetKit`
Expected: `Build complete!`

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/ChatMessage.swift Sources/PetKit/Brain/SummonEvent.swift Sources/PetKit/Brain/PetMode.swift
git commit -m "feat(brain): ChatMessage/SummonEvent/PetMode value types"
```

---

## Task 3: SafeFormatter（硬化占位符填充）

**Files:**
- Create: `Sources/PetKit/Brain/SafeFormatter.swift`
- Test: `Tests/PetKitTests/SafeFormatterTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/SafeFormatterTests.swift`:
```swift
import Testing
@testable import PetKit

@Suite struct SafeFormatterTests {
    @Test func fillsKnownPlaceholders() {
        let out = SafeFormatter.format("你好 {name}，今天 {mood}", ["name": "猫", "mood": "慵懒"])
        #expect(out == "你好 猫，今天 慵懒")
    }
    @Test func unknownPlaceholderStaysLiteral() {
        let out = SafeFormatter.format("缺失 {missing} 保留", ["name": "猫"])
        #expect(out == "缺失 {missing} 保留")
    }
    @Test func blocksAttributeAndIndexInjection() {
        // 含点/方括号的"键"视为未知 → 原样保留，不求值
        #expect(SafeFormatter.format("{title.__class__}", ["title": "x"]) == "{title.__class__}")
        #expect(SafeFormatter.format("{title[0]}", ["title": "x"]) == "{title[0]}")
    }
    @Test func ignoresFormatSpec() {
        // 不支持格式串（避免 OOM 类注入），含冒号视为未知键
        #expect(SafeFormatter.format("{title:>1000000}", ["title": "x"]) == "{title:>1000000}")
    }
    @Test func literalBracesPreserved() {
        #expect(SafeFormatter.format("纯文本无占位", [:]) == "纯文本无占位")
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter SafeFormatterTests`
Expected: FAIL（`SafeFormatter` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/SafeFormatter.swift`:
```swift
import Foundation

/// 只替换形如 {key} 且 key 为简单标识符（字母/数字/下划线/连字符）的占位符；
/// 其它（含 . [ ] : 或未知 key）原样保留——杜绝属性/索引/格式串注入。
/// 对应 Python 端的 _SafeFormatter。
public enum SafeFormatter {
    public static func format(_ template: String, _ values: [String: String]) -> String {
        var result = ""
        var i = template.startIndex
        while i < template.endIndex {
            let ch = template[i]
            if ch == "{", let close = template[i...].firstIndex(of: "}") {
                let inner = String(template[template.index(after: i)..<close])
                if isSimpleKey(inner), let v = values[inner] {
                    result += v
                } else {
                    result += "{" + inner + "}"   // 未知 / 非简单键 → 原样保留
                }
                i = template.index(after: close)
            } else {
                result.append(ch)
                i = template.index(after: i)
            }
        }
        return result
    }

    private static func isSimpleKey(_ s: String) -> Bool {
        guard !s.isEmpty else { return false }
        return s.allSatisfy { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter SafeFormatterTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/SafeFormatter.swift Tests/PetKitTests/SafeFormatterTests.swift
git commit -m "feat(brain): SafeFormatter (injection-hardened placeholder fill)"
```

---

## Task 4: 提示词资产 + PromptBuilder

**Files:**
- Create: `Sources/PetKit/Brain/PromptAssets.swift`
- Create: `Sources/PetKit/Brain/PromptBuilder.swift`
- Test: `Tests/PetKitTests/PromptBuilderTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/PromptBuilderTests.swift`:
```swift
import Testing
@testable import PetKit

@Suite struct PromptBuilderTests {
    private func cat() throws -> Species {
        try SpeciesCatalog.loadBundled().species(id: "cat")!
    }
    @Test func systemContainsSpeciesPersonaAndBase() throws {
        let sys = PromptBuilder.system(species: try cat(), mode: .greet)
        #expect(sys.contains("终端猫"))          // 物种名注入
        #expect(sys.contains("慵懒"))            // personality 注入
        #expect(sys.contains(PromptAssets.baseInstructionMarker)) // BASE 存在
    }
    @Test func messagesGreetHasSystemAndUserTask() throws {
        let msgs = PromptBuilder.messages(species: try cat(), mode: .greet, userMessage: nil, history: [])
        #expect(msgs.first?.role == .system)
        #expect(msgs.last?.role == .user)          // 模式 task 作为 user turn
    }
    @Test func freeChatUsesUserMessage() throws {
        let msgs = PromptBuilder.messages(species: try cat(), mode: .freeChat, userMessage: "讲个冷笑话", history: [])
        #expect(msgs.last?.content.contains("讲个冷笑话") == true)
    }
    @Test func historyIsPreservedBetweenSystemAndCurrent() throws {
        let hist = [ChatMessage(role: .user, content: "嗨"), ChatMessage(role: .assistant, content: "喵")]
        let msgs = PromptBuilder.messages(species: try cat(), mode: .freeChat, userMessage: "再说一句", history: hist)
        #expect(msgs[0].role == .system)
        #expect(msgs[1] == hist[0])
        #expect(msgs[2] == hist[1])
        #expect(msgs.last?.role == .user)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter PromptBuilderTests`
Expected: FAIL（`PromptAssets`/`PromptBuilder` 未定义）。

- [ ] **Step 3: 写 PromptAssets**

`Sources/PetKit/Brain/PromptAssets.swift`:
```swift
/// 提示词静态资产（移植/精简自 Python pet_defaults）。M2 含 BASE + greet/free_chat/idle 模板。
public enum PromptAssets {
    /// 用于测试断言 BASE 是否被注入的稳定标记子串。
    public static let baseInstructionMarker = "你是一只桌面宠物"

    /// 3 层 system 的基底。占位符：{species_name} {personality} {catchphrase}
    public static let baseInstruction = """
    你是一只桌面宠物，名叫「{species_name}」。性格：{personality}。口头禅风格：{catchphrase}。
    用简短、自然、有性格的口吻回应，通常一两句话，中文为主。不要自称 AI 或助手，不要让用户去登录或离开。
    """

    /// 每模式追加到 system 末尾的任务说明。占位符：{user_message}
    public static func modeTemplate(_ mode: PetMode) -> String {
        switch mode {
        case .greet:
            return "现在主动跟正看着你的人打个简短招呼。"
        case .idleMonologue:
            return "现在自言自语一句，符合你的性格，不要提问。"
        case .freeChat:
            return "用户对你说：{user_message}。简短回应他。"
        }
    }
}
```

- [ ] **Step 4: 写 PromptBuilder**

`Sources/PetKit/Brain/PromptBuilder.swift`:
```swift
public enum PromptBuilder {
    /// 组 system：BASE（填物种人设）+ 模式模板。
    public static func system(species: Species, mode: PetMode) -> String {
        let base = SafeFormatter.format(PromptAssets.baseInstruction, [
            "species_name": species.name,
            "personality": species.personality,
            "catchphrase": species.catchphrase,
        ])
        let task = SafeFormatter.format(PromptAssets.modeTemplate(mode), [:]) // greet/idle 无占位
        return base + "\n\n" + task
    }

    /// 组 messages：[system] + history + 当前 user turn。
    public static func messages(species: Species, mode: PetMode,
                                userMessage: String?, history: [ChatMessage]) -> [ChatMessage] {
        var msgs: [ChatMessage] = [ChatMessage(role: .system, content: system(species: species, mode: mode))]
        msgs.append(contentsOf: history)
        let userContent: String
        switch mode {
        case .freeChat:
            userContent = SafeFormatter.format(PromptAssets.modeTemplate(.freeChat),
                                               ["user_message": userMessage ?? ""])
        case .greet:
            userContent = "（打招呼）"
        case .idleMonologue:
            userContent = "（自言自语）"
        }
        msgs.append(ChatMessage(role: .user, content: userContent))
        return msgs
    }
}
```

- [ ] **Step 5: 运行确认通过**

Run: `./run-tests.sh --filter PromptBuilderTests`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add Sources/PetKit/Brain/PromptAssets.swift Sources/PetKit/Brain/PromptBuilder.swift Tests/PetKitTests/PromptBuilderTests.swift
git commit -m "feat(brain): PromptAssets + PromptBuilder (system/messages assembly)"
```

---

## Task 5: OpenAI 兼容 SSE 解析（纯函数）

**Files:**
- Create: `Sources/PetKit/Brain/OpenAISSEParser.swift`
- Test: `Tests/PetKitTests/OpenAISSEParserTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/OpenAISSEParserTests.swift`:
```swift
import Testing
@testable import PetKit

@Suite struct OpenAISSEParserTests {
    @Test func parsesDeltaChunksAndDone() {
        let buf = """
        data: {"choices":[{"delta":{"content":"你好"}}]}\n\n\
        data: {"choices":[{"delta":{"content":"，世界"}}]}\n\n\
        data: [DONE]\n\n
        """
        let (frames, rest) = OpenAISSEParser.parse(buffer: buf)
        #expect(frames.count == 3)
        #expect(frames[0].content == "你好")
        #expect(frames[1].content == "，世界")
        #expect(frames[2].done == true)
        #expect(rest.isEmpty)
    }
    @Test func keepsIncompleteTail() {
        let buf = "data: {\"choices\":[{\"delta\":{\"content\":\"半"
        let (frames, rest) = OpenAISSEParser.parse(buffer: buf)
        #expect(frames.isEmpty)
        #expect(rest == buf)   // 不完整帧整体留作 tail
    }
    @Test func skipsEmptyDelta() {
        let buf = "data: {\"choices\":[{\"delta\":{}}]}\n\n"
        let (frames, _) = OpenAISSEParser.parse(buffer: buf)
        #expect(frames.count == 1)
        #expect(frames[0].content == nil)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter OpenAISSEParserTests`
Expected: FAIL。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/OpenAISSEParser.swift`:
```swift
import Foundation

/// 解析 OpenAI 兼容 /chat/completions 的 SSE 缓冲区为帧；纯函数，便于单测。
public enum OpenAISSEParser {
    public struct Frame: Equatable, Sendable {
        public let content: String?  // delta.content（可能为 nil）
        public let done: Bool        // [DONE]
    }

    /// 返回已解析的完整帧 + 未完成的尾部（下次拼接）。以 "\n\n" 分帧。
    public static func parse(buffer: String) -> (frames: [Frame], rest: String) {
        var frames: [Frame] = []
        var rest = buffer
        while let sep = rest.range(of: "\n\n") {
            let block = String(rest[rest.startIndex..<sep.lowerBound])
            rest = String(rest[sep.upperBound...])
            for line in block.split(separator: "\n", omittingEmptySubsequences: true) {
                guard line.hasPrefix("data: ") else { continue }
                let payload = line.dropFirst(6).trimmingCharacters(in: .whitespaces)
                if payload == "[DONE]" { frames.append(Frame(content: nil, done: true)); continue }
                guard let data = payload.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let choices = obj["choices"] as? [[String: Any]],
                      let delta = choices.first?["delta"] as? [String: Any]
                else { continue }
                frames.append(Frame(content: delta["content"] as? String, done: false))
            }
        }
        return (frames, rest)
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter OpenAISSEParserTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/OpenAISSEParser.swift Tests/PetKitTests/OpenAISSEParserTests.swift
git commit -m "feat(brain): OpenAI-compatible SSE parser (pure)"
```

---

## Task 6: Anthropic SSE 解析（纯函数）

**Files:**
- Create: `Sources/PetKit/Brain/AnthropicSSEParser.swift`
- Test: `Tests/PetKitTests/AnthropicSSEParserTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/AnthropicSSEParserTests.swift`:
```swift
import Testing
@testable import PetKit

@Suite struct AnthropicSSEParserTests {
    @Test func parsesContentBlockDeltasAndStop() {
        let buf = """
        event: content_block_delta\n\
        data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"你好"}}\n\n\
        event: content_block_delta\n\
        data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"喵"}}\n\n\
        event: message_stop\n\
        data: {"type":"message_stop"}\n\n
        """
        let (frames, rest) = AnthropicSSEParser.parse(buffer: buf)
        #expect(frames.contains(.init(content: "你好", done: false)))
        #expect(frames.contains(.init(content: "喵", done: false)))
        #expect(frames.last?.done == true)
        #expect(rest.isEmpty)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter AnthropicSSEParserTests`
Expected: FAIL。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/AnthropicSSEParser.swift`:
```swift
import Foundation

/// 解析 Anthropic /v1/messages 的 SSE：取 content_block_delta.text_delta.text；message_stop 为终止。
public enum AnthropicSSEParser {
    public struct Frame: Equatable, Sendable {
        public let content: String?
        public let done: Bool
        public init(content: String?, done: Bool) { self.content = content; self.done = done }
    }

    public static func parse(buffer: String) -> (frames: [Frame], rest: String) {
        var frames: [Frame] = []
        var rest = buffer
        while let sep = rest.range(of: "\n\n") {
            let block = String(rest[rest.startIndex..<sep.lowerBound])
            rest = String(rest[sep.upperBound...])
            for line in block.split(separator: "\n", omittingEmptySubsequences: true) {
                guard line.hasPrefix("data: ") else { continue }
                let payload = line.dropFirst(6).trimmingCharacters(in: .whitespaces)
                guard let data = payload.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let type = obj["type"] as? String
                else { continue }
                if type == "message_stop" { frames.append(Frame(content: nil, done: true)); continue }
                if type == "content_block_delta",
                   let delta = obj["delta"] as? [String: Any],
                   let text = delta["text"] as? String {
                    frames.append(Frame(content: text, done: false))
                }
            }
        }
        return (frames, rest)
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter AnthropicSSEParserTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/AnthropicSSEParser.swift Tests/PetKitTests/AnthropicSSEParserTests.swift
git commit -m "feat(brain): Anthropic SSE parser (pure)"
```

---

## Task 7: 适配器协议 + 两个适配器

**Files:**
- Create: `Sources/PetKit/Brain/AsyncBytes+SSE.swift`（字节级 `allLines` 分行器）
- Create: `Sources/PetKit/Brain/LLMAdapter.swift`
- Create: `Sources/PetKit/Brain/OpenAICompatAdapter.swift`
- Create: `Sources/PetKit/Brain/AnthropicAdapter.swift`
- Test: `Tests/PetKitTests/AsyncBytesSSETests.swift`

> 网络方法不做单测（集成）；它们复用已单测的解析器。**关键修正（OSS 调研）**：不能用 `URLSession.AsyncBytes.lines` 喂 SSE——它会**丢空行**（SSE 事件分隔符）且仅 UTF8，会破坏 Anthropic 多行 `event:`/`data:` 帧。改用下面的字节级 `allLines`（保留空行、去 `\r`），它本身可单测。

- [ ] **Step 1: 写适配器协议**

`Sources/PetKit/Brain/LLMAdapter.swift`:
```swift
/// 统一适配器：给定 provider + key + 提示，产出文本增量流；失败抛错（供 Gateway fallback）。
public protocol LLMAdapter: Sendable {
    func stream(provider: Provider, apiKey: String,
                system: String, messages: [ChatMessage],
                maxTokens: Int, temperature: Double) -> AsyncThrowingStream<String, Error>
}

public enum AdapterError: Error, Equatable { case http(Int), noBody, badURL }
```

- [ ] **Step 2: 写 OpenAICompatAdapter**

`Sources/PetKit/Brain/OpenAICompatAdapter.swift`:
```swift
import Foundation

public struct OpenAICompatAdapter: LLMAdapter {
    private let session: URLSession
    public init(session: URLSession = .shared) { self.session = session }

    public func stream(provider: Provider, apiKey: String,
                       system: String, messages: [ChatMessage],
                       maxTokens: Int, temperature: Double) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let url = URL(string: provider.normalizedBaseURL + "/chat/completions") else {
                        throw AdapterError.badURL
                    }
                    var req = URLRequest(url: url)
                    req.httpMethod = "POST"
                    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    req.setValue("Bearer \(apiKey)", forHTTPHeaderField: "Authorization")
                    req.httpBody = try Self.body(model: provider.defaultModel, system: system,
                                                 messages: messages, maxTokens: maxTokens,
                                                 temperature: temperature, extraBodyJSON: provider.extraBodyJSON)
                    let (bytes, response) = try await session.bytes(for: req)
                    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                        throw AdapterError.http(http.statusCode)
                    }
                    var buffer = ""
                    for try await line in bytes.allLines {   // 保留空行的字节级分行
                        buffer += line + "\n"                 // 真空行重建 \n\n 帧边界
                        let (frames, rest) = OpenAISSEParser.parse(buffer: buffer)
                        buffer = rest
                        for f in frames {
                            if f.done { continuation.finish(); return }
                            if let c = f.content, !c.isEmpty { continuation.yield(c) }
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    static func body(model: String, system: String, messages: [ChatMessage],
                     maxTokens: Int, temperature: Double, extraBodyJSON: String?) throws -> Data {
        var payload: [String: Any] = [
            "model": model,
            "stream": true,
            "max_tokens": maxTokens,
            "temperature": temperature,
            "messages": messages.map { ["role": $0.role.rawValue, "content": $0.content] },
        ]
        if let raw = extraBodyJSON, let data = raw.data(using: .utf8),
           let extra = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            for (k, v) in extra { payload[k] = v }
        }
        return try JSONSerialization.data(withJSONObject: payload)
    }
}
```

- [ ] **Step 3: 写 AnthropicAdapter**

`Sources/PetKit/Brain/AnthropicAdapter.swift`:
```swift
import Foundation

public struct AnthropicAdapter: LLMAdapter {
    private let session: URLSession
    public init(session: URLSession = .shared) { self.session = session }

    public func stream(provider: Provider, apiKey: String,
                       system: String, messages: [ChatMessage],
                       maxTokens: Int, temperature: Double) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let url = URL(string: provider.normalizedBaseURL + "/v1/messages") else {
                        throw AdapterError.badURL
                    }
                    var req = URLRequest(url: url)
                    req.httpMethod = "POST"
                    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    req.setValue(apiKey, forHTTPHeaderField: "x-api-key")
                    req.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
                    // Anthropic：system 单独字段；messages 只含 user/assistant。
                    let convo = messages.filter { $0.role != .system }
                        .map { ["role": $0.role.rawValue, "content": $0.content] }
                    let sys = messages.first(where: { $0.role == .system })?.content ?? ""
                    let payload: [String: Any] = [
                        "model": provider.defaultModel, "stream": true,
                        "max_tokens": maxTokens, "temperature": temperature,
                        "system": sys, "messages": convo,
                    ]
                    req.httpBody = try JSONSerialization.data(withJSONObject: payload)
                    let (bytes, response) = try await session.bytes(for: req)
                    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                        throw AdapterError.http(http.statusCode)
                    }
                    var buffer = ""
                    for try await line in bytes.allLines {   // 保留空行的字节级分行
                        buffer += line + "\n"                 // 真空行重建 \n\n 帧边界
                        let (frames, rest) = AnthropicSSEParser.parse(buffer: buffer)
                        buffer = rest
                        for f in frames {
                            if f.done { continuation.finish(); return }
                            if let c = f.content, !c.isEmpty { continuation.yield(c) }
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}
```

- [ ] **Step 4: 写字节级 allLines 分行器**

`Sources/PetKit/Brain/AsyncBytes+SSE.swift`:
```swift
import Foundation

extension AsyncSequence where Element == UInt8 {
    /// 非破坏性按行切分：保留空行（SSE 的事件分隔），去掉行尾 \r。
    /// URLSession.AsyncBytes.lines 会丢空行且仅 UTF8——对 SSE 不可用（OSS 调研结论）。
    var allLines: AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    var acc: [UInt8] = []
                    for try await byte in self {
                        if byte == 0x0A {                         // \n
                            if acc.last == 0x0D { acc.removeLast() }  // 去 \r
                            continuation.yield(String(decoding: acc, as: UTF8.self))
                            acc.removeAll(keepingCapacity: true)
                        } else {
                            acc.append(byte)
                        }
                    }
                    if !acc.isEmpty { continuation.yield(String(decoding: acc, as: UTF8.self)) }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}
```

- [ ] **Step 5: 写 allLines 测试（验证保留空行 + 去 \r）**

`Tests/PetKitTests/AsyncBytesSSETests.swift`:
```swift
import Testing
import Foundation
@testable import PetKit

@Suite struct AsyncBytesSSETests {
    private func byteStream(_ s: String) -> AsyncStream<UInt8> {
        AsyncStream { c in for b in Array(s.utf8) { c.yield(b) }; c.finish() }
    }
    @Test func preservesBlankLinesBetweenEvents() async throws {
        let fixture = "event: a\ndata: 1\n\nevent: b\ndata: 2\n\n"
        var lines: [String] = []
        for try await line in byteStream(fixture).allLines { lines.append(line) }
        #expect(lines == ["event: a", "data: 1", "", "event: b", "data: 2", ""])
    }
    @Test func stripsTrailingCR() async throws {
        var lines: [String] = []
        for try await line in byteStream("data: x\r\n\r\n").allLines { lines.append(line) }
        #expect(lines == ["data: x", ""])
    }
}
```

- [ ] **Step 6: 运行 allLines 测试 + 全包编译确认**

Run: `./run-tests.sh --filter AsyncBytesSSETests`
Expected: PASS（2 个）。
Run: `swift build --target PetKit`
Expected: `Build complete!`

- [ ] **Step 7: 提交**

```bash
git add Sources/PetKit/Brain/AsyncBytes+SSE.swift Sources/PetKit/Brain/LLMAdapter.swift Sources/PetKit/Brain/OpenAICompatAdapter.swift Sources/PetKit/Brain/AnthropicAdapter.swift Tests/PetKitTests/AsyncBytesSSETests.swift
git commit -m "feat(brain): LLMAdapter + OpenAI/Anthropic adapters + byte-level allLines SSE splitter"
```

---

## Task 8: Gateway（有序 fallback → AsyncStream<SummonEvent>）

**Files:**
- Create: `Sources/PetKit/Brain/Gateway.swift`
- Test: `Tests/PetKitTests/GatewayTests.swift`

- [ ] **Step 1: 写失败测试（用 mock 适配器）**

`Tests/PetKitTests/GatewayTests.swift`:
```swift
import Testing
@testable import PetKit

private struct YieldingAdapter: LLMAdapter {
    let chunks: [String]
    func stream(provider: Provider, apiKey: String, system: String,
                messages: [ChatMessage], maxTokens: Int, temperature: Double)
    -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { c in
            for ch in chunks { c.yield(ch) }
            c.finish()
        }
    }
}
private struct FailingAdapter: LLMAdapter {
    func stream(provider: Provider, apiKey: String, system: String,
                messages: [ChatMessage], maxTokens: Int, temperature: Double)
    -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream { c in c.finish(throwing: AdapterError.http(500)) }
    }
}

@Suite struct GatewayTests {
    private func provider(_ id: String, _ type: ProviderType) -> Provider {
        Provider(id: id, name: id, type: type, baseURL: "https://x", defaultModel: "m")
    }
    private func collect(_ stream: AsyncStream<SummonEvent>) async -> [SummonEvent] {
        var out: [SummonEvent] = []
        for await e in stream { out.append(e) }
        return out
    }

    @Test func streamsChunksFromFirstWorkingProvider() async {
        let gw = Gateway(adapters: [.openAICompat: YieldingAdapter(chunks: ["你好", "喵"])])
        let events = await collect(gw.summon(
            providers: [provider("a", .openAICompat)], keyFor: { _ in "k" },
            system: "s", messages: [], fallbackLines: ["…"], maxTokens: 64, temperature: 0.7))
        #expect(events.contains(.chunk("你好")))
        #expect(events.contains(.chunk("喵")))
        if case .done = events.last! {} else { Issue.record("expected .done last") }
    }

    @Test func fallsThroughToNextProviderOnFailure() async {
        let gw = Gateway(adapters: [
            .anthropic: FailingAdapter(),
            .openAICompat: YieldingAdapter(chunks: ["ok"]),
        ])
        let events = await collect(gw.summon(
            providers: [provider("bad", .anthropic), provider("good", .openAICompat)],
            keyFor: { _ in "k" }, system: "s", messages: [],
            fallbackLines: ["…"], maxTokens: 64, temperature: 0.7))
        #expect(events.contains(.chunk("ok")))
    }

    @Test func emitsFallbackWhenAllFail() async {
        let gw = Gateway(adapters: [.openAICompat: FailingAdapter()])
        let events = await collect(gw.summon(
            providers: [provider("bad", .openAICompat)], keyFor: { _ in "k" },
            system: "s", messages: [], fallbackLines: ["睡着了…"], maxTokens: 64, temperature: 0.7))
        #expect(events.contains(.fallback("睡着了…")))
    }

    @Test func emitsFallbackWhenNoKey() async {
        let gw = Gateway(adapters: [.openAICompat: YieldingAdapter(chunks: ["x"])])
        let events = await collect(gw.summon(
            providers: [provider("a", .openAICompat)], keyFor: { _ in nil },
            system: "s", messages: [], fallbackLines: ["…"], maxTokens: 64, temperature: 0.7))
        #expect(events.contains(.fallback("…")))
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter GatewayTests`
Expected: FAIL（`Gateway` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/Gateway.swift`:
```swift
import Foundation

/// 按 provider 顺序尝试，首个成功的流式返回；全失败 → 随机 fallback 文案。
public struct Gateway: Sendable {
    private let adapters: [ProviderType: LLMAdapter]
    public init(adapters: [ProviderType: LLMAdapter]) { self.adapters = adapters }

    public func summon(providers: [Provider],
                       keyFor: @escaping @Sendable (Provider) -> String?,
                       system: String, messages: [ChatMessage],
                       fallbackLines: [String], maxTokens: Int, temperature: Double) -> AsyncStream<SummonEvent> {
        AsyncStream { continuation in
            let task = Task {
                let enabled = providers.filter { $0.enabled }
                for provider in enabled {
                    guard let adapter = adapters[provider.type], let key = keyFor(provider), !key.isEmpty
                    else { continue }
                    continuation.yield(.meta(model: provider.defaultModel, provider: provider.id))
                    var any = false
                    do {
                        for try await chunk in adapter.stream(provider: provider, apiKey: key,
                                                              system: system, messages: messages,
                                                              maxTokens: maxTokens, temperature: temperature) {
                            any = true
                            continuation.yield(.chunk(chunk))
                        }
                        if any {
                            continuation.yield(.done(source: provider.id))
                            continuation.finish()
                            return
                        }
                        // 无任何内容 → 视为失败，尝试下一个
                    } catch {
                        if any {  // 已吐部分内容后中断：以 done 收尾，不再换源
                            continuation.yield(.done(source: provider.id))
                            continuation.finish()
                            return
                        }
                        // 未吐内容即失败 → 继续下一个 provider
                    }
                }
                continuation.yield(.fallback(fallbackLines.randomElement() ?? "…"))
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter GatewayTests`
Expected: PASS（4 个）。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/Gateway.swift Tests/PetKitTests/GatewayTests.swift
git commit -m "feat(brain): Gateway with ordered fallback -> AsyncStream<SummonEvent>"
```

---

## Task 9: Keychain 密钥存取（协议 + 实现 + 假实现）

**Files:**
- Create: `Sources/PetKit/Brain/Keychain.swift`
- Test: `Tests/PetKitTests/KeychainTests.swift`

> 真实 Keychain 在测试环境可能因无 entitlement/钥匙串而不可用 → 抽象成协议，单测用内存假实现；真实实现手动/运行时验证。
> 规范说明（OSS 调研）：每次调用建**新**查询字典（macOS 已知坑）；本实现用 delete-then-add（可接受），更经典的是 `SecItemAdd` 遇 `errSecDuplicateItem` 再 `SecItemUpdate(kSecValueData)`。`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` 保证重启后可用且不离开本机。

- [ ] **Step 1: 写失败测试（内存假实现）**

`Tests/PetKitTests/KeychainTests.swift`:
```swift
import Testing
@testable import PetKit

@Suite struct KeychainTests {
    @Test func inMemoryStoreRoundTrips() throws {
        let store = InMemorySecretStore()
        try store.set(key: "sk-123", for: "openai")
        #expect(try store.get(for: "openai") == "sk-123")
        try store.delete(for: "openai")
        #expect(try store.get(for: "openai") == nil)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter KeychainTests`
Expected: FAIL（`InMemorySecretStore` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/Keychain.swift`:
```swift
import Foundation
import Security

/// 密钥存储抽象：按 provider id 存取 API key。
public protocol SecretStore: Sendable {
    func set(key: String, for providerID: String) throws
    func get(for providerID: String) throws -> String?
    func delete(for providerID: String) throws
}

/// 测试用内存实现。
public final class InMemorySecretStore: SecretStore, @unchecked Sendable {
    private var storage: [String: String] = [:]
    private let lock = NSLock()
    public init() {}
    public func set(key: String, for id: String) throws { lock.lock(); storage[id] = key; lock.unlock() }
    public func get(for id: String) throws -> String? { lock.lock(); defer { lock.unlock() }; return storage[id] }
    public func delete(for id: String) throws { lock.lock(); storage[id] = nil; lock.unlock() }
}

/// 真实 macOS Keychain 实现（运行时使用）。
public struct KeychainSecretStore: SecretStore {
    private let service = "com.desktoppet.providerKeys"
    public init() {}

    public func set(key: String, for id: String) throws {
        try delete(for: id)
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: id,
            kSecValueData as String: Data(key.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else { throw KeychainError.status(status) }
    }
    public func get(for id: String) throws -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: id,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw KeychainError.status(status) }
        return String(data: data, encoding: .utf8)
    }
    public func delete(for id: String) throws {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: id,
        ]
        let status = SecItemDelete(q as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError.status(status) }
    }
}

public enum KeychainError: Error, Equatable { case status(OSStatus) }
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter KeychainTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/Keychain.swift Tests/PetKitTests/KeychainTests.swift
git commit -m "feat(brain): SecretStore (Keychain + in-memory) for API keys"
```

---

## Task 10: Provider 配置本地持久化

**Files:**
- Create: `Sources/PetKit/Brain/ProviderConfigStore.swift`
- Test: `Tests/PetKitTests/ProviderConfigStoreTests.swift`

- [ ] **Step 1: 写失败测试（临时目录）**

`Tests/PetKitTests/ProviderConfigStoreTests.swift`:
```swift
import Testing
import Foundation
@testable import PetKit

@Suite struct ProviderConfigStoreTests {
    @Test func savesAndLoadsProviders() throws {
        let tmp = URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent("petcfg-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: tmp) }
        let store = ProviderConfigStore(fileURL: tmp)
        let p = Provider(id: "openai", name: "OpenAI", type: .openAICompat,
                         baseURL: "https://api.openai.com/v1", defaultModel: "gpt-5.4")
        try store.save([p])
        let loaded = try store.load()
        #expect(loaded.count == 1)
        #expect(loaded.first?.id == "openai")
    }
    @Test func loadReturnsEmptyWhenMissing() throws {
        let tmp = URL(fileURLWithPath: NSTemporaryDirectory())
            .appendingPathComponent("missing-\(UUID().uuidString).json")
        let store = ProviderConfigStore(fileURL: tmp)
        #expect(try store.load().isEmpty)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter ProviderConfigStoreTests`
Expected: FAIL。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/ProviderConfigStore.swift`:
```swift
import Foundation

/// provider 列表的本地 JSON 持久化（M3 起可换 SQLite）。
public struct ProviderConfigStore: Sendable {
    public let fileURL: URL
    public init(fileURL: URL) { self.fileURL = fileURL }

    /// 默认落点：~/Library/Application Support/DesktopPet/providers.json
    public static func defaultStore() -> ProviderConfigStore {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("DesktopPet", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return ProviderConfigStore(fileURL: base.appendingPathComponent("providers.json"))
    }

    public func load() throws -> [Provider] {
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return [] }
        let data = try Data(contentsOf: fileURL)
        return try JSONDecoder().decode([Provider].self, from: data)
    }
    public func save(_ providers: [Provider]) throws {
        let enc = JSONEncoder(); enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        try enc.encode(providers).write(to: fileURL, options: .atomic)
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter ProviderConfigStoreTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Brain/ProviderConfigStore.swift Tests/PetKitTests/ProviderConfigStoreTests.swift
git commit -m "feat(brain): ProviderConfigStore (local JSON persistence)"
```

---

## Task 11: Brain 门面

**Files:**
- Create: `Sources/PetKit/Brain/Brain.swift`
- Test: `Tests/PetKitTests/GatewayTests.swift`（追加一个 Brain 集成单测，用 mock 适配器）

- [ ] **Step 1: 写失败测试（追加到 GatewayTests.swift 末尾的新 @Suite）**

```swift
@Suite struct BrainTests {
    @Test func summonBuildsPromptAndStreams() async throws {
        let catalog = try SpeciesCatalog.loadBundled()
        let secrets = InMemorySecretStore()
        try secrets.set(key: "k", for: "mock")
        let providers = [Provider(id: "mock", name: "mock", type: .openAICompat,
                                  baseURL: "https://x", defaultModel: "m")]
        let gateway = Gateway(adapters: [.openAICompat: YieldingAdapter(chunks: ["喵~"])])
        let brain = Brain(catalog: catalog, providers: { providers },
                          secrets: secrets, gateway: gateway, fallbackLines: ["…"])
        var text = ""
        for await e in brain.summon(speciesID: "cat", mode: .greet, message: nil, history: []) {
            if case let .chunk(c) = e { text += c }
        }
        #expect(text == "喵~")
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter BrainTests`
Expected: FAIL（`Brain` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Brain/Brain.swift`:
```swift
import Foundation

/// 门面：把 species + mode + message 经 PromptBuilder → Gateway 变成事件流。
public struct Brain: Sendable {
    private let catalog: SpeciesCatalog
    private let providers: @Sendable () -> [Provider]
    private let secrets: SecretStore
    private let gateway: Gateway
    private let fallbackLines: [String]

    public init(catalog: SpeciesCatalog,
                providers: @escaping @Sendable () -> [Provider],
                secrets: SecretStore, gateway: Gateway,
                fallbackLines: [String] = ["…", "*打了个哈欠*"]) {
        self.catalog = catalog; self.providers = providers
        self.secrets = secrets; self.gateway = gateway; self.fallbackLines = fallbackLines
    }

    /// 便捷构造：真实 Keychain + 两个真实适配器 + 本地 provider 配置。
    public static func live(catalog: SpeciesCatalog, configStore: ProviderConfigStore) -> Brain {
        let secrets = KeychainSecretStore()
        let gateway = Gateway(adapters: [
            .openAICompat: OpenAICompatAdapter(),
            .anthropic: AnthropicAdapter(),
        ])
        return Brain(catalog: catalog,
                     providers: { (try? configStore.load()) ?? [] },
                     secrets: secrets, gateway: gateway)
    }

    public func summon(speciesID: String, mode: PetMode,
                       message: String?, history: [ChatMessage]) -> AsyncStream<SummonEvent> {
        let species = catalog.species(id: speciesID) ?? catalog.all.first!
        let system = PromptBuilder.system(species: species, mode: mode)
        let messages = PromptBuilder.messages(species: species, mode: mode,
                                              userMessage: message, history: history)
        let keyFor: @Sendable (Provider) -> String? = { p in (try? secrets.get(for: p.id)) ?? nil }
        return gateway.summon(providers: providers(), keyFor: keyFor,
                              system: system, messages: messages,
                              fallbackLines: fallbackLines, maxTokens: 256, temperature: 0.8)
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter BrainTests`
Expected: PASS。

- [ ] **Step 5: 全量测试 + 提交**

Run: `./run-tests.sh`
Expected: 全绿。
```bash
git add Sources/PetKit/Brain/Brain.swift Tests/PetKitTests/GatewayTests.swift
git commit -m "feat(brain): Brain facade (species+mode -> prompt -> gateway stream)"
```

---

## Task 12: PetController 接入 Brain + 气泡状态

**Files:**
- Modify: `Sources/PetKit/PetController.swift`
- Test: `Tests/PetKitTests/PetControllerTests.swift`（追加）

- [ ] **Step 1: 写失败测试（追加）**

```swift
    @Test func summonStreamsIntoBubble() async throws {
        let catalog = try SpeciesCatalog.loadBundled()
        let secrets = InMemorySecretStore(); try secrets.set(key: "k", for: "mock")
        let gateway = Gateway(adapters: [.openAICompat: YieldingAdapter(chunks: ["你", "好"])])
        let brain = Brain(catalog: catalog,
                          providers: { [Provider(id: "mock", name: "m", type: .openAICompat, baseURL: "https://x", defaultModel: "m")] },
                          secrets: secrets, gateway: gateway, fallbackLines: ["…"])
        let c = PetController(catalog: catalog, speciesID: "cat", brain: brain)
        await c.summon(mode: .greet, message: nil)
        #expect(c.bubbleText == "你好")
        #expect(c.state == .happy)
    }
```
> 注：`YieldingAdapter`/`FailingAdapter` 定义在 `GatewayTests.swift`。把这两个 mock 适配器**移动**到一个新的非测试可见处不必要——改为在 `PetControllerTests.swift` 顶部复制一份同名 `private struct YieldingAdapter`（test target 内同名 private 类型在不同文件互不冲突）。

- [ ] **Step 2: 运行确认失败**

Run: `./run-tests.sh --filter PetControllerTests`
Expected: FAIL（`PetController` 无 `brain`/`bubbleText`/`summon`）。

- [ ] **Step 3: 修改 PetController**

在 `Sources/PetKit/PetController.swift` 中：
1）给类加可选 brain 与气泡状态属性（放在现有属性后）：
```swift
    public private(set) var bubbleText: String?
    public private(set) var isStreaming: Bool = false
    private let brain: Brain?
```
2）改 `init` 增加 brain 参数（保留旧签名兼容 M1 测试 → 提供默认值）：
```swift
    public init(catalog: SpeciesCatalog, speciesID: String, brain: Brain? = nil) {
        self.catalog = catalog
        self.species = catalog.species(id: speciesID) ?? catalog.all[0]
        self.brain = brain
    }
```
3）新增 `summon`（异步，流式写气泡）：
```swift
    @MainActor
    public func summon(mode: PetMode, message: String?) async {
        guard let brain else { setState(.happy); return }   // 无大脑退回占位
        isStreaming = true
        bubbleText = ""
        setState(.thinking)
        var got = false
        for await event in brain.summon(speciesID: species.id, mode: mode, message: message, history: []) {
            switch event {
            case .chunk(let c):
                got = true
                if state != .happy { setState(.happy) }
                bubbleText = (bubbleText ?? "") + c
            case .fallback(let t):
                bubbleText = t
            case .done, .meta, .error:
                break
            }
        }
        if !got, (bubbleText?.isEmpty ?? true) { bubbleText = "…" }
        isStreaming = false
    }
```
4）改 `handleClick`：单击/双击触发 greet（保留连点暴走）：
```swift
    @discardableResult
    public func handleClick(count: Int) -> ClickOutcome {
        let outcome = ClickInterpreter.outcome(forClickCount: count)
        switch outcome {
        case .summon, .pokeThenSummon:
            if brain != nil { Task { await summon(mode: .greet, message: nil) } }
            else { setState(.happy) }
        case .flail:
            setState(.startled)
        }
        return outcome
    }
```

- [ ] **Step 4: 运行确认通过**

Run: `./run-tests.sh --filter PetControllerTests`
Expected: PASS（含 M1 旧测试仍绿——旧 `init(catalog:speciesID:)` 因默认参数仍可用）。

- [ ] **Step 5: 全量测试 + 提交**

Run: `./run-tests.sh`
Expected: 全绿。
```bash
git add Sources/PetKit/PetController.swift Tests/PetKitTests/PetControllerTests.swift
git commit -m "feat(petkit): PetController streams Brain replies into a speech bubble"
```

---

## Task 13: 气泡视图 + 接入 PetRootView

**Files:**
- Create: `Sources/PetApp/SpeechBubble.swift`
- Modify: `Sources/PetApp/PetRootView.swift`
- Modify: `Sources/PetApp/AppDelegate.swift`

> 视觉方向见 `-design-prompts.md` §1（frosted 气泡 + 打字机 caret）。

- [ ] **Step 1: 写 SpeechBubble**

`Sources/PetApp/SpeechBubble.swift`:
```swift
import SwiftUI

struct SpeechBubble: View {
    let text: String
    let streaming: Bool
    let tint: Color

    var body: some View {
        HStack(spacing: 2) {
            Text(text)
                .font(.system(size: 12))
                .foregroundStyle(.primary)
            if streaming {
                Text("▍").font(.system(size: 12)).foregroundStyle(tint)
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(tint.opacity(0.4)))
        .frame(maxWidth: 220, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .transition(.opacity.combined(with: .scale(scale: 0.92)))
    }
}
```

- [ ] **Step 2: PetRootView 渲染气泡**

在 `PetRootView` 的 `body` 里，把精灵 `Text(...)` 包进一个 `VStack`，气泡在上：
```swift
        VStack(spacing: 6) {
            if let bubble = controller.bubbleText, !bubble.isEmpty {
                SpeechBubble(text: bubble, streaming: controller.isStreaming,
                             tint: Color(hex: controller.species.color))
            }
            // ……（原有精灵 Text(controller.currentSprite) 那段保持不变，连同其 font/glow/gesture）
        }
```
> 保持原有 `frameTimer`/`idleTimer`/手势修饰符挂在精灵 `Text` 上不变；仅在外层套 `VStack` 并在上方插入气泡。

- [ ] **Step 3: AppDelegate 注入 live Brain，并放大浮窗以容纳气泡**

在 `AppDelegate.applicationDidFinishLaunching` 中：
```swift
        let catalog = (try? SpeciesCatalog.loadBundled()) ?? SpeciesCatalog(all: [])
        let configStore = ProviderConfigStore.defaultStore()
        let brain = Brain.live(catalog: catalog, configStore: configStore)
        let controller = PetController(catalog: catalog, speciesID: "cat", brain: brain)

        let size = NSSize(width: 240, height: 200)   // 原 160x140 → 容纳气泡
```
（其余构造浮窗/挂 NSHostingView/onDrag 注入不变。）

- [ ] **Step 4: 编译 + 提交**

Run: `swift build`
Expected: `Build complete!`
```bash
git add Sources/PetApp/SpeechBubble.swift Sources/PetApp/PetRootView.swift Sources/PetApp/AppDelegate.swift
git commit -m "feat(app): streaming speech bubble wired to PetController"
```

---

## Task 14: 最小统一配置界面 + 设置窗

**Files:**
- Create: `Sources/PetApp/ProvidersConfigView.swift`
- Create: `Sources/PetApp/SettingsWindow.swift`
- Modify: `Sources/PetApp/AppDelegate.swift`

> 信息架构见 spec §7 / design-prompts §2。M2 做**可用**的最小版：列出 provider、增/改一个（名称/类型/baseURL/key/默认模型）、保存（key 入 Keychain、provider 入 JSON）、Base URL 实时解析预览。完整 master/detail 精修待视觉稿。
> 范式（macai, Apache-2.0）：后续加的 **Test Connection 必须复用运行时适配器**（构造 Provider+key 发一次真实流式请求），绿灯=真请求可用；`resolvedURL` 归一化要防重复 `/v1` 并尊重 Gemini 的 `/openai` 后缀。

- [ ] **Step 1: 写 ProvidersConfigView**

`Sources/PetApp/ProvidersConfigView.swift`:
```swift
import SwiftUI
import PetKit

@MainActor
final class ProvidersConfigModel: ObservableObject {
    @Published var providers: [Provider] = []
    @Published var name = "OpenAI"
    @Published var typeRaw = ProviderType.openAICompat.rawValue
    @Published var baseURL = "https://api.openai.com/v1"
    @Published var model = "gpt-5.4"
    @Published var apiKey = ""

    private let store = ProviderConfigStore.defaultStore()
    private let secrets = KeychainSecretStore()

    var resolvedURL: String {
        let b = baseURL.hasSuffix("/") ? String(baseURL.dropLast()) : baseURL
        return (typeRaw == ProviderType.anthropic.rawValue) ? b + "/v1/messages" : b + "/chat/completions"
    }

    func load() { providers = (try? store.load()) ?? [] }

    func add() {
        let id = name.lowercased().replacingOccurrences(of: " ", with: "-")
        let p = Provider(id: id, name: name,
                         type: ProviderType(rawValue: typeRaw) ?? .openAICompat,
                         baseURL: baseURL, defaultModel: model, models: [model], enabled: true)
        var list = providers.filter { $0.id != id }
        list.append(p)
        try? store.save(list)
        if !apiKey.isEmpty { try? secrets.set(key: apiKey, for: id) }
        apiKey = ""
        load()
    }
}

struct ProvidersConfigView: View {
    @StateObject private var m = ProvidersConfigModel()

    var body: some View {
        HStack(spacing: 0) {
            // 左：列表
            List(m.providers) { p in
                HStack {
                    Circle().fill(p.enabled ? .green : .secondary).frame(width: 8, height: 8)
                    Text(p.name); Spacer()
                    Text(p.defaultModel).font(.caption).foregroundStyle(.secondary)
                }
            }
            .frame(width: 200)
            Divider()
            // 右：新增/编辑
            Form {
                TextField("名称", text: $m.name)
                Picker("类型", selection: $m.typeRaw) {
                    Text("OpenAI 兼容").tag(ProviderType.openAICompat.rawValue)
                    Text("Anthropic").tag(ProviderType.anthropic.rawValue)
                }
                TextField("Base URL", text: $m.baseURL)
                Text("→ \(m.resolvedURL)").font(.caption).foregroundStyle(.secondary)
                SecureField("API Key（存入 Keychain）", text: $m.apiKey)
                TextField("默认模型", text: $m.model)
                Button("保存 Provider") { m.add() }
            }
            .padding()
        }
        .frame(width: 560, height: 320)
        .onAppear { m.load() }
    }
}
```

- [ ] **Step 2: 写 SettingsWindow（承载 + 菜单/快捷键 ⌘,）**

`Sources/PetApp/SettingsWindow.swift`:
```swift
import AppKit
import SwiftUI

final class SettingsWindowController {
    private var window: NSWindow?
    func show() {
        if let w = window { w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); return }
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 320),
                         styleMask: [.titled, .closable], backing: .buffered, defer: false)
        w.title = "Desktop Pet 设置"
        w.center()
        w.contentView = NSHostingView(rootView: ProvidersConfigView())
        w.isReleasedWhenClosed = false
        window = w
        w.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}
```

- [ ] **Step 3: AppDelegate 加菜单栏 + 打开设置**

在 `AppDelegate` 中加属性与方法，并在 `applicationDidFinishLaunching` 末尾调用 `installMenu()`：
```swift
    private let settings = SettingsWindowController()

    @objc private func openSettings() { settings.show() }

    private func installMenu() {
        let mainMenu = NSMenu()
        let appItem = NSMenuItem(); mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "设置…", action: #selector(openSettings), keyEquivalent: ",")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        NSApp.mainMenu = mainMenu
    }
```
> `.accessory` 应用没有常规菜单栏，⌘, 仍可经 mainMenu 生效；若不便，下一里程碑改用 `NSStatusItem` 托盘（M7）。M2 也可在浮窗右下增加一个齿轮按钮调用 `settings.show()`（可选）。

- [ ] **Step 4: 编译 + 提交**

Run: `swift build`
Expected: `Build complete!`
```bash
git add Sources/PetApp/ProvidersConfigView.swift Sources/PetApp/SettingsWindow.swift Sources/PetApp/AppDelegate.swift
git commit -m "feat(app): minimal unified provider config UI + settings window"
```

---

## Task 15: 验收（自动 + 手动）

- [ ] **Step 1: 全量测试**

Run: `cd ~/Desktop/project/DesktopPet && ./run-tests.sh`
Expected: 全绿（M1 + M2 全部 suite）。

- [ ] **Step 2: 全包编译**

Run: `swift build`
Expected: `Build complete!`（PetKit + PetApp）。

- [ ] **Step 3: 手动端到端（需真实 key）**

```bash
swift run PetApp
```
然后：⌘,（或浮窗齿轮）打开设置 → 填一个真实 provider（如 OpenAI 兼容：name=OpenAI、baseURL=https://api.openai.com/v1、key=你的key、model=某可用模型）→ 保存 → 关设置 → **点击宠物** → 期望气泡里出现**流式中文回复**（逐字），宠物 thinking→happy。无网络/无 key 时气泡回退到本地 `…`/罐头话（不崩）。

- [ ] **Step 4: 提交（若有手动修正）**

```bash
git add -A && git commit -m "chore(m2): acceptance pass (tests green, build ok, manual reply verified)"
```

---

## M2 完成判据（Definition of Done）
- `./run-tests.sh` 全绿：新增 Provider/SafeFormatter/PromptBuilder/OpenAISSEParser/AnthropicSSEParser/Gateway/Keychain/ProviderConfigStore/Brain/PetController 测试 + M1 全部仍绿。
- `swift build` 全包通过。
- 运行时：配置一个真实 provider 后，**点击宠物得到流式 LLM 回复**渲染进气泡；无 key/网络失败优雅回退本地文案。
- 逐任务提交，`main` 干净。

## 后续里程碑（各自单独出 plan）
- **M3**：SQLite 存储与记忆（短期上下文窗口接入 `Brain.summon` 的 history、长期画像、用量账本+成本、对话归档脱敏）。
- **M4**：全局上下文捕获 + 隐私（把选区/截图OCR/文档/拖文件喂给 `Brain.summon` 作 message/context，新增对应 mode）。
- **M5**：AgentWatch。 **M6**：全 27 物种 + gacha + 图鉴。 **M7**：漫游/点击穿透/托盘/全局热键/通知/签名公证。
