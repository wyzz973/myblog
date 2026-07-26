import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

// 区块在文档里的绝对位置（jsdom 不做布局，这里手工喂给 getBoundingClientRect）。
const SECTION_TOPS = { writing: 400, projects: 800, now: 1200, contact: 1600 };

vi.mock('./api/hooks.js', () => ({
  useSite: () => ({ data: { name_en: 'myblog', github: 'octocat' }, loading: false, error: null }),
  usePosts: () => ({ data: { items: [{ id: 'hello', title: 'Hello', tag: 'devtools' }] }, loading: false, error: null }),
  useTags: () => ({ data: [], loading: false, error: null }),
  useNow: () => ({ data: null, loading: false, error: null }),
}));

vi.mock('./components/HomeA.jsx', () => ({
  default: () => (
    <div>
      {Object.keys(SECTION_TOPS).map((id) => (
        <div
          key={id}
          id={id}
          ref={(el) => {
            if (!el) return;
            el.getBoundingClientRect = () => ({
              top: SECTION_TOPS[id] - window.scrollY,
              bottom: SECTION_TOPS[id] - window.scrollY + 100,
              left: 0, right: 0, width: 100, height: 100, x: 0, y: 0,
            });
          }}
        >{id}</div>
      ))}
    </div>
  ),
}));

vi.mock('./components/Reader.jsx', () => ({
  default: ({ post }) => <div data-testid="reader">{post.id}</div>,
}));
vi.mock('./components/AsciiPet.jsx', () => ({ default: () => null }));
vi.mock('./components/Palette.jsx', () => ({ default: () => null }));
vi.mock('./components/Konami.jsx', () => ({ default: () => null }));

const App = (await import('./App.jsx')).default;
const { sectionFromPath } = await import('./App.jsx');

let frames = [];
let scrollCalls = [];

function flushFrames(n = 10) {
  act(() => {
    for (let i = 0; i < n; i += 1) {
      const queued = frames;
      frames = [];
      for (const cb of queued) cb();
    }
  });
}

function renderAt(url) {
  window.history.pushState({}, '', url);
  return render(<BrowserRouter><App /></BrowserRouter>);
}

beforeEach(() => {
  frames = [];
  scrollCalls = [];
  // 这套 jsdom 环境没有 localStorage，App 的主题/强调色初始化要用到。
  const store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  });
  vi.stubGlobal('requestAnimationFrame', (cb) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  window.scrollTo = (...args) => { scrollCalls.push(args[0]); };
  window.scrollY = 0;
  window.history.pushState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('sectionFromPath', () => {
  it('maps section paths and ignores everything else', () => {
    expect(sectionFromPath('/writing')).toBe('writing');
    expect(sectionFromPath('/now/')).toBe('now');
    expect(sectionFromPath('/')).toBeNull();
    expect(sectionFromPath('/p/hello')).toBeNull();
    expect(sectionFromPath('/nowhere')).toBeNull();
  });
});

describe('App section navigation', () => {
  it('nav click pushes the section URL and scrolls to the anchor', () => {
    renderAt('/');
    fireEvent.click(screen.getByText('/now'));
    expect(window.location.pathname).toBe('/now');
    flushFrames();
    expect(scrollCalls.some((c) => c && c.top === SECTION_TOPS.now - 80 && c.behavior === 'smooth')).toBe(true);
  });

  it('deep link scrolls to the section after mount without smooth animation', () => {
    renderAt('/writing');
    flushFrames();
    expect(scrollCalls.some((c) => c && c.top === SECTION_TOPS.writing - 80 && c.behavior === 'auto')).toBe(true);
  });

  it('keeps waiting until the anchor position stops moving', () => {
    renderAt('/contact');
    flushFrames(2);
    const before = scrollCalls.length;
    SECTION_TOPS.contact = 2400; // 异步数据把上方区块撑高了
    flushFrames(6);
    expect(scrollCalls.length).toBeGreaterThan(before);
    expect(scrollCalls[scrollCalls.length - 1].top).toBe(2400 - 80);
    SECTION_TOPS.contact = 1600;
  });

  it('home nav goes back to the top and to /', () => {
    renderAt('/projects');
    fireEvent.click(screen.getByText('~/'));
    expect(window.location.pathname).toBe('/');
    expect(scrollCalls.some((c) => c && c.top === 0)).toBe(true);
  });

  it('preserves the ?tag= query when navigating to a section', () => {
    renderAt('/?tag=devtools');
    fireEvent.click(screen.getByText('/projects'));
    expect(window.location.pathname).toBe('/projects');
    expect(window.location.search).toBe('?tag=devtools');
  });

  it('does not regress the reader: /p/:id renders it and Escape returns home', () => {
    renderAt('/p/hello');
    expect(screen.getByTestId('reader')).toHaveTextContent('hello');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByTestId('reader')).toBeNull();
  });

  it('nav from the reader closes it and lands on the section', () => {
    renderAt('/p/hello');
    fireEvent.click(screen.getByText('/writing'));
    expect(window.location.pathname).toBe('/writing');
    expect(screen.queryByTestId('reader')).toBeNull();
    flushFrames();
    expect(scrollCalls.some((c) => c && c.top === SECTION_TOPS.writing - 80)).toBe(true);
  });
});
