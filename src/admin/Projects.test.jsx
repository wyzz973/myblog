import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import Projects from './Projects.jsx';
import UIProvider from './ui/UIProvider.jsx';

vi.mock('../api/projects.js', () => ({
  apiProjects: {
    list: vi.fn(),
    create: vi.fn(),
    patch: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}));

vi.mock('../api/integrations.js', () => ({
  apiIntegrations: {
    getGithub: vi.fn(),
    listGithubRepos: vi.fn(),
  },
}));

import { apiProjects } from '../api/projects.js';
import { apiIntegrations } from '../api/integrations.js';

const SAMPLE = [
  {
    name: 'myblog',
    description: '个人博客与后台',
    lang: 'Python',
    stars: 12,
    status: 'active',
    sort_order: 0,
    visible: true,
  },
  {
    name: 'desktop-pet',
    description: '',
    lang: 'Swift',
    stars: 3,
    status: 'wip',
    sort_order: 1,
    visible: false,
  },
];

function renderPage() {
  return render(
    <UIProvider>
      <Projects />
    </UIProvider>,
  );
}

async function waitForRows() {
  await screen.findByTestId('project-row-myblog');
}

beforeEach(() => {
  vi.clearAllMocks();
  apiProjects.list.mockResolvedValue(SAMPLE.map((p) => ({ ...p })));
  apiIntegrations.getGithub.mockResolvedValue({ username: 'sdzwyyy' });
  apiIntegrations.listGithubRepos.mockResolvedValue({ items: [], username: 'sdzwyyy' });
});

describe('Projects — 阅读态列表', () => {
  it('每行只渲染只读内容，页面上没有常驻输入框', async () => {
    renderPage();
    await waitForRows();

    expect(screen.getByText('个人博客与后台')).toBeTruthy();
    expect(screen.getByText('Python')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();

    // 没有编辑器时，整页不应存在任何文本输入框 / textarea / select。
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
  });

  it('空描述显示破折号，状态渲染成 a-pill', async () => {
    renderPage();
    await waitForRows();

    const wip = within(screen.getByTestId('project-row-desktop-pet'));
    expect(wip.getByText('—')).toBeTruthy();
    expect(wip.getByText('进行中').className).toContain('a-pill draft');

    const active = within(screen.getByTestId('project-row-myblog'));
    expect(active.getByText('活跃').className).toContain('a-pill ok');
  });

  it('知道 GitHub 账号时给项目名挂上仓库链接', async () => {
    renderPage();
    await waitForRows();
    await waitFor(() => {
      const link = screen.getByTitle('在 GitHub 打开 sdzwyyy/myblog');
      expect(link.getAttribute('href')).toBe('https://github.com/sdzwyyy/myblog');
    });
  });

  it('取不到 GitHub 账号时项目名退化成纯文本', async () => {
    apiIntegrations.getGithub.mockRejectedValue(new Error('404'));
    renderPage();
    await waitForRows();
    expect(screen.queryByTitle(/在 GitHub 打开/)).toBeNull();
    expect(screen.getByText('myblog')).toBeTruthy();
  });
});

describe('Projects — 行内编辑', () => {
  it('点「编辑」把该行换成编辑表单，名称只读', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));

    expect(screen.queryByTestId('project-row-myblog')).toBeNull();
    const editor = screen.getByTestId('project-editor-myblog');
    expect(editor).toBeTruthy();
    const nameInput = screen.getByLabelText('项目名称（不可修改）');
    expect(nameInput.readOnly).toBe(true);
    expect(nameInput.value).toBe('myblog');
  });

  it('同一时刻只有一行处于编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));
    fireEvent.click(screen.getByTestId('project-edit-desktop-pet'));

    expect(screen.queryByTestId('project-editor-myblog')).toBeNull();
    expect(screen.getByTestId('project-editor-desktop-pet')).toBeTruthy();
    expect(screen.getByTestId('project-row-myblog')).toBeTruthy();
  });

  it('保存只 PATCH 改动过的字段，并回到阅读态', async () => {
    apiProjects.patch.mockResolvedValue({
      ...SAMPLE[0],
      description: '改过的描述',
      stars: 99,
    });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));
    fireEvent.change(screen.getByLabelText('描述'), {
      target: { value: '改过的描述' },
    });
    fireEvent.change(screen.getByLabelText('★ 星数'), { target: { value: '99' } });
    fireEvent.click(screen.getByTestId('project-save'));

    await waitFor(() => expect(apiProjects.patch).toHaveBeenCalledTimes(1));
    expect(apiProjects.patch).toHaveBeenCalledWith('myblog', {
      description: '改过的描述',
      stars: 99,
    });
    await screen.findByTestId('project-row-myblog');
    expect(screen.getByText('改过的描述')).toBeTruthy();
  });

  it('未改动就保存不发请求，直接收起编辑态', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));
    fireEvent.click(screen.getByTestId('project-save'));

    await screen.findByTestId('project-row-myblog');
    expect(apiProjects.patch).not.toHaveBeenCalled();
  });

  it('取消丢弃改动且不发请求', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByTestId('project-cancel'));

    await screen.findByTestId('project-row-myblog');
    expect(apiProjects.patch).not.toHaveBeenCalled();
    expect(screen.getByText('个人博客与后台')).toBeTruthy();
  });

  it('状态用下拉框，改状态后进入 PATCH', async () => {
    apiProjects.patch.mockResolvedValue({ ...SAMPLE[0], status: 'archived' });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-edit-myblog'));
    fireEvent.change(screen.getByLabelText('状态'), { target: { value: 'archived' } });
    fireEvent.click(screen.getByTestId('project-save'));

    await waitFor(() =>
      expect(apiProjects.patch).toHaveBeenCalledWith('myblog', { status: 'archived' }));
  });
});

