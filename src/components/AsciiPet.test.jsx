// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { act } from 'react';
import AsciiPet, { IDLE_MONOLOGUE_MS } from './AsciiPet.jsx';
import { SPECIES, __resetSpeciesForTests } from './pet/species.js';

// In production the species catalogue is hydrated from /api/pet/species at
// app boot. The component-level test focuses on UI behavior, so we pre-fill
// SPECIES.cat with a stub that satisfies AsciiPet's render contract (frames
// + stats + rarity). Keeps the fetch-count assertions in the existing tests
// stable — only /api/pet/config is fetched.
const CAT_FIXTURE = {
  id: 'cat', name: 'Cat', rarity: 'common', color: '#e0a96d',
  trait: 'terminal familiar', personality: 'curious',
  description: 'a classic coding companion',
  frames: [
    ['            ', '   /\\__/\\   ', '  ( {E}  {E} )  ', '  (  ω   )  ', '  (")__(")  '],
    ['            ', '   /\\__/\\   ', '  ( {E}  {E} )  ', '  (  ω   )  ', '  (")__(")~ '],
    ['            ', '   /\\--/\\   ', '  ( {E}  {E} )  ', '  (  ω   )  ', '  (")__(")  '],
  ],
  behavior: {}, stats: { debugging: 62, patience: 64, chaos: 30, wisdom: 38, snark: 44 },
  visible: true, sort_order: 0,
};

// jsdom 的 PointerEvent 不带 movementX/movementY，而组件正是靠它区分
// 「按住不放」和「真的拖了一段」，所以得手工补上。
function dragPet(pet, { from, to, pointerId = 1 }) {
  fireEvent.pointerDown(pet, { pointerId, clientX: from.x, clientY: from.y });
  const move = createEvent.pointerMove(pet, { pointerId, clientX: to.x, clientY: to.y });
  Object.defineProperty(move, 'movementX', { value: to.x - from.x });
  Object.defineProperty(move, 'movementY', { value: to.y - from.y });
  fireEvent(pet, move);
  fireEvent.pointerUp(pet, { pointerId, clientX: to.x, clientY: to.y });
}

