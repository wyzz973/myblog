import { useEffect, useState } from 'react';
import { apiProjects } from '../api/projects.js';
import { apiIntegrations } from '../api/integrations.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

// Admin screen for the /projects portfolio list.
// Backend ProjectIn fields: name, description, lang, stars, status, sort_order, visible.
// Reorder endpoint payload key is `ids` but contains project names (string keys).
//
// 交互模型（2026-07 重设计）：列表默认是阅读态，一行一个项目；写操作靠
// 「编辑」把该行原地展开成表单，同一时刻只有一行是编辑态。新建走页头按钮，
// 在列表顶部插入一行空白编辑态 —— 页面上不再常驻任何输入框。
const NEW_ROW = '__new__';

// 状态列：色点 + 文字双编码，未知取值一律 neutral 并原样显示。
const STATUS_META = {
  active: { cls: 'ok', label: '活跃' },
  archived: { cls: 'neutral', label: '已归档' },
  wip: { cls: 'draft', label: '进行中' },
};
const STATUS_OPTIONS = ['active', 'wip', 'archived'];

export default function Projects() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // editing: null | '__new__' | 项目名。form 是该行的编辑缓冲。
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyDraft());
  const [savingName, setSavingName] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  // GitHub 账号只用来给项目名生成 github.com/<user>/<name> 链接；
  // 取不到就退化成纯文本，不影响任何写操作。
  const [ghUser, setGhUser] = useState('');
  const confirm = useConfirm();
  const toast = useToast();

  // Names of projects already saved — used by the GitHub import modal
  // to grey out repos that have already been added.
  const existingNames = new Set((rows || []).map((r) => r.name));

  function applyRepoToDraft(repo) {
    setForm({
      name: repo.name,
      description: repo.description || '',
      lang: repo.lang || '',
      stars: String(repo.stars || 0),
      status: 'active',
      visible: true,
    });
    setEditing(NEW_ROW);
    setImportOpen(false);
    toast.info(`已填入 ${repo.name}，按「保存」创建`);
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiProjects.list();
      setRows(data);
      setEditing(null);
    } catch (err) {
      setError(err?.detail || err?.message || 'failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    let mounted = true;
    apiIntegrations
      .getGithub()
      .then((res) => {
        if (mounted && res?.username) setGhUser(res.username);
      })
      .catch(() => {
        /* 未配置集成时不显示链接即可，不是错误 */
      });
    return () => {
      mounted = false;
    };
  }, []);

  function startCreate() {
    setForm(emptyDraft());
    setEditing(NEW_ROW);
  }

  function startEdit(row) {
    setForm({
      name: row.name,
      description: row.description ?? '',
      lang: row.lang ?? '',
      stars: String(row.stars ?? 0),
      status: row.status ?? 'active',
      visible: !!row.visible,
    });
    setEditing(row.name);
  }

  function cancelEdit() {
    setEditing(null);
    setForm(emptyDraft());
  }

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submitForm(e) {
    e?.preventDefault?.();
    if (editing === NEW_ROW) return createProject();
    const row = (rows || []).find((r) => r.name === editing);
    if (row) return saveRow(row);
    return undefined;
  }

  async function createProject() {
    const name = form.name.trim();
    if (!name) return;
    setSavingName(NEW_ROW);
    try {
      const sortOrder = rows ? rows.length : 0;
      await apiProjects.create({
        name,
        description: form.description.trim(),
        lang: form.lang.trim(),
        stars: Number(form.stars) || 0,
        status: form.status.trim() || 'active',
        sort_order: sortOrder,
        visible: form.visible,
      });
      cancelEdit();
      load();
      toast.success('项目已创建');
    } catch (err) {
      toast.error(`创建失败：${err?.detail || err.message}`);
    } finally {
      setSavingName(null);
    }
  }

  // 只提交真正改动过的字段 —— PATCH 语义，避免把没碰过的列覆盖回去。
  async function saveRow(row) {
    const next = {
      description: form.description,
      lang: form.lang,
      stars: Number(form.stars) || 0,
      status: form.status.trim() || 'active',
      visible: form.visible,
    };
    const partial = {};
    Object.keys(next).forEach((k) => {
      if (next[k] !== row[k]) partial[k] = next[k];
    });
    if (Object.keys(partial).length === 0) {
      cancelEdit();
      return;
    }
    setSavingName(row.name);
    try {
      const updated = await apiProjects.patch(row.name, partial);
      setRows((prev) => prev.map((r) => (r.name === row.name ? updated : r)));
      cancelEdit();
      toast.success('已保存');
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err.message}`);
    } finally {
      setSavingName(null);
    }
  }

  async function toggleVisible(row) {
    setSavingName(row.name);
    try {
      const updated = await apiProjects.patch(row.name, {
        visible: !row.visible,
      });
      setRows((prev) => prev.map((r) => (r.name === row.name ? updated : r)));
    } catch (err) {
      toast.error(`切换失败：${err?.detail || err.message}`);
    } finally {
      setSavingName(null);
    }
  }

  async function deleteRow(row) {
    const ok = await confirm({
      title: '删除项目',
      message: `确定删除项目 ${row.name} 吗？`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setSavingName(row.name);
    try {
      await apiProjects.remove(row.name);
      setRows((prev) => prev.filter((r) => r.name !== row.name));
      if (editing === row.name) cancelEdit();
      toast.success('已删除');
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err.message}`);
    } finally {
      setSavingName(null);
    }
  }

  async function moveRow(idx, delta) {
    if (!rows) return;
    const target = idx + delta;
    if (target < 0 || target >= rows.length) return;
    const next = rows.slice();
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setRows(next);
    try {
      await apiProjects.reorder(next.map((r) => r.name));
      load();
    } catch (err) {
      toast.error(`排序失败：${err?.detail || err.message}`);
      load();
    }
  }

  const hasRows = !!rows && rows.length > 0;
  const showTable = !loading && !error && !!rows && (hasRows || editing === NEW_ROW);

  return (
    <div>
      <div style={styles.header}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <SectionHead
            n="05"
            title="项目"
            count={rows ? `${rows.length} 个` : '加载中…'}
            lead="展示在公开项目页上的作品集条目。"
          />
        </div>
        <div style={styles.headerActions}>
          <button
            type="button"
            className="a-btn"
            onClick={() => setImportOpen(true)}
            data-testid="projects-github-import"
          >
            从 GitHub 导入
          </button>
          <button
            type="button"
            className="a-btn primary"
            onClick={startCreate}
            disabled={editing === NEW_ROW}
            data-testid="projects-new"
          >
            ＋ 新建项目
          </button>
        </div>
      </div>

      {importOpen && (
        <GithubImportModal
          existingNames={existingNames}
          onPick={applyRepoToDraft}
          onClose={() => setImportOpen(false)}
        />
      )}

      {loading && <div className="a-muted">加载项目中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && !hasRows && editing !== NEW_ROW && (
        <div className="a-panel">
          <div className="a-empty">还没有项目 —— 点右上角「＋ 新建项目」添加一个</div>
        </div>
      )}

      {showTable && (
        <div className="a-panel" style={{ overflowX: 'auto' }}>
          <table className="a-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>描述</th>
                <th style={{ width: 120 }}>语言</th>
                <th className="c-num" style={{ width: 70 }}>★</th>
                <th style={{ width: 110 }}>状态</th>
                <th style={{ width: 70 }}>公开</th>
                <th style={{ textAlign: 'right', width: 210 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {editing === NEW_ROW && (
                <EditorRow
                  form={form}
                  isNew
                  busy={savingName === NEW_ROW}
                  onField={setField}
                  onSubmit={submitForm}
                  onCancel={cancelEdit}
                />
              )}
              {rows.map((row, idx) => {
                const busy = savingName === row.name;
                if (editing === row.name) {
                  return (
                    <EditorRow
                      key={row.name}
                      form={form}
                      busy={busy}
                      onField={setField}
                      onSubmit={submitForm}
                      onCancel={cancelEdit}
                    />
                  );
                }
                return (
                  <tr key={row.name} data-testid={`project-row-${row.name}`}>
                    <td className="t-title">
                      <ProjectName name={row.name} ghUser={ghUser} />
                    </td>
                    <td title={row.description || undefined}>
                      {row.description ? (
                        <span style={styles.descCell}>{row.description}</span>
                      ) : (
                        <span className="a-muted">—</span>
                      )}
                    </td>
                    <td>
                      {row.lang ? (
                        <span className="a-tag-chip">{row.lang}</span>
                      ) : (
                        <span className="a-muted">—</span>
                      )}
                    </td>
                    <td className="c-num">
                      <span className="a-num">{row.stars ?? 0}</span>
                    </td>
                    <td data-testid={`project-status-${row.name}`}>
                      <StatusPill status={row.status} />
                    </td>
                    <td>
                      <Toggle
                        on={row.visible}
                        onChange={() => toggleVisible(row)}
                        disabled={busy}
                        label={`${row.name} 是否公开`}
                      />
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span className="a-rowactions">
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => moveRow(idx, -1)}
                          disabled={idx === 0 || busy}
                          title="上移"
                          aria-label={`上移 ${row.name}`}
                          data-testid={`project-up-${row.name}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1 || busy}
                          title="下移"
                          aria-label={`下移 ${row.name}`}
                          data-testid={`project-down-${row.name}`}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => startEdit(row)}
                          disabled={busy}
                          aria-label={`编辑 ${row.name}`}
                          data-testid={`project-edit-${row.name}`}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => deleteRow(row)}
                          disabled={busy}
                          aria-label={`删除 ${row.name}`}
                          data-testid={`project-delete-${row.name}`}
                        >
                          删除
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// 阅读态的项目名。知道 GitHub 账号时挂上仓库链接 —— 用点线下划线而不是
// a-link 的绿色，免得名称列整列变成一片强调色。
function ProjectName({ name, ghUser }) {
  if (!ghUser) return <b>{name}</b>;
  return (
    <a
      href={`https://github.com/${encodeURIComponent(ghUser)}/${encodeURIComponent(name)}`}
      target="_blank"
      rel="noopener noreferrer"
      title={`在 GitHub 打开 ${ghUser}/${name}`}
      style={styles.nameLink}
    >
      <b>{name}</b>
    </a>
  );
}

function StatusPill({ status }) {
  const meta = STATUS_META[status] || { cls: 'neutral', label: status || '—' };
  return (
    <span className={`a-pill ${meta.cls}`}>
      <i />
      {meta.label}
    </span>
  );
}

// 行内编辑器：整行让位给一张紧凑表单。新建时名称可填，已有项目名称是主键，
// 只读展示。
function EditorRow({ form, isNew, busy, onField, onSubmit, onCancel }) {
  const statusOptions = STATUS_OPTIONS.includes(form.status)
    ? STATUS_OPTIONS
    : [...STATUS_OPTIONS, form.status].filter(Boolean);
  return (
    <tr data-testid={isNew ? 'project-editor-new' : `project-editor-${form.name}`}>
      <td colSpan={7} style={styles.editorCell}>
        <form onSubmit={onSubmit} style={styles.editorForm}>
          <div style={styles.editorGrid}>
            <div className="a-field" style={styles.field}>
              <label htmlFor="pj-name">名称</label>
              {isNew ? (
                <input
                  id="pj-name"
                  className="a-input"
                  placeholder="唯一，建议短横线"
                  value={form.name}
                  onChange={(e) => onField('name', e.target.value)}
                  required
                  autoFocus
                />
              ) : (
                <input
                  id="pj-name"
                  className="a-input"
                  value={form.name}
                  readOnly
                  aria-label="项目名称（不可修改）"
                  style={styles.readonlyInput}
                />
              )}
            </div>
            <div className="a-field" style={styles.field}>
              <label htmlFor="pj-lang">语言</label>
              <input
                id="pj-lang"
                className="a-input"
                placeholder="Python"
                value={form.lang}
                onChange={(e) => onField('lang', e.target.value)}
              />
            </div>
            <div className="a-field" style={styles.field}>
              <label htmlFor="pj-stars">★ 星数</label>
              <input
                id="pj-stars"
                type="number"
                min="0"
                className="a-input mono"
                value={form.stars}
                onChange={(e) => onField('stars', e.target.value)}
              />
            </div>
            <div className="a-field" style={styles.field}>
              <label htmlFor="pj-status">状态</label>
              <select
                id="pj-status"
                className="a-select"
                value={form.status}
                onChange={(e) => onField('status', e.target.value)}
              >
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s]?.label || s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="a-field" style={styles.field}>
            <label htmlFor="pj-desc">描述</label>
            <textarea
              id="pj-desc"
              className="a-textarea"
              style={{ minHeight: 64 }}
              placeholder="一句话说明这个项目做什么"
              value={form.description}
              onChange={(e) => onField('description', e.target.value)}
            />
          </div>

          <div style={styles.editorFoot}>
            <label style={styles.toggleWrap}>
              <Toggle
                on={form.visible}
                onChange={(v) => onField('visible', v)}
                label="公开可见"
              />
              <span className="a-muted">公开可见</span>
            </label>
            <span style={{ marginLeft: 'auto' }} />
            <button
              type="button"
              className="a-btn sm"
              onClick={onCancel}
              data-testid="project-cancel"
            >
              取消
            </button>
            <button
              type="submit"
              className="a-btn primary sm"
              disabled={busy || (isNew && !form.name.trim())}
              data-testid="project-save"
            >
              {busy ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      </td>
    </tr>
  );
}

function emptyDraft() {
  return {
    name: '',
    description: '',
    lang: '',
    stars: '0',
    status: 'active',
    visible: true,
  };
}

function Toggle({ on, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => !disabled && onChange(!on)}
      disabled={disabled}
      style={{
        ...styles.switch,
        ...(on ? styles.switchOn : styles.switchOff),
        ...(disabled ? { opacity: 0.5, cursor: 'not-allowed' } : null),
      }}
    >
      <span
        style={{
          ...styles.switchKnob,
          ...(on ? styles.switchKnobOn : null),
        }}
      />
    </button>
  );
}

// 布局 + 开关（设计系统尚无 switch 类，颜色一律取 admin.css 令牌）。
const styles = {
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  headerActions: { display: 'flex', gap: 8, alignItems: 'center' },
  nameLink: {
    color: 'inherit',
    textDecoration: 'underline',
    textDecorationStyle: 'dotted',
    textDecorationColor: 'var(--line2)',
    textUnderlineOffset: 3,
  },
  // 描述列单行截断。table-layout:auto 会忽略 td 上的 max-width，
  // 所以截断挂在内层 block 上，否则长描述把整张表撑出横向滚动。
  descCell: {
    display: 'block',
    maxWidth: 380,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: 'var(--ink2)',
  },
  editorCell: { background: 'var(--bg2)', padding: '14px 16px' },
  editorForm: { display: 'flex', flexDirection: 'column', gap: 10 },
  editorGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: 10,
  },
  field: { marginBottom: 0 },
  readonlyInput: { color: 'var(--ink3)', cursor: 'not-allowed' },
  editorFoot: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  toggleWrap: { display: 'flex', alignItems: 'center', gap: 6 },
  switch: {
    width: 32,
    height: 18,
    border: '1px solid var(--line2)',
    borderRadius: 999,
    padding: 1,
    cursor: 'pointer',
    transition: 'background 0.15s ease',
    display: 'inline-flex',
    alignItems: 'center',
  },
  switchOff: { background: 'var(--bg0)' },
  switchOn: { background: 'var(--acc-dim)', borderColor: 'var(--acc)' },
  switchKnob: {
    width: 12,
    height: 12,
    background: 'var(--ink3)',
    borderRadius: 999,
    transition: 'transform 0.15s ease, background 0.15s ease',
  },
  switchKnobOn: { transform: 'translateX(14px)', background: 'var(--acc)' },
};

// Task 24b: pull the owner's public repos via /api/admin/integrations/github/repos
// (Task 24a) and let the user click one to prefill the new-project form.
function GithubImportModal({ existingNames, onPick, onClose }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [username, setUsername] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let mounted = true;
    apiIntegrations.listGithubRepos()
      .then((res) => {
        if (!mounted) return;
        setItems(res?.items || []);
        setUsername(res?.username || '');
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        if (err?.status === 404) {
          setError('GitHub 集成尚未配置 — 请先在 设置 → 集成 中保存账号 + token。');
        } else {
          setError(err?.detail || err?.message || '加载失败');
        }
      });
    return () => { mounted = false; };
  }, []);

  const lower = filter.trim().toLowerCase();
  const filtered = (items || []).filter((r) => {
    if (r.fork) return false; // forks rarely belong on a portfolio
    if (!lower) return true;
    return r.name.toLowerCase().includes(lower)
      || (r.description || '').toLowerCase().includes(lower);
  });

  return (
    <div
      className="palette-bg"
      data-testid="gh-import-modal"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="a-panel"
        style={ghStyles.shell}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="a-panel-head">
          <b>
            从 GitHub 导入项目
            {username && <span className="a-num" style={{ marginLeft: 8 }}>@{username}</span>}
          </b>
          <button type="button" onClick={onClose} className="a-btn sm ghost" aria-label="关闭">×</button>
        </div>
        <div style={ghStyles.body}>
          {items === null && !error && <div className="a-muted">加载仓库列表…</div>}
          {error && <div className="a-error">{error}</div>}
          {items && (
            <>
              <div className="a-search" style={{ width: '100%' }}>
                <input
                  type="search"
                  placeholder="按名称或描述过滤…"
                  aria-label="过滤仓库"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  autoFocus
                />
              </div>
              {filtered.length === 0 ? (
                <div className="a-empty">没有匹配的仓库。</div>
              ) : (
                <ul style={ghStyles.list} data-testid="gh-repo-list">
                  {filtered.map((r) => {
                    const taken = existingNames.has(r.name);
                    return (
                      <li
                        key={r.name}
                        data-testid={`gh-repo-${r.name}`}
                        data-taken={taken ? 'true' : undefined}
                        style={{ ...ghStyles.row, ...(taken ? ghStyles.rowTaken : null) }}
                        onClick={() => { if (!taken) onPick(r); }}
                      >
                        <div style={ghStyles.rowMain}>
                          <b style={{ fontWeight: 500 }}>{r.name}</b>
                          {taken && <span className="a-pill neutral"><i />已添加</span>}
                          {r.archived && <span className="a-pill neutral"><i />已归档</span>}
                        </div>
                        {r.description && (
                          <div className="a-muted" style={{ marginTop: 2 }}>{r.description}</div>
                        )}
                        <div style={ghStyles.repoMeta}>
                          {r.lang && <span className="a-muted">{r.lang}</span>}
                          <span className="a-num">★ {r.stars}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// 弹窗外壳:a-panel 提供底色/描边/圆角，这里只补尺寸与滚动。
const ghStyles = {
  shell: {
    width: 'min(640px, 92vw)',
    maxHeight: '78vh',
    boxShadow: '0 20px 80px rgba(0, 0, 0, 0.6)',
    display: 'flex',
    flexDirection: 'column',
  },
  body: { padding: 16, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  list: { listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 },
  row: {
    border: '1px solid var(--line)',
    borderRadius: 7,
    padding: '8px 12px',
    cursor: 'pointer',
    background: 'var(--bg0)',
  },
  rowTaken: { cursor: 'not-allowed', opacity: 0.55 },
  rowMain: { display: 'flex', alignItems: 'center', gap: 8 },
  repoMeta: { display: 'flex', gap: 12, marginTop: 4 },
};
