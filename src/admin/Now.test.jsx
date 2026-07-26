import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Now from './Now.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/now.js', () => ({
  apiNow: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
  },
}));

import { apiNow } from '../api/now.js';

const SAMPLE = [
  {
    id: 2,
    body_md: '在做后台的 **重设计**，顺手把 `now` 页也理了。',
    listening: 'Nujabes —— Aruarian Dance',
    reading: '《显微镜下的大明》',
    is_current: true,
    created_at: '2026-07-26T09:30:00Z',
  },
  {
    id: 1,
    body_md: '上个月在补测试。',
    listening: null,
    reading: null,
    is_current: false,
    created_at: '2026-06-01T08:00:00Z',
  },
];

function renderNow() {
  return render(
    <MemoryRouter initialEntries={['/admin/now']}>
      <UIProvider>
        <Now />
      </UIProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiNow.list.mockResolvedValue(SAMPLE.map((r) => ({ ...r })));
});

describe('Now 时间线（阅读态）', () => {
  it('正文渲染为 markdown，不再是常驻 textarea', async () => {
    renderNow();
    const body = await screen.findByTestId('now-body-2');
    expect(body.innerHTML).toContain('<strong>重设计</strong>');
    expect(body.innerHTML).toContain('<code>now</code>');
    expect(body.textContent).not.toContain('**');
    // 发布区的 textarea 是唯一一个;条目本身没有输入框。
    expect(screen.getAllByRole('textbox').length).toBe(3); // 正文 + 在听 + 在读
  });

  it('在听 / 在读 渲染成两行小字，空值不渲染', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    expect(screen.getByText('♪ Nujabes —— Aruarian Dance')).toBeInTheDocument();
    expect(screen.getByText('📖 《显微镜下的大明》')).toBeInTheDocument();
    const older = screen.getByTestId('now-row-1');
    expect(older.textContent).not.toContain('♪');
    expect(older.textContent).not.toContain('📖');
  });

  it('只有当前那条带「当前」标识', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    expect(screen.getByTestId('now-row-2')).toHaveAttribute('data-current', 'true');
    expect(screen.getByTestId('now-row-1')).not.toHaveAttribute('data-current');
    expect(screen.getAllByText('当前')).toHaveLength(1);
  });

  it('「设为当前」按当前状态取反调用 patch 并重新拉取', async () => {
    apiNow.patch.mockResolvedValue({ ...SAMPLE[1], is_current: true });
    renderNow();
    await screen.findByTestId('now-row-1');
    fireEvent.click(screen.getByTestId('now-current-1'));
    await waitFor(() =>
      expect(apiNow.patch).toHaveBeenCalledWith(1, { is_current: true }),
    );
    await waitFor(() => expect(apiNow.list).toHaveBeenCalledTimes(2));
  });
});

describe('Now 编辑态', () => {
  it('点「编辑」展开表单，「取消」回到阅读态', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    expect(screen.getByLabelText('编辑正文')).toHaveValue(SAMPLE[0].body_md);
    expect(screen.queryByTestId('now-body-2')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('now-cancel-2'));
    expect(screen.queryByLabelText('编辑正文')).not.toBeInTheDocument();
    expect(screen.getByTestId('now-body-2')).toBeInTheDocument();
  });

  it('同一时刻只有一条处于编辑态', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    fireEvent.click(screen.getByTestId('now-edit-1'));
    expect(screen.getAllByLabelText('编辑正文')).toHaveLength(1);
    expect(screen.getByLabelText('编辑正文')).toHaveValue(SAMPLE[1].body_md);
  });

  it('保存只提交改动过的字段', async () => {
    apiNow.patch.mockResolvedValue({ ...SAMPLE[0], body_md: '改过的正文' });
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    fireEvent.change(screen.getByLabelText('编辑正文'), {
      target: { value: '改过的正文' },
    });
    fireEvent.click(screen.getByTestId('now-save-2'));
    await waitFor(() =>
      expect(apiNow.patch).toHaveBeenCalledWith(2, { body_md: '改过的正文' }),
    );
    await waitFor(() => expect(screen.getByTestId('now-body-2')).toBeInTheDocument());
  });

  it('清空「在听」以 null 提交', async () => {
    apiNow.patch.mockResolvedValue({ ...SAMPLE[0], listening: null });
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    fireEvent.change(screen.getByLabelText('编辑在听'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('now-save-2'));
    await waitFor(() =>
      expect(apiNow.patch).toHaveBeenCalledWith(2, { listening: null }),
    );
  });

  it('没有改动时保存不发请求，直接收起', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    fireEvent.click(screen.getByTestId('now-save-2'));
    await waitFor(() =>
      expect(screen.queryByLabelText('编辑正文')).not.toBeInTheDocument(),
    );
    expect(apiNow.patch).not.toHaveBeenCalled();
  });

  it('正文清空时拒绝保存', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByTestId('now-edit-2'));
    fireEvent.change(screen.getByLabelText('编辑正文'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('now-save-2'));
    await screen.findByText('内容不能为空');
    expect(apiNow.patch).not.toHaveBeenCalled();
  });
});

describe('Now 删除', () => {
  it('确认后调用 remove 并从列表移除', async () => {
    apiNow.remove.mockResolvedValue(null);
    renderNow();
    await screen.findByTestId('now-row-1');
    fireEvent.click(screen.getByTestId('now-delete-1'));
    fireEvent.click(await screen.findByTestId('confirm-ok'));
    await waitFor(() => expect(apiNow.remove).toHaveBeenCalledWith(1));
    await waitFor(() =>
      expect(screen.queryByTestId('now-row-1')).not.toBeInTheDocument(),
    );
  });

  it('取消确认则不删除', async () => {
    renderNow();
    await screen.findByTestId('now-row-1');
    fireEvent.click(screen.getByTestId('now-delete-1'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));
    await waitFor(() => expect(apiNow.remove).not.toHaveBeenCalled());
    expect(screen.getByTestId('now-row-1')).toBeInTheDocument();
  });
});

describe('Now 发布区', () => {
  it('发布提交 trim 过的字段并刷新列表', async () => {
    apiNow.create.mockResolvedValue({ ...SAMPLE[1], id: 3 });
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.change(screen.getByLabelText('近况正文'), {
      target: { value: '  新的一条  ' },
    });
    fireEvent.change(screen.getByLabelText('在听'), { target: { value: ' Boards of Canada ' } });
    fireEvent.click(screen.getByRole('switch', { name: '设为当前' }));
    fireEvent.click(screen.getByRole('button', { name: '发布' }));
    await waitFor(() =>
      expect(apiNow.create).toHaveBeenCalledWith({
        body_md: '新的一条',
        listening: 'Boards of Canada',
        reading: null,
        is_current: true,
      }),
    );
    await waitFor(() => expect(apiNow.list).toHaveBeenCalledTimes(2));
  });

  it('正文为空时不发请求', async () => {
    renderNow();
    await screen.findByTestId('now-row-2');
    fireEvent.click(screen.getByRole('button', { name: '发布' }));
    await waitFor(() => expect(apiNow.create).not.toHaveBeenCalled());
  });
});
