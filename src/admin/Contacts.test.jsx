import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Contacts from './Contacts.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/contacts.js', () => ({
  apiContacts: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}));

import { apiContacts } from '../api/contacts.js';

const SAMPLE = [
  {
    id: 1,
    label: 'github',
    value: 'github.com/sdzwyyy',
    href: 'https://github.com/sdzwyyy',
    visible: true,
    sort_order: 0,
  },
  {
    id: 2,
    label: 'email',
    value: 'hi@example.com',
    href: '',
    visible: false,
    sort_order: 1,
  },
];

function renderPage() {
  return render(
    <UIProvider>
      <Contacts />
    </UIProvider>,
  );
}

async function waitForRows() {
  await screen.findByTestId('contact-row-1');
}

beforeEach(() => {
  vi.clearAllMocks();
  apiContacts.list.mockResolvedValue(SAMPLE.map((c) => ({ ...c })));
});

describe('Contacts — 阅读态列表', () => {
  it('每行只渲染只读内容，页面上没有常驻输入框', async () => {
    renderPage();
    await waitForRows();

    expect(within(screen.getByTestId('contact-row-1')).getByText('github')).toBeTruthy();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(document.querySelectorAll('input')).toHaveLength(0);
  });

  it('有链接的值渲染成 a-link，没有链接的只是文本', async () => {
    renderPage();
    await waitForRows();

    const link = screen.getByTestId('contact-link-1');
    expect(link.tagName).toBe('A');
    expect(link.className).toContain('a-link');
    expect(link.getAttribute('href')).toBe('https://github.com/sdzwyyy');
    expect(link.textContent).toBe('github.com/sdzwyyy');

    expect(screen.queryByTestId('contact-link-2')).toBeNull();
    const plain = within(screen.getByTestId('contact-row-2')).getByText('hi@example.com');
    expect(plain.tagName).toBe('SPAN');
    expect(plain.className).toContain('a-num');
  });

  it('可见性开关反映当前状态', async () => {
    renderPage();
    await waitForRows();

    expect(screen.getByLabelText('github 是否可见').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByLabelText('email 是否可见').getAttribute('aria-checked')).toBe('false');
  });
});

describe('Contacts — 行内编辑', () => {
  it('点「编辑」把该行换成编辑表单', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));

    expect(screen.queryByTestId('contact-row-1')).toBeNull();
    expect(screen.getByTestId('contact-editor-1')).toBeTruthy();
    expect(screen.getByLabelText('标签').value).toBe('github');
    expect(screen.getByLabelText('展示文本').value).toBe('github.com/sdzwyyy');
    expect(screen.getByLabelText('链接').value).toBe('https://github.com/sdzwyyy');
  });

  it('同一时刻只有一行处于编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.click(screen.getByTestId('contact-edit-2'));

    expect(screen.queryByTestId('contact-editor-1')).toBeNull();
    expect(screen.getByTestId('contact-editor-2')).toBeTruthy();
    expect(screen.getByTestId('contact-row-1')).toBeTruthy();
  });

  it('保存只 PATCH 改动过的字段，并回到阅读态', async () => {
    apiContacts.patch.mockResolvedValue({ ...SAMPLE[0], value: '@sdzwyyy' });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.change(screen.getByLabelText('展示文本'), { target: { value: '@sdzwyyy' } });
    fireEvent.click(screen.getByTestId('contact-save'));

    await waitFor(() => expect(apiContacts.patch).toHaveBeenCalledTimes(1));
    expect(apiContacts.patch).toHaveBeenCalledWith(1, { value: '@sdzwyyy' });
    await screen.findByTestId('contact-row-1');
    expect(screen.getByTestId('contact-link-1').textContent).toBe('@sdzwyyy');
  });

  it('编辑器里的可见开关随保存一起提交', async () => {
    apiContacts.patch.mockResolvedValue({ ...SAMPLE[0], visible: false });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.click(screen.getByLabelText('对公开站点可见'));
    fireEvent.click(screen.getByTestId('contact-save'));

    await waitFor(() => expect(apiContacts.patch).toHaveBeenCalledWith(1, { visible: false }));
  });

  it('未改动就保存不发请求，直接收起编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.click(screen.getByTestId('contact-save'));

    await screen.findByTestId('contact-row-1');
    expect(apiContacts.patch).not.toHaveBeenCalled();
  });

  it('取消丢弃改动且不发请求', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.change(screen.getByLabelText('展示文本'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByTestId('contact-cancel'));

    await screen.findByTestId('contact-row-1');
    expect(apiContacts.patch).not.toHaveBeenCalled();
    expect(screen.getByTestId('contact-link-1').textContent).toBe('github.com/sdzwyyy');
  });

  it('标签或展示文本为空时保存禁用', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-edit-1'));
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '  ' } });
    expect(screen.getByTestId('contact-save').disabled).toBe(true);
  });
});

