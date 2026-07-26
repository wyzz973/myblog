import { useEffect, useState } from 'react';
import { apiContacts } from '../api/contacts.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

// 联系方式管理（2026-07 重设计）。
//
// 交互模型与 Projects.jsx 一致：列表默认是阅读态，一行一条联系方式；写操作靠
// 「编辑」把该行原地展开成表单，同一时刻只有一行是编辑态。新建走页头按钮，
// 在列表顶部插入一行空白编辑态 —— 页面上不再常驻任何输入框。
//
// 可见性开关留在阅读态直接 PATCH：它是这一页最高频的动作，不值得为它开一次
// 编辑态。排序走 ↑↓ + PUT /contacts/order。
const NEW_ROW = '__new__';

export default function Contacts() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // editing: null | '__new__' | 联系方式 id。draft 是该行的编辑缓冲。
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [savingId, setSavingId] = useState(null);

  const confirm = useConfirm();
  const toast = useToast();

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiContacts.list();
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

  function startCreate() {
    setDraft(emptyDraft());
    setEditing(NEW_ROW);
  }

  function startEdit(row) {
    setDraft({
      label: row.label ?? '',
      value: row.value ?? '',
      href: row.href ?? '',
      visible: !!row.visible,
    });
    setEditing(row.id);
  }

  function cancelEdit() {
    setEditing(null);
    setDraft(emptyDraft());
  }

  function setField(key, value) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function submitForm(e) {
    e?.preventDefault?.();
    if (editing === NEW_ROW) return createContact();
    const row = (rows || []).find((r) => r.id === editing);
    if (row) return saveRow(row);
    return undefined;
  }

  async function createContact() {
    const label = draft.label.trim();
    const value = draft.value.trim();
    if (!label || !value) return;
    setSavingId(NEW_ROW);
    try {
      await apiContacts.create({
        label,
        value,
        href: draft.href.trim(),
        visible: draft.visible,
        sort_order: rows ? rows.length : 0,
      });
      cancelEdit();
      load();
      toast.success('已新建联系方式');
    } catch (err) {
      toast.error(`新建失败：${err?.detail || err.message}`);
    } finally {
      setSavingId(null);
    }
  }

  // 只提交真正改动过的字段 —— PATCH 语义，避免把没碰过的列覆盖回去。
  async function saveRow(row) {
    const next = {
      label: draft.label.trim(),
      value: draft.value.trim(),
      href: draft.href.trim(),
      visible: draft.visible,
    };
    const partial = {};
    Object.keys(next).forEach((k) => {
      if (next[k] !== row[k]) partial[k] = next[k];
    });
    if (Object.keys(partial).length === 0) {
      cancelEdit();
      return;
    }
    setSavingId(row.id);
    try {
      const updated = await apiContacts.patch(row.id, partial);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      cancelEdit();
      toast.success('已保存');
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err.message}`);
    } finally {
      setSavingId(null);
    }
  }

  async function toggleVisible(row) {
    setSavingId(row.id);
    try {
      const updated = await apiContacts.patch(row.id, { visible: !row.visible });
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
    } catch (err) {
      toast.error(`切换失败：${err?.detail || err.message}`);
    } finally {
      setSavingId(null);
    }
  }

  async function deleteRow(row) {
    const ok = await confirm({
      title: '删除联系方式',
      message: `确定删除 ${row.label} 吗？`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setSavingId(row.id);
    try {
      await apiContacts.remove(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      if (editing === row.id) cancelEdit();
      toast.success('已删除');
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err.message}`);
    } finally {
      setSavingId(null);
    }
  }

  async function moveRow(idx, delta) {
    if (!rows) return;
    const target = idx + delta;
    if (target < 0 || target >= rows.length) return;
    const next = rows.slice();
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setRows(next); // optimistic
    try {
      await apiContacts.reorder(next.map((r) => r.id));
      load(); // 拉回后端算好的 sort_order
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
            n="04"
            title="联系方式"
            count={rows ? `${rows.length} 项` : '加载中…'}
            lead="公开站点的 hero 与 footer 用同一份数据；用方向按钮调整顺序。"
          />
        </div>
        <button
          type="button"
          className="a-btn primary"
          onClick={startCreate}
          disabled={editing === NEW_ROW}
          data-testid="contacts-new"
        >
          ＋ 新建联系方式
        </button>
      </div>

      {loading && <div className="a-muted">加载中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && rows && !hasRows && editing !== NEW_ROW && (
        <div className="a-panel">
          <div className="a-empty" data-testid="contacts-empty">
            暂无联系方式 —— 点右上角「＋ 新建联系方式」添加一条
          </div>
        </div>
      )}

      {showTable && (
        <div className="a-panel" style={{ overflowX: 'auto' }}>
          <table className="a-table">
            <thead>
              <tr>
                <th style={{ width: 160 }}>标签</th>
                <th>值</th>
                <th style={{ width: 70 }}>可见</th>
                <th style={{ textAlign: 'right', width: 190 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {editing === NEW_ROW && (
                <EditorRow
                  isNew
                  draft={draft}
                  busy={savingId === NEW_ROW}
                  onField={setField}
                  onSubmit={submitForm}
                  onCancel={cancelEdit}
                />
              )}
              {rows.map((row, idx) => {
                const busy = savingId === row.id;
                if (editing === row.id) {
                  return (
                    <EditorRow
                      key={row.id}
                      rowId={row.id}
                      draft={draft}
                      busy={busy}
                      onField={setField}
                      onSubmit={submitForm}
                      onCancel={cancelEdit}
                    />
                  );
                }
                return (
                  <tr key={row.id} data-testid={`contact-row-${row.id}`}>
                    <td className="t-title">
                      <b>{row.label}</b>
                    </td>
                    <td>
                      <ContactValue row={row} />
                    </td>
                    <td>
                      <Toggle
                        on={row.visible}
                        onChange={() => toggleVisible(row)}
                        disabled={busy}
                        label={`${row.label} 是否可见`}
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
                          aria-label={`上移 ${row.label}`}
                          data-testid={`contact-up-${row.id}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1 || busy}
                          title="下移"
                          aria-label={`下移 ${row.label}`}
                          data-testid={`contact-down-${row.id}`}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => startEdit(row)}
                          disabled={busy}
                          aria-label={`编辑 ${row.label}`}
                          data-testid={`contact-edit-${row.id}`}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => deleteRow(row)}
                          disabled={busy}
                          aria-label={`删除 ${row.label}`}
                          data-testid={`contact-delete-${row.id}`}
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

// 值列。有 href 就让它可点 —— 一眼能验证链接对不对，比再开一列 URL 省地方。
function ContactValue({ row }) {
  if (!row.value) return <span className="a-muted">—</span>;
  if (!row.href) return <span className="a-num">{row.value}</span>;
  return (
    <a
      className="a-link a-num"
      href={row.href}
      target="_blank"
      rel="noopener noreferrer"
      title={row.href}
      data-testid={`contact-link-${row.id}`}
    >
      {row.value}
    </a>
  );
}

// 行内编辑器：整行让位给一张紧凑表单。
function EditorRow({ rowId, isNew, draft, busy, onField, onSubmit, onCancel }) {
  const canSave = !!draft.label.trim() && !!draft.value.trim();
  return (
    <tr data-testid={isNew ? 'contact-editor-new' : `contact-editor-${rowId}`}>
      <td colSpan={4} style={styles.editorCell}>
        <form onSubmit={onSubmit} style={styles.editorForm}>
          <div style={styles.editorGrid}>
            <div className="a-field" style={styles.field}>
              <label htmlFor="ct-label">标签</label>
              <input
                id="ct-label"
                className="a-input"
                placeholder="例：github"
                value={draft.label}
                onChange={(e) => onField('label', e.target.value)}
                required
                autoFocus={isNew}
              />
            </div>
            <div className="a-field" style={styles.field}>
              <label htmlFor="ct-value">展示文本</label>
              <input
                id="ct-value"
                className="a-input"
                placeholder="公开站上显示的文字"
                value={draft.value}
                onChange={(e) => onField('value', e.target.value)}
                required
              />
            </div>
            <div className="a-field" style={styles.field}>
              <label htmlFor="ct-href">链接</label>
              <input
                id="ct-href"
                className="a-input mono"
                placeholder="https://…（留空则不可点）"
                value={draft.href}
                onChange={(e) => onField('href', e.target.value)}
              />
            </div>
          </div>

          <div style={styles.editorFoot}>
            <label style={styles.toggleWrap}>
              <Toggle
                on={draft.visible}
                onChange={(v) => onField('visible', v)}
                label="对公开站点可见"
              />
              <span className="a-muted">对公开站点可见</span>
            </label>
            <span style={{ marginLeft: 'auto' }} />
            <button
              type="button"
              className="a-btn sm"
              onClick={onCancel}
              disabled={busy}
              data-testid="contact-cancel"
            >
              取消
            </button>
            <button
              type="submit"
              className="a-btn primary sm"
              disabled={busy || !canSave}
              data-testid="contact-save"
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
  return { label: '', value: '', href: '', visible: true };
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
  editorCell: { background: 'var(--bg2)', padding: '14px 16px' },
  editorForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    animation: 'a-fade-up 0.2s cubic-bezier(0.2, 0.7, 0.3, 1) both',
  },
  editorGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 10,
    alignItems: 'start',
  },
  field: { marginBottom: 0 },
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
