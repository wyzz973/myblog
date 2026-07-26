// Shared image-only media picker. Used by the Posts editor's
// 插入图片 button (Task 12) and could be reused by Profile/SiteIdentity
// avatar pickers later — kept generic with a single onPick callback.

import { useEffect, useState } from 'react';
import { apiMedia, mediaUrl } from '../api/media.js';

export default function MediaPicker({
  open,
  onPick,
  onClose,
  title = '选择图片',
  filterImagesOnly = true,
  current = null,
}) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    setItems(null);
    setError(null);
    apiMedia
      .list({ limit: 200 })
      .then((rows) => {
        if (!mounted) return;
        const filtered = filterImagesOnly
          ? (rows || []).filter(
              (m) => typeof m.mime_type === 'string' && m.mime_type.startsWith('image/'),
            )
          : rows || [];
        setItems(filtered);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载失败');
      });
    return () => {
      mounted = false;
    };
  }, [open, filterImagesOnly]);

  if (!open) return null;

  return (
    <div
      className="palette-bg"
      data-testid="media-picker"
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
          <b>{title}</b>
          <button type="button" className="a-btn sm ghost" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="a-panel-body" style={{ overflow: 'auto', flex: 1 }}>
          {items === null && !error && <div className="a-empty">加载图片中…</div>}
          {error && <div className="a-error">错误:{error}</div>}
          {items && items.length === 0 && (
            <div className="a-empty">媒体库还没有图片 —— 请先在「媒体」上传。</div>
          )}
          {items && items.length > 0 && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                gap: 10,
              }}
            >
              {items.map((m) => {
                const active = current != null && m.id === current;
                return (
                  <div key={m.id} style={{ position: 'relative', minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => onPick(m)}
                      className="a-btn"
                      title={`${m.filename} · ${m.alt || '无 alt'}`}
                      data-testid={`media-tile-${m.id}`}
                      data-active={active ? 'true' : 'false'}
                      style={{
                        display: 'block',
                        padding: 0,
                        width: '100%',
                        overflow: 'hidden',
                        textAlign: 'left',
                      }}
                    >
                      <img
                        src={mediaUrl(m)}
                        alt={m.alt || m.filename}
                        style={{
                          display: 'block',
                          width: '100%',
                          aspectRatio: '1 / 1',
                          objectFit: 'cover',
                        }}
                      />
                      <span
                        className="a-muted"
                        style={{
                          display: 'block',
                          padding: '5px 8px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {m.filename}
                      </span>
                    </button>
                    {active && (
                      <span
                        className="a-pill ok"
                        style={{ position: 'absolute', left: 8, top: 8 }}
                      >
                        <i />
                        当前
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <hr className="a-divider" style={{ margin: 0 }} />
        <div style={{ padding: '13px 18px', display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ flex: 1 }} />
          <button type="button" className="a-btn sm" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

// 弹层外壳:admin.css 目前没有 modal 类，沿用 ui/ConfirmModal 的令牌内联写法。
const modalPanel = {
  width: 'min(720px, 94vw)',
  maxHeight: '80vh',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--bg1)',
  border: '1px solid var(--line2)',
  borderRadius: 10,
  boxShadow: '0 20px 80px rgba(0, 0, 0, 0.6)',
  overflow: 'hidden',
  fontFamily: 'var(--sans)',
};
