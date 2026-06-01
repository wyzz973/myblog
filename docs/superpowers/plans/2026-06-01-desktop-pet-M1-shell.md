# Desktop Pet — M1（基础外壳）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **✅ 状态：M1 已完成（2026-06-01）。** 在新仓库 `~/Desktop/project/DesktopPet/` 实现，10 个提交（`78811e1`→`9f341fc`）。验收：19 个测试全绿、`swift build` 全包通过、PetApp 启动冒烟无崩溃、`main` 未动。
> **环境偏差**：本机仅装 Command Line Tools（无完整 Xcode），其 SDK 不含 XCTest 运行时 → 测试从计划里的 XCTest **1:1 移植为 Apple Swift Testing**（`import Testing`/`@Test`/`#expect`，断言语义不变），经仓库内 `./run-tests.sh` 运行（裸 `swift test` 在此环境不可用）。另：`SpeciesCatalog.loadBundled` 拆为无参 + 带 `bundle:` 两个重载（Swift 6 下 `Bundle.module` 为 internal，不能作 public 函数默认参数）；`SpriteRenderer` 加 `import Foundation`、`PetRootView` 加 `import Combine`。后续里程碑（M2+）的计划应直接采用 Swift Testing。

**Goal:** 在一个全新的独立 Swift 仓库里，做出一只**能在 macOS 桌面上常驻、透明置顶、可拖拽、有帧动画与状态机、点击有反应**的 ASCII 宠物（暂用本地罐头话，无 LLM）。

**Architecture:** SwiftPM 包，三类目标：`PetKit`（纯域逻辑：物种模型/精灵渲染/状态机，无 UI，可 `swift test`）、`PetApp`（可执行：AppKit 透明 `NSPanel` 浮窗 + SwiftUI 渲染 + 手势）、`PetKitTests`。M1 用 SwiftPM 可执行直接 `swift run` 开发；正式 .app bundle/签名/公证留到 M7。

**Tech Stack:** Swift 5.10+, SwiftPM, AppKit (`NSPanel`/`NSApplication`), SwiftUI (`NSHostingView`), Observation (`@Observable`), XCTest。最低 macOS 14。

> 关联设计：`MyBlog:docs/superpowers/specs/2026-06-01-desktop-pet-design.md`（§4 架构、§5 外壳与交互、§11 物种）。视觉最终经 Stitch/Claude design 出稿后再精修（见同目录 `-design-prompts.md` §1）；本里程碑只做**功能与结构**，外观用克制的占位样式。

---

## 文件结构（新仓库 `~/Desktop/project/DesktopPet/`）

```
DesktopPet/
  Package.swift
  .gitignore
  Sources/
    PetKit/
      Rarity.swift            # 稀有度枚举
      Species.swift           # 物种 Codable 模型
      SpeciesCatalog.swift    # 从 bundle 的 species.json 加载目录
      SpriteRenderer.swift    # {E} 眼睛替换 → 多行字符串（纯函数）
      PetState.swift          # 14 态枚举 + 每态默认眼睛字形
      ClickInterpreter.swift  # 点击数 → 动作（纯函数）
      IdlePolicy.swift        # 空闲时长 → 状态转移（纯函数）
      PetController.swift      # @Observable，驱动 UI 的状态/帧
      Resources/
        species.json          # M1 先放 2 只样本（cat/duck）；全 27 只在 M6
    PetApp/
      main.swift              # NSApplication 引导
      AppDelegate.swift       # 创建浮窗
      OverlayPanel.swift      # 透明无边框置顶 NSPanel
      PetRootView.swift       # SwiftUI：订阅 PetController，渲染精灵+气泡
  Tests/
    PetKitTests/
      SpeciesTests.swift
      SpriteRendererTests.swift
      PetStateTests.swift
      ClickInterpreterTests.swift
      IdlePolicyTests.swift
```

职责边界：`PetKit` 不 import AppKit/SwiftUI（除 `PetController` 用 `Observation`）。所有判定逻辑（点击解释、空闲转移、渲染、解码）都是纯函数/纯类型 → 单测锁死。`PetApp` 只负责窗口与手势的"接线"。

---