describe('Contacts — 新建', () => {
  it('默认不常驻新建表单，点按钮才在列表顶部插入编辑行', async () => {
    renderPage();
    await waitForRows();

    expect(screen.queryByTestId('contact-editor-new')).toBeNull();
    fireEvent.click(screen.getByTestId('contacts-new'));

    const editor = screen.getByTestId('contact-editor-new');
    expect(editor.closest('tbody').querySelectorAll('tr')[0]).toBe(editor);
  });

  it('填完保存调用 create，sort_order 接在末尾', async () => {
    apiContacts.create.mockResolvedValue({});
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contacts-new'));
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: 'mastodon' } });
    fireEvent.change(screen.getByLabelText('展示文本'), { target: { value: '@me@m.social' } });
    fireEvent.change(screen.getByLabelText('链接'), { target: { value: 'https://m.social/@me' } });
    fireEvent.click(screen.getByTestId('contact-save'));

    await waitFor(() => expect(apiContacts.create).toHaveBeenCalledTimes(1));
    expect(apiContacts.create).toHaveBeenCalledWith({
      label: 'mastodon',
      value: '@me@m.social',
      href: 'https://m.social/@me',
      visible: true,
      sort_order: 2,
    });
  });

  it('新建时未填内容保存按钮禁用', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contacts-new'));
    expect(screen.getByTestId('contact-save').disabled).toBe(true);
  });
});

describe('Contacts — 行操作', () => {
  it('可见开关在阅读态直接 PATCH visible', async () => {
    apiContacts.patch.mockResolvedValue({ ...SAMPLE[0], visible: false });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByLabelText('github 是否可见'));
    await waitFor(() => expect(apiContacts.patch).toHaveBeenCalledWith(1, { visible: false }));
  });

  it('删除先弹确认，确认后调用 remove', async () => {
    apiContacts.remove.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-delete-1'));
    fireEvent.click(await screen.findByTestId('confirm-ok'));

    await waitFor(() => expect(apiContacts.remove).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.queryByTestId('contact-row-1')).toBeNull());
  });

  it('取消确认不会删除', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('contact-delete-1'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));

    await waitFor(() => expect(screen.queryByTestId('confirm-cancel')).toBeNull());
    expect(apiContacts.remove).not.toHaveBeenCalled();
  });

  it('↑↓ 调整顺序并把新顺序提交给 reorder', async () => {
    apiContacts.reorder.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    expect(screen.getByTestId('contact-up-1').disabled).toBe(true);
    expect(screen.getByTestId('contact-down-2').disabled).toBe(true);

    fireEvent.click(screen.getByTestId('contact-down-1'));
    await waitFor(() => expect(apiContacts.reorder).toHaveBeenCalledWith([2, 1]));
  });
});

describe('Contacts — 边界', () => {
  it('列表为空时给空状态而不是空表格', async () => {
    apiContacts.list.mockResolvedValue([]);
    renderPage();
    await screen.findByTestId('contacts-empty');
    expect(document.querySelector('table')).toBeNull();
  });

  it('列表为空也能直接新建', async () => {
    apiContacts.list.mockResolvedValue([]);
    renderPage();
    await screen.findByTestId('contacts-empty');

    fireEvent.click(screen.getByTestId('contacts-new'));
    expect(screen.getByTestId('contact-editor-new')).toBeTruthy();
  });

  it('加载失败显示错误', async () => {
    apiContacts.list.mockRejectedValue({ detail: 'boom' });
    renderPage();
    expect(await screen.findByText('boom')).toBeTruthy();
  });
});
