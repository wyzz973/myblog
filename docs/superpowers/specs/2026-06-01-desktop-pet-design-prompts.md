# 桌面宠物 · 视觉设计 Prompt 集（给 Stitch / Claude design）

> 用法：每个 `### Prompt` 区块是一段**可直接粘贴**到 Stitch 或 Claude design 的提示词。先贴一次 §0「全局艺术方向」作为统一基调，再贴具体屏幕的 prompt。出稿后交给我实现 SwiftUI。
> 平台：**macOS 原生（Swift/SwiftUI + AppKit）**，非 Web。请按 macOS App 的观感产出，而非网页。

---

## 0. 全局艺术方向（先贴这段，统一基调）

```
Design a native macOS desktop application UI (Sonoma/Sequoia/macOS 26 era), NOT a web page.
Product: a charming desktop "pet" companion that floats above all other apps and answers via an LLM.
Art direction:
- Apple HIG quality. Use SF Pro Text/Display for UI text and SF Mono for the ASCII pet and code.
- Heavy use of native materials: translucent vibrancy / frosted glass (.regularMaterial),
  soft depth, hairline separators, 10–16pt corner radii, generous whitespace.
- Light mode AND dark mode variants. Respect macOS accent color.
- Motion language: gentle spring animations, subtle bobbing/breathing for the pet, no harsh transitions.
- The pet itself is rendered as MONOSPACE ASCII ART (kept retro-cute on purpose), but everything
  AROUND it (bubbles, panels, menus, settings) is polished to feel like a first-party Apple app.
- Each pet has a "species color" (e.g. terminal-cat = teal/green) used as a tasteful accent + soft glow.
- Tone: cozy, friendly, premium. Avoid generic SaaS/web aesthetics, gradients-soup, or cartoon clutter.
Deliver pixel-accurate macOS-native-looking mockups, with both light and dark variants where relevant.
```

---

## 1. 宠物浮窗本体（Pet overlay + states + speech bubble）

```
Screen: the floating desktop pet itself, sitting on a transparent always-on-top window over a
real macOS desktop (show it over a sample desktop with other windows behind, partially visible).

The pet body is MONOSPACE ASCII ART (e.g. a small cat made of characters), ~5 lines tall, rendered
in SF Mono with a soft colored glow/drop-shadow in the pet's species color (use teal-green).
Below it a faint elliptical contact shadow on the desktop.

Show these states as a row of variants (same pet, different expression via the eyes/overlay):
idle (calm), thinking (a "…" / ? above), happy (✓ tint), sleeping (z z z, dimmed), startled (! tint),
typing (⌨). Eyes are a single glyph that changes per state.

Add the SPEECH BUBBLE: a small frosted-glass rounded rectangle near the pet with a little tail pointing
at it, showing streaming reply text with a blinking typing caret "▍". SF Pro Text, comfortable line height.
Include one bubble with a short Chinese reply (e.g. "这段代码在做哈希校验。") to show CJK rendering.

Also show, on hover near the pet: a tiny circular "chat" button (?) and a slim status strip
("idle ⚙") that opens settings. Everything must read as premium macOS, light + dark variants.
Keep the pet ASCII + retro; keep the chrome Apple-grade.
```

---

## 2. 统一 LLM 配置入口（Providers settings — 核心界面）

```
Screen: a macOS Settings window tab called "Providers" (model the layout on macOS System Settings:
left source-list sidebar + right detail pane, toolbar, translucent background).

LEFT SIDEBAR ("PROVIDERS"): a list of LLM provider rows. Each row: small provider glyph + name +
an enable toggle (macOS switch) + a small status dot (green = tested OK, gray = untested, yellow = error).
Rows: OpenAI, Claude, Gemini, DeepSeek, Kimi, Ollama (local), … At the bottom a "+ Add Provider" button.

RIGHT DETAIL PANE for a selected provider (e.g. "OpenAI"):
- Header: provider name, an "Enabled" switch, and a "Test Connection" button (with an inline result chip).
- Field "API Key": a masked secure text field showing "sk-•••••••••••" with a lock glyph and helper text
  "Stored in macOS Keychain". Small note: "Multiple keys comma-separated for round-robin; local servers may leave blank."
- Field "Base URL": a text field ("https://api.openai.com/v1") and BELOW it a live, monospaced
  "Resolved request URL" preview line: "→ https://api.openai.com/v1/chat/completions".
- "Model" row: a dropdown (default "gpt-5.4 (default)") + a "Fetch Models" button; helper text
  "GET /models; or type a model ID manually for self-hosted".
- A collapsible "Advanced" disclosure: a small JSON editor for extra_body, and two number fields
  for cost (USD per 1M tokens, input / output).

Show the "Add Provider" flow as a popover/sheet: a grid of preset cards (OpenAI, Claude, Gemini, Grok,
DeepSeek, Kimi, MiniMax, Hunyuan, OpenRouter, Ollama, LM Studio) PLUS a prominent
"OpenAI-Compatible / Custom…" card. Premium, clean, light + dark.
```

---

## 3. 设置窗整体（Settings shell：General / Providers / Privacy / Pet / About）

```
Screen: the overall macOS Settings window for the pet app, with a toolbar of tabs (icons + labels):
General, Providers, Privacy & Permissions, Pet, About. Show the "General" tab selected:
- "Launch at login" toggle
- "Global hotkey" recorder field (shows "⌃⌥Space")
- "Default model" summary (links to Providers)
- "Desktop roaming" toggle (let the pet wander along screen edges)
- "Idle chatter frequency" segmented control (Low / Normal / High)
Native macOS Settings look (System Settings style), translucent, light + dark.
```