## Task 1: 脚手架（新仓库 + SwiftPM 包）

**Files:**
- Create: `~/Desktop/project/DesktopPet/Package.swift`
- Create: `~/Desktop/project/DesktopPet/.gitignore`
- Create: `~/Desktop/project/DesktopPet/Sources/PetKit/Placeholder.swift`
- Create: `~/Desktop/project/DesktopPet/Tests/PetKitTests/SmokeTests.swift`

- [ ] **Step 1: 创建目录与 git 仓库**

Run:
```bash
mkdir -p ~/Desktop/project/DesktopPet/Sources/PetKit/Resources \
         ~/Desktop/project/DesktopPet/Sources/PetApp \
         ~/Desktop/project/DesktopPet/Tests/PetKitTests
cd ~/Desktop/project/DesktopPet && git init
```

- [ ] **Step 2: 写 `Package.swift`**

```swift
// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "DesktopPet",
    platforms: [.macOS(.v14)],
    targets: [
        .target(
            name: "PetKit",
            resources: [.process("Resources")]
        ),
        .executableTarget(
            name: "PetApp",
            dependencies: ["PetKit"]
        ),
        .testTarget(
            name: "PetKitTests",
            dependencies: ["PetKit"]
        ),
    ]
)
```

- [ ] **Step 3: 写 `.gitignore`**

```gitignore
.DS_Store
/.build
/Packages
xcuserdata/
*.xcodeproj
.swiftpm/
```

- [ ] **Step 4: 占位源 + 冒烟测试**

`Sources/PetKit/Placeholder.swift`:
```swift
public enum PetKit {
    public static let version = "0.1.0"
}
```

`Tests/PetKitTests/SmokeTests.swift`:
```swift
import XCTest
@testable import PetKit

final class SmokeTests: XCTestCase {
    func testVersion() {
        XCTAssertEqual(PetKit.version, "0.1.0")
    }
}
```

- [ ] **Step 5: 验证构建与测试通过**

Run: `cd ~/Desktop/project/DesktopPet && swift test`
Expected: PASS（1 test）。

- [ ] **Step 6: 提交**

```bash
cd ~/Desktop/project/DesktopPet
git add -A
git commit -m "chore: scaffold DesktopPet SwiftPM package (PetKit + PetApp + tests)"
```

---

## Task 2: 物种模型（Species / Rarity，Codable）

**Files:**
- Create: `Sources/PetKit/Rarity.swift`
- Create: `Sources/PetKit/Species.swift`
- Create: `Sources/PetKit/Resources/species.json`
- Test: `Tests/PetKitTests/SpeciesTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/SpeciesTests.swift`:
```swift
import XCTest
@testable import PetKit

final class SpeciesTests: XCTestCase {
    func testDecodeSpecies() throws {
        let json = """
        {
          "id": "cat",
          "name": "终端猫",
          "rarity": "common",
          "color": "#7dbf8e",
          "title": "角落观察者",
          "personality": "慵懒、毒舌、偶尔关心你",
          "catchphrase": "meow.",
          "stats": {"energy": 40, "curiosity": 70},
          "frames": [["/\\\\__/\\\\", "( {E} {E} )"], ["/\\\\__/\\\\", "( -  - )"]],
          "description": "蹲在角落看你写代码的猫。",
          "companionTip": "心情低落时点点它。"
        }
        """
        let s = try JSONDecoder().decode(Species.self, from: Data(json.utf8))
        XCTAssertEqual(s.id, "cat")
        XCTAssertEqual(s.rarity, .common)
        XCTAssertEqual(s.frames.count, 2)
        XCTAssertEqual(s.frames[0][1], "( {E} {E} )")
        XCTAssertEqual(s.stats["curiosity"], 70)
    }
}
```

- [ ] **Step 2: 运行测试确认失败**

Run: `swift test --filter SpeciesTests`
Expected: FAIL（`Species` / `Rarity` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/Rarity.swift`:
```swift
public enum Rarity: String, Codable, Sendable, CaseIterable {
    case common, uncommon, rare, epic, legendary
}
```

`Sources/PetKit/Species.swift`:
```swift
import Foundation

