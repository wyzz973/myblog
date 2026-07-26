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

  it('卡片是铺满的图 + 悬停浮层里的文件名与尺寸/大小', async () => {
    renderMedia();
    await waitForGrid();
    const card = screen.getByTestId('media-item-2');
    expect(card.className).toContain('mg-card');
    expect(card.className).toContain('a-lift');
    expect(card.querySelector('img.mg-thumb')).toHaveAttribute('src', '/media/b.png');
    const shade = card.querySelector('.mg-shade');
    expect(shade).toHaveTextContent('b.png');
    expect(shade).toHaveTextContent('200×120');
    expect(shade).toHaveTextContent('4.0KB');
  });

  it('非图片项显示 mime 占位而不是破图', async () => {
    apiMedia.list.mockResolvedValue([
      { ...SAMPLE[2], mime_type: 'application/pdf', filename: 'd.pdf' },
    ]);
    renderMedia();
    await waitFor(() => screen.getByTestId('media-item-3'));
    const card = screen.getByTestId('media-item-3');
    expect(card.querySelector('img')).toBeNull();
    expect(card.querySelector('.mg-file')).toHaveTextContent('application/pdf');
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

  it('选中后网格进入选择模式（复选常显）,清空后退出', async () => {
    renderMedia();
    await waitForGrid();
    const grid = screen.getByTestId('media-item-1').parentElement;
    expect(grid).toHaveAttribute('data-picking', 'false');
    pick(1);
    expect(grid).toHaveAttribute('data-picking', 'true');
    // 选中卡带 accent 描边 + 缩小的 is-sel;未选中的淡出。
    expect(screen.getByTestId('media-item-1').className).toContain('is-sel');
    expect(screen.getByTestId('media-item-2').className).toContain('is-dim');
    fireEvent.click(screen.getByTestId('media-bulk-cancel'));
    expect(grid).toHaveAttribute('data-picking', 'false');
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

describe('Media 灯箱', () => {
  it('点图片打开灯箱,Esc 关闭', async () => {
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 a.png'));
    const box = await screen.findByTestId('media-detail');
    expect(box.querySelector('.mg-lb-panel').className).toContain('a-modal-panel');
    // 灯箱期间全局快捷键让位。
    expect(box).toHaveAttribute('data-shortcut-suppress', 'true');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('media-detail')).toBeNull());
  });

  it('点灯箱背景关闭,点面板不关闭', async () => {
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 a.png'));
    const box = await screen.findByTestId('media-detail');
    fireEvent.mouseDown(box.querySelector('.mg-lb-panel'));
    expect(screen.getByTestId('media-detail')).toBeInTheDocument();
    fireEvent.mouseDown(box);
    await waitFor(() => expect(screen.queryByTestId('media-detail')).toBeNull());
  });

  it('删除确认打开时 Esc 归确认框,灯箱留在原地', async () => {
    renderMedia();
    await waitForGrid();
    fireEvent.click(screen.getByLabelText('查看 b.png'));
    await screen.findByTestId('media-refs');
    fireEvent.click(screen.getByTestId('media-delete'));
    await screen.findByTestId('confirm-modal');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('confirm-modal')).toBeNull());
    expect(screen.getByTestId('media-detail')).toBeInTheDocument();
  });
});

describe('Media 拖拽上传', () => {
  function dragEvt(files) {
    return { dataTransfer: { types: ['Files'], files } };
  }

  it('拖到页面任意位置显示「松开上传」遮罩,离开窗口收起', async () => {
    renderMedia();
    await waitForGrid();
    expect(screen.queryByTestId('media-dropveil')).toBeNull();

    fireEvent.dragOver(window, dragEvt([]));
    expect(await screen.findByTestId('media-dropveil')).toHaveTextContent('松开上传');
    expect(screen.getByTestId('media-dropzone')).toHaveAttribute('data-drag', 'true');

    fireEvent.dragLeave(window, { relatedTarget: null });
    await waitFor(() => expect(screen.queryByTestId('media-dropveil')).toBeNull());
  });

  it('松开时上传文件并刷新列表', async () => {
    apiMedia.upload.mockResolvedValue({ ok: [{ id: 9 }], failed: [] });
    const file = new File(['x'], 'drop.png', { type: 'image/png' });
    renderMedia();
    await waitForGrid();

    fireEvent.dragOver(window, dragEvt([file]));
    fireEvent.drop(window, dragEvt([file]));

    await waitFor(() => expect(apiMedia.upload).toHaveBeenCalledTimes(1));
    expect(apiMedia.upload.mock.calls[0][0][0]).toBe(file);
    expect(await screen.findByTestId('toast-success')).toHaveTextContent('已上传 1/1');
    expect(screen.queryByTestId('media-dropveil')).toBeNull();
  });
});

describe('Media 灯箱信息与操作', () => {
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
