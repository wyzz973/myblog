// /admin/site is now the theme-only page (PRD §5.2 rename — site
// identity moved to /admin/site-identity in Task 6). Replaces the
// freeform oklch text inputs with a swatch-based picker that emits
// canonical oklch() and a live preview pane mirroring the public hero.

import { useEffect, useMemo, useState } from 'react';
import { apiSite } from '../api/site.js';
import { formatOklch, parseOklch, THEME_DEFAULTS } from './oklch.js';
import SectionHead from './ui/SectionHead.jsx';

const THEME_FIELDS = [
  { key: 'accent_color', label: '主色', hint: '品牌主色 —— 按钮、圆点、焦点环' },
  { key: 'accent2_color', label: '辅色', hint: '次级强调色（如琥珀色标签）' },
  { key: 'violet_color', label: '紫色', hint: '#ai / #ml 标签的色调' },
  { key: 'danger_color', label: '危险色', hint: '破坏性操作、错误边框' },
];

function norm(v) {
  if (v == null) return '';
  return String(v);
}

export default function Site() {
  const [theme, setTheme] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiSite
      .getTheme()
      .then((t) => {
        if (!mounted) return;
        setTheme(t);
        setDraft({ ...t });
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const dirty = useMemo(() => {
    if (!theme || !draft) return false;
    return THEME_FIELDS.some((f) => norm(theme[f.key]) !== norm(draft[f.key]));
  }, [theme, draft]);

  function setField(k, v) {
    setDraft((d) => ({ ...d, [k]: v }));
  }

  function resetField(k) {
    setField(k, THEME_DEFAULTS[k] || '');
  }

  async function save(e) {
    e?.preventDefault?.();
    if (!draft || !dirty) return;
    setSaving(true);
    try {
      const patch = {};
      for (const f of THEME_FIELDS) {
        if (norm(theme[f.key]) !== norm(draft[f.key])) {
          patch[f.key] = draft[f.key] === '' ? null : draft[f.key];
        }
      }
      const updated = await apiSite.putTheme(patch);
      setTheme(updated);
      setDraft({ ...updated });
      setToast('已保存');
    } catch (err) {
      setToast(`错误:${err?.detail || err.message}`);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="a-empty">正在加载主题…</div>;
  if (error) return <div className="a-error">错误:{error}</div>;
  if (!draft) return <div className="a-empty">暂无数据</div>;

  return (
    <div data-testid="theme-page">
      <SectionHead
        title="主题"
        lead="调整公开站点的 OKLCH 颜色变量。每个色相用 L / C / H 滑块控制，也可直接粘贴 oklch() 字符串；预览块实时反映改动。"
      />

      <form onSubmit={save}>
        <section className="a-panel" style={{ marginBottom: 14 }}>
          <div className="a-panel-head">
            <b>颜色</b>
            <span className="a-muted a-num">PUT /theme</span>
          </div>
          <div className="a-panel-body" style={{ display: 'grid', gap: 14 }}>
            {THEME_FIELDS.map((f) => (
              <ColorRow
                key={f.key}
                field={f}
                value={draft[f.key] ?? ''}
                onChange={(v) => setField(f.key, v)}
                onReset={() => resetField(f.key)}
                isDefault={draft[f.key] === THEME_DEFAULTS[f.key]}
              />
            ))}
          </div>
        </section>

        <ThemePreview theme={draft} />

        <div style={actionRowStyle}>
          <button
            type="submit"
            className="a-btn primary"
            disabled={saving || !dirty}
            data-testid="save-theme-btn"
          >
            {saving ? '保存中…' : '保存'}
          </button>
          <button
            type="button"
            className="a-btn"
            disabled={saving || !dirty}
            onClick={() => setDraft({ ...theme })}
          >
            重置改动
          </button>
          <span className="a-muted">
            {dirty ? '有未保存的更改' : '已与后端一致'}
          </span>
        </div>
      </form>

      {toast && (
        <div className="a-panel" style={toastStyle}>{toast}</div>
      )}
    </div>
  );
}

function ColorRow({ field, value, onChange, onReset, isDefault }) {
  const parsed = parseOklch(value) || { l: 70, c: 0.15, h: 200 };

  function setLCH(next) {
    onChange(formatOklch(next));
  }

  return (
    <div style={colorRowStyle} data-testid={`color-${field.key}`}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <b style={{ fontSize: 13, fontWeight: 500 }}>{field.label}</b>
        <span className="a-muted">{field.hint}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
        <div
          style={{ ...swatchStyle, background: value || 'transparent' }}
          aria-hidden
          data-testid={`swatch-${field.key}`}
        />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Slider
            label="L"
            min={0}
            max={100}
            step={1}
            value={parsed.l}
            onChange={(l) => setLCH({ ...parsed, l })}
            suffix="%"
            testid={`slider-l-${field.key}`}
          />
          <Slider
            label="C"
            min={0}
            max={0.4}
            step={0.005}
            value={parsed.c}
            onChange={(c) => setLCH({ ...parsed, c })}
            decimals={3}
            testid={`slider-c-${field.key}`}
          />
          <Slider
            label="H"
            min={0}
            max={360}
            step={1}
            value={parsed.h}
            onChange={(h) => setLCH({ ...parsed, h })}
            suffix="°"
            testid={`slider-h-${field.key}`}
          />
          <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <input
              type="text"
              className="a-input mono"
              value={value ?? ''}
              style={{ flex: 1 }}
              onChange={(e) => onChange(e.target.value)}
              placeholder="oklch(72% 0.18 295)"
              data-testid={`raw-${field.key}`}
              spellCheck={false}
            />
            <button
              type="button"
              onClick={onReset}
              className="a-btn sm"
              disabled={isDefault}
              title={isDefault ? '已是默认' : '重置为默认值'}
              data-testid={`reset-${field.key}`}
            >
              默认
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Slider({ label, min, max, step, value, onChange, suffix = '', decimals = 0, testid }) {
  const display = decimals > 0 ? Number(value).toFixed(decimals) : Math.round(value);
  return (
    <label style={sliderRowStyle}>
      <span className="a-num" style={{ color: 'var(--ink2)' }}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--acc)' }}
        data-testid={testid}
      />
      <span className="a-num a-muted" style={{ textAlign: 'right' }}>{display}{suffix}</span>
    </label>
  );
}

function ThemePreview({ theme }) {
  // Apply the candidate values via inline CSS variables so the preview
  // pane reflects edits without touching the global stylesheet.
  const previewVars = {
    '--accent': theme.accent_color || THEME_DEFAULTS.accent_color,
    '--accent-2': theme.accent2_color || THEME_DEFAULTS.accent2_color,
    '--violet': theme.violet_color || THEME_DEFAULTS.violet_color,
    '--danger': theme.danger_color || THEME_DEFAULTS.danger_color,
  };
  return (
    <section className="a-panel" style={{ marginBottom: 14 }} data-testid="theme-preview">
      <div className="a-panel-head">
        <b>预览</b>
        <span className="a-muted">对照公开站 hero / button 样式</span>
      </div>
      <div className="a-panel-body">
        <div style={{ ...previewBoxStyle, ...previewVars }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={previewDotStyle} />
            <b style={{ fontSize: 13, fontWeight: 600 }}>myblog</b>
            <span className="a-muted">预览主题</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={previewBtnAccentStyle}>主按钮</button>
            <button type="button" style={previewBtnAccent2Style}>次要</button>
            <span className="a-num" style={previewTagVioletStyle}>#ai</span>
            <button type="button" style={previewBtnDangerStyle}>危险</button>
          </div>
        </div>
      </div>
    </section>
  );
}

const actionRowStyle = { display: 'flex', alignItems: 'center', gap: 10, padding: '4px 0 14px' };
const colorRowStyle = {
  border: '1px dashed var(--line2)',
  borderRadius: 8,
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};
const swatchStyle = {
  width: 64,
  height: 64,
  borderRadius: 8,
  border: '1px solid var(--line2)',
  flexShrink: 0,
};
const sliderRowStyle = {
  display: 'grid',
  gridTemplateColumns: '20px 1fr 60px',
  alignItems: 'center',
  gap: 10,
};
const previewBoxStyle = {
  padding: 18,
  background: 'var(--bg0)',
  borderRadius: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};
const previewDotStyle = {
  width: 10,
  height: 10,
  borderRadius: 999,
  background: 'var(--accent)',
  boxShadow: '0 0 10px color-mix(in oklab, var(--accent) 40%, transparent)',
};
const previewBtnAccentStyle = {
  background: 'var(--accent)',
  color: 'var(--bg0)',
  border: 0,
  padding: '6px 12px',
  borderRadius: 7,
  fontFamily: 'inherit',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};
const previewBtnAccent2Style = {
  background: 'transparent',
  color: 'var(--accent-2)',
  border: '1px solid color-mix(in oklab, var(--accent-2) 40%, transparent)',
  padding: '5px 11px',
  borderRadius: 7,
  fontFamily: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
};
const previewTagVioletStyle = {
  color: 'var(--violet)',
  background: 'color-mix(in oklab, var(--violet) 14%, transparent)',
  border: '1px solid color-mix(in oklab, var(--violet) 40%, transparent)',
  fontSize: 11,
  padding: '3px 8px',
  borderRadius: 999,
};
const previewBtnDangerStyle = {
  background: 'transparent',
  color: 'var(--danger)',
  border: '1px solid color-mix(in oklab, var(--danger) 60%, transparent)',
  padding: '5px 11px',
  borderRadius: 7,
  fontFamily: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
};
const toastStyle = {
  position: 'fixed',
  bottom: 44,
  right: 20,
  padding: '10px 14px',
  fontSize: 13,
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
  zIndex: 60,
};