public struct Species: Codable, Sendable, Equatable, Identifiable {
    public let id: String            // slug，如 "cat"
    public let name: String          // 中文名
    public let rarity: Rarity
    public let color: String         // hex 颜色
    public let title: String         // 称号
    public let personality: String
    public let catchphrase: String
    public let stats: [String: Int]  // 松散的属性表
    public let frames: [[String]]    // 每帧是若干行，行内含 {E} 眼睛标记
    public let description: String
    public let companionTip: String

    public init(id: String, name: String, rarity: Rarity, color: String,
                title: String, personality: String, catchphrase: String,
                stats: [String: Int], frames: [[String]],
                description: String, companionTip: String) {
        self.id = id; self.name = name; self.rarity = rarity; self.color = color
        self.title = title; self.personality = personality; self.catchphrase = catchphrase
        self.stats = stats; self.frames = frames
        self.description = description; self.companionTip = companionTip
    }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `swift test --filter SpeciesTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/Rarity.swift Sources/PetKit/Species.swift Tests/PetKitTests/SpeciesTests.swift
git commit -m "feat(petkit): Species/Rarity Codable models"
```

---

## Task 3: 物种目录加载（SpeciesCatalog，从 bundle 读 species.json）

**Files:**
- Create: `Sources/PetKit/Resources/species.json`
- Create: `Sources/PetKit/SpeciesCatalog.swift`
- Test: `Tests/PetKitTests/SpeciesTests.swift`（追加）

- [ ] **Step 1: 写样本 `species.json`（M1 先 2 只）**

`Sources/PetKit/Resources/species.json`:
```json
[
  {
    "id": "cat", "name": "终端猫", "rarity": "common", "color": "#7dbf8e",
    "title": "角落观察者", "personality": "慵懒、毒舌、偶尔关心你", "catchphrase": "meow.",
    "stats": {"energy": 40, "curiosity": 70, "chaos": 30, "focus": 60, "warmth": 55},
    "frames": [
      [" /\\_/\\ ", "( {E} {E} )", " > ^ < "],
      [" /\\_/\\ ", "( {E}  {E})", " > ^ < "]
    ],
    "description": "蹲在角落看你写代码的猫。", "companionTip": "心情低落时点点它。"
  },
  {
    "id": "duck", "name": "小黄鸭", "rarity": "common", "color": "#f5c542",
    "title": "橡皮小侦探", "personality": "话痨、好奇、爱提问", "catchphrase": "嘎。",
    "stats": {"energy": 65, "curiosity": 85, "chaos": 45, "focus": 40, "warmth": 70},
    "frames": [
      ["  __ ", "<{E} )", " (__)"],
      ["  __ ", "<{E} )", " /__)"]
    ],
    "description": "经典的 rubber-duck，听你讲思路。", "companionTip": "卡住时对它讲一遍。"
  }
]
```

- [ ] **Step 2: 写失败测试（追加到 SpeciesTests.swift）**

```swift
    func testCatalogLoadsBundledSpecies() throws {
        let catalog = try SpeciesCatalog.loadBundled()
        XCTAssertGreaterThanOrEqual(catalog.all.count, 2)
        XCTAssertNotNil(catalog.species(id: "cat"))
        XCTAssertEqual(catalog.species(id: "duck")?.name, "小黄鸭")
        XCTAssertNil(catalog.species(id: "nonexistent"))
    }
```

- [ ] **Step 3: 运行确认失败**

Run: `swift test --filter SpeciesTests/testCatalogLoadsBundledSpecies`
Expected: FAIL（`SpeciesCatalog` 未定义）。

- [ ] **Step 4: 写实现**

`Sources/PetKit/SpeciesCatalog.swift`:
```swift
import Foundation

public struct SpeciesCatalog: Sendable {
    public let all: [Species]
    private let byID: [String: Species]

    public init(all: [Species]) {
        self.all = all
        self.byID = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })
    }

    public func species(id: String) -> Species? { byID[id] }

    public enum LoadError: Error { case resourceMissing }

    /// 从 PetKit 的 bundle 资源加载 species.json。
    public static func loadBundled(bundle: Bundle = .module) throws -> SpeciesCatalog {
        guard let url = bundle.url(forResource: "species", withExtension: "json") else {
            throw LoadError.resourceMissing
        }
        let data = try Data(contentsOf: url)
        let species = try JSONDecoder().decode([Species].self, from: data)
        return SpeciesCatalog(all: species)
    }
}
```

- [ ] **Step 5: 运行确认通过**

Run: `swift test --filter SpeciesTests`
Expected: PASS（全部）。

- [ ] **Step 6: 提交**

```bash
git add Sources/PetKit/Resources/species.json Sources/PetKit/SpeciesCatalog.swift Tests/PetKitTests/SpeciesTests.swift
git commit -m "feat(petkit): bundled species.json + SpeciesCatalog loader"
```

---

## Task 4: 状态与眼睛字形（PetState）

**Files:**
- Create: `Sources/PetKit/PetState.swift`
- Test: `Tests/PetKitTests/PetStateTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/PetStateTests.swift`:
```swift
import XCTest
@testable import PetKit

final class PetStateTests: XCTestCase {
    func testHasFourteenStates() {
        XCTAssertEqual(PetState.allCases.count, 14)
    }
    func testEyeForKnownStates() {
        XCTAssertEqual(PetState.thinking.eye, "?")
        XCTAssertEqual(PetState.sleeping.eye, "—")
        XCTAssertEqual(PetState.happy.eye, "^")
        XCTAssertEqual(PetState.idle.eye, "·")
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `swift test --filter PetStateTests`
Expected: FAIL（`PetState` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/PetState.swift`:
```swift
public enum PetState: String, Sendable, CaseIterable {
    case idle, thinking, typing, building, juggling, conducting
    case error, happy, notification, sleeping, yawning, startled
    case sweeping, carrying

    /// 该状态下 {E} 替换用的默认眼睛字形（沿用网页版 STATE_EYE，可后续微调）。
    public var eye: String {
        switch self {
        case .thinking: return "?"
        case .sleeping, .yawning: return "—"
        case .happy: return "^"
        case .startled, .error, .notification: return "O"
        case .typing: return "·"
        default: return "·"
        }
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `swift test --filter PetStateTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/PetState.swift Tests/PetKitTests/PetStateTests.swift
git commit -m "feat(petkit): PetState enum (14 states) + per-state eye glyph"
```

---

## Task 5: 精灵渲染（SpriteRenderer，纯函数）

**Files:**
- Create: `Sources/PetKit/SpriteRenderer.swift`
- Test: `Tests/PetKitTests/SpriteRendererTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/SpriteRendererTests.swift`:
```swift
import XCTest
@testable import PetKit

final class SpriteRendererTests: XCTestCase {
    func testReplacesEyeMarkerAndJoinsLines() {
        let frame = [" /\\_/\\ ", "( {E} {E} )", " > ^ < "]
        let out = SpriteRenderer.render(frame: frame, eye: "·")
        XCTAssertEqual(out, " /\\_/\\ \n( · · )\n > ^ < ")
    }
    func testNoMarkerLeavesLineUnchanged() {
        XCTAssertEqual(SpriteRenderer.render(frame: ["abc"], eye: "·"), "abc")
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `swift test --filter SpriteRendererTests`
Expected: FAIL（`SpriteRenderer` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/SpriteRenderer.swift`:
```swift
public enum SpriteRenderer {
    /// 把一帧里每行的 {E} 替换为眼睛字形，再用换行拼接（对应网页版 renderSprite）。
    public static func render(frame: [String], eye: String) -> String {
        frame.map { $0.replacingOccurrences(of: "{E}", with: eye) }
             .joined(separator: "\n")
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `swift test --filter SpriteRendererTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/SpriteRenderer.swift Tests/PetKitTests/SpriteRendererTests.swift
git commit -m "feat(petkit): SpriteRenderer ({E} eye substitution)"
```

---

## Task 6: 点击解释器（ClickInterpreter，纯函数）

**Files:**
- Create: `Sources/PetKit/ClickInterpreter.swift`
- Test: `Tests/PetKitTests/ClickInterpreterTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/ClickInterpreterTests.swift`:
```swift
import XCTest
@testable import PetKit

final class ClickInterpreterTests: XCTestCase {
    func testSingleClickSummons() {
        XCTAssertEqual(ClickInterpreter.outcome(forClickCount: 1), .summon)
    }
    func testDoubleClickPokesThenSummons() {
        XCTAssertEqual(ClickInterpreter.outcome(forClickCount: 2), .pokeThenSummon)
    }
    func testQuadClickFlails() {
        XCTAssertEqual(ClickInterpreter.outcome(forClickCount: 4), .flail)
        XCTAssertEqual(ClickInterpreter.outcome(forClickCount: 6), .flail)
    }
    func testTripleClickStillSummons() {
        XCTAssertEqual(ClickInterpreter.outcome(forClickCount: 3), .summon)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `swift test --filter ClickInterpreterTests`
Expected: FAIL（`ClickInterpreter` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/ClickInterpreter.swift`:
```swift
public enum ClickOutcome: Equatable, Sendable {
    case summon          // 召唤说话
    case pokeThenSummon  // 戳一下 + 说话
    case flail           // 暴走甩动
}

public enum ClickInterpreter {
    /// 在点击合并窗口结束后，按本窗口内的点击次数决定动作（对应网页版 handleClick）。
    public static func outcome(forClickCount count: Int) -> ClickOutcome {
        if count >= 4 { return .flail }
        if count == 2 { return .pokeThenSummon }
        return .summon
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `swift test --filter ClickInterpreterTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/ClickInterpreter.swift Tests/PetKitTests/ClickInterpreterTests.swift
git commit -m "feat(petkit): ClickInterpreter (click-count -> outcome)"
```

---

## Task 7: 空闲策略（IdlePolicy，纯函数）

**Files:**
- Create: `Sources/PetKit/IdlePolicy.swift`
- Test: `Tests/PetKitTests/IdlePolicyTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/IdlePolicyTests.swift`:
```swift
import XCTest
@testable import PetKit

final class IdlePolicyTests: XCTestCase {
    func testYawnsAfter60sIdle() {
        XCTAssertEqual(IdlePolicy.nextState(current: .idle, idleSeconds: 61), .yawning)
    }
    func testReturnsToIdleAfterTransient() {
        // 非空闲态、未到打哈欠阈值、已过短暂态保持时间 -> 回 idle
        XCTAssertEqual(IdlePolicy.nextState(current: .happy, idleSeconds: 3), .idle)
    }
    func testNoChangeWhileFresh() {
        XCTAssertNil(IdlePolicy.nextState(current: .idle, idleSeconds: 1))
    }
    func testAlreadySleepingNoYawn() {
        XCTAssertNil(IdlePolicy.nextState(current: .sleeping, idleSeconds: 120))
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `swift test --filter IdlePolicyTests`
Expected: FAIL（`IdlePolicy` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/IdlePolicy.swift`:
```swift
import Foundation

public enum IdlePolicy {
    public static let yawnThreshold: TimeInterval = 60
    public static let transientHold: TimeInterval = 2.5

    /// 给定当前状态与空闲秒数，返回应切换到的状态；nil 表示不变。
    /// 对应网页版的 idle tick：>60s 打哈欠（随后睡），瞬时态超过保持时间回 idle。
    public static func nextState(current: PetState, idleSeconds: TimeInterval) -> PetState? {
        if idleSeconds > yawnThreshold {
            if current != .sleeping && current != .yawning { return .yawning }
            return nil
        }
        if idleSeconds > transientHold,
           current != .idle, current != .sleeping, current != .yawning {
            return .idle
        }
        return nil
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `swift test --filter IdlePolicyTests`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetKit/IdlePolicy.swift Tests/PetKitTests/IdlePolicyTests.swift
git commit -m "feat(petkit): IdlePolicy (idle -> yawn/sleep/idle transitions)"
```

---

## Task 8: 可观察控制器（PetController，@Observable）

**Files:**
- Create: `Sources/PetKit/PetController.swift`
- Test: `Tests/PetKitTests/PetControllerTests.swift`

- [ ] **Step 1: 写失败测试**

`Tests/PetKitTests/PetControllerTests.swift`:
```swift
import XCTest
@testable import PetKit

final class PetControllerTests: XCTestCase {
    private func makeController() throws -> PetController {
        let catalog = try SpeciesCatalog.loadBundled()
        return PetController(catalog: catalog, speciesID: "cat")
    }
    func testStartsIdleWithChosenSpecies() throws {
        let c = try makeController()
        XCTAssertEqual(c.state, .idle)
        XCTAssertEqual(c.species.id, "cat")
    }
    func testCurrentSpriteUsesStateEye() throws {
        let c = try makeController()
        // cat 第 0 帧第 1 行 "( {E} {E} )" → idle 眼睛 "·"
        XCTAssertTrue(c.currentSprite.contains("( · · )"))
    }
    func testSetTransientStateRevertsLogicViaIdlePolicy() throws {
        let c = try makeController()
        c.setState(.happy)
        XCTAssertEqual(c.state, .happy)
        // 模拟空闲推进：超过瞬时保持时间 → 回 idle
        c.advanceIdle(by: 3)
        XCTAssertEqual(c.state, .idle)
    }
    func testFrameAdvanceCyclesWithinFrameCount() throws {
        let c = try makeController()
        let count = c.species.frames.count
        c.advanceFrame()
        XCTAssertEqual(c.frameIndex, 1 % count)
    }
}
```

- [ ] **Step 2: 运行确认失败**

Run: `swift test --filter PetControllerTests`
Expected: FAIL（`PetController` 未定义）。

- [ ] **Step 3: 写实现**

`Sources/PetKit/PetController.swift`:
```swift
import Foundation
import Observation

@Observable
public final class PetController {
    public private(set) var state: PetState = .idle
    public private(set) var frameIndex: Int = 0
    public private(set) var species: Species

    private let catalog: SpeciesCatalog

    public init(catalog: SpeciesCatalog, speciesID: String) {
        self.catalog = catalog
        self.species = catalog.species(id: speciesID) ?? catalog.all[0]
    }

    /// 当前应显示的精灵字符串（按当前帧 + 当前态眼睛）。
    public var currentSprite: String {
        let frames = species.frames
        guard !frames.isEmpty else { return "" }
        let frame = frames[frameIndex % frames.count]
        return SpriteRenderer.render(frame: frame, eye: state.eye)
    }

    public func setState(_ newState: PetState) {
        state = newState
    }

    public func advanceFrame() {
        guard !species.frames.isEmpty else { return }
        frameIndex = (frameIndex + 1) % species.frames.count
    }

    /// 由 UI 的计时器调用：按空闲秒数应用 IdlePolicy。
    public func advanceIdle(by idleSeconds: TimeInterval) {
        if let next = IdlePolicy.nextState(current: state, idleSeconds: idleSeconds) {
            state = next
        }
    }

    /// 处理一次点击合并窗口的结果（接 ClickInterpreter）。
    public func handleClick(count: Int) -> ClickOutcome {
        let outcome = ClickInterpreter.outcome(forClickCount: count)
        switch outcome {
        case .summon, .pokeThenSummon: setState(.happy)   // M1 暂以 happy 表示"说话"
        case .flail: setState(.startled)
        }
        return outcome
    }
}
```

- [ ] **Step 4: 运行确认通过**

Run: `swift test --filter PetControllerTests`
Expected: PASS。

- [ ] **Step 5: 全量测试 + 提交**

Run: `swift test`
Expected: PASS（全部）。
```bash
git add Sources/PetKit/PetController.swift Tests/PetKitTests/PetControllerTests.swift
git commit -m "feat(petkit): @Observable PetController (state/frame/sprite/click)"
```

---

## Task 9: 透明置顶浮窗（OverlayPanel + NSApplication 引导）

**Files:**
- Create: `Sources/PetApp/OverlayPanel.swift`
- Create: `Sources/PetApp/AppDelegate.swift`
- Create: `Sources/PetApp/main.swift`
- Create: `Sources/PetApp/PetRootView.swift`

> UI 层无法单测，用"实现 + 手动验证"。每步给出完整代码与肉眼验证标准。

- [ ] **Step 1: 透明无边框置顶 NSPanel**

`Sources/PetApp/OverlayPanel.swift`:
```swift
import AppKit

/// 桌面宠物的浮窗：透明、无边框、置顶、不抢焦点、随所有 Space 出现。
final class OverlayPanel: NSPanel {
    init(contentRect: NSRect) {
        super.init(
            contentRect: contentRect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        isOpaque = false
        backgroundColor = .clear
        hasShadow = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        isMovableByWindowBackground = false
        ignoresMouseEvents = false   // M1：整窗可交互；点击穿透留到后续
    }

    override var canBecomeKey: Bool { true }   // 允许接收点击
    override var canBecomeMain: Bool { false }
}
```

- [ ] **Step 2: PetRootView（SwiftUI 渲染精灵 + 帧动画 + 空闲计时）**

`Sources/PetApp/PetRootView.swift`:
```swift
import SwiftUI
import PetKit

struct PetRootView: View {
    @State private var controller: PetController
    @State private var lastActivity = Date()

    private let frameTimer = Timer.publish(every: 0.54, on: .main, in: .common).autoconnect()
    private let idleTimer = Timer.publish(every: 0.8, on: .main, in: .common).autoconnect()

    init(controller: PetController) {
        _controller = State(initialValue: controller)
    }

    var body: some View {
        Text(controller.currentSprite)
            .font(.system(size: 20, weight: .regular, design: .monospaced))
            .foregroundStyle(Color(hex: controller.species.color))
            .shadow(color: Color(hex: controller.species.color).opacity(0.5), radius: 8)
            .padding(10)
            .contentShape(Rectangle())
            .onReceive(frameTimer) { _ in controller.advanceFrame() }
            .onReceive(idleTimer) { _ in
                controller.advanceIdle(by: Date().timeIntervalSince(lastActivity))
            }
            .gesture(
                TapGesture(count: 1).onEnded {
                    lastActivity = Date()
                    _ = controller.handleClick(count: 1)
                }
            )
    }
}

// 简单 hex → Color（#RRGGBB）
extension Color {
    init(hex: String) {
        let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        var v: UInt64 = 0; Scanner(string: s).scanHexInt64(&v)
        self = Color(
            red: Double((v >> 16) & 0xff) / 255,
            green: Double((v >> 8) & 0xff) / 255,
            blue: Double(v & 0xff) / 255
        )
    }
}
```

- [ ] **Step 3: AppDelegate 创建浮窗并挂载 SwiftUI**

`Sources/PetApp/AppDelegate.swift`:
```swift
import AppKit
import SwiftUI
import PetKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var panel: OverlayPanel?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let catalog = (try? SpeciesCatalog.loadBundled()) ?? SpeciesCatalog(all: [])
        let controller = PetController(catalog: catalog, speciesID: "cat")

        let size = NSSize(width: 160, height: 140)
        let screen = NSScreen.main?.visibleFrame ?? .zero
        let origin = NSPoint(x: screen.maxX - size.width - 40, y: screen.minY + 80)
        let panel = OverlayPanel(contentRect: NSRect(origin: origin, size: size))
        panel.contentView = NSHostingView(rootView: PetRootView(controller: controller))
        panel.orderFrontRegardless()
        self.panel = panel
    }
}
```

`Sources/PetApp/main.swift`:
```swift
import AppKit

let app = NSApplication.shared
app.setActivationPolicy(.accessory)   // 菜单栏/Dock 不显主图标，像个常驻配件
let delegate = AppDelegate()
app.delegate = delegate
app.run()
```

- [ ] **Step 4: 运行并手动验证**

Run: `cd ~/Desktop/project/DesktopPet && swift run PetApp`
Expected（肉眼）：屏幕右下角出现一只 ASCII 猫，**透明背景、悬浮在其它窗口之上**，眼睛/身体每 ~0.5s 轻微切换（两帧动画）；约 60s 不动后变成打哈欠的眼睛。点击它时眼睛变 `^`（happy）随后回落。按 Ctrl-C 退出。

- [ ] **Step 5: 提交**

```bash
git add Sources/PetApp/
git commit -m "feat(app): transparent always-on-top NSPanel hosting animated SwiftUI pet"
```

---

## Task 10: 拖拽移动 + 多击手势接线

**Files:**
- Modify: `Sources/PetApp/PetRootView.swift`
- Modify: `Sources/PetApp/OverlayPanel.swift:?`（暴露移动方法）

- [ ] **Step 1: 给 OverlayPanel 加按增量移动的方法**

在 `OverlayPanel.swift` 的类内追加：
```swift
    /// 按屏幕坐标增量移动窗口（拖拽用）。
    func move(byScreenDelta delta: CGSize) {
        var origin = frame.origin
        origin.x += delta.width
        origin.y -= delta.height   // SwiftUI 拖拽 dy 向下为正，屏幕 y 向上为正
        setFrameOrigin(origin)
    }
```

- [ ] **Step 2: PetRootView 接入拖拽 + 多击合并窗口**

把 `PetRootView` 的 `body` 手势部分替换为（其余不变）：
```swift
            .gesture(
                DragGesture(minimumDistance: 3)
                    .onChanged { value in
                        lastActivity = Date()
                        onDrag?(value.translation)   // 见下：注入移动回调
                    }
            )
            .simultaneousGesture(
                TapGesture(count: 1).onEnded {
                    lastActivity = Date()
                    registerClick()
                }
            )
```

并在 `PetRootView` 内加入点击合并窗口（260ms）与拖拽回调：
```swift
    var onDrag: ((CGSize) -> Void)? = nil
    @State private var clickCount = 0
    @State private var clickResetWork: DispatchWorkItem?

    private func registerClick() {
        clickCount += 1
        clickResetWork?.cancel()
        let work = DispatchWorkItem {
            _ = controller.handleClick(count: clickCount)
            clickCount = 0
        }
        clickResetWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.26, execute: work)
    }
```

> 说明：`onDrag` 由 `AppDelegate` 注入，调用 `panel.move(byScreenDelta:)`。在 `AppDelegate` 创建视图处改为：
```swift
        var rootView = PetRootView(controller: controller)
        rootView.onDrag = { [weak panel] delta in panel?.move(byScreenDelta: delta) }
        panel.contentView = NSHostingView(rootView: rootView)
```
（`onDrag` 在 Step 2 已声明为普通 `var` 存储属性，**非 `@State`**；`PetRootView` 是 struct，故 `AppDelegate` 用 `var rootView = PetRootView(controller:)` 构造后直接 `rootView.onDrag = { ... }` 赋值即可，类型一致。）

- [ ] **Step 3: 运行并手动验证**

Run: `swift run PetApp`
Expected（肉眼）：可用鼠标**拖动**宠物到屏幕任意位置；**双击**触发 poke+happy；**连点 4 次**触发 startled（暴走）；单击触发 happy。空闲仍会打哈欠。

- [ ] **Step 4: 提交**

```bash
git add Sources/PetApp/PetRootView.swift Sources/PetApp/OverlayPanel.swift Sources/PetApp/AppDelegate.swift
git commit -m "feat(app): drag-to-move + multi-click gesture wiring"
```

---

## M1 完成判据（Definition of Done）
- `swift test` 全绿（Species/Catalog/SpriteRenderer/PetState/ClickInterpreter/IdlePolicy/PetController）。
- `swift run PetApp` 在桌面右下角显示透明置顶 ASCII 宠物：两帧动画、空闲打哈欠、单/双/连点/拖拽手势可用。
- 新仓库初始化、逐 Task 提交、`main` 干净。
- 这是后续里程碑（M2 大脑+配置 / M3 存储 / M4 上下文 / M5 AgentWatch / M6 物种gacha / M7 漫游+打包）各自 plan 的基座。

## 后续里程碑（各自单独出 plan）
- **M2**：大脑（Swift 移植 pet_gateway/prompt/defaults）+ 统一配置入口 → 点击宠物得到真实 LLM 流式回复（替换 M1 的 happy 占位）。
- **M3**：SQLite 存储与记忆。
- **M4**：上下文捕获子系统 + 隐私。
- **M5**：AgentWatch。
- **M6**：全 27 物种 + gacha + 图鉴。
- **M7**：桌面漫游、点击穿透、托盘、全局热键、通知、Developer ID 签名+公证+Sparkle。
