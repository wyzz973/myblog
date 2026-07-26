// 媒体网格卡片 —— 「媒体」页与 MediaPicker 弹层共用同一张卡。
// 视觉规则:图铺满卡片(4:3 裁切),文件名/尺寸/大小压进底部渐变浮层,
// 平时完全让位给画面,悬停或聚焦才淡入。
//
// 样式写在组件里而不是 admin.css:这几条规则只服务媒体网格,而且
// 悬停浮层、选中态需要真正的 CSS 伪类(内联 style 做不到)。颜色一律
// 取 admin.css 的令牌;浮层里的文字压在图片上,用固定的高对比白。

export const MEDIA_GRID_CSS = `
.mg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 12px;
}
.mg-grid.compact { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
.mg-card {
  position: relative;
  background: var(--bg1);
  border: 1px solid var(--line);
  border-radius: 10px;
  overflow: hidden;
  transition: opacity 0.15s ease, border-color 0.15s, transform 0.15s, box-shadow 0.15s;
}
.mg-card.is-dim { opacity: 0.5; }
.mg-card.is-dim:hover { opacity: 1; }
/* 选中态压过 .a-lift 的悬停抬升:选中的卡是「按下去」的,不是浮起来的 */
.mg-card.is-sel,
.mg-card.is-sel:hover {
  border-color: var(--acc);
  box-shadow: 0 0 0 2px var(--acc-dim);
  transform: scale(0.97);
  opacity: 1;
}
.mg-open {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: zoom-in;
}
.mg-card.pickable .mg-open { cursor: pointer; }
.mg-thumb {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  background: var(--bg2);
}
.mg-file {
  display: grid;
  place-items: center;
  aspect-ratio: 4 / 3;
  background: var(--bg2);
  font-family: var(--mono);
  font-size: 11px;
  color: var(--ink3);
}
.mg-shade {
  position: absolute;
  inset: auto 0 0 0;
  padding: 28px 11px 9px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  text-align: left;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.15s ease;
  background: linear-gradient(
    to top,
    rgba(6, 7, 10, 0.94),
    rgba(6, 7, 10, 0.6) 52%,
    rgba(6, 7, 10, 0)
  );
}
.mg-card:hover .mg-shade,
.mg-card:focus-within .mg-shade { opacity: 1; }
.mg-name {
  font-size: 12px;
  line-height: 1.5;
  color: #f3f4f7;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mg-meta {
  font-family: var(--mono);
  font-size: 10px;
  line-height: 1.5;
  color: rgba(240, 242, 246, 0.62);
  font-variant-numeric: tabular-nums;
}
/* 复选框:悬停/聚焦才出现;一旦进入选择模式(网格 data-picking)全部常显 */
.mg-cb {
  position: absolute;
  left: 9px;
  top: 9px;
  z-index: 2;
  background: rgba(9, 11, 15, 0.5);
  border-color: rgba(255, 255, 255, 0.55);
  opacity: 0;
  transition: opacity 0.15s ease;
}
.mg-card:hover .mg-cb,
.mg-card:focus-within .mg-cb,
.mg-grid[data-picking="true"] .mg-cb { opacity: 1; }
.mg-corner { position: absolute; right: 9px; top: 9px; z-index: 2; }
/* 触屏没有悬停这一步:信息与复选框直接常显 */
@media (hover: none) {
  .mg-shade, .mg-cb { opacity: 1; }
}

/* 页顶的一条窄提示 —— 平时拖放区只占这一行 */
.mg-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 13px;
  margin-bottom: 14px;
  border: 1px dashed var(--line2);
  border-radius: 8px;
  font-size: 12px;
  color: var(--ink3);
}
/* 拖进页面时整页接管:虚线 accent 边框 + 一句「松开上传」 */
.mg-veil {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: color-mix(in oklab, var(--bg0) 72%, transparent);
  backdrop-filter: blur(3px);
}
.mg-veil-frame {
  position: absolute;
  inset: 16px;
  border: 2px dashed var(--acc);
  border-radius: 16px;
  display: grid;
  place-items: center;
}

/* 灯箱 */
.mg-lightbox {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 4vh 3vw;
  background: color-mix(in oklab, #000 76%, transparent);
  backdrop-filter: blur(6px);
}
.mg-lb-panel {
  width: min(1080px, 96vw);
  max-height: 90vh;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 330px;
  background: var(--bg1);
  border: 1px solid var(--line2);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 24px 90px rgba(0, 0, 0, 0.6);
  font-family: var(--sans);
}
.mg-lb-stage {
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 260px;
  padding: 20px;
  background: #07080b;
}
.mg-lb-stage img {
  display: block;
  max-width: 100%;
  max-height: 70vh;
  object-fit: contain;
}
.mg-lb-rail {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--line);
}
.mg-lb-body {
  flex: 1;
  overflow: auto;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.mg-lb-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 11px 16px;
  border-top: 1px solid var(--line);
}
@media (max-width: 860px) {
  .mg-lb-panel { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .mg-lb-rail { border-left: none; border-top: 1px solid var(--line); }
  .mg-lb-stage { padding: 12px; min-height: 0; }
  .mg-lb-stage img { max-height: 34vh; }
}
@media (prefers-reduced-motion: reduce) {
  .mg-card, .mg-shade, .mg-cb { transition: none !important; }
}
`;

export function MediaGridStyles() {
  return <style data-testid="media-grid-css">{MEDIA_GRID_CSS}</style>;
}

// 一张卡。onToggle 为空时不渲染复选框(MediaPicker 用不到批量选择);
// corner 用来放右上角徽标,目前只有 picker 的「当前」。
export function MediaCard({
  item,
  src,
  onOpen,
  openLabel,
  openTitle,
  openTestId,
  openAttrs,
  cardTestId,
  pickable = false,
  selected = false,
  dimmed = false,
  onToggle,
  cbLabel,
  cbTestId,
  corner,
}) {
  const isImage = (item.mime_type || '').startsWith('image/');
  const dims = item.width && item.height ? `${item.width}×${item.height}` : null;
  const cls = [
    'mg-card',
    'a-lift',
    pickable ? 'pickable' : '',
    selected ? 'is-sel' : '',
    dimmed ? 'is-dim' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      data-testid={cardTestId}
      data-selected={onToggle ? (selected ? 'true' : 'false') : undefined}
    >
      <button
        type="button"
        className="mg-open"
        onClick={onOpen}
        aria-label={openLabel}
        title={openTitle}
        data-testid={openTestId}
        {...openAttrs}
      >
        {isImage ? (
          <img className="mg-thumb" src={src} alt={item.alt || item.filename} loading="lazy" />
        ) : (
          <span className="mg-file">{item.mime_type || 'file'}</span>
        )}
        <span className="mg-shade">
          <span className="mg-name">{item.filename}</span>
          <span className="mg-meta">
            {[dims, fmtBytes(item.size)].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      {onToggle && (
        <button
          type="button"
          className={`a-cb mg-cb${selected ? ' on' : ''}`}
          onClick={onToggle}
          aria-label={cbLabel}
          aria-pressed={selected}
          data-testid={cbTestId}
        />
      )}
      {corner && <span className="mg-corner">{corner}</span>}
    </div>
  );
}

export function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(2)}MB`;
}
