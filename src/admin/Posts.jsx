import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { postsApi } from '../api/posts.js';
import PostEditor from './PostEditor.jsx';
import { shouldIgnoreEvent } from './keyboardShortcuts.js';
import useSyncedSearchParams from './useSyncedSearchParams.js';
import { intParser } from './searchParamsState.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

const STATUS_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'published', label: '已发布' },
  { key: 'draft', label: '草稿' },
  { key: 'scheduled', label: '定时' },
];

// 状态列 / 筛选 chip 共用一份文案与配色映射（a-pill 的三个变体）。
const STATUS_META = {
  published: { cls: 'ok', label: '已发布' },
  draft: { cls: 'draft', label: '草稿' },
  scheduled: { cls: 'sched', label: '定时' },
};

const COUNTED_STATUSES = ['published', 'draft', 'scheduled'];

const BULK_LABEL = {
  publish: '发布',
  draft: '转为草稿',
  delete: '删除',
};

const PAGE_SIZE_OPTIONS = [20, 50, 100];

// querystring schema — kept module-level so the hook's deps stay stable.
const URL_SCHEMA = [
  { key: 'status', defaultValue: 'all' },
  { key: 'q', defaultValue: '' },
  { key: 'page', defaultValue: 1, parse: intParser(1, 1) },
  { key: 'pageSize', defaultValue: 20, parse: intParser(1, 20) },
];

