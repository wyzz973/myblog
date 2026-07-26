import { useEffect } from 'react';

// Shared dialog used by `useConfirm()`. Visual language matches the
// existing palette / draft-banner surfaces (var(--bg-2), var(--line)).
// `state` is null when no confirm is pending — render nothing in that
// case so we never paint an empty backdrop.
export default function ConfirmModal({ state, onConfirm, onCancel }) {
  useEffect(() => {
    if (!state) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [state, onConfirm, onCancel]);

  if (!state) return null;

  const { title, message, confirmLabel, cancelLabel, destructive } = state;

  return (
    <div
      className="palette-bg"
      data-testid="confirm-modal"
      data-shortcut-suppress="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="a-modal-panel"
        style={panelStyle}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div style={headerStyle}>
          <span style={titleStyle}>{title}</span>
          <button type="button" onClick={onCancel} style={closeStyle} aria-label="关闭">
            ×
          </button>
        </div>
        {message && <div style={bodyStyle}>{message}</div>}
        <div style={footerStyle}>
          <button
            type="button"
            onClick={onCancel}
            className="a-btn sm"
            data-testid="confirm-cancel"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`a-btn sm ${destructive ? 'danger' : 'primary'}`}
            data-testid="confirm-ok"
            autoFocus
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const panelStyle = {
  width: 'min(440px, 92vw)',
  background: 'var(--bg1, var(--bg-2))',
  border: '1px solid var(--line2, var(--line-2))',
  borderRadius: 10,
  boxShadow: '0 20px 80px rgba(0,0,0,0.6)',
  overflow: 'hidden',
  fontFamily: 'var(--sans, inherit)',
};
const headerStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '14px 18px',
  borderBottom: '1px solid var(--line)',
};
const titleStyle = { fontSize: 14, fontWeight: 600, color: 'var(--ink, var(--fg))' };
const closeStyle = {
  background: 'transparent',
  border: 0,
  fontSize: 18,
  color: 'var(--fg-3)',
  cursor: 'pointer',
  padding: 0,
  width: 22,
  height: 22,
  lineHeight: 1,
};
const bodyStyle = {
  padding: '14px 18px',
  fontSize: 13,
  color: 'var(--ink2, var(--fg-2))',
  lineHeight: 1.65,
};
const footerStyle = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  padding: '12px 18px',
  borderTop: '1px solid var(--line)',
};
