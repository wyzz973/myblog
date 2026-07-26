import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// HomeA 自己和它内嵌的 NowPanel 都从这个模块取数据，一起 mock 掉。
vi.mock('../api/hooks.js', () => ({
  useSite: vi.fn(),
  useProjects: vi.fn(),
  useContrib: vi.fn(),
  useContacts: vi.fn(),
  useNow: vi.fn(),
}));
import { useSite, useProjects, useContrib, useContacts, useNow } from '../api/hooks.js';
import HomeA from './HomeA.jsx';

const empty = { data: null, error: null, loading: false };

function setup({ posts = [], projects = [] } = {}) {
  useSite.mockReturnValue({ ...empty, data: { handle: 'me', github: 'me', commits52w: 0 } });
  useProjects.mockReturnValue({ ...empty, data: projects });
  useContrib.mockReturnValue({ ...empty, data: { grid: [], counts: [], months: [] } });
  useContacts.mockReturnValue({ ...empty, data: [] });
  useNow.mockReturnValue({ ...empty, data: null });
  return render(
    <HomeA
      posts={posts}
      tags={[]}
      activeTag="all"
      setTag={() => {}}
      focusIdx={-1}
      onOpenPost={() => {}}
      loading={false}
    />,
  );
}

const post = (over) => ({
  id: 'p1', n: '001', title: 'PageHelper 分页失效踩坑指南',
  tag: 'backend', date: '2026-07-25', read: '5 min', lang: 'zh', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  // 贡献图用 ResizeObserver 做重新测量，jsdom 没有实现。
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('HomeA 文章行', () => {
  it('副题为 null 时不渲染孤立的破折号', () => {
    const { container } = setup({ posts: [post({ subtitle: null })] });
    const row = container.querySelector('.post-row');
    expect(row.querySelector('.sub')).toBeNull();
    expect(row.textContent).not.toContain('—');
  });

  it('副题是空白串时同样不渲染破折号', () => {
    const { container } = setup({ posts: [post({ subtitle: '   ' })] });
    expect(container.querySelector('.post-row .sub')).toBeNull();
  });

  it('有副题时破折号和副题一起出现', () => {
    const { container } = setup({ posts: [post({ subtitle: 'async engine、多头合并' })] });
    const sub = container.querySelector('.post-row .sub');
    expect(sub).not.toBeNull();
    expect(sub.textContent).toBe('— async engine、多头合并');
  });
});

describe('HomeA 项目卡', () => {
  const proj = (over) => ({
    name: 'myblog', desc: 'a blog', lang: 'Python', stars: 0, status: 'active', ...over,
  });

  it('星数为 0 时不渲染 ★', () => {
    const { container } = setup({ projects: [proj({ stars: 0 })] });
    expect(container.querySelector('.proj-card .stars')).toBeNull();
    expect(container.querySelector('.proj-card').textContent).not.toContain('★');
  });

  it('星数缺失时不渲染 ★', () => {
    const { container } = setup({ projects: [proj({ stars: null })] });
    expect(container.querySelector('.proj-card .stars')).toBeNull();
  });

  it('星数非零时保持原样', () => {
    setup({ projects: [proj({ stars: 42 })] });
    expect(screen.getByText('★ 42')).toBeInTheDocument();
  });
});
