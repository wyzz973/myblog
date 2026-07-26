import { useCallback, useEffect, useState } from 'react';
import { tagsApi } from '../api/tags.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

// 标签管理（2026-07 重设计）。
//
// 交互模型与 Projects.jsx 一致：列表默认是阅读态，一行一个标签；写操作靠
// 「编辑」把该行原地展开成表单，同一时刻只有一行是编辑态。新建走页头按钮，
// 在列表顶部插入一行空白编辑态 —— 页面上不再常驻任何输入框。
//
// 标签跟项目不同的地方是它自带颜色：颜色是数据不是主题，所以色板圆点的
// background 走内联样式，编辑时随取色器即时变化。
const NEW_ROW = '__new__';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;
// 后端只把 color 当字符串存，格式约束在前端。三位简写也放行，交给取色器补全。
const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const DEFAULT_COLOR = '#7dd3a4';

export default function Tags() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // editing: null | '__new__' | 标签 id。draft 是该行的编辑缓冲。
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [savingId, setSavingId] = useState(null);

  const confirm = useConfirm();
  const toast = useToast();

  // Task 62: 行内 slug 校验。保存路径本身有正则与 409 兜底，但用户希望敲的
  // 时候就看到反馈。两类错误：格式不合法、与现有 slug 冲突。
  const slugError = (() => {
    if (editing === null) return null;
    const slug = draft.slug || '';
    if (!slug.trim()) return 'slug 不能为空';
    if (!SLUG_RE.test(slug)) return 'slug 必须是 a-z 0-9 -，长度 2–32';
    const dup = items.some((x) => x.id !== editing && x.slug === slug);
    if (dup) return `slug 与现有标签 “${slug}” 冲突`;
    return null;
  })();
  const colorError =
    editing !== null && !HEX_RE.test(draft.color || '') ? '颜色需要是 #rgb 或 #rrggbb' : null;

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

  function startCreate() {
    setDraft(emptyDraft());
    setEditing(NEW_ROW);
  }

  function startEdit(t) {
    setDraft({ slug: t.slug, name: t.name ?? '', color: t.color || DEFAULT_COLOR });
    setEditing(t.id);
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
    if (slugError || colorError) return undefined;
    if (editing === NEW_ROW) return createTag();
    const row = items.find((t) => t.id === editing);
    if (row) return saveRow(row);
    return undefined;
  }

  async function createTag() {
    setSavingId(NEW_ROW);
    try {
      await tagsApi.create({
        slug: draft.slug.trim(),
        name: draft.name.trim() || draft.slug.trim(),
        color: draft.color,
        sort_order: items.length,
      });
      cancelEdit();
      toast.success('标签已创建');
      load();
    } catch (err) {
      toast.error(`创建失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setSavingId(null);
    }
  }

  // 只提交真正改动过的字段 —— PATCH 语义，排序值归 reorder 管，不在这里碰。
  async function saveRow(row) {
    const next = {
      slug: draft.slug.trim(),
      name: draft.name.trim() || draft.slug.trim(),
      color: draft.color,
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
      const updated = await tagsApi.patch(row.id, partial);
      setItems((prev) => prev.map((t) => (t.id === row.id ? { ...t, ...updated } : t)));
      cancelEdit();
      toast.success('已保存');
    } catch (err) {
      toast.error(`保存失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setSavingId(null);
    }
  }

  async function deleteRow(t) {
    const ok = await confirm({
      title: '删除标签',
      message: `确定删除 “${t.slug}” 吗？`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setSavingId(t.id);
    try {
      await tagsApi.remove(t.id);
      setItems((prev) => prev.filter((x) => x.id !== t.id));
      if (editing === t.id) cancelEdit();
      toast.success(`已删除 ${t.slug}`);
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setSavingId(null);
    }
  }

  async function move(idx, dir) {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = items.slice();
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setItems(next); // optimistic
    try {
      await tagsApi.reorder(next.map((t) => t.id));
    } catch (err) {
      toast.error(`排序失败：${err?.detail || err?.message || '未知错误'}`);
      load();
    }
  }

  const hasRows = items.length > 0;
  const showTable = !loading && !error && (hasRows || editing === NEW_ROW);

  return (
    <div>
      <div style={styles.header}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <SectionHead
            n="02"
            title="标签"
            count={loading ? '加载中…' : `${items.length} 个`}
            lead="标签的颜色会直接用在公开站的文章列表上。"
          />
        </div>
        <button
          type="button"
          className="a-btn primary"
          onClick={startCreate}
          disabled={editing === NEW_ROW}
          data-testid="tags-new"
        >
          ＋ 新建标签
        </button>
      </div>

      {loading && <div className="a-muted">加载标签中…</div>}
      {error && <div className="a-error">{error}</div>}

      {!loading && !error && !hasRows && editing !== NEW_ROW && (
        <div className="a-panel">
          <div className="a-empty">还没有标签 —— 点右上角「＋ 新建标签」添加一个</div>
        </div>
      )}

      {showTable && (
        <div className="a-panel" style={{ overflowX: 'auto' }}>
          <table className="a-table">
            <thead>
              <tr>
                <th>标签</th>
                <th className="c-num" style={{ width: 80 }}>文章数</th>
                <th style={{ textAlign: 'right', width: 240 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {editing === NEW_ROW && (
                <EditorRow
                  isNew
                  draft={draft}
                  slugError={slugError}
                  colorError={colorError}
                  busy={savingId === NEW_ROW}
                  onField={setField}
                  onSubmit={submitForm}
                  onCancel={cancelEdit}
                />
              )}
              {items.map((t, idx) => {
                const busy = savingId === t.id;
                if (editing === t.id) {
                  return (
                    <EditorRow
                      key={t.id}
                      rowId={t.id}
                      draft={draft}
                      slugError={slugError}
                      colorError={colorError}
                      busy={busy}
                      onField={setField}
                      onSubmit={submitForm}
                      onCancel={cancelEdit}
                    />
                  );
                }
                const locked = (t.post_count || 0) > 0;
                return (
                  <tr key={t.id} data-testid={`tag-row-${t.slug}`}>
                    <td>
                      <span style={styles.tagCell}>
                        {/* 颜色是这一行的数据本身，不是主题色，所以内联 */}
                        <span
                          style={{ ...styles.dot, background: t.color }}
                          data-testid={`tag-swatch-${t.slug}`}
                          aria-hidden="true"
                        />
                        <b style={styles.tagName}>{t.name}</b>
                        <span className="a-tag-chip">{t.slug}</span>
                      </span>
                    </td>
                    <td className="c-num" data-testid={`tag-postcount-${t.slug}`}>
                      <span className="a-num">{t.post_count ?? 0}</span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <span className="a-rowactions">
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => move(idx, -1)}
                          disabled={idx === 0 || busy}
                          title="上移"
                          aria-label={`上移 ${t.slug}`}
                          data-testid={`tag-up-${t.slug}`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => move(idx, +1)}
                          disabled={idx === items.length - 1 || busy}
                          title="下移"
                          aria-label={`下移 ${t.slug}`}
                          data-testid={`tag-down-${t.slug}`}
                        >
                          ↓
                        </button>
                        <a
                          href={`/?tag=${encodeURIComponent(t.slug)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="a-btn ghost sm"
                          title="在新标签页查看公开过滤"
                          aria-label={`查看 ${t.slug} 的公开页面`}
                          data-testid={`tag-public-${t.slug}`}
                        >
                          ↗
                        </a>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => startEdit(t)}
                          disabled={busy}
                          aria-label={`编辑 ${t.slug}`}
                          data-testid={`tag-edit-${t.slug}`}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => deleteRow(t)}
                          disabled={busy || locked}
                          title={
                            locked
                              ? `此标签下有 ${t.post_count} 篇文章。请先迁移或删除。`
                              : '删除标签'
                          }
                          aria-label={`删除 ${t.slug}`}
                          data-testid={`tag-delete-${t.slug}`}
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

// 行内编辑器：整行让位给一张紧凑表单。色板圆点跟着取色器实时变色，
// 取色器与十六进制输入框互为镜像 —— 改任意一个，另一个立刻同步。
function EditorRow({ rowId, isNew, draft, slugError, colorError, busy, onField, onSubmit, onCancel }) {
  const key = isNew ? 'new' : rowId;
  const preview = normalizeHex(draft.color);
  return (
    <tr data-testid={isNew ? 'tag-editor-new' : `tag-editor-${rowId}`}>
      <td colSpan={3} style={styles.editorCell}>
        <form onSubmit={onSubmit} style={styles.editorForm}>
          <div style={styles.editorGrid}>
            <div className="a-field" style={styles.field}>
              <label htmlFor="tg-name">显示名</label>
              <input
                id="tg-name"
                className="a-input"
                placeholder="标签名"
                value={draft.name}
                onChange={(e) => onField('name', e.target.value)}
                autoFocus={isNew}
              />
            </div>

            <div className="a-field" style={styles.field}>
              <label htmlFor="tg-slug">slug</label>
              <input
                id="tg-slug"
                className="a-input mono"
                placeholder="my-tag"
                value={draft.slug}
                style={slugError ? styles.inputInvalid : null}
                aria-invalid={slugError ? 'true' : undefined}
                onChange={(e) => onField('slug', e.target.value)}
                data-testid={`tag-slug-input-${key}`}
              />
              {slugError && (
                <div className="hint" style={styles.inlineError} data-testid={`tag-slug-error-${key}`}>
                  {slugError}
                </div>
              )}
            </div>

            <div className="a-field" style={styles.field}>
              <label htmlFor="tg-color">颜色</label>
              <div style={styles.colorRow}>
                <span
                  style={{ ...styles.dot, ...styles.dotLg, background: preview }}
                  data-testid="tag-color-preview"
                  aria-hidden="true"
                />
                <input
                  id="tg-color"
                  type="color"
                  className="a-input"
                  style={styles.colorInput}
                  value={preview}
                  aria-label="取色器"
                  onChange={(e) => onField('color', e.target.value)}
                  data-testid={`tag-color-input-${key}`}
                />
                <input
                  className="a-input mono"
                  value={draft.color}
                  aria-label="颜色十六进制值"
                  style={colorError ? styles.inputInvalid : null}
                  aria-invalid={colorError ? 'true' : undefined}
                  onChange={(e) => onField('color', e.target.value)}
                  data-testid={`tag-hex-input-${key}`}
                />
              </div>
              {colorError && (
                <div className="hint" style={styles.inlineError} data-testid={`tag-color-error-${key}`}>
                  {colorError}
                </div>
              )}
            </div>
          </div>

          <div style={styles.editorFoot}>
            <button
              type="button"
              className="a-btn sm"
              onClick={onCancel}
              disabled={busy}
              data-testid="tag-cancel"
            >
              取消
            </button>
            <button
              type="submit"
              className="a-btn primary sm"
              disabled={busy || !!slugError || !!colorError}
              data-testid={`tag-save-${key}`}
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
  return { slug: '', name: '', color: DEFAULT_COLOR };
}

// input[type=color] 只认六位小写十六进制：三位简写要展开，非法值退回默认色，
// 否则浏览器会静默把取色器打成黑色，看上去像是刚才那一笔把颜色改没了。
function normalizeHex(value) {
  const v = (value || '').trim();
  if (!HEX_RE.test(v)) return DEFAULT_COLOR;
  if (v.length === 4) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toLowerCase();
  }
  return v.toLowerCase();
}

// 只剩布局与色板小圆点（设计系统尚无对应类），颜色一律取 admin.css 令牌。
const styles = {
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    flexWrap: 'wrap',
  },
  tagCell: { display: 'inline-flex', alignItems: 'center', gap: 10, minWidth: 0 },
  tagName: { fontWeight: 500 },
  dot: {
    display: 'inline-block',
    width: 10,
    height: 10,
    borderRadius: '50%',
    flex: 'none',
    // 深色标签在深色地面上会消失，补一圈极淡的描边给它一个边界
    boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.18)',
  },
  dotLg: { width: 16, height: 16, borderRadius: 5 },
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
  colorRow: { display: 'flex', alignItems: 'center', gap: 8 },
  colorInput: { width: 44, height: 32, padding: 2, flex: 'none', cursor: 'pointer' },
  inputInvalid: { borderColor: 'var(--red)' },
  inlineError: { color: 'var(--red)', fontSize: 11 },
  editorFoot: { display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
};
