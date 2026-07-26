import { useEffect, useState } from 'react';
import { apiContacts } from '../api/contacts.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

// Admin screen for the social-link contacts strip.
// - Lists rows in sort_order
// - Inline editing of label / value / href
// - Visible toggle PATCHes immediately
// - Up/Down arrow buttons reorder via PUT /contacts/order
// - "+ new" form at top
export default function Contacts() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // local form state for the "new contact" row
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState(emptyDraft());

  // dirty editing state keyed by id: { id: { label, value, href } }
  const [edits, setEdits] = useState({});
  const confirm = useConfirm();
  const toast = useToast();
  const [savingId, setSavingId] = useState(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiContacts.list();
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

  function bufferEdit(id, key, value) {
    setEdits((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [key]: value },
    }));
  }

  function isRowDirty(row) {
    const e = edits[row.id];
    if (!e) return false;
    return ['label', 'value', 'href'].some(
      (k) => k in e && e[k] !== row[k],
    );
  }

  async function saveRow(row) {
    const e = edits[row.id];
    if (!e) return;
    setSavingId(row.id);
    try {
      const updated = await apiContacts.patch(row.id, e);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      setEdits((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err.message}`);
    } finally {
      setSavingId(null);
    }
  }

  async function toggleVisible(row) {
    setSavingId(row.id);
    try {
      const updated = await apiContacts.patch(row.id, {
        visible: !row.visible,
      });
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
    // optimistic
    setRows(next);
    try {
      await apiContacts.reorder(next.map((r) => r.id));
      // refresh sort_order values from backend
      load();
    } catch (err) {
      toast.error(`排序失败：${err?.detail || err.message}`);
      load();
    }
  }

  async function submitDraft(e) {
    e.preventDefault();
    if (!draft.label.trim() || !draft.value.trim()) return;
    setCreating(true);
    try {
      const sortOrder = rows ? rows.length : 0;
      await apiContacts.create({
        label: draft.label.trim(),
        value: draft.value.trim(),
        href: draft.href.trim(),
        visible: draft.visible,
        sort_order: sortOrder,
      });
      setDraft(emptyDraft());
      load();
      toast.success('已新建联系方式');
    } catch (err) {
      toast.error(`新建失败：${err?.detail || err.message}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div>
      <SectionHead
        n="04"
        title="联系方式"
        count={rows ? `${rows.length} 项` : ''}
        lead="公开站点的 hero 与 footer 用同一份数据;用方向按钮调整顺序。"
      />

      <form className="a-panel" style={{ marginBottom: 18 }} onSubmit={submitDraft}>
        <div className="a-panel-head"><b>新建联系方式</b></div>
        <div className="a-panel-body">
          <div style={styles.formGrid}>
            <input
              className="a-input"
              placeholder="标签(例:github)"
              aria-label="标签"
              value={draft.label}
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              required
            />
            <input
              className="a-input"
              placeholder="展示文本"
              aria-label="展示文本"
              value={draft.value}
              onChange={(e) => setDraft({ ...draft, value: e.target.value })}
              required
            />
            <input
              className="a-input mono"
              placeholder="链接(https://…)"
              aria-label="链接"
              value={draft.href}
              onChange={(e) => setDraft({ ...draft, href: e.target.value })}
            />
            <label style={styles.toggleWrap}>
              <Toggle
                on={draft.visible}
                onChange={(v) => setDraft({ ...draft, visible: v })}
              />
              <span className="a-muted">对公开站点可见</span>
            </label>
            <button type="submit" className="a-btn primary" disabled={creating}>
              {creating ? '添加中…' : '添加'}
            </button>
          </div>
        </div>
      </form>

      {loading && <div className="a-muted">加载中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && rows && rows.length === 0 && (
        <div className="a-panel">
          <div className="a-empty" data-testid="contacts-empty">
            暂无联系方式 —— 在上方表单添加一条。
          </div>
        </div>
      )}

      {!loading && !error && rows && rows.length > 0 && (
        <div className="a-panel">
          <table className="a-table">
            <thead>
              <tr>
                <th style={{ width: 80 }}>顺序</th>
                <th>标签</th>
                <th>展示文本</th>
                <th>链接</th>
                <th style={{ width: 70 }}>可见</th>
                <th style={{ textAlign: 'right', width: 130 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const merged = { ...row, ...(edits[row.id] || {}) };
                const dirty = isRowDirty(row);
                const busy = savingId === row.id;
                return (
                  <tr key={row.id} data-testid={`contact-row-${row.id}`}>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => moveRow(idx, -1)}
                          disabled={idx === 0 || busy}
                          title="上移"
                          aria-label={`上移 ${row.label}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => moveRow(idx, 1)}
                          disabled={idx === rows.length - 1 || busy}
                          title="下移"
                          aria-label={`下移 ${row.label}`}
                        >
                          ↓
                        </button>
                      </div>
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={merged.label}
                        aria-label={`${row.label} 的标签`}
                        onChange={(e) => bufferEdit(row.id, 'label', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input"
                        value={merged.value}
                        aria-label={`${row.label} 的展示文本`}
                        onChange={(e) => bufferEdit(row.id, 'value', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="a-input mono"
                        value={merged.href}
                        aria-label={`${row.label} 的链接`}
                        onChange={(e) => bufferEdit(row.id, 'href', e.target.value)}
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
  return { label: '', value: '', href: '', visible: true };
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

// 布局 + 开关(设计系统尚无 switch 类,颜色一律取 admin.css 令牌)。
const styles = {
  formGrid: {
    display: 'grid',
    // 自动适配 — 桌面 ~5 列并排；移动端 1–2 列堆叠，不会撑爆 viewport。
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 8,
    alignItems: 'center',
  },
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
