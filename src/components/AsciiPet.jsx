// Clawd-on-desk style ASCII desktop pet.
// State machine inspired by MIT-licensed rullerzhou-afk/clawd-on-desk;
// sprites are original.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { buildSummonPayload } from './pet/payload.js';
import {
  SPECIES,
  SPECIES_BEHAVIOR,
  RARITY_COLOR,
  STATE_EYE,
  STAT_KEYS,
  rarityStars,
  registerSpecies,
  useSpecies,
} from './pet/species.js';
import BubbleMarkdown from './pet/bubbleMarkdown.jsx';
import ChatHistory from './pet/ChatHistory.jsx';
import {
  DEFAULT_PROACTIVE_THRESHOLDS,
  normalizeThresholds,
  parseMutedUntil,
} from './pet/proactive.js';

const STATES = {
  idle:         { label: 'idle',         bob: 2.8, tint: null,      icon: null,  hint: 'idle' },
  thinking:     { label: 'thinking',     bob: 1.4, tint: null,      icon: '?',   hint: 'thinking…' },
  typing:       { label: 'typing',       bob: 0.6, tint: null,      icon: '⌨',   hint: 'typing' },
  building:     { label: 'building',     bob: 0.4, tint: '#f5b44c', icon: '🔨',  hint: 'building' },
  juggling:     { label: 'juggling',     bob: 0.3, tint: null,      icon: '●●',  hint: 'juggling agents' },
  conducting:   { label: 'conducting',   bob: 0.3, tint: '#c48cf5', icon: '♫',   hint: 'conducting' },
  error:        { label: 'error',        bob: 0.5, tint: '#ff5c5c', icon: '!',   hint: 'error' },
  happy:        { label: 'happy',        bob: 1.2, tint: '#7dbf8e', icon: '✓',   hint: 'done' },
  notification: { label: 'notification', bob: 0.8, tint: '#f5b44c', icon: '!',   hint: 'notify' },
  sweeping:     { label: 'sweeping',     bob: 0.8, tint: null,      icon: '🧹',  hint: 'sweeping' },
  carrying:     { label: 'carrying',     bob: 0.8, tint: null,      icon: '📦',  hint: 'carrying' },
  sleeping:     { label: 'sleeping',     bob: 0.4, tint: null,      icon: 'Z',   hint: 'sleeping…' },
  yawning:      { label: 'yawning',      bob: 0.8, tint: null,      icon: '~',   hint: 'yawn…' },
  startled:     { label: 'startled',     bob: 0.1, tint: '#f5b44c', icon: '!',   hint: '!' },
};

const TEST_STATES = [
  'idle','thinking','typing','building','juggling','conducting',
  'error','happy','notification','sweeping','carrying','sleeping',
];

const QUIPS = ['meow.', 'purr…', 'have you committed?', 'seg loss ok ✓', '*yawn*'];
export const IDLE_MONOLOGUE_MS = 90000;
export const IDLE_MONOLOGUE_COOLDOWN_MS = 240000;
export const PROACTIVE_CHECK_MS = 1200;
export const QUIET_MODE_MS = 30 * 60 * 1000;

const LEGACY_BODY_MAP = {
  capybara: 'capybara',
  cat: 'cat',
  dragon: 'dragon',
  octopus: 'octopus',
  robot: 'robot',
};

// 拖拽夹取用的宠物占位（沿用原有数值，别动，改了拖拽手感会变）。
const PET_BOX_W = 120;
const PET_BOX_H = 140;
// sprite 实测尺寸：16 字宽 × 13px 等宽字体 ≈ 128px；5 行 sprite + 影子 + 状态条 ≈ 112px。
const PET_ART_W = 128;
const PET_ART_H = 112;
// onPointerUp 里松手位置越过 innerWidth - 这个值就贴边收成 mini。
const MINI_SNAP_INSET = 160;

// 低频轮询的主时钟：打哈欠/入睡（800ms）、闲聊独白（1200ms）、主动提示
// （PROACTIVE_CHECK_MS）原来是三个各自的 interval，现在合并成一个 400ms 的
// 时钟按倍数分发，常驻定时器从三个降到一个。
const MASTER_TICK_MS = 400;
const IDLE_TICK_EVERY = 2;                                        // 800ms
const SLOW_TICK_EVERY = PROACTIVE_CHECK_MS / MASTER_TICK_MS;      // 1200ms

// 注视方向的节流窗口：全局 mousemove 每帧都算一次 gaze 太浪费，80ms 一次
// 对眼神跟随来说已经看不出差别。
const GAZE_THROTTLE_MS = 80;

// Safari 隐私模式、禁用 cookie 或 iframe 沙箱里访问 localStorage 会直接抛
// 异常（不是返回 null），整个组件的读写都得走这三个包装，别再裸调用。
function lsGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch { /* 存不进去就当没这回事，功能降级但不崩 */ }
}

function lsRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch { /* 同上 */ }
}

// 把任意坐标夹回视口内，初始落点、拖拽和窗口 resize 共用同一套边界。
function clampPos({ x, y }) {
  return {
    x: Math.max(-40, Math.min(window.innerWidth - PET_BOX_W, Number(x) || 0)),
    y: Math.max(0, Math.min(window.innerHeight - PET_BOX_H, Number(y) || 0)),
  };
}

// 没有 localStorage 记忆时的落点：视口右下角空地，避开正文和文章列表。
function defaultPos() {
  if (window.innerWidth <= 720) {
    // 移动端默认 mini 贴边,y 抬高一点避开底部内容;x 交给 clampPos。
    return clampPos({ x: window.innerWidth - 60, y: window.innerHeight - 150 });
  }
  // 想要距右 24px，但 x 不能越过贴边转 mini 的阈值 —— 落在那一带的话，
  // 在宠物身上单击一下（onPointerUp 一律做这个判断）就会直接缩成 mini。
  const x = Math.min(
    window.innerWidth - PET_ART_W - 24,
    window.innerWidth - MINI_SNAP_INSET - 4,
  );
  // 距下 96px：给 statusline 和页脚让位。
  return clampPos({ x, y: window.innerHeight - PET_ART_H - 96 });
}

