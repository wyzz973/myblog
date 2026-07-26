import { useCallback, useEffect, useState } from 'react';
import { tagsApi } from '../api/tags.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;
const DEFAULT_NEW = { slug: '', name: '', color: '#7dd3a4', sort_order: 0 };

export default function Tags() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editingDraft, setEditingDraft] = useState(null);
  const [newDraft, setNewDraft] = useState(null); // null when not creating
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  // Task 62: 行内 slug 校验。saveEdit 已经做正则与 409 兜底，但用户希望
  // 在输入时就看到反馈，避免敲完一长串才被弹错。两类错误：格式不合法、
  // 与现有 slug 冲突。
  const editSlugError = (() => {
    if (!editingDraft) return null;
    const slug = editingDraft.slug || '';
    if (!slug.trim()) return 'slug 不能为空';
    if (!SLUG_RE.test(slug)) return 'slug 必须是 a-z 0-9 -，长度 2–32';
    const dup = items.some((x) => x.id !== editingId && x.slug === slug);
    if (dup) return `slug 与现有标签 "${slug}" 冲突`;
    return null;
  })();

  const load = useCallback(() => {
    let mounted = true;
    setLoading(true);
    tagsApi
      .list()
      .then((rows) => {
        if (!mounted) return;
        setItems(rows || []);
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || 'failed to load');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const cleanup = load();
    return cleanup;
  }, [load]);

  function startEdit(t) {
    setEditingId(t.id);
    setEditingDraft({ slug: t.slug, name: t.name, color: t.color, sort_order: t.sort_order });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditingDraft(null);
  }

  async function saveEdit() {
    if (!editingDraft) return;
    if (!SLUG_RE.test(editingDraft.slug)) {
      toast.error('slug 必须匹配 ^[a-z0-9][a-z0-9-]{1,31}$');
      return;
    }
    setBusy(true);
    try {
      await tagsApi.patch(editingId, editingDraft);
      setEditingId(null);
      setEditingDraft(null);
      toast.success('已保存');
      load();
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(t) {
    const ok = await confirm({
      title: '删除标签',
      message: `确定删除 “${t.slug}” 吗？`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await tagsApi.remove(t.id);
      toast.success(`已删除 ${t.slug}`);
      load();
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  }

  async function createNew() {
    if (!newDraft) return;
    if (!SLUG_RE.test(newDraft.slug)) {
      toast.error('slug 必须匹配 ^[a-z0-9][a-z0-9-]{1,31}$');
      return;
    }
    setBusy(true);
    try {
      await tagsApi.create(newDraft);
      setNewDraft(null);
      toast.success('标签已创建');
      load();
    } catch (err) {
      toast.error(`创建失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  }

  async function move(idx, dir) {
    const ni = idx + dir;
    if (ni < 0 || ni >= items.length) return;
    const next = items.slice();
    [next[idx], next[ni]] = [next[ni], next[idx]];
    setItems(next); // optimistic
    try {
      await tagsApi.reorder(next.map((t) => t.id));
    } catch (err) {
      toast.error(`排序失败：${err?.detail || err?.message || '未知错误'}`);
      load();
    }
  }

  return (
    <div>
      <div style={styles.header}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <SectionHead
            n="02"
            title="标签"
            count={loading ? '加载中…' : `${items.length} 个标签`}
          />
        </div>
        {!newDraft && (
          <button
            type="button"
            className="a-btn primary"
            onClick={() => setNewDraft({ ...DEFAULT_NEW })}
          >
            新建标签
          </button>
        )}
      </div>

      {error && <div className="a-error" style={{ marginBottom: 14 }}>{error}</div>}

      {newDraft && (
        <div className="a-panel" style={{ marginBottom: 14 }}>
          <div className="a-panel-head"><b>新建标签</b></div>
          <div className="a-panel-body">
            <div style={styles.fieldGrid}>
              <Field label="slug">
                <input
                  className="a-input mono"
                  value={newDraft.slug}
                  onChange={(e) => setNewDraft({ ...newDraft, slug: e.target.value })}
                  placeholder="my-tag"
                />
              </Field>
              <Field label="显示名">
                <input
                  className="a-input"
                  value={newDraft.name}
                  onChange={(e) => setNewDraft({ ...newDraft, name: e.target.value })}
                  placeholder="标签名"
                />
              </Field>
              <Field label="颜色">
                <input
                  type="color"
                  className="a-input"
                  style={styles.colorInput}
                  value={newDraft.color}
                  onChange={(e) => setNewDraft({ ...newDraft, color: e.target.value })}
                />
              </Field>
              <Field label="排序值">
                <input
                  type="number"
                  className="a-input mono"
                  value={newDraft.sort_order}
                  onChange={(e) =>
                    setNewDraft({ ...newDraft, sort_order: Number(e.target.value) || 0 })
                  }
                />
              </Field>
            </div>
            <div style={styles.rowBtns}>
              <button
                type="button"
                className="a-btn"
                onClick={() => setNewDraft(null)}
                disabled={busy}
              >
                取消
              </button>
              <button
                type="button"
                className="a-btn primary"
                onClick={createNew}
                disabled={busy}
              >
                {busy ? '创建中…' : '创建'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="a-panel">
        <table className="a-table">
          <thead>
            <tr>
              <th style={{ width: 80 }}>顺序</th>
              <th>slug</th>
              <th>显示名</th>
              <th>颜色</th>
              <th style={{ width: 90 }}>排序值</th>
              <th className="c-num" style={{ width: 70 }}>文章数</th>
              <th style={{ textAlign: 'right' }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && !loading && (
              <tr>
                <td colSpan={7}>
                  <div className="a-empty">还没有标签</div>
                </td>
              </tr>
            )}
            {items.map((t, idx) => {
              const isEditing = editingId === t.id;
              return (
                <tr key={t.id}>
                  <td>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="a-btn sm"
                        onClick={() => move(idx, -1)}
                        disabled={idx === 0 || busy}
                        title="上移"
                        aria-label={`上移 ${t.slug}`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="a-btn sm"
                        onClick={() => move(idx, +1)}
                        disabled={idx === items.length - 1 || busy}
                        title="下移"
                        aria-label={`下移 ${t.slug}`}
                      >
                        ↓
                      </button>
                    </div>
                  </td>
                  <td>
                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <input
                          className="a-input mono"
                          style={editSlugError ? { borderColor: 'var(--red)' } : null}
                          value={editingDraft.slug}
                          onChange={(e) =>
                            setEditingDraft({ ...editingDraft, slug: e.target.value })
                          }
                          data-testid={`tag-slug-input-${t.id}`}
                        />
                        {editSlugError && (
                          <div
                            className="a-error"
                            style={{ border: 'none', background: 'none', padding: 0 }}
                            data-testid={`tag-slug-error-${t.id}`}
                          >
                            {editSlugError}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="a-num">{t.slug}</span>
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <input
                        className="a-input"
                        value={editingDraft.name}
                        onChange={(e) =>
                          setEditingDraft({ ...editingDraft, name: e.target.value })
                        }
                      />
                    ) : (
                      t.name
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <input
                        type="color"
                        className="a-input"
                        style={styles.colorInput}
                        value={editingDraft.color}
                        onChange={(e) =>
                          setEditingDraft({ ...editingDraft, color: e.target.value })
                        }
                      />
                    ) : (
                      <span style={styles.swatchRow}>
                        <span style={{ ...styles.swatch, background: t.color }} />
                        <span className="a-num">{t.color}</span>
                      </span>
                    )}
                  </td>
                  <td>
                    {isEditing ? (
                      <input
                        type="number"
                        className="a-input mono"
                        value={editingDraft.sort_order}
                        onChange={(e) =>
                          setEditingDraft({
                            ...editingDraft,
                            sort_order: Number(e.target.value) || 0,
                          })
                        }
                      />
                    ) : (
                      <span className="a-num">{t.sort_order}</span>
                    )}
                  </td>
                  <td className="c-num" data-testid={`tag-postcount-${t.slug}`}>
                    <span className="a-num">{t.post_count ?? 0}</span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            className="a-btn sm"
                            onClick={cancelEdit}
                            disabled={busy}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="a-btn sm primary"
                            onClick={saveEdit}
                            disabled={busy || !!editSlugError}
                            data-testid={`tag-save-${t.id}`}
                          >
                            保存
                          </button>
                        </>
                      ) : (
                        <>
                          <a
                            href={`/?tag=${encodeURIComponent(t.slug)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="a-btn sm"
                            title="在新标签页查看公开过滤"
                            data-testid={`tag-public-${t.slug}`}
                          >
                            ↗
                          </a>
                          <button
                            type="button"
                            className="a-btn sm"
                            onClick={() => startEdit(t)}
                            disabled={busy}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="a-btn sm danger"
                            onClick={() => onDelete(t)}
                            disabled={busy || (t.post_count || 0) > 0}
                            title={
                              (t.post_count || 0) > 0
                                ? `此标签下有 ${t.post_count} 篇文章。请先迁移或删除。`
                                : '删除标签'
                            }
                            data-testid={`tag-delete-${t.slug}`}
                          >
                            删除
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    // a-field 的 label 样式挂在直接子 label 上，这里外层已经是 label，
    // 所以字段名用 a-muted 取同一档灰度。
    <label className="a-field">
      <span className="a-muted">{label}</span>
      {children}
    </label>
  );
}

// 只剩布局与色板小方块（没有对应的公共类）。
const styles = {
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  fieldGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: 10,
  },
  colorInput: { height: 32, padding: 2 },
  rowBtns: { display: 'flex', justifyContent: 'flex-end', marginTop: 10, gap: 8 },
  swatchRow: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  swatch: {
    display: 'inline-block',
    width: 16,
    height: 16,
    borderRadius: 4,
    border: '1px solid var(--line2)',
  },
};