describe('Projects — 新建', () => {
  it('默认不常驻新建表单，点按钮才在列表顶部插入编辑行', async () => {
    renderPage();
    await waitForRows();

    expect(screen.queryByTestId('project-editor-new')).toBeNull();
    fireEvent.click(screen.getByTestId('projects-new'));

    const editor = screen.getByTestId('project-editor-new');
    const bodyRows = editor.closest('tbody').querySelectorAll('tr');
    expect(bodyRows[0]).toBe(editor);
  });

  it('填名称后保存调用 create，sort_order 接在末尾', async () => {
    apiProjects.create.mockResolvedValue({});
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('projects-new'));
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'new-thing' } });
    fireEvent.change(screen.getByLabelText('语言'), { target: { value: 'Rust' } });
    fireEvent.click(screen.getByTestId('project-save'));

    await waitFor(() => expect(apiProjects.create).toHaveBeenCalledTimes(1));
    expect(apiProjects.create).toHaveBeenCalledWith({
      name: 'new-thing',
      description: '',
      lang: 'Rust',
      stars: 0,
      status: 'active',
      sort_order: 2,
      visible: true,
    });
  });

  it('名称为空时保存按钮禁用', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('projects-new'));
    expect(screen.getByTestId('project-save').disabled).toBe(true);
  });

  it('从 GitHub 导入把仓库填进新建编辑行', async () => {
    apiIntegrations.listGithubRepos.mockResolvedValue({
      username: 'sdzwyyy',
      items: [
        { name: 'imported', description: '来自 GitHub', lang: 'Go', stars: 7, fork: false },
      ],
    });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('projects-github-import'));
    fireEvent.click(await screen.findByTestId('gh-repo-imported'));

    expect(screen.queryByTestId('gh-import-modal')).toBeNull();
    expect(screen.getByTestId('project-editor-new')).toBeTruthy();
    expect(screen.getByLabelText('名称').value).toBe('imported');
    expect(screen.getByLabelText('描述').value).toBe('来自 GitHub');
    expect(screen.getByLabelText('★ 星数').value).toBe('7');
  });
});

describe('Projects — 行操作', () => {
  it('删除先弹确认，确认后调用 remove', async () => {
    apiProjects.remove.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-delete-myblog'));
    fireEvent.click(await screen.findByTestId('confirm-ok'));

    await waitFor(() => expect(apiProjects.remove).toHaveBeenCalledWith('myblog'));
    await waitFor(() => expect(screen.queryByTestId('project-row-myblog')).toBeNull());
  });

  it('取消确认不会删除', async () => {
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByTestId('project-delete-myblog'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));

    await waitFor(() => expect(screen.queryByTestId('confirm-cancel')).toBeNull());
    expect(apiProjects.remove).not.toHaveBeenCalled();
  });

  it('↑↓ 调整顺序并把新顺序提交给 reorder', async () => {
    apiProjects.reorder.mockResolvedValue(null);
    renderPage();
    await waitForRows();

    expect(screen.getByTestId('project-up-myblog').disabled).toBe(true);
    expect(screen.getByTestId('project-down-desktop-pet').disabled).toBe(true);

    fireEvent.click(screen.getByTestId('project-down-myblog'));
    await waitFor(() =>
      expect(apiProjects.reorder).toHaveBeenCalledWith(['desktop-pet', 'myblog']));
  });

  it('公开开关直接 PATCH visible', async () => {
    apiProjects.patch.mockResolvedValue({ ...SAMPLE[0], visible: false });
    renderPage();
    await waitForRows();

    fireEvent.click(screen.getByLabelText('myblog 是否公开'));
    await waitFor(() =>
      expect(apiProjects.patch).toHaveBeenCalledWith('myblog', { visible: false }));
  });
});

describe('Projects — 边界', () => {
  it('列表为空时给空状态而不是空表格', async () => {
    apiProjects.list.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/还没有项目/);
    expect(document.querySelector('table')).toBeNull();
  });

  it('列表为空也能直接新建', async () => {
    apiProjects.list.mockResolvedValue([]);
    renderPage();
    await screen.findByText(/还没有项目/);

    fireEvent.click(screen.getByTestId('projects-new'));
    expect(screen.getByTestId('project-editor-new')).toBeTruthy();
  });

  it('加载失败显示错误', async () => {
    apiProjects.list.mockRejectedValue({ detail: 'boom' });
    renderPage();
    expect(await screen.findByText('boom')).toBeTruthy();
  });
});
