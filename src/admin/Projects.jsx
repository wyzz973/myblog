import { useEffect, useState } from 'react';
import { apiProjects } from '../api/projects.js';
import { apiIntegrations } from '../api/integrations.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

// Admin screen for the /projects portfolio list.
// Backend ProjectIn fields: name, description, lang, stars, status, sort_order, visible.
// Reorder endpoint payload key is `ids` but contains project names (string keys).
export default function Projects() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [draft, setDraft] = useState(emptyDraft());
  const [creating, setCreating] = useState(false);

  const [edits, setEdits] = useState({}); // { [name]: partial }
  const [savingName, setSavingName] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  // Names of projects already saved — used by the GitHub import modal
  // to grey out repos that have already been added.
  const existingNames = new Set((rows || []).map((r) => r.name));

  function applyRepoToDraft(repo) {
    setDraft({
      name: repo.name,
      description: repo.description || '',
      lang: repo.lang || '',
      stars: String(repo.stars || 0),
      status: 'active',
      visible: true,
    });
    setImportOpen(false);
    toast.info(`已填入 ${repo.name},按"添加"保存`);
  }

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiProjects.list();
      setRows(data);
      setEdits({});
    } catch (err) {
      setError(err?.detail || err?.message || 'failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function bufferEdit(name, key, value) {
    setEdits((prev) => ({
      ...prev,
      [name]: { ...(prev[name] || {}), [key]: value },
    }));
  }

  function isRowDirty(row) {
    const e = edits[row.name];
    if (!e) return false;
    return Object.keys(e).some((k) => e[k] !== row[k]);
  }

  async function saveRow(row) {
    const e = edits[row.name];
    if (!e) return;
    setSavingName(row.name);
    try {
      const updated = await apiProjects.patch(row.name, e);
      setRows((prev) => prev.map((r) => (r.name === row.name ? updated : r)));
      setEdits((prev) => {
        const next = { ...prev };
        delete next[row.name];
        return next;
      });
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

  async function submitDraft(e) {
    e.preventDefault();
    if (!draft.name.trim()) return;
    setCreating(true);
    try {
      const sortOrder = rows ? rows.length : 0;
      await apiProjects.create({
        name: draft.name.trim(),
        description: draft.description.trim(),
        lang: draft.lang.trim(),
        stars: Number(draft.stars) || 0,
        status: draft.status.trim() || 'active',
        sort_order: sortOrder,
        visible: draft.visible,
      });
      setDraft(emptyDraft());
      load();
      toast.success('项目已创建');
    } catch (err) {
      toast.error(`创建失败：${err?.detail || err.message}`);
    } finally {
      setCreating(false);
    }
  }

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
        <button
          type="button"
          className="a-btn"
          onClick={() => setImportOpen(true)}
          data-testid="projects-github-import"
        >
          从 GitHub 导入
        </button>
      </div>

      {importOpen && (
        <GithubImportModal
          existingNames={existingNames}
          onPick={applyRepoToDraft}
          onClose={() => setImportOpen(false)}
        />
      )}

      <form className="a-panel" style={{ marginBottom: 18 }} onSubmit={submitDraft}>
        <div className="a-panel-head"><b>新建项目</b></div>
        <div className="a-panel-body">
          <div style={styles.formGrid}>
            <input
              className="a-input"
              placeholder="名称（唯一，建议短横线）"
              aria-label="项目名称"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              required
            />
            <input
              className="a-input"
              placeholder="语言"
              aria-label="语言"
              value={draft.lang}
              onChange={(e) => setDraft({ ...draft, lang: e.target.value })}
            />
            <input
              className="a-input mono"
              type="number"
              placeholder="star 数"
              aria-label="star 数"
              value={draft.stars}
              onChange={(e) => setDraft({ ...draft, stars: e.target.value })}
            />
            <input
              className="a-input"
              placeholder="状态(active / archived…)"
              aria-label="状态"
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            />
            <label style={styles.toggleWrap}>
              <Toggle
                on={draft.visible}
                onChange={(v) => setDraft({ ...draft, visible: v })}
              />
              <span className="a-muted">公开可见</span>
            </label>
            <button type="submit" className="a-btn primary" disabled={creating}>
              {creating ? '添加中…' : '添加'}
            </button>
          </div>
          <textarea
            className="a-textarea"
            style={{ marginTop: 8, minHeight: 56 }}
            placeholder="描述"
            aria-label="项目描述"
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />
        </div>
      </form>

      {loading && <div className="a-muted">加载项目中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && rows && rows.length === 0 && (
        <div className="a-panel"><div className="a-empty">还没有项目 —— 用上方表单添加一个</div></div>
      )}

      {!loading && !error && rows && rows.length > 0 && (
        <div className="a-panel">
          <table className="a-table">
            <thead>
              <tr>
                <th style={{ width: 80 }}>顺序</th>
                <th>名称</th>
                <th style={{ width: 120 }}>语言</th>
                <th className="c-num" style={{ width: 80 }}>★</th>
                <th style={{ width: 130 }}>状态</th>
                <th style={{ width: 80 }}>公开</th>
                <th style={{ textAlign: 'right', width: 130 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const merged = { ...row, ...(edits[row.name] || {}) };
                const dirty = isRowDirty(row);
                const busy = savingName === row.name;
                return (
                  <tr key={row.name} data-testid={`project-row-${row.name}`}>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => moveRow(idx, -1)}
                          disabled={idx === 0 || busy}
                          title="上移"
                          aria-label={`上移 ${row.name}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1 || busy}
                          title="下移"
                          aria-label={`下移 ${row.name}`}
                        >
                          ↓
                        </button>
                      </div>
                    </td>
                    <td className="t-title">
                      <b>{row.name}</b>
                      <textarea
                        className="a-textarea"
                        style={styles.descArea}
                        placeholder="描述"
                        aria-label={`${row.name} 的描述`}
                        value={merged.description ?? ''}
                        onChange={(e) =>
                          bufferEdit(row.name, 'description', e.target.value)
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={merged.lang}
                        aria-label={`${row.name} 的语言`}
                        onChange={(e) => bufferEdit(row.name, 'lang', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        className="a-input mono"
                        value={merged.stars}
                        aria-label={`${row.name} 的 star 数`}
                        onChange={(e) =>
                          bufferEdit(row.name, 'stars', Number(e.target.value) || 0)
                        }
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={merged.status}
                        aria-label={`${row.name} 的状态`}
                        onChange={(e) => bufferEdit(row.name, 'status', e.target.value)}
                      />
                    </td>
                    <td>
                      <Toggle
                        on={row.visible}
                        onChange={() => toggleVisible(row)}
                        disabled={busy}
                      />
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className={`a-btn sm${dirty ? ' primary' : ''}`}
                          onClick={() => saveRow(row)}
                          disabled={!dirty || busy}
                        >
                          {busy ? '…' : '保存'}
                        </button>
                        <button
                          type="button"
                          className="a-btn sm danger"
                          onClick={() => deleteRow(row)}
                          disabled={busy}
                        >
                          删除
                        </button>
                      </div>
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

function emptyDraft() {
  return {
    name: '',
    description: '',
    lang: '',
    stars: 0,
    status: 'active',
    visible: true,
  };
}

function Toggle({ on, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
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
  formGrid: {
    display: 'grid',
    // auto-fit + minmax → 桌面 6 列并排；移动端按 viewport 收缩到 1–2 列堆叠。
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: 8,
    alignItems: 'center',
  },
  toggleWrap: { display: 'flex', alignItems: 'center', gap: 6 },
  descArea: { marginTop: 6, minHeight: 40, fontSize: 12 },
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
