import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PostEditor from './PostEditor.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/posts.js', () => ({
  postsApi: {
    get: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    nextN: vi.fn(),
    renderPreview: vi.fn(),
    issuePreviewToken: vi.fn(),
  },
}));

import { postsApi } from '../api/posts.js';

function renderEditor(props = {}) {
  return render(
    <UIProvider>
      <PostEditor id={null} onClose={() => {}} onSaved={() => {}} {...props} />
    </UIProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem?.('myblog.admin.draft.__new__');
  postsApi.nextN.mockResolvedValue({ n: '007' });
  postsApi.renderPreview.mockResolvedValue({ frontmatter: null, body: [], errors: [] });
});

describe('PostEditor 外观迁移', () => {
  it('新建时渲染状态 pill、字段区与 mono 源码框', async () => {
    renderEditor();
    // 模板 status 是 draft → a-pill draft
    const pill = screen.getByTestId('editor-status-pill');
    expect(pill.className).toContain('a-pill');
    expect(pill.className).toContain('draft');
    expect(pill.textContent).toBe('草稿');

    expect(screen.getByTestId('post-fields-strip').className).toContain('a-panel');
    expect(screen.getByTestId('status-select').className).toContain('a-select');

    const ta = document.querySelector('textarea');
    expect(ta.className).toContain('mono');
    expect(ta.className).toContain('a-textarea');

    await waitFor(() => expect(postsApi.nextN).toHaveBeenCalled());
  });

  it('开关改写 frontmatter,不改动保存语义', async () => {
    renderEditor();
    const toggle = screen.getByTestId('toggle-input-featured');
    expect(toggle.className).toContain('a-cb');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.getByTestId('toggle-input-featured')).toHaveAttribute('aria-checked', 'true'),
    );
    expect(document.querySelector('textarea').value).toContain('featured: true');
  });

  it('创建时把 markdown 原样交给 postsApi.create', async () => {
    postsApi.create.mockResolvedValue({ id: 'my-new-post' });
    const onSaved = vi.fn();
    renderEditor({ onSaved });
    fireEvent.click(screen.getByText('创建'));
    await waitFor(() => expect(postsApi.create).toHaveBeenCalledTimes(1));
    expect(postsApi.create.mock.calls[0][0]).toContain('id: my-new-post');
    expect(postsApi.create.mock.calls[0][1]).toEqual({ overwrite: false });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('保存失败时用 a-error 展示后端 detail', async () => {
    postsApi.create.mockRejectedValue({ detail: 'id already exists' });
    renderEditor();
    fireEvent.click(screen.getByText('创建'));
    const err = await screen.findByText('id already exists');
    expect(err.className).toContain('a-error');
  });
});
