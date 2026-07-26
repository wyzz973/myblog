import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Media from './Media.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/media.js', () => ({
  apiMedia: {
    list: vi.fn(),
    get: vi.fn(),
    upload: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
    bulkDelete: vi.fn(),
  },
  mediaUrl: vi.fn((m) => (typeof m === 'string' ? m : m?.url) || ''),
}));

import { apiMedia } from '../api/media.js';

const SAMPLE = [
  {
    id: 1, filename: 'a.png', mime_type: 'image/png', size: 2048,
    width: 100, height: 80, url: '/media/a.png', alt: '',
    created_at: '2026-07-01T10:00:00Z',
  },
  {
    id: 2, filename: 'b.png', mime_type: 'image/png', size: 4096,
    width: 200, height: 120, url: '/media/b.png', alt: 'bee',
    created_at: '2026-07-02T10:00:00Z',
  },
  {
    id: 3, filename: 'c.svg', mime_type: 'image/svg+xml', size: 512,
    width: null, height: null, url: '/media/c.svg', alt: '',
    created_at: '2026-07-03T10:00:00Z',
  },
];

function renderMedia() {
  return render(
    <UIProvider>
      <Media />
    </UIProvider>,
  );
}

async function waitForGrid() {
  await waitFor(() => screen.getByTestId('media-item-1'));
}

function pick(id) {
  fireEvent.click(screen.getByTestId(`media-cb-${id}`));
}

async function confirmOk() {
  fireEvent.click(await screen.findByTestId('confirm-ok'));
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMedia.list.mockResolvedValue([...SAMPLE]);
  apiMedia.get.mockResolvedValue({ referenced_by: { posts: [], avatar: false } });
});

describe('Media 页头与网格', () => {
  it('渲染设计系统页头计数与每个媒体项', async () => {
    renderMedia();
    await waitForGrid();
    expect(screen.getByText('3 个文件')).toBeInTheDocument();
    expect(screen.getByTestId('media-item-2')).toBeInTheDocument();
    expect(screen.getByTestId('media-item-3')).toBeInTheDocument();
    // 未选中时不显示批量条。
    expect(screen.queryByTestId('media-bulkbar')).toBeNull();
  });

  it('上传按钮用 a-btn primary', async () => {
    renderMedia();
    await waitForGrid();
    expect(screen.getByTestId('media-upload').className).toContain('a-btn');
    expect(screen.getByTestId('media-upload').className).toContain('primary');
  });
});

describe('Media 批量选择', () => {
  it('勾选后显示 bulkbar 与已选数量，并标记选中项', async () => {
    renderMedia();
    await waitForGrid();
    pick(1);
    const bar = screen.getByTestId('media-bulkbar');
    expect(bar).toHaveTextContent('已选 1 项');
    expect(screen.getByTestId('media-item-1')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('media-item-2')).toHaveAttribute('data-selected', 'false');
    pick(2);
    expect(screen.getByTestId('media-bulkbar')).toHaveTextContent('已选 2 项');
  });

  it('全选勾选所有项，再点一次清空', async () => {
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByTestId('media-select-all'));
    expect(screen.getByTestId('media-bulkbar')).toHaveTextContent('已选 3 项');
    fireEvent.click(screen.getByTestId('media-select-all'));
    expect(screen.queryByTestId('media-bulkbar')).toBeNull();
  });

  it('取消按钮清空选择并收起 bulkbar', async () => {
    renderMedia();
    await waitForGrid();
    pick(1);
    fireEvent.click(screen.getByTestId('media-bulk-cancel'));
    expect(screen.queryByTestId('media-bulkbar')).toBeNull();
    expect(apiMedia.bulkDelete).not.toHaveBeenCalled();
  });
});

