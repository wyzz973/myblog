// Shared image-only media picker. Used by the Posts editor's
// 插入图片 button (Task 12) and could be reused by Profile/SiteIdentity
// avatar pickers later — kept generic with a single onPick callback.
//
// 网格卡片与「媒体」页共用 MediaTile：同样的 4:3 裁切与悬停信息浮层，
// 只是没有复选框、灯箱和删除。

import { useEffect, useState } from 'react';
import { apiMedia, mediaUrl } from '../api/media.js';
import { MediaCard, MediaGridStyles } from './MediaTile.jsx';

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
      <MediaGridStyles />
      <div
        role="dialog"
        aria-modal="true"
        className="a-modal-panel"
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
            <div className="mg-grid compact">
              {items.map((m) => {
                const active = current != null && m.id === current;
                return (
                  <MediaCard
                    key={m.id}
                    item={m}
                    src={mediaUrl(m)}
                    pickable
                    selected={active}
                    onOpen={() => onPick(m)}
                    openLabel={`选择 ${m.filename}`}
                    openTitle={`${m.filename} · ${m.alt || '无 alt'}`}
                    openTestId={`media-tile-${m.id}`}
                    openAttrs={{ 'data-active': active ? 'true' : 'false' }}
                    corner={
                      active ? (
                        <span className="a-pill ok">
                          <i />
                          当前
                        </span>
                      ) : null
                    }
                  />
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
