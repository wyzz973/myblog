import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ActivityLog, {
  shortLabel, summaryText, catOf, clusterize, dayLabel,
} from './ActivityLog.jsx';

vi.mock('../api/activity.js', () => ({
  activityApi: {
    list: vi.fn(),
    recent: vi.fn(),
  },
}));

import { activityApi } from '../api/activity.js';

const minutesAgo = (n) => new Date(Date.now() - n * 60_000).toISOString();
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

const SAMPLE = [
  {
    id: 1,
    type: 'auth.login.success',
    actor: 'me@example.com',
    target: null,
    meta: { ip: '127.0.0.1' },
    created_at: minutesAgo(1),
  },
  {
    id: 2,
    type: 'post.updated',
    actor: 'me@example.com',
    target: 'vps',
    meta: { fields: ['status', 'featured'] },
    created_at: minutesAgo(10),
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <ActivityLog />
    </MemoryRouter>,
  );
}

describe('ActivityLog 纯函数', () => {
  it('把 type 归到颜色类目,删除/失败一律算 danger', () => {
    expect(catOf('post.updated')).toBe('post');
    expect(catOf('comment.created')).toBe('comment');
    expect(catOf('pet.summoned')).toBe('pet');
    expect(catOf('auth.login.success')).toBe('info');
    expect(catOf('media.uploaded')).toBe('info');
    expect(catOf('post.deleted')).toBe('danger');
    expect(catOf('danger.site_wiped')).toBe('danger');
    expect(catOf('integration.github.failed')).toBe('danger');
    expect(catOf('tag.created')).toBe('other');
    expect(catOf('whatever.unknown')).toBe('other');
  });

  it('chip 短标签抹掉占位符,未知 type 原样返回', () => {
    expect(shortLabel('auth.login.success')).toBe('登录');
    expect(shortLabel('post.updated')).toBe('更新了文章');
    expect(shortLabel('pet.summoned')).toBe('访客召唤了宠物');
    expect(shortLabel('phase4.test.a')).toBe('phase4.test.a');
  });

  it('只在相邻且同 type 同 actor 时聚合', () => {
    const rows = [
      { id: 1, type: 'pet.summoned', actor: 'ab12cd34ef', created_at: minutesAgo(1) },
      { id: 2, type: 'pet.summoned', actor: 'ab12cd34ef', created_at: minutesAgo(2) },
      { id: 3, type: 'pet.summoned', actor: 'zz99', created_at: minutesAgo(3) },
      { id: 4, type: 'post.updated', actor: 'me@example.com', created_at: minutesAgo(4) },
    ];
    const clusters = clusterize(rows);
    expect(clusters.map((c) => c.items.length)).toEqual([2, 1, 1]);
    expect(clusters[0].key).toBe('1');
  });

  it('聚合文案:目标一致才保留 target', () => {
    const same = clusterize([
      { id: 1, type: 'post.updated', actor: 'me@example.com', target: 'vps', created_at: minutesAgo(1) },
      { id: 2, type: 'post.updated', actor: 'me@example.com', target: 'vps', created_at: minutesAgo(2) },
    ])[0];
    expect(summaryText(same)).toBe('你 更新了文章 vps');

    const differing = clusterize([
      { id: 1, type: 'post.updated', actor: 'me@example.com', target: 'vps', created_at: minutesAgo(1) },
      { id: 2, type: 'post.updated', actor: 'me@example.com', target: 'pet', created_at: minutesAgo(2) },
    ])[0];
    expect(summaryText(differing)).toBe('你 更新了文章');
  });

  it('日期标题:今天 / 昨天 / 带星期的日期', () => {
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    expect(dayLabel(iso(today))).toBe('今天');
    expect(dayLabel(iso(yesterday))).toBe('昨天');
    expect(dayLabel('2026-07-24')).toBe('2026-07-24 · 星期五');
  });
});

