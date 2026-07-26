import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Tags from './Tags.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/tags.js', () => ({
  tagsApi: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}));

import { tagsApi } from '../api/tags.js';

const SAMPLE = [
  { id: 1, slug: 'rust', name: 'Rust', color: '#e0733a', sort_order: 0, post_count: 3 },
  { id: 2, slug: 'notes', name: '随笔', color: '#7dd3a4', sort_order: 1, post_count: 0 },
];

function renderPage() {
  return render(
    <UIProvider>
      <Tags />
    </UIProvider>,
  );
}

async function waitForRows() {
  await screen.findByTestId('tag-row-rust');
}

// jsdom 可能把内联 background 序列化成 rgb()，两种写法都算通过。
function bgMatches(el, hex, rgb) {
  const raw = el.style.background.replace(/\s/g, '').toLowerCase();
  return raw === hex.toLowerCase() || raw === rgb.replace(/\s/g, '');
}

beforeEach(() => {
  vi.clearAllMocks();
  tagsApi.list.mockResolvedValue(SAMPLE.map((t) => ({ ...t })));
});

describe('Tags — 阅读态列表', () => {
  it('每行是色板圆点 + 名称 + slug，页面上没有常驻输入框', async () => {
    renderPage();
    await waitForRows();

    const row = within(screen.getByTestId('tag-row-rust'));
    expect(row.getByText('Rust')).toBeTruthy();
    expect(row.getByText('rust').className).toContain('a-tag-chip');
    expect(row.getByTestId('tag-swatch-rust')).toBeTruthy();

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(document.querySelectorAll('input')).toHaveLength(0);
  });

  it('色板圆点用标签自己的颜色', async () => {
    renderPage();
    await waitForRows();

    expect(bgMatches(screen.getByTestId('tag-swatch-rust'), '#e0733a', 'rgb(224,115,58)')).toBe(true);
    expect(bgMatches(screen.getByTestId('tag-swatch-notes'), '#7dd3a4', 'rgb(125,211,164)')).toBe(true);
  });

  it('文章数用 mono 呈现，非空标签的删除按钮禁用', async () => {
    renderPage();
    await waitForRows();

    expect(within(screen.getByTestId('tag-postcount-rust')).getByText('3')).toBeTruthy();
    expect(screen.getByTestId('tag-delete-rust').disabled).toBe(true);
    expect(screen.getByTestId('tag-delete-notes').disabled).toBe(false);
  });

  it('保留指向公开过滤页的链接', async () => {
    renderPage();
    await waitForRows();
    expect(screen.getByTestId('tag-public-rust').getAttribute('href')).toBe('/?tag=rust');
  });
});

describe('Tags — 行内编辑', () => {
  it('点「编辑」把该行换成编辑表单', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));

    expect(screen.queryByTestId('tag-row-rust')).toBeNull();
    expect(screen.getByTestId('tag-editor-1')).toBeTruthy();
    expect(screen.getByTestId('tag-slug-input-1').value).toBe('rust');
    expect(screen.getByLabelText('显示名').value).toBe('Rust');
  });

  it('同一时刻只有一行处于编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.click(screen.getByTestId('tag-edit-notes'));

    expect(screen.queryByTestId('tag-editor-1')).toBeNull();
    expect(screen.getByTestId('tag-editor-2')).toBeTruthy();
    expect(screen.getByTestId('tag-row-rust')).toBeTruthy();
  });

  it('保存只 PATCH 改动过的字段，并回到阅读态', async () => {
    tagsApi.patch.mockResolvedValue({ ...SAMPLE[0], name: 'Rust 语言' });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByLabelText('显示名'), { target: { value: 'Rust 语言' } });
    fireEvent.click(screen.getByTestId('tag-save-1'));

    await waitFor(() => expect(tagsApi.patch).toHaveBeenCalledTimes(1));
    expect(tagsApi.patch).toHaveBeenCalledWith(1, { name: 'Rust 语言' });
    await screen.findByTestId('tag-row-rust');
    expect(screen.getByText('Rust 语言')).toBeTruthy();
  });

  it('未改动就保存不发请求，直接收起编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.click(screen.getByTestId('tag-save-1'));

    await screen.findByTestId('tag-row-rust');
    expect(tagsApi.patch).not.toHaveBeenCalled();
  });

  it('取消丢弃改动且不发请求', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByLabelText('显示名'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByTestId('tag-cancel'));

    await screen.findByTestId('tag-row-rust');
    expect(tagsApi.patch).not.toHaveBeenCalled();
    expect(screen.getByText('Rust')).toBeTruthy();
  });
});

describe('Tags — slug 校验', () => {
  it('格式不合法时给出行内错误并禁用保存', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-slug-input-1'), { target: { value: 'Rust!' } });

    expect(screen.getByTestId('tag-slug-error-1').textContent).toContain('a-z 0-9');
    expect(screen.getByTestId('tag-save-1').disabled).toBe(true);
  });

  it('与其他标签冲突时报冲突，改回自己的 slug 不算冲突', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-slug-input-1'), { target: { value: 'notes' } });
    expect(screen.getByTestId('tag-slug-error-1').textContent).toContain('冲突');

    fireEvent.change(screen.getByTestId('tag-slug-input-1'), { target: { value: 'rust' } });
    expect(screen.queryByTestId('tag-slug-error-1')).toBeNull();
    expect(screen.getByTestId('tag-save-1').disabled).toBe(false);
  });

  it('slug 为空时保存禁用', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-slug-input-1'), { target: { value: '' } });

    expect(screen.getByTestId('tag-slug-error-1').textContent).toContain('不能为空');
    expect(screen.getByTestId('tag-save-1').disabled).toBe(true);
  });
});

