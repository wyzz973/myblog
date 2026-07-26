import { useEffect, useState } from 'react';
import { apiNow } from '../api/now.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';
import { renderNowMarkdown } from './nowMarkdown.js';

// Admin timeline of "now" entries.
// 阅读态优先:每条渲染成排版好的正文,编辑是显式动作(一次只有一条在编辑)。
// Single is_current at any time — backend auto-flips others off when one
// is set true (verified in backend/app/services/now.py), so toggling here
// just refreshes from server.
export default function Now() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const confirm = useConfirm();
  const toast = useToast();

  const [draft, setDraft] = useState(emptyDraft());
  const [creating, setCreating] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);

  // 同一时刻只有一条处于编辑态:id + 该条的编辑缓冲。
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [hoverId, setHoverId] = useState(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await apiNow.list();
      // newest first by created_at, falling back to id
      const sorted = data.slice().sort((a, b) => {
        const ad = new Date(a.created_at).getTime();
        const bd = new Date(b.created_at).getTime();
        if (bd !== ad) return bd - ad;
        return b.id - a.id;
      });
      setRows(sorted);
      setEditingId(null);
      setEditDraft(null);
    } catch (err) {
      setError(err?.detail || err?.message || 'failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(row) {
    setEditingId(row.id);
    setEditDraft({
      body_md: row.body_md ?? '',
      listening: row.listening ?? '',
      reading: row.reading ?? '',
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft(null);
  }

  // 只提交真正改动过的字段;空串按 null 提交(清空在听/在读)。
  function changedFields(row) {
    if (!editDraft) return {};
    const patch = {};
    if (editDraft.body_md !== (row.body_md ?? '')) patch.body_md = editDraft.body_md;
    for (const key of ['listening', 'reading']) {
      const next = editDraft[key].trim();
      if (next !== (row[key] ?? '')) patch[key] = next || null;
    }
    return patch;
  }

  async function saveEdit(row) {
    const patch = changedFields(row);
    if (!Object.keys(patch).length) {
      cancelEdit();
      return;
    }
    if ('body_md' in patch && !patch.body_md.trim()) {
      toast.error('内容不能为空');
      return;
    }
    setBusyId(row.id);
    try {
      const updated = await apiNow.patch(row.id, patch);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      cancelEdit();
      toast.success('已保存');
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err.message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function toggleCurrent(row) {
    setBusyId(row.id);
    try {
      await apiNow.patch(row.id, { is_current: !row.is_current });
      // backend flips others off — reload to stay consistent
      await load();
    } catch (err) {
      toast.error(`切换失败：${err?.detail || err.message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRow(row) {
    const ok = await confirm({
      title: '删除近况',
      message: '确定删除这条近况吗？',
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setBusyId(row.id);
    try {
      await apiNow.remove(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      if (editingId === row.id) cancelEdit();
      toast.success('已删除');
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err.message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function submitDraft(e) {
    e.preventDefault();
    if (!draft.body_md.trim()) return;
    setCreating(true);
    try {
      await apiNow.create({
        body_md: draft.body_md.trim(),
        listening: draft.listening.trim() || null,
        reading: draft.reading.trim() || null,
        is_current: draft.is_current,
      });
      setDraft(emptyDraft());
      setComposerOpen(false);
      await load();
      toast.success('近况已发布');
    } catch (err) {
      toast.error(`发布失败：${err?.detail || err.message}`);
    } finally {
      setCreating(false);
    }
  }

  // 有内容或聚焦时长高,否则保持 3 行 —— 发布区默认只占一小条。
  const composerTall = composerOpen || draft.body_md.length > 0;

  return (
    <div>
      <SectionHead
        n="02"
        title="近况"
        count={rows ? `${rows.length} 条` : undefined}
        lead="你当下在做的事 —— 标为「当前」的那条展示在 /now 页。"
      />

      <form className="a-panel" style={styles.composer} onSubmit={submitDraft}>
        <div className="a-panel-body" style={styles.composerBody}>
          <textarea
            className="a-textarea"
            style={{ ...styles.composerText, minHeight: composerTall ? 118 : 72 }}
            rows={3}
            placeholder="现在在做什么？支持 Markdown"
            aria-label="近况正文"
            value={draft.body_md}
            onFocus={() => setComposerOpen(true)}
            onBlur={() => setComposerOpen(false)}
            onChange={(e) => setDraft({ ...draft, body_md: e.target.value })}
            required
            maxLength={5000}
          />
          <div style={styles.composerRow}>
            <input
              className="a-input"
              style={styles.composerInput}
              placeholder="在听"
              aria-label="在听"
              value={draft.listening}
              onChange={(e) => setDraft({ ...draft, listening: e.target.value })}
              maxLength={256}
            />
            <input
              className="a-input"
              style={styles.composerInput}
              placeholder="在读"
              aria-label="在读"
              value={draft.reading}
              onChange={(e) => setDraft({ ...draft, reading: e.target.value })}
              maxLength={256}
            />
            <label style={styles.toggleWrap}>
              <Toggle
                on={draft.is_current}
                onChange={(v) => setDraft({ ...draft, is_current: v })}
                label="设为当前"
              />
              <span className="a-muted" style={styles.toggleText}>设为当前</span>
            </label>
            <button
              type="submit"
              className="a-btn primary"
              style={styles.publishBtn}
              disabled={creating}
            >
              {creating ? '发布中…' : '发布'}
            </button>
          </div>
        </div>
      </form>

      {loading && <div className="a-muted">加载中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && rows && rows.length === 0 && (
        <div className="a-panel"><div className="a-empty">还没有近况 —— 发布第一条吧</div></div>
      )}

      {!loading && !error && rows && rows.length > 0 && (
        <div style={styles.timeline}>
          {rows.map((row) => {
            const editing = editingId === row.id;
            const busy = busyId === row.id;
            return (
              <article
                key={row.id}
                className="a-panel"
                style={row.is_current ? styles.panelCurrent : null}
                data-testid={`now-row-${row.id}`}
                data-current={row.is_current ? 'true' : undefined}
                onMouseEnter={() => setHoverId(row.id)}
                onMouseLeave={() => setHoverId((id) => (id === row.id ? null : id))}
              >
                <div className="a-panel-head">
                  <b style={styles.headMeta}>
                    <span className="a-num">{formatDate(row.created_at)}</span>
                    {row.is_current && <span className="a-pill ok"><i />当前</span>}
                  </b>
                  {!editing && (
                    <div
                      className="a-rowactions"
                      style={hoverId === row.id ? styles.actionsLit : null}
                    >
                      <button
                        type="button"
                        className="a-btn sm"
                        onClick={() => startEdit(row)}
                        disabled={busy}
                        data-testid={`now-edit-${row.id}`}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="a-btn sm"
                        onClick={() => toggleCurrent(row)}
                        disabled={busy}
                        data-testid={`now-current-${row.id}`}
                      >
                        {row.is_current ? '取消当前' : '设为当前'}
                      </button>
                      <button
                        type="button"
                        className="a-btn sm danger"
                        onClick={() => deleteRow(row)}
                        disabled={busy}
                        data-testid={`now-delete-${row.id}`}
                      >
                        删除
                      </button>
                    </div>
                  )}
                </div>

                {editing ? (
                  <div className="a-panel-body">
                    <textarea
                      className="a-textarea"
                      value={editDraft.body_md}
                      aria-label="编辑正文"
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, body_md: e.target.value })
                      }
                      maxLength={5000}
                    />
                    <div style={styles.editRow}>
                      <input
                        className="a-input"
                        placeholder="在听"
                        aria-label="编辑在听"
                        value={editDraft.listening}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, listening: e.target.value })
                        }
                        maxLength={256}
                      />
                      <input
                        className="a-input"
                        placeholder="在读"
                        aria-label="编辑在读"
                        value={editDraft.reading}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, reading: e.target.value })
                        }
                        maxLength={256}
                      />
                    </div>
                    <div style={styles.editActions}>
                      <button
                        type="button"
                        className="a-btn sm"
                        onClick={cancelEdit}
                        disabled={busy}
                        data-testid={`now-cancel-${row.id}`}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="a-btn sm primary"
                        onClick={() => saveEdit(row)}
                        disabled={busy}
                        data-testid={`now-save-${row.id}`}
                      >
                        {busy ? '保存中…' : '保存'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="a-panel-body" style={styles.readBody}>
                    <div
                      style={styles.mdBody}
                      data-testid={`now-body-${row.id}`}
                      dangerouslySetInnerHTML={{
                        __html: renderNowMarkdown(row.body_md) || '<p>(空)</p>',
                      }}
                    />
                    {row.listening && (
                      <div style={styles.metaLine}>♪ {row.listening}</div>
                    )}
                    {row.reading && (
                      <div style={styles.metaLine}>📖 {row.reading}</div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function emptyDraft() {
  return { body_md: '', listening: '', reading: '', is_current: false };
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toISOString().slice(0, 16).replace('T', ' ');
  } catch {
    return String(iso);
  }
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

// 布局 + 开关 + 「当前」条目的高亮描边(其余一律走 admin.css 类)。
const styles = {
  composer: { marginBottom: 18 },
  composerBody: { padding: '14px 16px' },
  composerText: { transition: 'min-height 0.16s ease' },
  composerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  // 两个输入各占一份剩余宽度,窄屏时换行而不是被挤扁。
  composerInput: { flex: '1 1 150px', width: 'auto', minWidth: 0 },
  toggleWrap: { display: 'flex', alignItems: 'center', gap: 6, flex: 'none' },
  toggleText: { fontSize: 12, whiteSpace: 'nowrap' },
  publishBtn: { marginLeft: 'auto', flex: 'none' },

  timeline: { display: 'flex', flexDirection: 'column', gap: 12 },
  panelCurrent: { borderColor: 'var(--acc)' },
  headMeta: { display: 'flex', alignItems: 'center', gap: 10 },
  // .a-rowactions 默认 0.55 透明(表格里靠 tr:hover 提亮);这里没有 tr,
  // 悬停整条卡片时手动点亮。
  actionsLit: { opacity: 1 },

  // 正文块的 <p>/<ul> 带浏览器默认外边距,面板内边距相应收窄补偿。
  readBody: { padding: '2px 18px 14px' },
  mdBody: { lineHeight: 1.75, wordBreak: 'break-word' },
  metaLine: { fontSize: 12, color: 'var(--ink3)', marginTop: 2 },

  editRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 8,
    marginTop: 10,
  },
  editActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
  },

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
