import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Posts from './Posts.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/posts.js', () => ({
  postsApi: {
    list: vi.fn(),
    remove: vi.fn(),
    bulk: vi.fn(),
    downloadTar: vi.fn(),
    bulkUpload: vi.fn(),
    nextN: vi.fn(),
    get: vi.fn(),
    renderPreview: vi.fn(),
  },
}));

import { postsApi } from '../api/posts.js';

const ITEMS = [
  {
    id: 'alpha', n: '001', title: '第一篇', subtitle: '副标题',
    tag: 'notes', date: '2026-07-01', lang: 'zh', read: '5 min',
    status: 'published', likes: 3,
  },
  {
    id: 'beta', n: '002', title: '第二篇', subtitle: null,
    tag: 'notes', date: '2026-07-02', lang: 'zh', read: '3 min',
    status: 'draft', likes: 0,
  },
  {
    id: 'gamma', n: '003', title: '第三篇', subtitle: null,
    tag: 'log', date: '2026-07-03', lang: 'en', read: '2 min',
    status: 'scheduled', likes: 1,
  },
];

// 列表页会并发发出「主查询」和三个状态计数探测(limit=1)。按 status
// 分流，让计数请求不影响主列表断言。
function mockList({ items = ITEMS, total = ITEMS.length } = {}) {
  postsApi.list.mockImplementation((params = {}) => {
    if (params.limit === 1) {
      const n = items.filter((p) => p.status === params.status).length;
      return Promise.resolve({ items: [], total: n });
    }
    const filtered = params.status
      ? items.filter((p) => p.status === params.status)
      : items;
    return Promise.resolve({ items: filtered, total: params.status ? filtered.length : total });
  });
}

function renderPosts() {
  return render(
    <MemoryRouter initialEntries={['/admin/posts']}>
      <UIProvider>
        <Posts />
      </UIProvider>
    </MemoryRouter>,
  );
}

// 主列表请求(排除 limit=1 的计数探测)。
function listCalls() {
  return postsApi.list.mock.calls.filter(([p]) => p?.limit !== 1);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockList();
});

describe('Posts 列表', () => {
  it('渲染工具栏与状态 pill', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    expect(screen.getByTestId('status-alpha').textContent).toBe('已发布');
    expect(screen.getByTestId('status-beta').textContent).toBe('草稿');
    expect(screen.getByTestId('status-gamma').textContent).toBe('定时');
    // chip 计数来自三次 limit=1 探测，「全部」是三者之和
    await waitFor(() =>
      expect(screen.getByTestId('filter-all').textContent).toContain('3'),
    );
    expect(screen.getByTestId('filter-draft').textContent).toContain('1');
  });

  it('点状态 chip 会带 status 重新查询', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('filter-draft'));
    await waitFor(() =>
      expect(listCalls().at(-1)[0]).toMatchObject({ status: 'draft' }),
    );
  });

  it('搜索框把关键词传给 postsApi.list', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.change(screen.getByTestId('posts-search'), { target: { value: '第二' } });
    await waitFor(() =>
      expect(listCalls().at(-1)[0]).toMatchObject({ q: '第二' }),
    );
  });
});

describe('Posts 批量选择', () => {
  it('未选中时不显示批量条', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    expect(screen.queryByTestId('posts-bulkbar')).toBeNull();
  });

  it('单选一行:批量条出现并显示计数，全选按钮进入 mixed', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-beta'));
    expect(screen.getByTestId('posts-bulkbar')).toBeInTheDocument();
    expect(screen.getByTestId('bulk-count').textContent).toBe('1');
    expect(screen.getByTestId('select-all').className).toContain('mixed');
    expect(screen.getByTestId('select-all')).toHaveAttribute('aria-checked', 'mixed');
  });

  it('全选勾上所有行，再点一次清空', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-all'));
    expect(screen.getByTestId('bulk-count').textContent).toBe('3');
    expect(screen.getByTestId('select-all').className).toContain('on');
    expect(screen.getByTestId('post-row-0').className).toContain('selected');
    fireEvent.click(screen.getByTestId('select-all'));
    expect(screen.queryByTestId('posts-bulkbar')).toBeNull();
  });

  it('取消按钮清空选择', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-all'));
    fireEvent.click(screen.getByTestId('bulk-cancel'));
    expect(screen.queryByTestId('posts-bulkbar')).toBeNull();
  });
});

describe('Posts 批量操作', () => {
  it('发布:直接调用 bulk(ids, "publish") 并刷新列表', async () => {
    postsApi.bulk.mockResolvedValue({ affected: 2, action: 'publish' });
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-beta'));
    fireEvent.click(screen.getByTestId('select-gamma'));
    const before = listCalls().length;
    fireEvent.click(screen.getByTestId('bulk-publish'));
    await waitFor(() =>
      expect(postsApi.bulk).toHaveBeenCalledWith(['beta', 'gamma'], 'publish'),
    );
    await screen.findByText('已发布 2 篇');
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
  });

  it('设为草稿:调用 bulk(ids, "draft")', async () => {
    postsApi.bulk.mockResolvedValue({ affected: 1, action: 'draft' });
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-alpha'));
    fireEvent.click(screen.getByTestId('bulk-draft'));
    await waitFor(() =>
      expect(postsApi.bulk).toHaveBeenCalledWith(['alpha'], 'draft'),
    );
  });

  it('删除需要二次确认，确认后才调用 bulk', async () => {
    postsApi.bulk.mockResolvedValue({ affected: 3, action: 'delete' });
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-all'));
    fireEvent.click(screen.getByTestId('bulk-delete'));
    expect(postsApi.bulk).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('confirm-ok'));
    await waitFor(() =>
      expect(postsApi.bulk).toHaveBeenCalledWith(['alpha', 'beta', 'gamma'], 'delete'),
    );
  });

  it('删除确认框点取消则不发请求', async () => {
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-alpha'));
    fireEvent.click(screen.getByTestId('bulk-delete'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-modal')).toBeNull());
    expect(postsApi.bulk).not.toHaveBeenCalled();
    // 选择保留，用户可以改主意换个操作
    expect(screen.getByTestId('bulk-count').textContent).toBe('1');
  });

  it('失败时提示错误且保留选择', async () => {
    postsApi.bulk.mockRejectedValue({ detail: 'boom' });
    renderPosts();
    await screen.findByText('第一篇');
    fireEvent.click(screen.getByTestId('select-alpha'));
    fireEvent.click(screen.getByTestId('bulk-publish'));
    await screen.findByText('批量发布失败：boom');
    expect(screen.getByTestId('bulk-count').textContent).toBe('1');
  });
});
