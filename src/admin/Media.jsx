import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiMedia, mediaUrl } from '../api/media.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from './dates.js';

export default function Media() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 详情弹层打开的那一项（单选）;批量选择用 picked,两者互不影响。
  const [detailId, setDetailId] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [uploading, setUploading] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [uploadFails, setUploadFails] = useState([]);
  const confirm = useConfirm();
  const toast = useToast();
  const fileRef = useRef(null);
  const dropRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiMedia.list();
      setItems(Array.isArray(data) ? data : []);
      setError(null);
    } catch (err) {
      setError(err?.detail || err?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const detail = useMemo(
    () => items.find((m) => m.id === detailId) || null,
    [items, detailId],
  );

  // 列表刷新后丢弃已消失的选中项，避免 bulkbar 计数与实际不符。
  useEffect(() => {
    setPicked((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(items.map((m) => m.id));
      const next = new Set([...prev].filter((id) => alive.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  async function handleUpload(filesList) {
    const files = Array.from(filesList || []);
    if (files.length === 0) return;
    setUploading(true);
    setUploadFails([]);
    try {
      const res = await apiMedia.upload(files);
      const okCount = (res?.ok || []).length;
      const fails = res?.failed || [];
      setUploadFails(fails);
      if (fails.length) {
        toast.error(`已上传 ${okCount}/${files.length},${fails.length} 个失败`);
      } else {
        toast.success(`已上传 ${okCount}/${files.length}`);
      }
      await refresh();
    } catch (err) {
      setError(err?.detail || err?.message || '上传失败');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function onPickFiles() {
    fileRef.current?.click();
  }

  function onFileInput(e) {
    if (e.target.files && e.target.files.length) handleUpload(e.target.files);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer?.files?.length) handleUpload(e.dataTransfer.files);
  }
  function onDragOver(e) {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  }
  function onDragLeave(e) {
    e.preventDefault();
    if (e.target === dropRef.current) setDragActive(false);
  }

  function toggleOne(id) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setPicked((prev) =>
      prev.size === items.length ? new Set() : new Set(items.map((m) => m.id)),
    );
  }

  async function onSaveAlt(id, alt) {
    try {
      const updated = await apiMedia.patch(id, { alt });
      setItems((prev) => prev.map((m) => (m.id === id ? updated : m)));
      toast.success('alt 已保存');
    } catch (err) {
      toast.error(`保存失败:${err?.detail || err?.message}`);
    }
  }

  async function onDelete(id) {
    const ok = await confirm({
      title: '删除媒体',
      message: '确定删除这个媒体文件吗?此操作不可撤销。',
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiMedia.remove(id);
      setItems((prev) => prev.filter((m) => m.id !== id));
      if (detailId === id) setDetailId(null);
      toast.success('已删除');
    } catch (err) {
      // 409 conflict — surface the readable list of blockers.
      if (err?.status === 409 && typeof err.detail === 'object' && err.detail) {
        const parts = [];
        if (err.detail.avatar) parts.push('用作头像');
        if (err.detail.posts?.length) {
          parts.push(`${err.detail.posts.length} 篇文章 (${err.detail.posts.join(', ')})`);
        }
        toast.error(`删除被拒:${parts.join('、') || '仍被引用'}`);
      } else {
        toast.error(`删除失败:${err?.detail || err?.message}`);
      }
    }
  }

  async function onBulkDelete() {
    const ids = [...picked];
    if (ids.length === 0) return;
    const ok = await confirm({
      title: '批量删除媒体',
      message: `确定删除选中的 ${ids.length} 个媒体文件吗?此操作不可撤销；仍被文章或头像引用的文件会被跳过。`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await apiMedia.bulkDelete(ids);
      const deleted = res?.deleted || [];
      const skipped = res?.skipped || [];
      const referenced = skipped.filter((s) => s?.reason === 'referenced');
      if (deleted.length > 0) toast.success(`已删除 ${deleted.length} 项`);
      // not_found 说明别处已经删掉了，对用户不是新信息 —— 静默。
      if (referenced.length > 0) {
        toast.error(`${referenced.length} 项被文章或头像引用，未删除`);
      }
      if (deleted.length === 0 && referenced.length === 0) {
        toast.info('没有文件被删除');
      }
      setPicked(new Set());
      if (detailId != null && deleted.includes(detailId)) setDetailId(null);
      await refresh();
    } catch (err) {
      toast.error(`批量删除失败:${err?.detail || err?.message}`);
    } finally {
      setBulkBusy(false);
    }
  }

  function onCopy(item) {
    const url = mediaUrl(item);
    try {
      navigator.clipboard?.writeText(url);
      toast.success('链接已复制');
    } catch {
      toast.error('复制失败');
    }
  }

  const allOn = items.length > 0 && picked.size === items.length;
  const someOn = picked.size > 0 && !allOn;

  return (
    <div>
      <SectionHead
        n="02"
        title="媒体"
        count={`${items.length} 个文件`}
        lead="上传图片并管理 alt 文本"
      />

      <div className="a-toolbar">
        {items.length > 0 && (
          <>
            <button
              type="button"
              className={`a-cb${allOn ? ' on' : someOn ? ' mixed' : ''}`}
              onClick={toggleAll}
              aria-label={allOn ? '取消全选' : '全选'}
              aria-pressed={allOn}
              data-testid="media-select-all"
            />
            <span className="a-muted">全选</span>
          </>
        )}
        <span className="spacer" />
        <button
          type="button"
          className="a-btn primary"
          onClick={onPickFiles}
          disabled={uploading}
          data-testid="media-upload"
        >
          {uploading ? '上传中…' : '上传'}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={onFileInput}
        />
      </div>

      <div
        ref={dropRef}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className="a-panel"
        data-testid="media-dropzone"
        data-drag={dragActive ? 'true' : 'false'}
        style={{ marginBottom: 16 }}
      >
        <div className="a-panel-body" style={{ textAlign: 'center' }}>
          {dragActive ? (
            <span className="a-pill ok">
              <i />
              松开即可上传
            </span>
          ) : (
            <span className="a-muted">把图片拖到这里，或点右上角「上传」</span>
          )}
        </div>
      </div>

      {uploadFails.length > 0 && (
        <div className="a-error" style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 6 }}>上传失败</div>
          {uploadFails.map((f, i) => (
            <div
              key={i}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
            >
              <span>{f.filename}</span>
              <span className="a-muted">{f.error}</span>
            </div>
          ))}
        </div>
      )}

      {loading && <div className="a-empty">加载媒体中…</div>}
      {error && <div className="a-error">错误:{error}</div>}
      {!loading && !error && items.length === 0 && (
        <div className="a-panel" data-testid="media-empty">
          <div className="a-panel-body" style={{ textAlign: 'center', padding: '36px 20px' }}>
            <div style={{ marginBottom: 8 }}>媒体库还是空的</div>
            <div className="a-muted">
              点右上角 <span className="a-kbd">上传</span> 或把图片拖到上面的区域，文章里就能用{' '}
              <span className="a-num">::image{`{id="…"}`}::</span> 引用了。
            </div>
            <div className="a-muted" style={{ marginTop: 6 }}>
              支持 png / jpg / webp / svg;上传后可在每张图上加 alt 文案。
            </div>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            gap: 12,
          }}
        >
          {items.map((m) => (
            <Tile
              key={m.id}
              item={m}
              selected={picked.has(m.id)}
              // 选择模式下未选中的项淡出，让选中集一眼可读。
              dimmed={picked.size > 0 && !picked.has(m.id)}
              onOpen={() => setDetailId(m.id)}
              onToggle={() => toggleOne(m.id)}
            />
          ))}
        </div>
      )}

      {picked.size > 0 && (
        <div className="a-bulkbar" data-testid="media-bulkbar">
          <span>
            已选 <span className="count">{picked.size}</span> 项
          </span>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm danger"
            onClick={onBulkDelete}
            disabled={bulkBusy}
            data-testid="media-bulk-delete"
          >
            {bulkBusy ? '删除中…' : '删除'}
          </button>
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={() => setPicked(new Set())}
            data-testid="media-bulk-cancel"
          >
            取消
          </button>
        </div>
      )}

      {detail && (
        <DetailModal
          item={detail}
          onClose={() => setDetailId(null)}
          onSaveAlt={onSaveAlt}
          onDelete={onDelete}
          onCopy={onCopy}
        />
      )}
    </div>
  );
}

function Tile({ item, selected, dimmed, onOpen, onToggle }) {
  const isImage = (item.mime_type || '').startsWith('image/');
  return (
    <div
      className="a-panel"
      data-testid={`media-item-${item.id}`}
      data-selected={selected ? 'true' : 'false'}
      style={{
        display: 'flex',
        flexDirection: 'column',
        opacity: dimmed ? 0.5 : 1,
      }}
    >
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          className="a-btn ghost"
          onClick={onOpen}
          aria-label={`查看 ${item.filename}`}
          style={{ display: 'block', padding: 0, width: '100%' }}
        >
          <div
            style={{
              aspectRatio: '4 / 3',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {isImage ? (
              <img
                src={mediaUrl(item)}
                alt={item.alt || item.filename}
                loading="lazy"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <span className="a-muted">{item.mime_type || 'file'}</span>
            )}
          </div>
        </button>
        <button
          type="button"
          className={`a-cb${selected ? ' on' : ''}`}
          onClick={onToggle}
          aria-label={selected ? `取消选择 ${item.filename}` : `选择 ${item.filename}`}
          aria-pressed={selected}
          data-testid={`media-cb-${item.id}`}
          style={{ position: 'absolute', left: 9, top: 9 }}
        />
      </div>
      <div
        style={{
          padding: '9px 11px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          minWidth: 0,
        }}
      >
        <span
          title={item.filename}
          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {item.filename}
        </span>
        <span className="a-muted a-num">
          {fmtBytes(item.size)}
          {item.width && item.height ? ` · ${item.width}×${item.height}` : ''}
        </span>
      </div>
    </div>
  );
}

function DetailModal({ item, onClose, onSaveAlt, onDelete, onCopy }) {
  const [alt, setAlt] = useState(item.alt || '');
  const [saving, setSaving] = useState(false);
  // referenced_by is fetched lazily on open; null = loading, then {posts, avatar}.
  const [refs, setRefs] = useState(null);

  // When the item changes (selecting another), reset local alt and refetch refs.
  useEffect(() => {
    setAlt(item.alt || '');
  }, [item.id, item.alt]);

  useEffect(() => {
    let cancelled = false;
    setRefs(null);
    apiMedia.get(item.id).then((full) => {
      if (cancelled) return;
      setRefs(full?.referenced_by || { posts: [], avatar: false });
    }).catch(() => {
      if (!cancelled) setRefs({ posts: [], avatar: false });
    });
    return () => { cancelled = true; };
  }, [item.id]);

  const blocked = refs && (refs.posts.length > 0 || refs.avatar);
  const blockerHint = !refs
    ? '加载引用…'
    : blocked
      ? `仍被引用，无法删除:${[
          refs.avatar ? '用作头像' : null,
          refs.posts.length > 0 ? `${refs.posts.length} 篇文章` : null,
        ].filter(Boolean).join('、')}`
      : null;

  async function save() {
    setSaving(true);
    try {
      await onSaveAlt(item.id, alt);
    } finally {
      setSaving(false);
    }
  }

  const dirty = (alt || '') !== (item.alt || '');
  const isImage = (item.mime_type || '').startsWith('image/');

  return (
    <div
      className="palette-bg"
      data-testid="media-detail"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={modalPanel}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="a-panel-head">
          <b>
            媒体 <span className="a-num">#{item.id}</span>
          </b>
          <button type="button" className="a-btn sm ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div
          className="a-panel-body"
          style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 180,
              overflow: 'hidden',
            }}
          >
            {isImage ? (
              <img
                src={mediaUrl(item)}
                alt={item.alt || ''}
                style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain' }}
              />
            ) : (
              <span className="a-muted">{item.mime_type || 'file'}</span>
            )}
          </div>

          <dl
            style={{
              margin: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 10,
            }}
          >
            <Fact k="文件名" v={item.filename} />
            <Fact k="类型" v={item.mime_type} />
            <Fact k="大小" v={fmtBytes(item.size)} num />
            <Fact
              k="尺寸"
              v={item.width && item.height ? `${item.width}×${item.height}` : '—'}
              num
            />
            <Fact k="上传时间" v={fmtDate(item.created_at)} num />
            <Fact k="URL" v={item.url} num />
          </dl>

          <div className="a-field" style={{ marginBottom: 0 }}>
            <label htmlFor="media-alt">alt 文本</label>
            <textarea
              id="media-alt"
              className="a-textarea"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              maxLength={512}
              rows={3}
              placeholder="描述这张图片，供读屏软件使用…"
            />
            <span className="hint a-num">{alt.length}/512</span>
          </div>

          {refs && (
            <div
              data-testid="media-refs"
              style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
            >
              <div className="a-muted">被引用于</div>
              {!refs.posts.length && !refs.avatar && (
                <div className="a-muted">未在任何文章或头像中引用</div>
              )}
              {refs.avatar && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="a-pill neutral">
                    <i />
                    头像
                  </span>
                  <span>当前用作站点头像</span>
                </div>
              )}
              {refs.posts.map((pid) => (
                <div key={pid} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="a-pill neutral">
                    <i />
                    文章
                  </span>
                  <span className="a-num" data-testid={`media-ref-${pid}`}>
                    {pid}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <hr className="a-divider" style={{ margin: 0 }} />
        <div style={{ padding: '13px 18px', display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="a-btn sm" onClick={() => onCopy(item)}>
            复制链接
          </button>
          <button
            type="button"
            className="a-btn sm danger"
            onClick={() => onDelete(item.id)}
            disabled={!!blocked}
            title={blockerHint || ''}
            data-testid="media-delete"
            data-blocked={blocked ? 'true' : undefined}
          >
            删除
          </button>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="a-btn sm primary"
            onClick={save}
            disabled={!dirty || saving}
          >
            {saving ? '保存中…' : '保存 alt'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Fact({ k, v, num }) {
  return (
    <div style={{ minWidth: 0 }}>
      <dt className="a-muted">{k}</dt>
      <dd
        className={num ? 'a-num' : undefined}
        style={{
          margin: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {v == null || v === '' ? '—' : v}
      </dd>
    </div>
  );
}

function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(2)}MB`;
}

function fmtDate(s) {
  if (!s) return '—';
  try {
    return isoDateTime(s);
  } catch {
    return String(s);
  }
}

// 弹层外壳:admin.css 目前没有 modal 类，沿用 ui/ConfirmModal 的令牌内联写法。
const modalPanel = {
  width: 'min(720px, 94vw)',
  maxHeight: '78vh',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--bg1)',
  border: '1px solid var(--line2)',
  borderRadius: 10,
  boxShadow: '0 20px 80px rgba(0, 0, 0, 0.6)',
  overflow: 'hidden',
  fontFamily: 'var(--sans)',
};