function tapPet(pet, pointerId = 1) {
  fireEvent.pointerDown(pet, { pointerId, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(pet, { pointerId, clientX: 10, clientY: 10 });
}

function configResponse(overrides = {}) {
  return {
    ok: true,
    json: async () => ({
      enabled: true,
      assigned_species: 'cat',
      species: 'cat',
      hat: 'none',
      tint: '#7aa7ff',
      visitor_can_change: false,
      ...overrides,
    }),
  };
}

// 把若干 SSE 事件包成一个可读流响应；readOverride 用来模拟慢流。
function sseResponse(payloads, readOverride = null) {
  const read = vi.fn();
  if (readOverride) read.mockImplementationOnce(readOverride);
  for (const p of payloads) {
    read.mockResolvedValueOnce({
      value: new TextEncoder().encode(`data: ${JSON.stringify(p)}\n\n`),
      done: false,
    });
  }
  read.mockResolvedValue({ value: undefined, done: true });
  return { ok: true, body: { getReader: () => ({ read }) } };
}

// 假定时器下 await 只推进一个微任务，fetch→json→getReader→read 这条链
// 需要连推几拍才走得完。
async function flush(n = 6) {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
}

describe('AsciiPet', () => {
  let store;

  beforeEach(() => {
    __resetSpeciesForTests();
    Object.assign(SPECIES, { cat: CAT_FIXTURE });
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key) => store.get(key) ?? null),
      setItem: vi.fn((key, value) => store.set(key, String(value))),
      removeItem: vi.fn((key) => store.delete(key)),
      clear: vi.fn(() => store.clear()),
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        enabled: true,
        assigned_species: 'cat',
        species: 'cat',
        hat: 'none',
        tint: '#7aa7ff',
        visitor_can_change: false,
      }),
    })));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    __resetSpeciesForTests();
    // 场景是挂在 window 上的全局,别让上一个用例的页面状态漏进下一个。
    delete window.__petScene;
  });

  it('does not render when public config disables the pet', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        enabled: false,
        assigned_species: 'cat',
        species: 'cat',
        hat: 'none',
        tint: '#7aa7ff',
        visitor_can_change: false,
      }),
    });
    render(<AsciiPet />);

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));
    expect(screen.queryByTitle('open settings')).not.toBeInTheDocument();
  });

  it('opens the pet profile on long press without summoning', async () => {
    render(<AsciiPet />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

    vi.useFakeTimers();
    const pet = document.querySelector('.clawd-pet');
    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 120, clientY: 120 });
    act(() => vi.advanceTimersByTime(700));
    fireEvent.pointerUp(pet, { pointerId: 1, clientX: 120, clientY: 120 });

    expect(screen.getByRole('dialog', { name: /cat profile/i })).toBeInTheDocument();
    expect(screen.getByText('cat')).toBeInTheDocument();
    expect(screen.getByText('common')).toBeInTheDocument();
    expect(screen.getByText('debugging')).toBeInTheDocument();
    expect(screen.getByText('snark')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('closes the pet profile from outside, Escape, or tapping the pet without summoning', async () => {
    render(
      <>
        <button type="button">outside</button>
        <AsciiPet />
      </>,
    );
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

    vi.useFakeTimers();
    const pet = document.querySelector('.clawd-pet');

    fireEvent.pointerDown(pet, { pointerId: 1, clientX: 120, clientY: 120 });
    act(() => vi.advanceTimersByTime(700));
    fireEvent.pointerUp(pet, { pointerId: 1, clientX: 120, clientY: 120 });
    expect(screen.getByRole('dialog', { name: /cat profile/i })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('dialog', { name: /cat profile/i })).not.toBeInTheDocument();

    fireEvent.pointerDown(pet, { pointerId: 2, clientX: 120, clientY: 120 });
    act(() => vi.advanceTimersByTime(700));
    fireEvent.pointerUp(pet, { pointerId: 2, clientX: 120, clientY: 120 });
    expect(screen.getByRole('dialog', { name: /cat profile/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /cat profile/i })).not.toBeInTheDocument();

    fireEvent.pointerDown(pet, { pointerId: 3, clientX: 120, clientY: 120 });
    act(() => vi.advanceTimersByTime(700));
    fireEvent.pointerUp(pet, { pointerId: 3, clientX: 120, clientY: 120 });
    expect(screen.getByRole('dialog', { name: /cat profile/i })).toBeInTheDocument();

    fireEvent.pointerDown(pet, { pointerId: 4, clientX: 120, clientY: 120 });
    fireEvent.pointerUp(pet, { pointerId: 4, clientX: 120, clientY: 120 });
    expect(screen.queryByRole('dialog', { name: /cat profile/i })).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(300));
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });

  it('auto-summons an idle monologue after a quiet window', async () => {
    vi.useFakeTimers();
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        enabled: true,
        assigned_species: 'cat',
        species: 'cat',
        hat: 'none',
        tint: '#7aa7ff',
        visitor_can_change: false,
      }),
    });
    fetch.mockResolvedValueOnce({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn()
            .mockResolvedValueOnce({
              value: new TextEncoder().encode('data: {"type":"fallback","text":"idle meow","source":"fallback"}\n\n'),
              done: false,
            })
            .mockResolvedValueOnce({ value: undefined, done: true }),
        }),
      },
    });

    render(<AsciiPet />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetch).toHaveBeenCalledWith('/api/pet/config');

    await act(async () => {
      vi.advanceTimersByTime(IDLE_MONOLOGUE_MS + 1200);
      vi.advanceTimersByTime(IDLE_MONOLOGUE_MS);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    const summonCall = fetch.mock.calls[1];
    expect(summonCall[0]).toBe('/api/pet/summon/stream');
    expect(JSON.parse(summonCall[1].body)).toEqual({ mode: 'idle_monologue' });
    expect(screen.getByText('idle meow')).toBeInTheDocument();
  });

  it('opens chat input, sends message with context, and closes on Escape', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        enabled: true,
        assigned_species: 'cat',
        species: 'cat',
        hat: 'none',
        tint: '#7aa7ff',
        visitor_can_change: false,
      }),
    });
    fetch.mockResolvedValueOnce({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn()
            .mockResolvedValueOnce({
              value: new TextEncoder().encode('data: {"type":"fallback","text":"chat ok","source":"fallback"}\n\n'),
              done: false,
            })
            .mockResolvedValueOnce({ value: undefined, done: true }),
        }),
      },
    });
    window.__petScene = () => ({ page_type: 'post', read_progress: 42 });

    render(<AsciiPet />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

    fireEvent.click(screen.getByTitle('chat with pet'));
    const input = screen.getByLabelText('message pet');
    fireEvent.change(input, { target: { value: '这段怎么理解？' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetch.mock.calls[1][1].body);
    expect(body.mode).toBe('free_chat');
    expect(body.message).toBe('这段怎么理解？');
    expect(body.client_context.read_progress).toBe(42);
    expect(screen.getByText('chat ok')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('chat with pet'));
    expect(screen.getByLabelText('message pet')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('message pet'), { key: 'Escape' });
    expect(screen.queryByLabelText('message pet')).not.toBeInTheDocument();
  });

  it('closes chat input from the x button without entering quiet mode', async () => {
    render(<AsciiPet />);
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

    fireEvent.click(screen.getByTitle('chat with pet'));
    const input = screen.getByLabelText('message pet');
    fireEvent.change(input, { target: { value: 'draft' } });
    fireEvent.click(screen.getByTitle('close chat'));

    expect(screen.queryByLabelText('message pet')).not.toBeInTheDocument();
    expect(screen.queryByText('安静 30 分钟。')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('shows local proactive article-finished prompt and sends article_finished only after click', async () => {
    vi.useFakeTimers();
    window.__petScene = () => ({
      page_type: 'post',
      post_id: 'pet-test',
      read_progress: 99,
      recent_action: 'reached_end',
    });
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        enabled: true,
        assigned_species: 'cat',
        species: 'cat',
        hat: 'none',
        tint: '#7aa7ff',
        visitor_can_change: false,
      }),
    });
    fetch.mockResolvedValueOnce({
      ok: true,
      body: {
        getReader: () => ({
          read: vi.fn()
            .mockResolvedValueOnce({
              value: new TextEncoder().encode('data: {"type":"fallback","text":"done read","source":"fallback"}\n\n'),
              done: false,
            })
            .mockResolvedValueOnce({ value: undefined, done: true }),
        }),
      },
    });

    render(<AsciiPet />);
    await act(async () => { await Promise.resolve(); });
    await act(async () => {
      vi.advanceTimersByTime(1600);
      await Promise.resolve();
    });

    expect(screen.getByText('要我总结一下吗？')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByText('要我总结一下吗？'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body).mode).toBe('article_finished');
    vi.useRealTimers();
  });

  describe('初始落点', () => {
    // jsdom 视口固定 1024×768。
    it('没有拖拽记忆时落在右下角，且不压在正文上', async () => {
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      const left = parseFloat(pet.style.left);
      const top = parseFloat(pet.style.top);
      // 右下角：横向过了视口右半边，纵向过了下半屏。
      expect(left).toBeGreaterThan(window.innerWidth / 2);
      expect(top).toBeGreaterThan(window.innerHeight / 2);
      // 距下留出 statusline / 页脚的空间，也别掉出视口。
      expect(window.innerHeight - top).toBeGreaterThanOrEqual(140);
      expect(left).toBeLessThanOrEqual(window.innerWidth - 120);
      // 不能落进「贴边转 mini」区，否则单击宠物就会缩成 mini。
      expect(left).toBeLessThanOrEqual(window.innerWidth - 160);
    });

    it('localStorage 里存过位置就用存的值', async () => {
      store.set('pet.pos', JSON.stringify({ x: 210, y: 130 }));
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      expect(pet.style.left).toBe('210px');
      expect(pet.style.top).toBe('130px');
    });

    it('窗口变小后把宠物夹回视口内', async () => {
      store.set('pet.pos', JSON.stringify({ x: 900, y: 600 }));
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      expect(pet.style.left).toBe('900px');

      act(() => {
        window.innerWidth = 500;
        window.innerHeight = 400;
        window.dispatchEvent(new Event('resize'));
      });

      expect(parseFloat(pet.style.left)).toBe(500 - 120);
      expect(parseFloat(pet.style.top)).toBe(400 - 140);

      window.innerWidth = 1024;
      window.innerHeight = 768;
    });
  });

  describe('拖拽与点击', () => {
    it('拖拽结束后把落点写进 localStorage', async () => {
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      vi.useFakeTimers();
      const pet = document.querySelector('.clawd-pet');
      dragPet(pet, { from: { x: 0, y: 0 }, to: { x: 300, y: 200 } });

      expect(pet.style.left).toBe('300px');
      expect(pet.style.top).toBe('200px');
      expect(JSON.parse(store.get('pet.pos'))).toEqual({ x: 300, y: 200 });
      expect(store.get('pet.mini')).toBe('0');

      // 拖过一段就不算单击，别在松手后顺手召唤一句。
      await act(async () => { vi.advanceTimersByTime(300); await flush(); });
      expect(fetch).toHaveBeenCalledTimes(1);

      vi.useRealTimers();
    });

    it('拖到右缘松手就收成 mini 并贴边', async () => {
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      // 1024 - MINI_SNAP_INSET(160) = 864，越过这条线才算贴边。
      dragPet(pet, { from: { x: 0, y: 0 }, to: { x: 900, y: 200 } });

      expect(pet.className).toContain('mini');
      expect(store.get('pet.mini')).toBe('1');
      expect(pet.style.left).toBe(`${window.innerWidth - 60}px`);
      // 贴边不该覆盖用户上一次的落点记忆。
      expect(store.get('pet.pos')).toBeUndefined();
    });

    it('mini 状态下单击弹回屏内展开', async () => {
      store.set('pet.mini', '1');
      store.set('pet.pos', JSON.stringify({ x: 100, y: 100 }));
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      expect(pet.className).toContain('mini');

      tapPet(pet);

      expect(pet.className).not.toContain('mini');
      expect(store.get('pet.mini')).toBe('0');
      // 1024 - PET_ART_W(128) - 24 - MINI_SNAP_INSET/2(80)
      expect(pet.style.left).toBe('792px');
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('双击给出 poke 反馈并召唤一次', async () => {
      vi.useFakeTimers();
      fetch.mockResolvedValueOnce(configResponse());
      fetch.mockResolvedValueOnce(sseResponse([{ type: 'fallback', text: 'poked' }]));

      render(<AsciiPet />);
      await act(async () => { await flush(); });

      const pet = document.querySelector('.clawd-pet');
      tapPet(pet, 1);
      tapPet(pet, 2);
      // 260ms 是双击的判定窗口，到点才结算。
      await act(async () => { vi.advanceTimersByTime(260); await flush(); });

      expect(document.querySelector('.clawd-pet').className).toContain('poke');
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls[1][0]).toBe('/api/pet/summon/stream');

      await act(async () => { vi.advanceTimersByTime(400); await flush(); });
      expect(document.querySelector('.clawd-pet').className).not.toContain('poke');

      vi.useRealTimers();
    });

    it('长按满 650ms 才弹档案卡，600ms 时还没弹', async () => {
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      vi.useFakeTimers();
      const pet = document.querySelector('.clawd-pet');
      fireEvent.pointerDown(pet, { pointerId: 1, clientX: 60, clientY: 60 });

      act(() => { vi.advanceTimersByTime(600); });
      expect(screen.queryByRole('dialog', { name: /cat profile/i })).not.toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(60); });
      expect(screen.getByRole('dialog', { name: /cat profile/i })).toBeInTheDocument();

      fireEvent.pointerUp(pet, { pointerId: 1, clientX: 60, clientY: 60 });
      expect(fetch).toHaveBeenCalledTimes(1);

      vi.useRealTimers();
    });
  });

  describe('legendary 庆祝', () => {
    it('第一次遇到 legendary 伙伴渲染庆祝层，再挂载就不庆祝了', async () => {
      Object.assign(SPECIES, {
        dragon: { ...CAT_FIXTURE, id: 'dragon', name: 'Dragon', rarity: 'legendary', color: '#f5b44c' },
      });
      fetch.mockResolvedValue(configResponse({ assigned_species: 'dragon', species: 'dragon' }));

      const view = render(<AsciiPet />);
      await waitFor(() => expect(document.querySelector('.legendary-celebrate')).toBeTruthy());

      // 庆祝层走 portal 挂在 body 上，不在宠物容器里。
      const celebrate = document.querySelector('.legendary-celebrate');
      expect(celebrate.parentElement).toBe(document.body);
      expect(celebrate.querySelector('.legendary-text')).toHaveTextContent('legendary');
      expect(celebrate.querySelector('.legendary-sub')).toHaveTextContent('dragon');
      expect(store.get('pet.celebrated.dragon')).toBe('1');

      view.unmount();
      expect(document.querySelector('.legendary-celebrate')).toBeFalsy();

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
      await act(async () => { await flush(); });
      expect(document.querySelector('.legendary-celebrate')).toBeFalsy();
    });
  });

  describe('召唤中的禁用态与错误态', () => {
    it('召唤期间聊天输入框和发送键禁用，召唤一结束立刻解禁', async () => {
      vi.useFakeTimers();
      fetch.mockResolvedValueOnce(configResponse());
      // 一条能手动放行的流：卡住 → 检查禁用 → 放行 → 检查解禁。
      let releaseStream;
      const gate = new Promise((resolve) => { releaseStream = resolve; });
      const read = vi.fn()
        .mockImplementationOnce(() => gate.then(() => ({
          value: new TextEncoder().encode('data: {"type":"fallback","text":"来了"}\n\n'),
          done: false,
        })))
        .mockResolvedValue({ value: undefined, done: true });
      fetch.mockResolvedValueOnce({ ok: true, body: { getReader: () => ({ read }) } });

      render(<AsciiPet />);
      await act(async () => { await flush(); });

      tapPet(document.querySelector('.clawd-pet'));
      await act(async () => { vi.advanceTimersByTime(300); await flush(); });
      expect(fetch).toHaveBeenCalledTimes(2);

      fireEvent.click(screen.getByTitle('chat with pet'));
      expect(screen.getByLabelText('message pet')).toBeDisabled();
      expect(screen.getByTitle('send to pet')).toBeDisabled();

      // 收尾只写 ref 不写 state 的话，这里会一直卡在禁用态，
      // 直到 9 秒后气泡自己消失才顺带重渲染。
      await act(async () => { releaseStream(); await flush(10); });
      expect(screen.getByLabelText('message pet')).toBeEnabled();
      expect(screen.getByTitle('send to pet')).toBeEnabled();

      vi.useRealTimers();
    });

    it('限流的 error 态从收到那一刻起自己续命，不被 idle tick 抹掉', async () => {
      vi.useFakeTimers();
      fetch.mockResolvedValueOnce(configResponse());
      // 流迟迟不回：11.5s 后才吐 rate_limited，此时召唤起手设的 12s
      // 临时态窗口只剩 500ms，全靠 rate_limited 自己重设才留得住。
      fetch.mockResolvedValueOnce(sseResponse(
        [{ type: 'rate_limited', text: '喘口气。' }],
        () => new Promise((resolve) => {
          setTimeout(() => resolve({ value: undefined, done: false }), 11500);
        }),
      ));

      render(<AsciiPet />);
      await act(async () => { await flush(); });

      fireEvent.click(screen.getByTitle('chat with pet'));
      const input = screen.getByLabelText('message pet');
      fireEvent.change(input, { target: { value: '再说一句' } });
      await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); await flush(); });

      await act(async () => { vi.advanceTimersByTime(11500); await flush(); });
      expect(document.querySelector('.clawd-pet').className).toContain('error');

      // idle tick 的回落阈值是 2.5s，再走 4s 都该还在 error 上。
      await act(async () => { vi.advanceTimersByTime(4000); await flush(); });
      expect(document.querySelector('.clawd-pet').className).toContain('error');

      vi.useRealTimers();
    });
  });

  describe('气泡浅 markdown', () => {
    const enc = (o) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);

    it('typing 阶段按纯文本渲染,done 后切 markdown', async () => {
      vi.useFakeTimers();
      fetch.mockResolvedValueOnce(configResponse());
      // 一条能手动放行的流:chunk 落地后卡住 → 检查纯文本 → 放行 done → 检查 markdown。
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const read = vi.fn()
        .mockResolvedValueOnce({
          value: enc({ type: 'chunk', text: '看 **重点** 和 `x=1`' }),
          done: false,
        })
        .mockImplementationOnce(() => gate.then(() => ({
          value: enc({ type: 'done' }),
          done: false,
        })))
        .mockResolvedValue({ value: undefined, done: true });
      fetch.mockResolvedValueOnce({ ok: true, body: { getReader: () => ({ read }) } });

      render(<AsciiPet />);
      await act(async () => { await flush(); });

      tapPet(document.querySelector('.clawd-pet'));
      await act(async () => { vi.advanceTimersByTime(300); await flush(); });

      const typingBubble = document.querySelector('.clawd-bubble');
      expect(typingBubble.textContent).toContain('**重点**');
      expect(typingBubble.querySelector('strong')).toBeNull();
      expect(typingBubble.querySelector('code')).toBeNull();

      await act(async () => { release(); await flush(10); });
      const doneBubble = document.querySelector('.clawd-bubble');
      expect(doneBubble.querySelector('strong')).toHaveTextContent('重点');
      expect(doneBubble.querySelector('code')).toHaveTextContent('x=1');
      expect(doneBubble.textContent).not.toContain('**');

      vi.useRealTimers();
    });
  });

  describe('聊天历史叠层', () => {
    it('重开聊天时回放本轮对话:访客右宠物左、旧的更淡;关闭只藏不清', async () => {
      fetch.mockResolvedValueOnce(configResponse());
      fetch.mockResolvedValueOnce(sseResponse([{ type: 'fallback', text: 'chat ok' }]));

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      fireEvent.click(screen.getByTitle('chat with pet'));
      const input = screen.getByLabelText('message pet');
      fireEvent.change(input, { target: { value: '你好呀' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      await waitFor(() => expect(screen.getByText('chat ok')).toBeInTheDocument());

      // 发送后聊天框已收起 → 历史叠层不渲染。
      expect(document.querySelector('.pet-chat-history')).toBeNull();

      fireEvent.click(screen.getByTitle('chat with pet'));
      const history = document.querySelector('.pet-chat-history');
      expect(history).toBeTruthy();
      const rows = history.querySelectorAll('.pet-chat-history-row');
      expect(rows).toHaveLength(2);
      expect(rows[0].className).toContain('visitor');
      expect(rows[0].style.justifyContent).toBe('flex-end');
      expect(rows[0].textContent).toBe('你好呀');
      expect(rows[0].style.opacity).toBe('0.5');
      expect(rows[1].className).toContain('pet');
      expect(rows[1].style.justifyContent).toBe('flex-start');
      expect(rows[1].textContent).toBe('chat ok');
      expect(rows[1].style.opacity).toBe('1');

      // × 关闭:叠层消失;再打开还在(state 保留到组件卸载)。
      fireEvent.click(screen.getByTitle('close chat'));
      expect(document.querySelector('.pet-chat-history')).toBeNull();
      fireEvent.click(screen.getByTitle('chat with pet'));
      expect(document.querySelectorAll('.pet-chat-history-row')).toHaveLength(2);
    });

    it('idle 独白不进聊天历史', async () => {
      vi.useFakeTimers();
      fetch.mockResolvedValueOnce(configResponse());
      fetch.mockResolvedValueOnce(sseResponse([{ type: 'fallback', text: 'idle meow' }]));

      render(<AsciiPet />);
      await act(async () => { await Promise.resolve(); });
      await act(async () => {
        vi.advanceTimersByTime(IDLE_MONOLOGUE_MS + 1200);
        vi.advanceTimersByTime(IDLE_MONOLOGUE_MS);
        await flush();
      });
      expect(screen.getByText('idle meow')).toBeInTheDocument();
      vi.useRealTimers();

      fireEvent.click(screen.getByTitle('chat with pet'));
      expect(document.querySelector('.pet-chat-history')).toBeNull();
    });
  });

  describe('换一只宠物', () => {
    const SPECIES_ROW = {
      id: 'octopus', name: 'Octopus', rarity: 'rare', color: '#5c9ddc',
      trait_zh: '八爪调试大师', personality_zh: '冷静', description_zh: '八条腿同时改八个 bug',
      frames: CAT_FIXTURE.frames, behavior: {}, stats: CAT_FIXTURE.stats,
      visible: true, sort_order: 3,
      created_at: '2026-07-01T00:00:00Z', updated_at: '2026-07-01T00:00:00Z',
    };

    it('visitor_can_change 关闭时设置面板没有换宠物入口', async () => {
      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));
      fireEvent.click(screen.getByTitle('open settings'));
      expect(screen.queryByText('换一只宠物')).not.toBeInTheDocument();
    });

    it('重抽到 rare:POST species/choose {species:null},庆祝层 + 本地拼自我介绍', async () => {
      fetch.mockResolvedValueOnce(configResponse({ visitor_can_change: true }));
      fetch.mockResolvedValueOnce({ ok: true, json: async () => SPECIES_ROW });

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      fireEvent.click(screen.getByTitle('open settings'));
      fireEvent.click(screen.getByText('换一只宠物'));

      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
      expect(fetch.mock.calls[1][0]).toBe('/api/pet/species/choose');
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ species: null });

      await waitFor(() => expect(document.querySelector('.legendary-celebrate')).toBeTruthy());
      expect(document.querySelector('.legendary-text')).toHaveTextContent('rare');
      expect(document.querySelector('.legendary-sub')).toHaveTextContent('octopus');
      // 自我介绍是本地拼的(trait + personality),没有第三次 fetch。
      expect(screen.getByText(/新伙伴「Octopus」/)).toBeInTheDocument();
      expect(screen.getByText(/八爪调试大师/)).toBeInTheDocument();
      expect(fetch).toHaveBeenCalledTimes(2);
      // 新物种已入目录,localStorage 缓存同步。
      expect(SPECIES.octopus).toBeTruthy();
      expect(store.get('pet.body')).toBe('octopus');
    });

    it('重抽到 common:poke 动画,不放庆祝层', async () => {
      fetch.mockResolvedValueOnce(configResponse({ visitor_can_change: true }));
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...SPECIES_ROW, id: 'snail', name: 'Snail', rarity: 'common' }),
      });

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      fireEvent.click(screen.getByTitle('open settings'));
      fireEvent.click(screen.getByText('换一只宠物'));

      await waitFor(() => expect(screen.getByText(/新伙伴「Snail」/)).toBeInTheDocument());
      expect(document.querySelector('.clawd-pet').className).toContain('poke');
      expect(document.querySelector('.legendary-celebrate')).toBeNull();
    });

    it('403 时气泡提示站长未开放,物种不变', async () => {
      fetch.mockResolvedValueOnce(configResponse({ visitor_can_change: true }));
      fetch.mockResolvedValueOnce({ ok: false, status: 403 });

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      fireEvent.click(screen.getByTitle('open settings'));
      fireEvent.click(screen.getByText('换一只宠物'));

      await waitFor(() => expect(screen.getByText('站长把换宠物的门关上了。')).toBeInTheDocument());
      // 没换成:pet.body 缓存不会被写(初始 cat 与 config 一致时本就不落盘)。
      expect(store.get('pet.body')).toBeUndefined();
    });
  });

  describe('主动阈值与首页推荐', () => {
    it('首页停留达到 home_dwell_s 后冒推荐气泡,点击按 recommend_next 召唤', async () => {
      vi.useFakeTimers();
      window.__petScene = () => ({ page_type: 'home', path: '/', post_count: 5 });
      fetch.mockResolvedValueOnce(configResponse({
        proactive_thresholds: {
          max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 1,
        },
      }));
      fetch.mockResolvedValueOnce(sseResponse([{ type: 'fallback', text: '给你挑了一篇' }]));

      render(<AsciiPet />);
      await act(async () => { await flush(); });

      // 第一拍(1.2s)只把驻留计时落在首页;第二拍(2.4s)驻留 1.2s ≥ 1s → 冒泡。
      await act(async () => { vi.advanceTimersByTime(1300); await flush(); });
      expect(screen.queryByText('要我从最近的文章里挑一篇吗？')).not.toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(1300); await flush(); });
      expect(screen.getByText('要我从最近的文章里挑一篇吗？')).toBeInTheDocument();
      expect(fetch).toHaveBeenCalledTimes(1);

      await act(async () => {
        fireEvent.click(screen.getByText('要我从最近的文章里挑一篇吗？'));
        await flush();
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      const body = JSON.parse(fetch.mock.calls[1][1].body);
      expect(body.mode).toBe('recommend_next');
      expect(body.intent).toBe('recommend_next');
      vi.useRealTimers();
    });

    it('首页没有文章时不推荐', async () => {
      vi.useFakeTimers();
      window.__petScene = () => ({ page_type: 'home', path: '/', post_count: 0 });
      fetch.mockResolvedValueOnce(configResponse({
        proactive_thresholds: {
          max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 1,
        },
      }));
      render(<AsciiPet />);
      await act(async () => { await flush(); });
      await act(async () => { vi.advanceTimersByTime(5000); await flush(); });
      expect(screen.queryByText('要我从最近的文章里挑一篇吗？')).not.toBeInTheDocument();
      vi.useRealTimers();
    });

    it('end_progress 阈值改读 config:进度 85 即触发总结提议', async () => {
      vi.useFakeTimers();
      window.__petScene = () => ({ page_type: 'post', post_id: 'x', read_progress: 85 });
      fetch.mockResolvedValueOnce(configResponse({
        proactive_thresholds: {
          max_per_visit: 4, code_dwell_s: 20, end_progress: 80, home_dwell_s: 20,
        },
      }));
      render(<AsciiPet />);
      await act(async () => { await flush(); });
      await act(async () => { vi.advanceTimersByTime(1300); await flush(); });
      expect(screen.getByText('要我总结一下吗？')).toBeInTheDocument();
      vi.useRealTimers();
    });

    it('config 的 proactive_muted_until 在未来:本地静默,不冒任何提示', async () => {
      vi.useFakeTimers();
      window.__petScene = () => ({ page_type: 'home', path: '/', post_count: 5 });
      const until = new Date(Date.now() + 3600000).toISOString();
      fetch.mockResolvedValueOnce(configResponse({
        proactive_thresholds: {
          max_per_visit: 4, code_dwell_s: 20, end_progress: 98, home_dwell_s: 1,
        },
        proactive_muted_until: until,
      }));
      render(<AsciiPet />);
      await act(async () => { await flush(); });
      await act(async () => { vi.advanceTimersByTime(5000); await flush(); });
      expect(screen.queryByText('要我从最近的文章里挑一篇吗？')).not.toBeInTheDocument();
      // 服务端的静音截止落进了本地兜底。
      expect(Number(store.get('pet.quietUntil'))).toBe(Date.parse(until));
      vi.useRealTimers();
    });

    it('quiet 开关走服务端:开=POST 30 分钟,再点=minutes 0 解除', async () => {
      fetch.mockResolvedValueOnce(configResponse());
      const until = new Date(Date.now() + 30 * 60000).toISOString();
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ proactive_muted_until: until }),
      });

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      fireEvent.click(screen.getByTitle('open settings'));
      fireEvent.click(screen.getByText('quiet'));
      await waitFor(() => expect(screen.getByText('安静 30 分钟。')).toBeInTheDocument());
      expect(fetch.mock.calls[1][0]).toBe('/api/pet/quiet');
      expect(fetch.mock.calls[1][1].method).toBe('POST');
      expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ minutes: 30 });
      expect(Number(store.get('pet.quietUntil'))).toBe(Date.parse(until));

      // 解除:按钮已变成 unquiet,发 minutes=0,本地兜底清掉。
      fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ proactive_muted_until: null }),
      });
      fireEvent.click(screen.getByTitle('open settings'));
      fireEvent.click(screen.getByText('unquiet'));
      await waitFor(() => expect(screen.getByText('好，我继续陪你。')).toBeInTheDocument());
      expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ minutes: 0 });
      expect(store.get('pet.quietUntil')).toBeUndefined();
    });
  });

  describe('localStorage 不可用', () => {
    it('Safari 隐私模式下读写都抛异常，宠物照常渲染和拖拽', async () => {
      const boom = () => { throw new Error('SecurityError: localStorage denied'); };
      vi.stubGlobal('localStorage', {
        getItem: vi.fn(boom),
        setItem: vi.fn(boom),
        removeItem: vi.fn(boom),
        clear: vi.fn(boom),
      });

      render(<AsciiPet />);
      await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/pet/config'));

      const pet = document.querySelector('.clawd-pet');
      expect(pet).toBeTruthy();

      dragPet(pet, { from: { x: 0, y: 0 }, to: { x: 300, y: 200 } });
      expect(pet.style.left).toBe('300px');
      expect(pet.style.top).toBe('200px');
    });
  });
});