function renderSprite(frame, eye) {
  return frame.map((line) => line.replaceAll('{E}', eye)).join('\n');
}

function Dots() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const id = setInterval(() => setN((x) => (x % 3) + 1), 350);
    return () => clearInterval(id);
  }, []);
  return <span>{'.'.repeat(n)}</span>;
}

export default function AsciiPet({ hint = null }) {
  // Species catalogue is hydrated by main.jsx → loadSpecies(). useSpecies()
  // re-renders this component once the fetch lands so we can safely look up
  // SPECIES[k] below. Until ready we render nothing — saves a flash of
  // wrong-species sprite on first paint.
  const { ready: speciesReady } = useSpecies();
  // Server picks the species deterministically from (ip, user-agent) so
  // visitors can't reroll by clearing localStorage. localStorage is only
  // a fast-paint cache; on mount we fetch /api/pet/config and trust the
  // server's `assigned_species` as the source of truth.
  const [bodyKey, setBodyKey] = useState(() => lsGet('pet.body') || 'cat');  // placeholder; replaced on first /api/pet/config response
  const [petEnabled, setPetEnabled] = useState(true);
  const [canChange, setCanChange] = useState(false);
  const [celebrate, setCelebrate] = useState(null);  // species key when celebrating
  // 主动提示阈值:启动用硬编码默认,config 一到就换成站长配置。
  const thresholdsRef = useRef({ ...DEFAULT_PROACTIVE_THRESHOLDS });
  useEffect(() => {
    let alive = true;
    fetch('/api/pet/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j?.assigned_species) return;
        setPetEnabled(j.enabled !== false);
        setCanChange(j.visitor_can_change === true);
        thresholdsRef.current = normalizeThresholds(j.proactive_thresholds);
        // 静音以服务端为准:字段在(哪怕是 null)就覆盖本地;
        // 老后端没这个字段时保留 localStorage 兜底值。
        if ('proactive_muted_until' in j) {
          const until = parseMutedUntil(j.proactive_muted_until);
          quietUntil.current = until;
          setQuietOn(until > Date.now());
          if (until > 0) lsSet('pet.quietUntil', until);
          else lsRemove('pet.quietUntil');
        }
        const k = j.assigned_species;
        if (!SPECIES[k]) return;
        if (k !== bodyKey) {
          setBodyKey(k);
          lsSet('pet.body', k);
        }
        // First time this visitor sees this specific legendary buddy → celebrate.
        if (SPECIES[k].rarity === 'legendary') {
          const seenKey = `pet.celebrated.${k}`;
          if (lsGet(seenKey) !== '1') {
            setCelebrate(k);
            lsSet(seenKey, '1');
            setTimeout(() => alive && setCelebrate(null), 1100);
          }
        }
      })
      .catch(() => { /* offline / blocked — keep cached buddy */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const body = SPECIES[bodyKey] || SPECIES.cat;
  const [state, setState] = useState('idle');
  const [frame, setFrame] = useState(0);
  const [speech, setSpeech] = useState(null);
  const [pos, setPos] = useState(() => {
    // 用户拖过的位置优先 —— 只有没有记忆时才用默认落点。
    const saved = lsGet('pet.pos');
    if (saved) {
      try {
        return clampPos(JSON.parse(saved));
      } catch (_) { /* fall through */ }
    }
    return defaultPos();
  });
  const posRef = useRef(pos);
  const [mini, setMini] = useState(() => {
    const saved = lsGet('pet.mini');
    if (saved != null) return saved === '1';
    return window.innerWidth <= 720;
  });
  const [peeking, setPeeking] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  // 本次会话的聊天记录(不持久化,组件卸载即清)。chatOpen 时在输入框
  // 上方以迷你气泡叠层回放,关闭聊天只是不再渲染,state 留着。
  const [chatLog, setChatLog] = useState([]);
  const chatLogId = useRef(0);
  const [proactivePrompt, setProactivePrompt] = useState(null);
  // quiet 开关的显示态(按钮文案用);真正的判定走 quietUntil ref。
  const [quietOn, setQuietOn] = useState(() => Number(lsGet('pet.quietUntil') || 0) > Date.now());
  const [rerolling, setRerolling] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [flail, setFlail] = useState(false);
  const [poke, setPoke] = useState(false);

  const petRef = useRef(null);
  const dragging = useRef(false);
  const dragMoved = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const lastActivity = useRef(Date.now());
  const speechTimer = useRef(null);
  const clickTimer = useRef(null);
  const clickCount = useRef(0);
  const longPressTimer = useRef(null);
  const longPressFired = useRef(false);
  const suppressClickOnce = useRef(false);
  const tempStateUntil = useRef(0);
  const lastGazeAt = useRef(0);
  const gazeRef = useRef({ x: 0, y: 0 });
  const quietUntil = useRef(Number(lsGet('pet.quietUntil') || 0));
  const proactiveSeen = useRef(new Set());
  const proactiveCount = useRef(0);
  // 首页推荐按「本页停留」计时:场景(页面类型+路径)一变就重置。
  const pageEnterAt = useRef(Date.now());
  const lastSceneKey = useRef('');

  useEffect(() => {
    return () => clearTimeout(longPressTimer.current);
  }, []);

  // 窗口变小后旧坐标可能已经在视口外了，夹回来。
  useEffect(() => {
    const onResize = () => {
      const prev = posRef.current;
      const next = clampPos(prev);
      if (next.x === prev.x && next.y === prev.y) return;
      posRef.current = next;
      setPos(next);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const getScene = () => {
    try {
      const scene = window.__petScene?.();
      return scene && typeof scene === 'object' ? scene : {};
    } catch {
      return {};
    }
  };

  const currentBehavior = () => SPECIES_BEHAVIOR[bodyKey] || SPECIES_BEHAVIOR.default;
  const idleDelay = () => {
    const freq = currentBehavior().idleFrequency;
    if (freq === 'high') return Math.round(IDLE_MONOLOGUE_MS * 0.72);
    if (freq === 'low') return Math.round(IDLE_MONOLOGUE_MS * 1.35);
    return IDLE_MONOLOGUE_MS;
  };
  const idleCooldown = () => {
    const freq = currentBehavior().idleFrequency;
    if (freq === 'high') return Math.round(IDLE_MONOLOGUE_COOLDOWN_MS * 0.75);
    if (freq === 'low') return Math.round(IDLE_MONOLOGUE_COOLDOWN_MS * 1.35);
    return IDLE_MONOLOGUE_COOLDOWN_MS;
  };
  const localLine = () => {
    const lines = currentBehavior().localLines || SPECIES_BEHAVIOR.default.localLines;
    return lines[Math.floor(Math.random() * lines.length)] || QUIPS[Math.floor(Math.random() * QUIPS.length)];
  };

  useEffect(() => {
    if (!profileOpen) return undefined;
    const onPointerDownCapture = (e) => {
      if (petRef.current?.contains(e.target)) return;
      setProfileOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDownCapture, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDownCapture, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [profileOpen]);

  // Frame animation
  useEffect(() => {
    const speed = state === 'typing' ? 180
      : state === 'building' ? 240
      : state === 'sleeping' ? 1600
      : 540;
    const id = setInterval(() => setFrame((f) => (f + 1) % 2), speed);
    return () => clearInterval(id);
  }, [state]);

  // Eye tracking + startle on mouse move
  useEffect(() => {
    const onMove = (e) => {
      // 标记活跃和惊醒都不能节流 —— 它们决定「醒着没」，晚一帧都不对。
      markActivity();
      if (state === 'sleeping' || state === 'yawning') {
        setState('startled');
        tempStateUntil.current = Date.now() + 900;
        setTimeout(() => {
          if (tempStateUntil.current <= Date.now()) setState('idle');
        }, 900);
      }
      // 往下是纯视觉的注视方向：节流 + 值没变就不 setState，
      // 免得鼠标一动整棵宠物子树跟着每帧重渲染。
      const now = Date.now();
      if (now - lastGazeAt.current < GAZE_THROTTLE_MS) return;
      lastGazeAt.current = now;
      if (!petRef.current) return;
      const r = petRef.current.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      // 量化到两位小数：眼神档位和影子宽度都看不出这点差别，
      // 但能把「几乎每次都变」压成「大多数时候没变」。
      const dx = Math.round(Math.max(-1, Math.min(1, (e.clientX - cx) / 300)) * 100) / 100;
      const dy = Math.round(Math.max(-1, Math.min(1, (e.clientY - cy) / 300)) * 100) / 100;
      if (dx === gazeRef.current.x && dy === gazeRef.current.y) return;
      gazeRef.current = { x: dx, y: dy };
      setGaze(gazeRef.current);
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [state]);

  // Drag (pointer events for flick protection)
  const onPointerDown = (e) => {
    if (e.target.closest('.pet-panel, .pet-profile, .pet-panel-btn, .pet-ctl, .pet-chat')) return;
    if (profileOpen) {
      setProfileOpen(false);
      suppressClickOnce.current = true;
    }
    dragging.current = true;
    dragMoved.current = false;
    longPressFired.current = false;
    markActivity();
    if (state === 'sleeping' || state === 'yawning') setState('startled');
    const rect = petRef.current.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    try { petRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      if (!dragging.current || dragMoved.current) return;
      longPressFired.current = true;
      dragging.current = false;
      setProfileOpen(true);
      setPanelOpen(false);
      setState('thinking');
      tempStateUntil.current = Date.now() + 1600;
      setTimeout(() => {
        if (tempStateUntil.current <= Date.now()) setState('idle');
      }, 1600);
    }, 650);
    e.preventDefault();
  };

  const onPointerMove = (e) => {
    if (!dragging.current) return;
    if (Math.abs(e.movementX) + Math.abs(e.movementY) > 1) {
      dragMoved.current = true;
      clearTimeout(longPressTimer.current);
    }
    const next = clampPos({
      x: e.clientX - dragOffset.current.x,
      y: e.clientY - dragOffset.current.y,
    });
    posRef.current = next;
    setPos(next);
  };

  const onPointerUp = (e) => {
    clearTimeout(longPressTimer.current);
    if (longPressFired.current) {
      longPressFired.current = false;
      try { petRef.current.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      return;
    }
    if (!dragging.current) return;
    dragging.current = false;
    try { petRef.current.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const latestPos = posRef.current;
    if (latestPos.x > window.innerWidth - MINI_SNAP_INSET) {
      setMini(true);
      lsSet('pet.mini', '1');
      const next = { x: window.innerWidth - 60, y: latestPos.y };
      posRef.current = next;
      setPos(next);
    } else {
      setMini(false);
      lsSet('pet.mini', '0');
      lsSet('pet.pos', JSON.stringify(latestPos));
    }
    if (!dragMoved.current && !suppressClickOnce.current) handleClick();
    suppressClickOnce.current = false;
  };

  const handleClick = () => {
    // mini(贴边/移动端默认)状态下所有互动 UI 都不渲染,单击的唯一
    // 合理语义是「展开」:弹回屏内并退出 mini —— 否则手机上除了拖它
    // 没有任何交互入口。
    if (mini) {
      const next = clampPos({
        x: window.innerWidth - PET_ART_W - 24 - MINI_SNAP_INSET / 2,
        y: posRef.current.y,
      });
      posRef.current = next;
      setPos(next);
      setMini(false);
      lsSet('pet.mini', '0');
      lsSet('pet.pos', JSON.stringify(next));
      return;
    }
    clickCount.current += 1;
    clearTimeout(clickTimer.current);
    clickTimer.current = setTimeout(() => {
      const n = clickCount.current;
      clickCount.current = 0;
      if (n >= 4) {
        setFlail(true);
        setState('startled');
        tempStateUntil.current = Date.now() + 1200;
        setTimeout(() => { setFlail(false); setState('idle'); }, 1200);
      } else if (n === 2) {
        setPoke(true);
        tempStateUntil.current = Date.now() + 400;
        setTimeout(() => setPoke(false), 400);
        summonSpeech();
      } else {
        summonSpeech();
      }
    }, 260);
  };

  const streamAbort = useRef(null);
  // 双轨：ref 负责防重入（同一个事件循环里就要挡住第二次召唤，等不到重渲染），
  // state 负责让输入框和发送键的禁用态真的画出来。
  const summoningRef = useRef(false);
  const [summoning, setSummoning] = useState(false);
  const setSummoningBoth = (v) => {
    summoningRef.current = v;
    setSummoning(v);
  };
  const nextIdleMonologueAt = useRef(Date.now() + IDLE_MONOLOGUE_MS);

  const markActivity = () => {
    const now = Date.now();
    lastActivity.current = now;
    nextIdleMonologueAt.current = now + idleDelay();
  };

  // Parse a single accumulated buffer for complete SSE frames; returns
  // { events: [...], rest: '...' } where rest is the unfinished tail.
  const parseSSE = (buf) => {
    const events = [];
    let rest = buf;
    while (true) {
      const i = rest.indexOf('\n\n');
      if (i < 0) break;
      const frame = rest.slice(0, i);
      rest = rest.slice(i + 2);
      for (const line of frame.split('\n')) {
        if (line.startsWith('data: ')) {
          try { events.push(JSON.parse(line.slice(6))); } catch { /* skip */ }
        }
      }
    }
    return { events, rest };
  };

  const summonSpeech = async (payloadOverride = null) => {
    if (summoningRef.current) return;
    setSummoningBoth(true);
    clearTimeout(speechTimer.current);
    if (streamAbort.current) streamAbort.current.abort();
    streamAbort.current = new AbortController();
    setSpeech({ text: '', full: '', thinking: true });
    setState('thinking');
    tempStateUntil.current = Date.now() + 12000;

    let accumulated = '';
    let firstChunkReceived = false;
    let terminal = null; // 'done' | 'fallback' | 'rate_limited' | 'error'
    let payload = payloadOverride;
    try {
      payload = payloadOverride || buildSummonPayload({
        maxSelectionChars: 500,
        clientContext: getScene(),
      });
      const r = await fetch('/api/pet/summon/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: streamAbort.current.signal,
      });
      if (!r.ok || !r.body) throw new Error(`http ${r.status}`);
      const reader = r.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSSE(buffer);
        buffer = rest;
        for (const evt of events) {
          if (evt.type === 'chunk') {
            if (!firstChunkReceived) {
              firstChunkReceived = true;
              setState('happy');
              tempStateUntil.current = Date.now() + 12000;
            }
            accumulated += evt.text || '';
            setSpeech({ text: accumulated, full: accumulated, typing: true });
          } else if (evt.type === 'done') {
            terminal = 'done';
            setSpeech({ text: accumulated, full: accumulated, typing: false });
          } else if (evt.type === 'fallback' || evt.type === 'rate_limited') {
            terminal = evt.type;
            const txt = (evt.text || '').trim();
            accumulated = txt;
            setSpeech({ text: txt, full: txt, typing: false });
            if (evt.type === 'rate_limited') {
              // 限流是要让人看清的错误态，不设 tempStateUntil 的话 2.5s 后
              // 就被 idle tick 抹回去了，用户根本没看见。
              setState('error');
              tempStateUntil.current = Date.now() + 8000;
            }
          } else if (evt.type === 'error') {
            terminal = 'error';
          }
          // 'meta' just informs of mode/species; nothing to render.
        }
      }
    } catch (e) {
      if (e?.name !== 'AbortError') {
        // network or http error before we got chunks — fall back to canned.
      }
    }

    if (!accumulated) {
      const text = localLine();
      accumulated = text;
      setSpeech({ text, full: text, typing: false });
    }
    // 记进聊天历史叠层;独白是宠物自言自语,不算「对话」,不入史。
    if (payload?.mode !== 'idle_monologue') {
      pushChatLog('pet', accumulated);
    }
    if (terminal !== 'rate_limited') {
      setState('happy');
      tempStateUntil.current = Date.now() + 1400;
    }
    clearTimeout(speechTimer.current);
    speechTimer.current = setTimeout(() => setSpeech(null), 9000);
    nextIdleMonologueAt.current = Date.now() + idleCooldown();
    setSummoningBoth(false);
  };

  const pushChatLog = (role, text) => {
    const t = (text || '').trim();
    if (!t) return;
    chatLogId.current += 1;
    const entry = { id: chatLogId.current, role, text: t };
    // 只留最近 4 轮(8 条):叠层最多也就展示这些,长会话别吃内存。
    setChatLog((log) => [...log, entry].slice(-8));
  };

  const submitChat = (mode = null, message = chatText, intent = null) => {
    const text = (message || '').trim();
    setChatText('');
    setChatOpen(false);
    setProactivePrompt(null);
    if (text) pushChatLog('visitor', text);
    if (!text && !mode) {
      summonSpeech();
      return;
    }
    const payload = buildSummonPayload({
      message: text,
      mode,
      intent,
      clientContext: getScene(),
      maxSelectionChars: 500,
      maxMessageChars: 500,
    });
    summonSpeech(payload);
  };

  // 说一句系统短句(quiet/换宠物这类本地反馈),几秒后自动消失。
  const sayLocal = (text, ms = 5000) => {
    setSpeech({ text, full: text, typing: false });
    clearTimeout(speechTimer.current);
    speechTimer.current = setTimeout(() => setSpeech(null), ms);
  };

  // quiet 开关:优先走服务端(POST /pet/quiet,30 分钟;再点解除),
  // 服务端不可达时退回 localStorage 本地静默——仅作离线兜底。
  const setQuietMode = async () => {
    const turningOn = quietUntil.current <= Date.now();
    const minutes = turningOn ? Math.round(QUIET_MODE_MS / 60000) : 0;
    let until = turningOn ? Date.now() + QUIET_MODE_MS : 0;
    try {
      const r = await fetch('/api/pet/quiet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes }),
      });
      if (r.ok) {
        const j = await r.json();
        until = parseMutedUntil(j?.proactive_muted_until);
      }
      // 非 2xx(限流等)按本地估算继续——访客的意图先在本地生效。
    } catch { /* 离线:直接用本地估算值 */ }
    quietUntil.current = until;
    setQuietOn(until > Date.now());
    if (until > 0) lsSet('pet.quietUntil', until);
    else lsRemove('pet.quietUntil');
    setProactivePrompt(null);
    sayLocal(until > Date.now() ? '安静 30 分钟。' : '好，我继续陪你。');
  };

  // 「换一只宠物」:species=null 加权随机重抽(后端保证不抽回同款)。
  const rerollSpecies = async () => {
    if (rerolling) return;
    setRerolling(true);
    try {
      const r = await fetch('/api/pet/species/choose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ species: null }),
      });
      if (!r.ok) {
        sayLocal(
          r.status === 403 ? '站长把换宠物的门关上了。'
            : r.status === 429 ? '换得太勤了，喘口气再来。'
              : r.status === 409 ? '目录里暂时没有别的伙伴可换。'
                : '换宠物失败了，再试一次？',
          6000,
        );
        return;
      }
      const row = await r.json();
      if (!row?.id) return;
      const sp = registerSpecies(row);
      setBodyKey(row.id);
      lsSet('pet.body', row.id);
      // rare 以上复用 legendary 庆祝动画;common/uncommon 用 poke。
      if (['rare', 'epic', 'legendary'].includes(row.rarity)) {
        setCelebrate(row.id);
        if (row.rarity === 'legendary') lsSet(`pet.celebrated.${row.id}`, '1');
        setTimeout(() => setCelebrate(null), 1100);
      } else {
        setPoke(true);
        setTimeout(() => setPoke(false), 400);
      }
      // 自我介绍:本地拿返回的 trait/personality 拼,不调 LLM。
      const bits = [`嗨，我是新伙伴「${row.name || row.id}」！`];
      if (sp.trait) bits.push(`${sp.trait}。`);
      if (sp.personality) bits.push(`性格是${sp.personality}的那种。`);
      sayLocal(bits.join(''), 9000);
    } catch {
      sayLocal('网络不给力，宠物没换成。', 6000);
    } finally {
      setRerolling(false);
      // 结果都用气泡说话,面板留着只会挡住宠物,收掉。
      setPanelOpen(false);
    }
  };

  // ── 主时钟 ──
  // 打哈欠/入睡（800ms）、闲聊独白（原 1000ms，取整到 1200ms 的格子上）、
  // 主动提示（1200ms）三路轮询合成一个 400ms 的 interval。所有的触发条件本来
  // 就是拿绝对时间戳比的（lastActivity / nextIdleMonologueAt / quietUntil），
  // 采样点挪到 400ms 的整数倍上不改变任何一条规则，只是最多晚 200ms 发现。
  //
  // tick 的实现每次渲染刷新一遍放进 ref，interval 本身只建一次：原来那三个
  // effect 的依赖数组里有 state / speech / panelOpen…，state 一变就要销毁重建
  // 定时器，还会把轮询相位一起重置（proactive 那路因此可能永远等不到下一拍）。
  const tickRef = useRef(null);
  useEffect(() => {
    tickRef.current = (n) => {
      const now = Date.now();

      // 800ms：闲置 → 打哈欠 → 睡着；临时态到期后回落 idle。
      if (n % IDLE_TICK_EVERY === 0
        && !dragging.current && !mini && tempStateUntil.current <= now) {
        const elapsed = now - lastActivity.current;
        if (elapsed > 60000 && state !== 'sleeping' && state !== 'yawning') {
          setState('yawning');
          setTimeout(() => setState('sleeping'), 1800);
        } else if (elapsed > 2500 && state !== 'idle' && state !== 'sleeping' && state !== 'yawning') {
          setState('idle');
        }
      }

      if (n % SLOW_TICK_EVERY !== 0) return;

      // 本页停留计时:只看页面本身(类型+路径),与宠物状态无关,
      // 所以放在所有闸门之前——气泡开着也不该打断驻留累计。
      const scene = getScene();
      const sceneKey = `${scene.page_type || ''}|${scene.path || ''}`;
      if (sceneKey !== lastSceneKey.current) {
        lastSceneKey.current = sceneKey;
        pageEnterAt.current = now;
      }

      // 1200ms：安静太久了自己念叨一句。
      if (petEnabled && !hidden && !panelOpen && !profileOpen && !mini
        && !summoningRef.current && !speech
        && !dragging.current && tempStateUntil.current <= now
        && now - lastActivity.current >= idleDelay()
        && now >= nextIdleMonologueAt.current) {
        nextIdleMonologueAt.current = now + idleCooldown();
        summonSpeech({ mode: 'idle_monologue' });
        return;  // 这一拍已经开口了，主动提示让到下一拍
      }

      // PROACTIVE_CHECK_MS：看读者卡在哪儿，够条件就冒一个可点的提议。
      // 阈值读 config.proactive_thresholds(站长可调),缺省回退硬编码。
      if (!petEnabled || hidden || panelOpen || profileOpen || mini || chatOpen) return;
      if (now < quietUntil.current) return;
      if (summoningRef.current || speech || proactivePrompt) return;
      const th = thresholdsRef.current;
      if (proactiveCount.current >= th.max_per_visit) return;
      const behavior = currentBehavior();
      if ((behavior.proactiveLevel || 0) <= 0) return;
      const firePrompt = (key, prompt) => {
        if (proactiveSeen.current.has(key)) return;
        proactiveSeen.current.add(key);
        proactiveCount.current += 1;
        setProactivePrompt({ key, ...prompt });
      };
      // 首页:逛了一会儿还没点进文章,提议挑一篇。
      if (scene.page_type === 'home') {
        const hasPosts = Number(scene.post_count || 0) > 0
          || (Array.isArray(scene.visible_posts) && scene.visible_posts.length > 0);
        if (!hasPosts) return;
        if ((now - pageEnterAt.current) / 1000 < th.home_dwell_s) return;
        firePrompt(`home:${scene.path || '/'}`, {
          text: '要我从最近的文章里挑一篇吗？',
          mode: 'recommend_next',
          intent: 'recommend_next',
        });
        return;
      }
      if (scene.page_type !== 'post') return;
      if (scene.recent_action === 'reached_end' || Number(scene.read_progress || 0) >= th.end_progress) {
        firePrompt(`done:${scene.post_id || scene.path || 'post'}`, {
          text: '要我总结一下吗？',
          mode: 'article_finished',
          intent: 'article_finished',
        });
        return;
      }
      if (
        (scene.visible_block_type === 'code' || scene.selection_kind === 'code')
        && Number(scene.dwell_seconds || 0) >= th.code_dwell_s
      ) {
        firePrompt(`code:${scene.post_id || scene.path || 'post'}:${scene.active_heading || ''}`, {
          text: '要我解释这段吗？',
          mode: 'code_assist',
          intent: 'code_assist',
        });
      }
    };
  });

  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      tickRef.current?.(n);
    }, MASTER_TICK_MS);
    return () => clearInterval(id);
  }, []);

  // Public API: trigger states from blog events
  useEffect(() => {
    window.__pet = {
      trigger(s, duration = 2500) {
        if (!STATES[s]) return;
        setState(s);
        tempStateUntil.current = Date.now() + duration;
        markActivity();
        setTimeout(() => {
          if (tempStateUntil.current <= Date.now()) setState('idle');
        }, duration);
      },
    };
    const onKey = (e) => {
      if (e.metaKey && e.key === 'k') window.__pet.trigger('juggling', 1500);
      markActivity();
    };
    const onPostHover = (e) => {
      if (e.target.closest?.('.post-row')) window.__pet.trigger('thinking', 1200);
    };
    const onPostClick = (e) => {
      if (e.target.closest?.('.post-row')) window.__pet.trigger('typing', 1800);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mouseover', onPostHover);
    document.addEventListener('click', onPostClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mouseover', onPostHover);
      document.removeEventListener('click', onPostClick);
    };
  }, [bodyKey]);

  if (!petEnabled) return null;
  // Render nothing until the species catalogue has hydrated. The fetch is
  // kicked off in main.jsx so this gate is usually <100ms; without it we'd
  // flash a missing-frame sprite (body undefined) on first paint.
  if (!speciesReady || !body) return null;

  if (hidden) {
    return (
      <button
        onClick={() => setHidden(false)}
        style={{
          position: 'fixed', bottom: 24, right: 24, zIndex: 80,
          padding: '8px 12px', border: `1px solid ${body.color}`,
          background: 'var(--bg-2)', color: body.color,
          fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
          borderRadius: 20, cursor: 'pointer',
        }}
      >
        bring {bodyKey} back
      </button>
    );
  }

  const cfg = STATES[state] || STATES.idle;
  let eye = STATE_EYE[state] || '·';
  if (state === 'idle') {
    if (gaze.x < -0.3) eye = '◂';
    else if (gaze.x > 0.3) eye = '▸';
    else if (gaze.y < -0.3) eye = '°';
    else if (gaze.y > 0.3) eye = '.';
  }
  const sprite = renderSprite(body.frames[frame % body.frames.length], eye);
  const color = cfg.tint || body.color;

  const miniStyle = mini
    ? { left: window.innerWidth - (peeking ? 85 : 60), transition: 'left 0.2s ease' }
    : {};

  // 聊天框与历史叠层默认开在宠物左侧(right:105%)。宠物被拖到屏幕
  // 左半区时那边没有空间,整块会伸出视口 —— 此时翻到右侧开。
  const chatFlipped = pos.x < (typeof window !== 'undefined' ? window.innerWidth : 1280) / 2;

  return (
    <div
      ref={petRef}
      data-chat-side={chatFlipped ? 'right' : 'left'}
      className={`clawd-pet ${state} ${mini ? 'mini' : ''} ${flail ? 'flail' : ''} ${poke ? 'poke' : ''}`}
      style={{
        position: 'fixed',
        left: pos.x, top: pos.y,
        zIndex: 80,
        userSelect: 'none', touchAction: 'none',
        cursor: dragging.current ? 'grabbing' : 'grab',
        ...miniStyle,
        '--c': color,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onMouseEnter={() => { if (mini) setPeeking(true); }}
      onMouseLeave={() => { if (mini) setPeeking(false); }}
    >
      {celebrate && createPortal(
        <div className="legendary-celebrate" style={{ '--c': SPECIES[celebrate]?.color || color }}>
          {/* 重抽到 rare/epic 也复用这层庆祝,文案跟着稀有度走 */}
          <span className="legendary-text">✦ {SPECIES[celebrate]?.rarity || 'legendary'} ✦</span>
          <span className="legendary-sub">{celebrate}</span>
          <span className="legendary-spark s1">✦</span>
          <span className="legendary-spark s2">✧</span>
          <span className="legendary-spark s3">✦</span>
          <span className="legendary-spark s4">✧</span>
          <span className="legendary-spark s5">✦</span>
          <span className="legendary-spark s6">✧</span>
        </div>,
        document.body,
      )}

      {/* 聊天框自带关闭钮,打开时开关退场,别挤在框边上 */}
      {!mini && !profileOpen && !chatOpen && (
        <button
          type="button"
          className="pet-chat-toggle pet-ctl"
          title="chat with pet"
          onClick={(e) => {
            e.stopPropagation();
            setChatOpen((o) => !o);
            setPanelOpen(false);
            setProactivePrompt(null);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ borderColor: color, color }}
        >
          ?
        </button>
      )}

      {/* 聊天历史叠层:输入框上方回放最近几轮,关闭聊天即隐藏 */}
      {chatOpen && !mini && !profileOpen && (
        <ChatHistory log={chatLog} color={color} flipped={chatFlipped} />
      )}

      {chatOpen && !mini && !profileOpen && (
        <form
          className="pet-chat"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            submitChat();
          }}
          style={{ '--c': color }}
        >
          <input
            aria-label="message pet"
            value={chatText}
            maxLength={500}
            autoFocus
            onChange={(e) => setChatText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setChatOpen(false);
                setChatText('');
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitChat();
              }
            }}
            placeholder="ask..."
            disabled={summoning}
          />
          <button type="submit" disabled={summoning} title="send to pet">↵</button>
          <button
            type="button"
            onClick={() => {
              setChatOpen(false);
              setChatText('');
            }}
            title="close chat"
          >×</button>
        </form>
      )}

      {proactivePrompt && !mini && !profileOpen && !chatOpen && (
        <button
          type="button"
          className="pet-proactive"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            submitChat(proactivePrompt.mode, '', proactivePrompt.intent);
          }}
          style={{ '--c': color }}
        >
          {proactivePrompt.text}
        </button>
      )}

      {(() => {
        const bubbleText = speech?.text ?? hint?.text ?? '';
        const bubbleFull = speech?.full ?? hint?.text ?? '';
        const bubbleThinking = speech?.thinking;
        const isTyping = !!speech?.typing;
        const hasHiddenTail = bubbleFull.length > bubbleText.length;
        const bubbleVisible = (bubbleText || bubbleThinking) && !mini && !profileOpen;
        return bubbleVisible ? (
          <div className="clawd-bubble" style={{ borderColor: color, color }}>
            {bubbleThinking ? (
              <Dots />
            ) : (
              <span className="clawd-bubble-text">
                {isTyping ? (
                  // 打字机阶段按纯文本逐字渲染,记号原样露出;
                  // done 后整段切浅 markdown(粗体/斜体/行内码/代码块)。
                  <>
                    <span>{bubbleText}</span>
                    <span className="clawd-caret">▍</span>
                    {hasHiddenTail && (
                      <span className="clawd-bubble-tail" aria-hidden="true">
                        {bubbleFull.slice(bubbleText.length)}
                      </span>
                    )}
                  </>
                ) : (
                  <BubbleMarkdown text={bubbleText} />
                )}
              </span>
            )}
            <span className="clawd-bubble-arrow" style={{ '--bc': color }} />
          </div>
        ) : null;
      })()}

      {/* 状态圆徽只在安静时露出 —— 说话气泡在头顶,两者会叠在一起 */}
      {cfg.icon && !mini && !speech && (
        <div className="clawd-icon" style={{ color }}>{cfg.icon}</div>
      )}

      {state === 'sleeping' && !mini && <div className="clawd-zzz">z z z</div>}

      <pre
        className="clawd-art"
        style={{
          color,
          textShadow: `0 0 10px color-mix(in oklab, ${color} 40%, transparent)`,
          animationDuration: `${cfg.bob}s`,
          filter: `drop-shadow(0 6px 14px color-mix(in oklab, ${color} 50%, transparent))`,
        }}
      >
        {sprite}
      </pre>

      <div
        className="clawd-shadow"
        style={{
          width: 70 + Math.abs(gaze.x) * 20,
          opacity: state === 'sleeping' ? 0.15 : 0.28,
        }}
      />

      {!mini && (
        <div
          className="clawd-strip"
          onClick={(e) => { e.stopPropagation(); setPanelOpen((o) => !o); setProfileOpen(false); }}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ cursor: 'pointer' }}
          title="open settings"
        >
          <span className="clawd-dot" style={{ background: color }} />
          <span>{cfg.hint}</span>
          <span style={{ opacity: 0.5, marginLeft: 4 }}>⚙</span>
        </div>
      )}

      {profileOpen && (
        <div
          role="dialog"
          aria-label={`${bodyKey} profile`}
          className="pet-profile"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{ '--c': color }}
        >
          <button
            type="button"
            className="pet-profile-close"
            onClick={() => setProfileOpen(false)}
            aria-label="close pet profile"
          >×</button>
          <div className="pet-profile-head">
            <div>
              <div className="pet-profile-name">{bodyKey}</div>
              <div className="pet-profile-trait">{body.trait}</div>
            </div>
            <div className="pet-profile-rarity" style={{ color: RARITY_COLOR[body.rarity] }}>
              <span>{body.rarity}</span>
              <span aria-label={`${body.rarity} rarity`}>{rarityStars(body.rarity)}</span>
            </div>
          </div>
          <p className="pet-profile-desc">{body.description}</p>
          <div className="pet-profile-personality">
            <span>personality</span>
            <strong>{body.personality}</strong>
          </div>
          <div className="pet-profile-stats">
            {STAT_KEYS.map((stat) => (
              <div className="pet-stat" key={stat}>
                <span className="pet-stat-name">{stat}</span>
                <span className="pet-stat-track" aria-hidden="true">
                  <span className="pet-stat-fill" style={{ width: `${body.stats[stat]}%` }} />
                </span>
                <span className="pet-stat-value">{body.stats[stat]}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {panelOpen && !mini && createPortal(
        <div
          className="pet-panel"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed', right: 20, bottom: 20, width: 260, maxWidth: 'calc(100vw - 40px)',
            boxSizing: 'border-box', background: 'var(--bg-2)', border: '1px solid var(--line)',
            borderRadius: 8, padding: 14, boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
            display: 'flex', flexDirection: 'column', gap: 12, zIndex: 90,
            fontFamily: "'JetBrains Mono', monospace",
          }}
        >
          <button
            className="pet-panel-close"
            onClick={() => setPanelOpen(false)}
            style={{
              position: 'absolute', top: 6, right: 8, background: 'transparent', border: 0,
              color: 'var(--fg-4)', fontSize: 14, cursor: 'pointer', width: 18, height: 18,
            }}
          >×</button>

          <div className="pet-panel-row" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              className="pet-panel-label"
              style={{ fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--fg-4)' }}
            >your buddy</div>
            <div style={{
              display: 'flex', alignItems: 'baseline', gap: 8,
              padding: '6px 8px', borderRadius: 3,
              border: `1px solid ${body.rarity === 'legendary' ? '#f5b44c' : 'var(--line)'}`,
              background: `color-mix(in oklab, ${body.color} 12%, var(--bg-3))`,
            }}>
              <span style={{
                fontSize: 13, color: body.color, fontFamily: "'JetBrains Mono', monospace",
              }}>{bodyKey}</span>
              <span style={{
                fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase',
                color: RARITY_COLOR[body.rarity],
              }}>{body.rarity}</span>
            </div>
            <div style={{ fontSize: 10, color: 'var(--fg-4)', lineHeight: 1.4 }}>
              your buddy is bound to your IP + browser — same combo always
              gets the same pet, no matter how many times you clear cache.
            </div>
          </div>

          <div className="pet-panel-row" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              className="pet-panel-label"
              style={{ fontSize: 9, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--fg-4)' }}
            >test states</div>
            <div className="pet-panel-grid" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {TEST_STATES.map((s) => (
                <button
                  key={s}
                  className={`pet-panel-chip ${state === s ? 'on' : ''}`}
                  onClick={() => window.__pet?.trigger(s, 4000)}
                  style={{
                    fontSize: 10, padding: '4px 7px',
                    border: `1px solid ${state === s ? 'var(--accent)' : 'var(--line)'}`,
                    borderRadius: 3, background: 'var(--bg-3)',
                    color: state === s ? 'var(--accent)' : 'var(--fg-3)',
                    cursor: 'pointer', whiteSpace: 'nowrap',
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >{s}</button>
              ))}
            </div>
          </div>

          <div className="pet-panel-row" style={{ display: 'flex', gap: 4 }}>
            <button
              onClick={() => { submitChat('pet_care', '摸摸你', 'pet_care'); setPanelOpen(false); }}
              style={{
                flex: 1, fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
                borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)', cursor: 'pointer',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >pet</button>
            <button
              onClick={() => { setQuietMode(); setPanelOpen(false); }}
              title={quietOn ? '解除静音' : '安静 30 分钟'}
              style={{
                flex: 1, fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
                borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)', cursor: 'pointer',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >{quietOn ? 'unquiet' : 'quiet'}</button>
          </div>

          {/* 站长开了 visitor_can_change 才有的入口:加权随机重抽 */}
          {canChange && (
            <button
              onClick={rerollSpecies}
              disabled={rerolling}
              style={{
                fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
                borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)',
                cursor: rerolling ? 'default' : 'pointer', opacity: rerolling ? 0.6 : 1,
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >{rerolling ? '抽签中…' : '换一只宠物'}</button>
          )}

          <div className="pet-panel-row" style={{ display: 'flex', gap: 4 }}>
            <button
              onClick={() => { setMini(true); lsSet('pet.mini', '1'); setPanelOpen(false); }}
              style={{
                flex: 1, fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
                borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)', cursor: 'pointer',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >→ mini mode</button>
            <button
              onClick={() => { setHidden(true); setPanelOpen(false); }}
              style={{
                flex: 1, fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
                borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)', cursor: 'pointer',
                fontFamily: "'JetBrains Mono', monospace",
              }}
            >hide pet</button>
          </div>

          <button
            onClick={async () => {
              try {
                await fetch('/api/pet/forget', { method: 'POST' });
                lsRemove('pet.pos');
                lsRemove('pet.quietUntil');
                setSpeech({ text: '记忆已清。', full: '记忆已清。', typing: false });
              } catch {
                setSpeech({ text: '清理失败。', full: '清理失败。', typing: false });
              }
              setPanelOpen(false);
            }}
            style={{
              fontSize: 10, padding: '6px 8px', border: '1px solid var(--line)',
              borderRadius: 3, background: 'var(--bg-3)', color: 'var(--fg-3)', cursor: 'pointer',
              fontFamily: "'JetBrains Mono', monospace",
            }}
          >forget me</button>
        </div>,
        document.body,
      )}
    </div>
  );
}