describe('Media 批量删除', () => {
  it('二次确认后按选中顺序传 ids,并提示删除数量后刷新列表', async () => {
    apiMedia.bulkDelete.mockResolvedValue({ deleted: [1, 2], skipped: [] });
    renderMedia();
    await waitForGrid();
    pick(1);
    pick(2);
    fireEvent.click(screen.getByTestId('media-bulk-delete'));
    await confirmOk();

    await waitFor(() => expect(apiMedia.bulkDelete).toHaveBeenCalledWith([1, 2]));
    expect(await screen.findByTestId('toast-success')).toHaveTextContent('已删除 2 项');
    // 初次加载 + 删除后刷新。
    await waitFor(() => expect(apiMedia.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('media-bulkbar')).toBeNull();
  });

  it('取消确认时不调用 bulkDelete,选择保留', async () => {
    renderMedia();
    await waitForGrid();
    pick(1);
    fireEvent.click(screen.getByTestId('media-bulk-delete'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));

    await waitFor(() => expect(screen.queryByTestId('confirm-modal')).toBeNull());
    expect(apiMedia.bulkDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId('media-bulkbar')).toHaveTextContent('已选 1 项');
  });

  it('skipped=referenced 时说明有多少项被引用未删除', async () => {
    apiMedia.bulkDelete.mockResolvedValue({
      deleted: [1],
      skipped: [
        { id: 2, reason: 'referenced' },
        { id: 3, reason: 'referenced' },
      ],
    });
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByTestId('media-select-all'));
    fireEvent.click(screen.getByTestId('media-bulk-delete'));
    await confirmOk();

    expect(await screen.findByTestId('toast-success')).toHaveTextContent('已删除 1 项');
    expect(await screen.findByTestId('toast-error')).toHaveTextContent(
      '2 项被文章或头像引用，未删除',
    );
  });

  it('skipped=not_found 不打扰用户，只报删除成功数', async () => {
    apiMedia.bulkDelete.mockResolvedValue({
      deleted: [1],
      skipped: [{ id: 2, reason: 'not_found' }],
    });
    renderMedia();
    await waitForGrid();
    pick(1);
    pick(2);
    fireEvent.click(screen.getByTestId('media-bulk-delete'));
    await confirmOk();

    expect(await screen.findByTestId('toast-success')).toHaveTextContent('已删除 1 项');
    await waitFor(() => expect(apiMedia.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('toast-error')).toBeNull();
  });

  it('接口报错时提示批量删除失败', async () => {
    apiMedia.bulkDelete.mockRejectedValue(Object.assign(new Error('boom'), { detail: 'boom' }));
    renderMedia();
    await waitForGrid();
    pick(3);
    fireEvent.click(screen.getByTestId('media-bulk-delete'));
    await confirmOk();

    expect(await screen.findByTestId('toast-error')).toHaveTextContent('批量删除失败');
  });
});

describe('Media 详情弹层', () => {
  it('打开详情后可看到引用信息，被引用时删除按钮禁用', async () => {
    apiMedia.get.mockResolvedValue({
      referenced_by: { posts: ['vps'], avatar: false },
    });
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 a.png'));

    expect(await screen.findByTestId('media-refs')).toBeInTheDocument();
    expect(screen.getByTestId('media-ref-vps')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('media-delete')).toHaveAttribute('data-blocked', 'true'),
    );
    expect(screen.getByTestId('media-delete')).toBeDisabled();
  });

  it('未被引用时可删除，确认后调用 remove', async () => {
    apiMedia.remove.mockResolvedValue(null);
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 b.png'));
    await screen.findByTestId('media-refs');

    fireEvent.click(screen.getByTestId('media-delete'));
    await confirmOk();
    await waitFor(() => expect(apiMedia.remove).toHaveBeenCalledWith(2));
    expect(await screen.findByTestId('toast-success')).toHaveTextContent('已删除');
  });

  it('修改 alt 后保存调用 patch', async () => {
    apiMedia.patch.mockResolvedValue({ ...SAMPLE[0], alt: '一张图' });
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 a.png'));
    await screen.findByTestId('media-refs');

    fireEvent.change(screen.getByLabelText('alt 文本'), { target: { value: '一张图' } });
    fireEvent.click(screen.getByText('保存 alt'));
    await waitFor(() => expect(apiMedia.patch).toHaveBeenCalledWith(1, { alt: '一张图' }));
  });
});