describe('Tags — 颜色', () => {
  it('十六进制输入框改动即时同步到取色器与预览色板', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-hex-input-1'), { target: { value: '#123456' } });

    expect(screen.getByTestId('tag-color-input-1').value).toBe('#123456');
    expect(bgMatches(screen.getByTestId('tag-color-preview'), '#123456', 'rgb(18,52,86)')).toBe(true);
  });

  it('取色器改动即时同步到十六进制输入框', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-color-input-1'), { target: { value: '#00ff00' } });

    expect(screen.getByTestId('tag-hex-input-1').value).toBe('#00ff00');
  });

  it('非法十六进制给出错误并禁用保存', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-hex-input-1'), { target: { value: 'red' } });

    expect(screen.getByTestId('tag-color-error-1')).toBeTruthy();
    expect(screen.getByTestId('tag-save-1').disabled).toBe(true);
  });

  it('改颜色后保存只 PATCH color', async () => {
    tagsApi.patch.mockResolvedValue({ ...SAMPLE[0], color: '#123456' });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-edit-rust'));
    fireEvent.change(screen.getByTestId('tag-hex-input-1'), { target: { value: '#123456' } });
    fireEvent.click(screen.getByTestId('tag-save-1'));

    await waitFor(() => expect(tagsApi.patch).toHaveBeenCalledWith(1, { color: '#123456' }));
  });
});

describe('Tags — 新建', () => {
  it('默认不常驻新建表单，点按钮才在列表顶部插入编辑行', async () => {
    renderPage();
    await waitForRows();

    expect(screen.queryByTestId('tag-editor-new')).toBeNull();
    fireEvent.click(screen.getByTestId('tags-new'));

    const editor = screen.getByTestId('tag-editor-new');
    expect(editor.closest('tbody').querySelectorAll('tr')[0]).toBe(editor);
  });

  it('填 slug 后保存调用 create，sort_order 接在末尾', async () => {
    tagsApi.create.mockResolvedValue({});
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tags-new'));
    fireEvent.change(screen.getByTestId('tag-slug-input-new'), { target: { value: 'go' } });
    fireEvent.change(screen.getByLabelText('显示名'), { target: { value: 'Go' } });
    fireEvent.click(screen.getByTestId('tag-save-new'));

    await waitFor(() => expect(tagsApi.create).toHaveBeenCalledTimes(1));
    expect(tagsApi.create).toHaveBeenCalledWith({
      slug: 'go',
      name: 'Go',
      color: '#7dd3a4',
      sort_order: 2,
    });
  });

  it('不填显示名时用 slug 兜底', async () => {
    tagsApi.create.mockResolvedValue({});
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tags-new'));
    fireEvent.change(screen.getByTestId('tag-slug-input-new'), { target: { value: 'go' } });
    fireEvent.click(screen.getByTestId('tag-save-new'));

    await waitFor(() =>
      expect(tagsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({ slug: 'go', name: 'go' }),
      ));
  });

  it('slug 为空时保存按钮禁用', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tags-new'));
    expect(screen.getByTestId('tag-save-new').disabled).toBe(true);
  });
});

describe('Tags — 行操作', () => {
  it('删除先弹确认，确认后调用 remove', async () => {
    tagsApi.remove.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-delete-notes'));
    fireEvent.click(await screen.findByTestId('confirm-ok'));

    await waitFor(() => expect(tagsApi.remove).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByTestId('tag-row-notes')).toBeNull());
  });

  it('取消确认不会删除', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('tag-delete-notes'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));

    await waitFor(() => expect(screen.queryByTestId('confirm-cancel')).toBeNull());
    expect(tagsApi.remove).not.toHaveBeenCalled();
  });

  it('↑↓ 调整顺序并把新顺序提交给 reorder', async () => {
    tagsApi.reorder.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    expect(screen.getByTestId('tag-up-rust').disabled).toBe(true);
    expect(screen.getByTestId('tag-down-notes').disabled).toBe(true);

    fireEvent.click(screen.getByTestId('tag-down-rust'));
    await waitFor(() => expect(tagsApi.reorder).toHaveBeenCalledWith([2, 1]));
  });
});

describe('Tags — 边界', () => {
  it('列表为空时给空状态而不是空表格', async () => {
    tagsApi.list.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/还没有标签/);
    expect(document.querySelector('table')).toBeNull();
  });

  it('列表为空也能直接新建', async () => {
    tagsApi.list.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/还没有标签/);

    fireEvent.click(screen.getByTestId('tags-new'));
    expect(screen.getByTestId('tag-editor-new')).toBeTruthy();
  });

  it('加载失败显示错误', async () => {
    tagsApi.list.mockRejectedValue({ detail: 'boom' });
    renderPage();
    expect(await screen.findByText('boom')).toBeTruthy();
  });
});
