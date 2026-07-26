import { useEffect, useState } from 'react';
import { apiNow } from '../api/now.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';
import { renderNowMarkdown } from './nowMarkdown.js';

// Admin timeline of "now" entries.
// Single is_current at any time — backend auto-flips others off when one
// is set true (verified in backend/app/services/now.py), so toggling here
// just refreshes from server.
export default function Now() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const confirm = useConfirm();
  const toast = useToast();
  // per-row preview open/closed flag. Rendering is local + sync via
  // renderNowMarkdown — no API roundtrip needed for short entries.
  const [previewOpen, setPreviewOpen] = useState({});
  function togglePreview(id) {
    setPreviewOpen((p) => ({ ...p, [id]: !p[id] }));
  }

  const [draft, setDraft] = useState(emptyDraft());
  const [creating, setCreating] = useState(false);

  // active edits per id
  const [edits, setEdits] = useState({});
  const [busyId, setBusyId] = useState(null);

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

  function isDirty(row) {
    const e = edits[row.id];
    if (!e) return false;
    return Object.keys(e).some((k) => (e[k] ?? '') !== (row[k] ?? ''));
  }

  async function saveRow(row) {
    const e = edits[row.id];
    if (!e) return;
    // body_md cannot be empty on save
    if ('body_md' in e && !e.body_md.trim()) {
      toast.error('内容不能为空');
      return;
    }
    setBusyId(row.id);
    try {
      const updated = await apiNow.patch(row.id, e);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      setEdits((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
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
      await load();
      toast.success('近况已发布');
    } catch (err) {
      toast.error(`发布失败：${err?.detail || err.message}`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div>
      <SectionHead
        n="02"
        title="近况"
        count={rows ? `${rows.length} 条` : undefined}
        lead="你当下在做的事 —— 标为「当前」的那条展示在 /now 页。"
      />

      <form className="a-panel" style={{ marginBottom: 18 }} onSubmit={submitDraft}>
        <div className="a-panel-head"><b>写一条近况</b></div>
        <div className="a-panel-body">
          <textarea
            className="a-textarea"
            placeholder="正文（支持 Markdown）…"
            aria-label="近况正文"
            value={draft.body_md}
            onChange={(e) => setDraft({ ...draft, body_md: e.target.value })}
            required
            maxLength={5000}
          />
          <div style={styles.metaGrid}>
            <input
              className="a-input"
              placeholder="在听（例:歌手 —— 曲名）"
              aria-label="在听"
              value={draft.listening}
              onChange={(e) => setDraft({ ...draft, listening: e.target.value })}
              maxLength={256}
            />
            <input
              className="a-input"
              placeholder="在读（例:书名）"
              aria-label="在读"
              value={draft.reading}
              onChange={(e) => setDraft({ ...draft, reading: e.target.value })}
              maxLength={256}
            />
            <label style={styles.toggleWrap}>
              <Toggle
                on={draft.is_current}
                onChange={(v) => setDraft({ ...draft, is_current: v })}
              />
              <span className="a-muted">设为当前</span>
            </label>
            <button type="submit" className="a-btn primary" disabled={creating}>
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
            const merged = { ...row, ...(edits[row.id] || {}) };
            const dirty = isDirty(row);
            const busy = busyId === row.id;
            return (
              <article
                key={row.id}
                className="a-panel"
                style={row.is_current ? styles.panelCurrent : null}
              >
                <div className="a-panel-head">
                  <b style={styles.headMeta}>
                    <span className="a-num">{formatDate(row.created_at)}</span>
                    {row.is_current && (
                      <span className="a-pill ok"><i />当前</span>
                    )}
                    <span className="a-num">#{row.id}</span>
                  </b>
                  <div style={styles.cardActions}>
                    <label style={styles.toggleWrap}>
                      <Toggle
                        on={row.is_current}
                        onChange={() => toggleCurrent(row)}
                        disabled={busy}
                      />
                      <span className="a-muted">当前</span>
                    </label>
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
                      className={`a-btn sm${previewOpen[row.id] ? ' primary' : ''}`}
                      onClick={() => togglePreview(row.id)}
                      disabled={busy}
                      aria-pressed={!!previewOpen[row.id]}
                      data-testid={`now-preview-${row.id}`}
                      data-active={previewOpen[row.id] ? 'true' : undefined}
                    >
                      预览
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
                </div>
                <div className="a-panel-body">
                  {previewOpen[row.id] ? (
                    <div
                      style={styles.previewBox}
                      data-testid={`now-preview-body-${row.id}`}
                    >
                      <div
                        className="reader-md"
                        dangerouslySetInnerHTML={{
                          __html:
                            renderNowMarkdown(merged.body_md) ||
                            '<p>(空)</p>',
                        }}
                      />
                    </div>
                  ) : (
                    <textarea
                      className="a-textarea"
                      style={{ minHeight: 60 }}
                      value={merged.body_md}
                      aria-label={`第 ${row.id} 条近况正文`}
                      onChange={(e) =>
                        bufferEdit(row.id, 'body_md', e.target.value)
                      }
                      maxLength={5000}
                    />
                  )}
                  <div style={styles.metaInline}>
                    <label className="a-field" style={{ marginBottom: 0 }}>
                      <span className="a-muted">在听</span>
                      <input
                        className="a-input"
                        value={merged.listening ?? ''}
                        onChange={(e) =>
                          bufferEdit(row.id, 'listening', e.target.value)
                        }
                        maxLength={256}
                      />
                    </label>
                    <label className="a-field" style={{ marginBottom: 0 }}>
                      <span className="a-muted">在读</span>
                      <input
                        className="a-input"
                        value={merged.reading ?? ''}
                        onChange={(e) =>
                          bufferEdit(row.id, 'reading', e.target.value)
                        }
                        maxLength={256}
                      />
                    </label>
                  </div>
                </div>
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

// 布局 + 开关 + 「当前」条目的高亮描边（其余一律走 admin.css 类）。
const styles = {
  metaGrid: {
    display: 'grid',
    // auto-fit 让移动端 在听 / 在读 / 开关 / 发布 自然堆叠。
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  toggleWrap: { display: 'flex', alignItems: 'center', gap: 6 },
  timeline: { display: 'flex', flexDirection: 'column', gap: 12 },
  panelCurrent: { borderColor: 'var(--acc)' },
  headMeta: { display: 'flex', alignItems: 'center', gap: 10 },
  cardActions: { display: 'flex', gap: 8, alignItems: 'center' },
  previewBox: {
    border: '1px dashed var(--line2)',
    borderRadius: 7,
    padding: '8px 12px',
    minHeight: 60,
    lineHeight: 1.6,
  },
  metaInline: {
    display: 'grid',
    // 桌面 2 列；移动 viewport <440px 时自动塞 1 列。auto-fit 是关键。
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: 8,
    marginTop: 10,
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