---

## 4. 隐私与权限（Privacy & Permissions tab + onboarding consent）

```
Two related screens, macOS-native.

(A) PRIVACY & PERMISSIONS settings tab:
- Three permission rows, each with a status pill (Granted / Not granted) and a "Open Settings…" deep-link button:
  "Accessibility — read selected text in other apps",
  "Screen Recording — see the window you point at (screenshot + on-device OCR)",
  "(no permission needed) — app name, clipboard, dragged files".
- A prominent "Private Mode" toggle: "Pause all context capture".
- An "App denylist" section: a list of bundle ids the pet will never read from, with add/remove.
- Reassurance footer: "Capture happens only when you ask. OCR & extraction run fully on-device. Nothing is recorded in the background."

(B) ONBOARDING CONSENT card (a centered sheet shown on first run):
A friendly hero with the pet, headline "I only look when you ask me to.",
3 bullet points (on-demand only / on-device processing / you control permissions),
and a primary "Get Started" button + secondary "Privacy details". Warm, trustworthy, premium. Light + dark.
```

---

## 5. 图鉴 / 抽卡（Collection + Gacha）

```
Two related macOS-native screens.

(A) COLLECTION ("图鉴"): a gallery grid of the 27 ASCII pets grouped by rarity tier
(Common / Uncommon / Rare / Epic / Legendary), each tier with its star level and a rarity accent color.
Each cell: the pet's ASCII art (SF Mono) in a rounded frosted card, its name (Chinese), a rarity star row,
and locked cells shown dimmed with a subtle lock. The currently-active pet has a highlighted ring.
A detail side panel for a selected pet: big ASCII art, name, title (称号), personality, catchphrase (口头禅),
description, 5 stat bars, and a "Set as my buddy" button.

(B) GACHA ROLL moment: a celebratory first-run reveal — the rolled pet's ASCII art animates in with
a soft burst of the rarity color and "✦ legendary ✦"-style sparkle for high rarity. A "Meet [name]" CTA
and a small "Re-roll" link. Keep it tasteful and premium, not slot-machine gaudy. Light + dark.
```

---

## 6. 抓取上下文确认 + 拖文件（Context capture preview / drop)

```
Two small macOS-native moments.

(A) CONTEXT PREVIEW: after the user triggers "grab my current context", a compact frosted panel near
the pet shows what was captured: a source chip ("from: Safari — article title" or "screenshot + OCR" or
"PDF: filename.pdf"), a short scrollable text preview of the captured content, a confidence note for
OCR ("OCR · some regions uncertain"), and two buttons: "Ask about this" (primary) + "Discard".
Make clear it's local and on-demand.

(B) DRAG-A-FILE-ONTO-PET: show the pet with a glowing drop-target ring as a PDF/Word file is dragged
over it, with a label "Drop to feed me context". Premium, playful-but-clean, light + dark.
```

---

## 7. 托盘菜单（Menu-bar / status item menu）

```
Screen: the macOS menu-bar dropdown menu for the pet app (NSMenu style), opened from a small
menu-bar icon. Items: "Show/Hide Pet", "Grab Current Context  ⌃⌥Space", "Private Mode" (with checkmark
when on), a divider, "Switch Pet…", "Settings…  ⌘,", a divider, "Quit". Native macOS menu look,
light + dark.
```

---

## 8. AgentWatch（编码 agent 状态面板 + 连接 + 通知）

```
Three related macOS-native moments for an "AgentWatch" feature that monitors local coding agents
(Claude Code, Codex) and surfaces their state through the pet + notifications.

(A) AGENT STATUS PANEL: a compact frosted popover (opened from the pet or menu bar) listing live
agent sessions. Each row: an agent glyph (Claude Code / Codex), the repo/folder name (cwd), a state
chip (Running / Tool: Bash / Awaiting permission / Awaiting input / Done / Error) with a matching
color, and a tiny elapsed timer. A header line shows the pet "juggling N agents". Clicking a row
focuses that agent's terminal. Calm, glanceable, premium; light + dark.

(B) "CONNECT MY CODING AGENTS" setup screen: a friendly onboarding card listing detected agents
(Claude Code ✓ installed, Codex ✓ installed, Hermes — not found) each with a one-tap "Connect"
button that says it will "safely merge a hook into your config (you can undo anytime)". Show a
success state with a green check and a "Send a test event" button. Include a small "Advanced: show
the snippet" disclosure. Trustworthy, low-friction; light + dark.

(C) NOTIFICATION STYLES: show 3 native macOS notification banners from the pet:
  - urgent "🐾 Claude Code needs approval to run: rm -rf build/" with Approve-in-terminal affordance,
  - gentle "🐾 Claude finished — \"Refactored the auth module\"",
  - error "🐾 Codex hit a rate limit".
Make them feel like first-party macOS notifications with the pet's identity.
```

---

### 备注给实现者（我自己）
- 出稿后我把视觉落成 SwiftUI；ASCII 精灵的 frames/颜色来自 `species.json`，状态机/手势来自 spec §5。
- 配置页字段与 `Provider` 数据模型一一对应（spec §6.1 / §7）。
- 隐私三级权限与捕获回落链见 spec §8。