describe('ActivityLog page', () => {
  it('按日分组并用人话描述事件', async () => {
    activityApi.list.mockResolvedValueOnce([
      ...SAMPLE,
      {
        id: 3,
        type: 'media.uploaded',
        actor: 'me@example.com',
        target: '42',
        meta: { filename: 'cover.png' },
        created_at: daysAgo(1),
      },
    ]);
    renderPage();
    await waitFor(() => screen.getByTestId('event-1'));

    expect(screen.getByText('今天')).toBeTruthy();
    expect(screen.getByText('昨天')).toBeTruthy();

    // 邮箱 actor 在单管理员站点里就是「你」
    expect(screen.getByTestId('event-1').textContent).toContain('你');
    expect(screen.getByTestId('event-1').textContent).toContain('登录');
    expect(screen.getByTestId('event-2').textContent).toContain('更新了文章');
    // meta.filename 优先于裸 id
    expect(screen.getByTestId('event-3').textContent).toContain('上传了');
    expect(screen.getByTestId('event-3').textContent).toContain('cover.png');
    // 相对时间(而不是绝对时间戳)
    expect(screen.getByTestId('event-1').textContent).toContain('1 分钟前');
    expect(screen.getByTestId('event-3').textContent).toContain('1 天前');
  });

  it('target 按类型跳到对应后台页,删除事件不给链接', async () => {
    activityApi.list.mockResolvedValueOnce([
      SAMPLE[1],
      {
        id: 3, type: 'comment.moderated', actor: 'me@example.com',
        target: '7', meta: {}, created_at: minutesAgo(20),
      },
      {
        id: 4, type: 'media.uploaded', actor: 'me@example.com',
        target: '9', meta: { filename: 'a.png' }, created_at: minutesAgo(30),
      },
      {
        id: 5, type: 'post.deleted', actor: 'me@example.com',
        target: 'gone', meta: {}, created_at: minutesAgo(40),
      },
    ]);
    renderPage();
    await waitFor(() => screen.getByTestId('event-2'));

    expect(within(screen.getByTestId('event-2')).getByRole('link').getAttribute('href'))
      .toBe('/admin/posts/vps/edit');
    expect(within(screen.getByTestId('event-3')).getByRole('link').getAttribute('href'))
      .toBe('/admin/comments');
    expect(within(screen.getByTestId('event-4')).getByRole('link').getAttribute('href'))
      .toBe('/admin/media');
    expect(within(screen.getByTestId('event-5')).queryByRole('link')).toBeNull();
  });

  it('未知 type 回退显示原始串', async () => {
    activityApi.list.mockResolvedValueOnce([
      {
        id: 9, type: 'phase4.test.a', actor: 'someone', target: 'x',
        meta: {}, created_at: minutesAgo(3),
      },
    ]);
    renderPage();
    await waitFor(() => screen.getByTestId('event-9'));
    expect(screen.getByTestId('event-9').textContent).toContain('phase4.test.a');
  });

  it('把连续的同类事件折成一行 ×N,点击展开明细', async () => {
    const summons = Array.from({ length: 9 }, (_, i) => ({
      id: 100 + i,
      type: 'pet.summoned',
      actor: 'a1b2c3d4e5f6',
      target: null,
      meta: { source: 'llm' },
      created_at: minutesAgo(i + 1),
    }));
    activityApi.list.mockResolvedValueOnce(summons);
    renderPage();

    await waitFor(() => screen.getByTestId('cluster-100'));
    const cluster = screen.getByTestId('cluster-100');
    expect(cluster.textContent).toContain('访客召唤了宠物');
    expect(cluster.textContent).toContain('×9');
    // 折叠时明细不在 DOM 里
    expect(screen.queryByTestId('event-100')).toBeNull();

    fireEvent.click(screen.getByTestId('cluster-toggle-100'));
    await waitFor(() => screen.getByTestId('event-100'));
    expect(screen.getByTestId('event-108')).toBeTruthy();

    fireEvent.click(screen.getByTestId('cluster-toggle-100'));
    await waitFor(() => expect(screen.queryByTestId('event-100')).toBeNull());
  });

  it('哈希 actor 只显示前 8 位', async () => {
    activityApi.list.mockResolvedValueOnce([
      {
        id: 11, type: 'comment.created', actor: 'a1b2c3d4e5f6',
        target: '3', meta: {}, created_at: minutesAgo(5),
      },
    ]);
    renderPage();
    await waitFor(() => screen.getByTestId('event-11'));
    expect(screen.getByTestId('event-11').textContent).toContain('a1b2c3d4');
    expect(screen.getByTestId('event-11').textContent).not.toContain('e5f6');
  });

  it('展开钮显示 meta JSON', async () => {
    activityApi.list.mockResolvedValueOnce(SAMPLE);
    renderPage();
    await waitFor(() => screen.getByTestId('event-2'));
    expect(screen.queryByTestId('meta-2')).toBeNull();

    fireEvent.click(screen.getByTestId('meta-toggle-2'));
    await waitFor(() => screen.getByTestId('meta-2'));
    expect(screen.getByTestId('meta-2').textContent).toContain('"fields"');

    fireEvent.click(screen.getByTestId('meta-toggle-2'));
    await waitFor(() => expect(screen.queryByTestId('meta-2')).toBeNull());
  });

  it('renders chips for seen types and re-fetches on filter pick', async () => {
    activityApi.list
      .mockResolvedValueOnce(SAMPLE)
      .mockResolvedValueOnce([SAMPLE[1]]);
    renderPage();
    await waitFor(() => screen.getByTestId('chip-post.updated'));
    // chip 展示人话,原始 type 留在 title 里
    expect(screen.getByTestId('chip-post.updated').textContent).toBe('更新了文章');
    expect(screen.getByTestId('chip-post.updated').getAttribute('title')).toBe('post.updated');

    fireEvent.click(screen.getByTestId('chip-post.updated'));
    await waitFor(() =>
      expect(activityApi.list).toHaveBeenLastCalledWith({
        types: ['post.updated'],
        limit: 50,
        offset: 0,
      }),
    );
  });

  it('shows empty state when no items', async () => {
    activityApi.list.mockResolvedValueOnce([]);
    renderPage();
    await waitFor(() => screen.getByText('暂无事件'));
  });

  it('paginates via 加载更多 when result is full page', async () => {
    const big = Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      type: 'post.updated',
      actor: 'me',
      target: `p-${i}`,
      meta: {},
      created_at: new Date().toISOString(),
    }));
    activityApi.list.mockResolvedValueOnce(big).mockResolvedValueOnce([SAMPLE[0]]);
    renderPage();
    await waitFor(() => screen.getByText('加载更多'));
    fireEvent.click(screen.getByText('加载更多'));
    await waitFor(() =>
      expect(activityApi.list).toHaveBeenLastCalledWith({
        types: undefined,
        limit: 50,
        offset: 50,
      }),
    );
  });
});
