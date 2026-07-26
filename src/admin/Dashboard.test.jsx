// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import Dashboard, { deltaPct, greeting } from './Dashboard.jsx';

vi.mock('../api/admin.js', () => ({ apiAdmin: { dashboard: vi.fn() } }));
vi.mock('../api/analytics.js', () => ({ apiAnalytics: { bundle: vi.fn() } }));
vi.mock('../api/activity.js', () => ({ activityApi: { recent: vi.fn() } }));

import { apiAdmin } from '../api/admin.js';
import { apiAnalytics } from '../api/analytics.js';
import { activityApi } from '../api/activity.js';

const KPIS = {
  hits: { today: 1284, last_7d: 8912, last_30d: 31047 },
  likes: { total: 428, last_7d: 30 },
  comments: { total: 91, pending: 3 },
  posts: { published: 33, draft: 2, scheduled: 1 },
  media: { count: 112 },
  pet: { conversations: 57, messages_last_7d: 214 },
};

// 8 天足够触发同比(末尾 vs 末尾往前第 8 格)。
const SERIES = Array.from({ length: 8 }, (_, i) => ({
  date: `2026-07-${String(19 + i).padStart(2, '0')}`,
  hits: i === 0 ? 100 : 120,
}));

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiAdmin.dashboard.mockResolvedValue(KPIS);
  apiAnalytics.bundle.mockResolvedValue({ timeseries: SERIES });
  activityApi.recent.mockResolvedValue([
    { id: 'a1', type: 'comment.created', actor: 'visitor_8f2c', target: '评论了一篇文章', created_at: new Date().toISOString() },
  ]);
});
afterEach(() => vi.clearAllMocks());

describe('Dashboard', () => {
  it('英雄条显示今日访问与近 7 / 30 天、点赞累计', async () => {
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-hero'));
    expect(screen.getByTestId('dashboard-tile-hits')).toHaveTextContent('1,284');
    expect(screen.getByTestId('dashboard-tile-likes')).toHaveTextContent('428');
    expect(screen.getByText('8,912')).toBeInTheDocument();
    expect(screen.getByText('31,047')).toBeInTheDocument();
  });

  it('用 /api/admin/analytics 的按日序列画 sparkline 并给出同比', async () => {
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-hits-delta'));
    expect(apiAnalytics.bundle).toHaveBeenCalledWith('30d');
    expect(screen.getByTestId('dashboard-spark').querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('dashboard-hits-delta')).toHaveTextContent('+20%');
  });

  it('拿不到序列时不画 sparkline,也不编造数字', async () => {
    apiAnalytics.bundle.mockRejectedValue(new Error('boom'));
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-hero'));
    expect(screen.getByTestId('dashboard-spark').querySelector('svg')).toBeNull();
    expect(screen.queryByTestId('dashboard-hits-delta')).toBeNull();
  });

  it('待处理行只渲染计数大于 0 的卡片', async () => {
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-todo'));
    expect(screen.getByTestId('dashboard-todo-comments')).toHaveTextContent('评论待审核');
    expect(screen.getByTestId('dashboard-todo-drafts')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-todo-scheduled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去审核' })).toHaveAttribute('href', '/admin/comments');
  });

  it('全为 0 时整行不渲染', async () => {
    apiAdmin.dashboard.mockResolvedValue({
      ...KPIS,
      comments: { total: 91, pending: 0 },
      posts: { published: 33, draft: 0, scheduled: 0 },
    });
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-hero'));
    expect(screen.queryByTestId('dashboard-todo')).toBeNull();
  });

  it('静态指标是可点击链接;缺 pet 字段时不渲染宠物格', async () => {
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-tile-posts'));
    expect(screen.getByTestId('dashboard-tile-posts')).toHaveAttribute('href', '/admin/posts');
    expect(screen.getByTestId('dashboard-tile-media')).toHaveTextContent('112');
    expect(screen.getByTestId('dashboard-tile-pet')).toHaveTextContent('57');
  });

  it('无 pet 字段时隐藏宠物格', async () => {
    const { pet, ...noPet } = KPIS;
    apiAdmin.dashboard.mockResolvedValue(noPet);
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-tile-posts'));
    expect(screen.queryByTestId('dashboard-tile-pet')).toBeNull();
  });

  it('最近活动保留 testid 与 ago 展示', async () => {
    renderDashboard();
    await waitFor(() => screen.getByTestId('dashboard-activity'));
    await waitFor(() => expect(screen.getByText('comment.created')).toBeInTheDocument());
    expect(screen.getByText('visitor_8f2c')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看全部 →' }))
      .toHaveAttribute('href', '/admin/activity-log');
  });
});

describe('Dashboard helpers', () => {
  it('greeting 按时段切换', () => {
    expect(greeting(new Date(2026, 6, 26, 3))).toBe('夜深了');
    expect(greeting(new Date(2026, 6, 26, 9))).toBe('早上好');
    expect(greeting(new Date(2026, 6, 26, 14))).toBe('下午好');
    expect(greeting(new Date(2026, 6, 26, 21))).toBe('晚上好');
  });

  it('deltaPct 在序列过短或基数为 0 时返回 null', () => {
    expect(deltaPct(null)).toBeNull();
    expect(deltaPct([{ hits: 1 }])).toBeNull();
    expect(deltaPct(Array.from({ length: 8 }, (_, i) => ({ hits: i === 0 ? 0 : 5 })))).toBeNull();
  });
});