export default function Posts() {
  const [filters, setFilters] = useSyncedSearchParams(URL_SCHEMA);
  const { status: statusFilter, q, page, pageSize } = filters;
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | "__new__" | id
  const [reloadTick, setReloadTick] = useState(0);
  const [focusedIdx, setFocusedIdx] = useState(-1);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const rowRefs = useRef([]);
  // 只有 j/k 触发的移动才把 DOM 焦点搬到行上（鼠标划过不该画焦点框）。
  const keyboardMoveRef = useRef(false);

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  // Side-door for ⌘K: the command palette navigates here with
  // `state.editPost` set to either an id or "__new__". We pop it once and
  // clear the state so a Back/Forward doesn't re-open the editor.
  // Preserve the current querystring so URL-synced filters survive.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const want = location.state?.editPost;
    if (!want) return;
    setEditing(want);
    navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: null },
    );
  }, [location, navigate]);

  useEffect(() => {
    if (editing !== null) return;
    let mounted = true;
    setLoading(true);
    postsApi
      .list({
        status: statusFilter === 'all' ? undefined : statusFilter,
        q: q.trim() || undefined,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      })
      .then((res) => {
        if (!mounted) return;
        setItems(res.items || []);
        setTotal(res.total ?? (res.items || []).length);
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
  }, [statusFilter, q, editing, reloadTick, pageSize, page]);

  // chip 上的计数:后端没有聚合端点，用三个 limit=1 的探测请求换 total,
  // 「全部」= 三者之和（状态取值封闭）。搜索词参与统计，所以筛选前就能
  // 看出「这批结果里有几篇还是草稿」。
  useEffect(() => {
    if (editing !== null) return undefined;
    let mounted = true;
    const term = q.trim() || undefined;
    Promise.all(
      COUNTED_STATUSES.map((s) =>
        postsApi
          .list({ status: s, q: term, limit: 1 })
          .then((r) => r?.total ?? 0)
          .catch(() => 0),
      ),
    ).then(([published, draft, scheduled]) => {
      if (!mounted) return;
      setCounts({
        published,
        draft,
        scheduled,
        all: published + draft + scheduled,
      });
    });
    return () => {
      mounted = false;
    };
  }, [q, editing, reloadTick]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const onPage = useCallback(
    (n) => setFilters({ page: Math.min(Math.max(1, n), totalPages) }),
    [setFilters, totalPages],
  );

  // Reset row focus + selection whenever the visible item set changes.
  useEffect(() => {
    setFocusedIdx(items.length > 0 ? 0 : -1);
    setSelected(new Set());
  }, [items]);

  // j/k row navigation, Enter / e edit, n new. Listener detaches while
  // editing (PostEditor is rendered instead) or while a global suppress
  // surface (palette / modal / help) is mounted — `shouldIgnoreEvent`
  // covers both via its DOM probe.
  useEffect(() => {
    if (editing !== null) return undefined;
    function onKey(e) {
      if (shouldIgnoreEvent(e)) return;
      if (e.key === 'j') {
        e.preventDefault();
        keyboardMoveRef.current = true;
        setFocusedIdx((i) => Math.min((items.length || 1) - 1, i + 1));
      } else if (e.key === 'k') {
        e.preventDefault();
        keyboardMoveRef.current = true;
        setFocusedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' || e.key === 'e') {
        const row = items[focusedIdx];
        if (!row) return;
        e.preventDefault();
        setEditing(row.id);
      } else if (e.key === 'n') {
        e.preventDefault();
        setEditing('__new__');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, items, focusedIdx]);

  // Scroll the focused row into view if the user moved past the
  // viewport via j/k. 键盘移动时顺带把 DOM 焦点交给行，焦点环由
  // `.admin-shell :focus-visible` 统一绘制。
  useEffect(() => {
    const el = rowRefs.current[focusedIdx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
    if (keyboardMoveRef.current) {
      keyboardMoveRef.current = false;
      el?.focus?.();
    }
  }, [focusedIdx]);

  const confirm = useConfirm();
  const toast = useToast();

  async function onDelete(id) {
    const ok = await confirm({
      title: '删除文章',
      message: `确定删除 “${id}” 吗？此操作不可撤销。`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    try {
      await postsApi.remove(id);
      toast.success(`已删除 ${id}`);
      reload();
    } catch (err) {
      toast.error(`删除失败：${err?.detail || err?.message || '未知错误'}`);
    }
  }

  const selectedIds = items.filter((p) => selected.has(p.id)).map((p) => p.id);
  const allOn = items.length > 0 && selectedIds.length === items.length;
  const someOn = selectedIds.length > 0 && !allOn;

  function toggleOne(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (
      prev.size >= items.length && items.every((p) => prev.has(p.id))
        ? new Set()
        : new Set(items.map((p) => p.id))
    ));
  }

  async function runBulk(action) {
    const ids = selectedIds;
    if (ids.length === 0) return;
    if (action === 'delete') {
      const ok = await confirm({
        title: '批量删除文章',
        message: `确定删除选中的 ${ids.length} 篇文章吗?此操作不可撤销。`,
        confirmLabel: '删除',
        destructive: true,
      });
      if (!ok) return;
    }
    setBulkBusy(true);
    try {
      const res = await postsApi.bulk(ids, action);
      const affected = typeof res?.affected === 'number' ? res.affected : ids.length;
      toast.success(`已${BULK_LABEL[action]} ${affected} 篇`);
      setSelected(new Set());
      reload();
    } catch (err) {
      toast.error(`批量${BULK_LABEL[action]}失败：${err?.detail || err?.message || '未知错误'}`);
    } finally {
      setBulkBusy(false);
    }
  }

  if (editing !== null) {
    return (
      <PostEditor
        id={editing === '__new__' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
    );
  }

  return (
    <div>
      <SectionHead
        n="02"
        title="文章"
        count={loading ? '载入中…' : `${total} 篇`}
      />

      {bulkOpen && (
        <BulkUploadModal
          onClose={() => setBulkOpen(false)}
          onDone={() => { setBulkOpen(false); reload(); }}
        />
      )}

      <div className="a-toolbar">
        <div className="a-search">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.6-3.6" />
          </svg>
          <input
            type="search"
            placeholder="搜索标题或正文…"
            value={q}
            onChange={(e) => setFilters({ q: e.target.value, page: 1 })}
            aria-label="搜索文章"
            data-testid="posts-search"
          />
        </div>
        {STATUS_FILTERS.map((f) => {
          const active = f.key === statusFilter;
          const n = counts?.[f.key];
          return (
            <button
              key={f.key}
              type="button"
              className={`a-chip${active ? ' on' : ''}`}
              aria-pressed={active}
              onClick={() => setFilters({ status: f.key, page: 1 })}
              data-testid={`filter-${f.key}`}
            >
              {f.label}
              {typeof n === 'number' && <span className="a-num">{n}</span>}
            </button>
          );
        })}
        <span className="spacer" />
        <ExportTarButton />
        <button
          type="button"
          className="a-btn sm"
          onClick={() => setBulkOpen(true)}
          data-testid="posts-bulk-upload"
        >
          批量导入
        </button>
        <button
          type="button"
          className="a-btn primary"
          onClick={() => setEditing('__new__')}
          data-testid="posts-new"
        >
          新建文章
          <span className="a-kbd">n</span>
        </button>
      </div>

      {error && <div className="a-error">{error}</div>}

      <div className="a-muted" data-testid="posts-kbd-hint" style={{ marginBottom: 8 }}>
        <span className="a-kbd">j</span> / <span className="a-kbd">k</span> 行间移动 ·{' '}
        <span className="a-kbd">Enter</span> / <span className="a-kbd">e</span> 编辑 ·{' '}
        <span className="a-kbd">n</span> 新建
      </div>

      {!error && (
        <div className="a-panel" style={{ overflowX: 'auto' }}>
          <table className="a-table">
            <thead>
              <tr>
                <th style={{ width: 34 }}>
                  <button
                    type="button"
                    className={`a-cb${allOn ? ' on' : someOn ? ' mixed' : ''}`}
                    role="checkbox"
                    aria-checked={allOn ? 'true' : someOn ? 'mixed' : 'false'}
                    aria-label="全选本页文章"
                    onClick={toggleAll}
                    data-testid="select-all"
                  />
                </th>
                <th>序号</th>
                <th>标题</th>
                <th>标签</th>
                <th>日期</th>
                <th>语言</th>
                <th>阅读</th>
                <th>状态</th>
                <th className="c-num">点赞</th>
                <th className="c-num">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && !loading && (
                <tr>
                  <td colSpan={10} className="a-empty">
                    暂无文章
                  </td>
                </tr>
              )}
              {items.map((p, idx) => {
                const on = selected.has(p.id);
                return (
                  <tr
                    key={p.id}
                    ref={(el) => { rowRefs.current[idx] = el; }}
                    tabIndex={-1}
                    data-testid={`post-row-${idx}`}
                    data-focused={idx === focusedIdx ? 'true' : undefined}
                    className={on ? 'selected' : undefined}
                    onMouseEnter={() => setFocusedIdx(idx)}
                  >
                    <td>
                      <button
                        type="button"
                        className={`a-cb${on ? ' on' : ''}`}
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`选择 ${p.title}`}
                        onClick={() => toggleOne(p.id)}
                        data-testid={`select-${p.id}`}
                      />
                    </td>
                    <td className="a-num">{p.n || '—'}</td>
                    <td className="t-title" style={{ minWidth: 240 }}>
                      <b>{p.title}</b>
                      {p.subtitle && <span>{p.subtitle}</span>}
                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span className="a-num">{p.id}</span>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          title="复制 id 到剪贴板"
                          aria-label={`复制 ${p.id}`}
                          data-testid={`copy-id-${p.id}`}
                          onClick={async (e) => {
                            e.stopPropagation();
                            try {
                              await navigator.clipboard.writeText(p.id);
                              toast.success(`已复制 ${p.id}`);
                            } catch {
                              toast.error('复制失败');
                            }
                          }}
                        >
                          ⧉
                        </button>
                      </span>
                    </td>
                    <td>
                      <span className="a-tag-chip">{p.tag}</span>
                    </td>
                    <td className="a-num">{p.date}</td>
                    <td className="a-num">{p.lang}</td>
                    <td className="a-num">{p.read || '—'}</td>
                    <td data-testid={`status-${p.id}`}>
                      <StatusPill status={p.status} />
                    </td>
                    <td className="c-num a-num" data-testid={`likes-${p.id}`}>
                      {typeof p.likes === 'number' ? p.likes : 0}
                    </td>
                    <td className="c-num" style={{ whiteSpace: 'nowrap' }}>
                      <span className="a-rowactions">
                        <a
                          href={`/p/${encodeURIComponent(p.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="a-btn ghost sm"
                          title="在新标签页打开公开页"
                          data-testid={`public-link-${p.id}`}
                        >
                          ↗
                        </a>
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => setEditing(p.id)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="a-btn ghost sm"
                          onClick={() => onDelete(p.id)}
                          aria-label={`删除 ${p.title}`}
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

      {selectedIds.length > 0 && (
        <div className="a-bulkbar" data-testid="posts-bulkbar">
          <span>
            已选 <span className="count" data-testid="bulk-count">{selectedIds.length}</span> 篇
          </span>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm"
            disabled={bulkBusy}
            onClick={() => runBulk('publish')}
            data-testid="bulk-publish"
          >
            发布
          </button>
          <button
            type="button"
            className="a-btn sm"
            disabled={bulkBusy}
            onClick={() => runBulk('draft')}
            data-testid="bulk-draft"
          >
            设为草稿
          </button>
          <button
            type="button"
            className="a-btn sm danger"
            disabled={bulkBusy}
            onClick={() => runBulk('delete')}
            data-testid="bulk-delete"
          >
            删除
          </button>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={() => setSelected(new Set())}
            data-testid="bulk-cancel"
          >
            取消
          </button>
        </div>
      )}

      {!error && total > 0 && (
        <div className="a-toolbar" style={{ marginTop: 16, marginBottom: 0 }}>
          <span className="a-muted">
            第 <span className="a-num">{page}</span> / <span className="a-num">{totalPages}</span> 页
            {' · '}本页 <span className="a-num">{items.length}</span> 篇，共{' '}
            <span className="a-num">{total}</span> 篇
          </span>
          <span className="spacer" />
          <label
            className="a-muted"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            每页
            <select
              className="a-select"
              style={{ width: 'auto' }}
              value={pageSize}
              onChange={(e) => setFilters({ pageSize: Number(e.target.value), page: 1 })}
              aria-label="每页条数"
            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="a-btn sm"
            onClick={() => onPage(page - 1)}
            disabled={page <= 1 || loading}
          >
            ← 上一页
          </button>
          <button
            type="button"
            className="a-btn sm"
            onClick={() => onPage(page + 1)}
            disabled={page >= totalPages || loading}
          >
            下一页 →
          </button>
        </div>
      )}
    </div>
  );
}

// Task 51: 生命周期状态用色点 + 文字双编码，不靠颜色单独承载信息。
// 未知 / null 落到 neutral,状态列永远不会渲染成空格子。
function StatusPill({ status }) {
  const meta = STATUS_META[status] || { cls: 'neutral', label: status || '—' };
  return (
    <span className={`a-pill ${meta.cls}`}>
      <i />
      {meta.label}
    </span>
  );
}

// Task 42: download every post as a tar archive — backup / migration tool.
// Pairs with the bulk-upload import; archive entries round-trip through
// /posts/upload exactly.
function ExportTarButton() {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function onClick() {
    setBusy(true);
    try {
      const { filename } = await postsApi.downloadTar();
      toast.success(`已导出 ${filename}`);
    } catch (e) {
      toast.error(`导出失败：${e?.detail || e?.message || '未知错误'}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      className="a-btn sm"
      onClick={onClick}
      disabled={busy}
      data-testid="posts-export-tar"
    >
      {busy ? '导出中…' : '导出 tar'}
    </button>
  );
}

// Task 30: bulk upload of .md files. Drag-drop or file picker; per-file
// row with status icon. Posts the multipart batch via postsApi.bulkUpload
// and renders the structured response (which contains per-file ok/error).
function BulkUploadModal({ onClose, onDone }) {
  const [files, setFiles] = useState([]);
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  function pickFiles(list) {
    const accepted = Array.from(list || [])
      .filter((f) => /\.(md|markdown)$/i.test(f.name))
      .slice(0, 20);
    setFiles(accepted);
    setResults(null);
  }

  async function onUpload() {
    if (!files.length) return;
    setBusy(true);
    try {
      const res = await postsApi.bulkUpload(files, { overwrite });
      setResults(res);
    } catch (err) {
      setResults({
        results: files.map((f) => ({
          file: f.name,
          ok: false,
          detail: err?.detail || err?.message || '上传失败',
        })),
        summary: { total: files.length, ok: 0, failed: files.length },
      });
    } finally {
      setBusy(false);
    }
  }

  function close() {
    if (results && results.summary?.ok > 0) onDone?.();
    else onClose?.();
  }

  return (
    <div
      className="palette-bg"
      data-testid="bulk-upload-modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="a-panel"
        style={bulk.shell}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <header className="a-panel-head">
          <b>批量导入文章</b>
          <button type="button" onClick={close} className="a-btn ghost sm" aria-label="关闭">×</button>
        </header>
        <div className="a-panel-body" style={bulk.body}>
          <div
            className="a-empty"
            style={{ ...bulk.drop, ...(drag ? bulk.dropActive : null) }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              pickFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            data-testid="bulk-upload-drop"
          >
            {files.length === 0
              ? '拖入 .md 文件，或点此选择（最多 20 个）'
              : `已选 ${files.length} 个文件`}
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".md,.markdown"
              onChange={(e) => pickFiles(e.target.files)}
              style={{ display: 'none' }}
            />
          </div>

          {files.length > 0 && (
            <ul style={bulk.fileList} data-testid="bulk-upload-files">
              {files.map((f, i) => {
                const r = results?.results?.find((x) => x.file === f.name);
                return (
                  <li
                    key={`${f.name}-${i}`}
                    style={bulk.fileRow}
                    data-testid={`bulk-file-${i}`}
                    data-status={r ? (r.ok ? 'ok' : 'err') : 'pending'}
                  >
                    <span className={`a-pill ${r ? (r.ok ? 'ok' : 'danger') : 'neutral'}`}>
                      <i />
                      {r ? (r.ok ? '成功' : '失败') : '待传'}
                    </span>
                    <span className="a-num" style={bulk.fileName}>{f.name}</span>
                    <span className="a-muted">
                      {r
                        ? r.ok
                          ? `→ ${r.post?.id}`
                          : (r.detail || `HTTP ${r.status}`)
                        : `${(f.size / 1024).toFixed(1)} KB`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <label className="a-muted" style={bulk.opt}>
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
            />
            <span>遇到同名 id 时覆盖（否则报 already exists）</span>
          </label>

          {results && (
            <div className="a-muted" data-testid="bulk-upload-summary">
              共 <span className="a-num">{results.summary.total}</span> 个 · 成功{' '}
              <span className="a-num">{results.summary.ok}</span> · 失败{' '}
              <span className="a-num">{results.summary.failed}</span>
            </div>
          )}
        </div>
        <footer className="a-panel-head" style={bulk.foot}>
          <button type="button" onClick={close} className="a-btn sm">
            {results && results.summary.ok > 0 ? '完成' : '取消'}
          </button>
          <button
            type="button"
            onClick={onUpload}
            disabled={busy || !files.length || (results && results.summary.failed === 0)}
            className="a-btn primary sm"
            data-testid="bulk-upload-submit"
          >
            {busy ? '上传中…' : '开始上传'}
          </button>
        </footer>
      </div>
    </div>
  );
}

// 仅布局（尺寸/排布）。颜色、字体、圆角全部由 a-* 类承担；拖放区的虚线
// 边框设计系统里还没有对应类，先用令牌内联，待 admin.css 补 .a-dropzone。
const bulk = {
  shell: {
    width: 'min(640px, 92vw)',
    maxHeight: '82vh',
    display: 'flex',
    flexDirection: 'column',
  },
  body: { overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10 },
  drop: {
    border: '1px dashed var(--line2)',
    borderRadius: 10,
    padding: '24px 16px',
    cursor: 'pointer',
  },
  dropActive: { borderColor: 'var(--acc)' },
  fileList: {
    listStyle: 'none',
    padding: 0,
    margin: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    maxHeight: 240,
    overflow: 'auto',
  },
  fileRow: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr auto',
    gap: 8,
    alignItems: 'center',
  },
  fileName: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  opt: { display: 'flex', alignItems: 'center', gap: 6 },
  foot: { justifyContent: 'flex-end' },
};
