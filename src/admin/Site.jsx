// /admin/site is now the theme-only page (PRD §5.2 rename — site
// identity moved to /admin/site-identity in Task 6). Replaces the
// freeform oklch text inputs with a swatch-based picker that emits
// canonical oklch() and a live preview pane mirroring the public hero.
//
// 2026-07 重设计:颜色是这一页的主角。顶部一条主题预览条用当前四色
// 渲染样例元素,下面每个颜色项 = 大色板 + 名称 + 十六进制 + 原生取色器
// + OKLCH 精调。存储格式仍是 oklch() 字符串(后端 String(32)),十六进制
// 只是入口 —— 输入后立即换算回 oklch 再落库。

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

// 结构性 CSS:栅格、原生取色器的外观复位。颜色值本身是数据,走内联。
const LAYOUT_CSS = `
.th-row { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 16px; align-items: start; }
.th-row + .th-row { border-top: 1px solid var(--line); margin-top: 16px; padding-top: 16px; }
.th-swatch {
  width: 56px; height: 56px;
  border-radius: 50%;
  border: 1px solid var(--line2);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.05);
}
.th-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.th-color {
  width: 40px; height: 32px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--bg1);
  cursor: pointer;
  flex: none;
}
.th-color::-webkit-color-swatch-wrapper { padding: 0; }
.th-color::-webkit-color-swatch { border: none; border-radius: 4px; }
.th-color::-moz-color-swatch { border: none; border-radius: 4px; }
.th-sliders {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 8px 20px;
  margin-top: 10px;
}
.th-bar-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
`;

function norm(v) {
  if (v == null) return '';
  return String(v);
}

// ── OKLCH ⇄ sRGB(Björn Ottosson 的 Oklab 矩阵)────────────────────
// 十六进制是有损入口:sRGB 之外的色域会被夹到边界,所以只在用户主动
// 用取色器/hex 输入时才回写,滑块和 oklch 原文保持无损。
function srgbFromLinear(v) {
  const x = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(x * 255)));
}
function linearFromSrgb(v) {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function oklchToHex(str) {
  const p = parseOklch(str);
  if (!p) return null;
  const L = p.l / 100;
  const a = p.c * Math.cos((p.h * Math.PI) / 180);
  const b = p.c * Math.sin((p.h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const hex = [r, g, bl].map((c) => srgbFromLinear(c).toString(16).padStart(2, '0')).join('');
  return `#${hex}`;
}

export function hexToOklch(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => linearFromSrgb(parseInt(full.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  // 比 formatOklch 多留两位:滑块的 3 位小数够用,但十六进制入口必须
  // 无损往返 —— 色相取整会让 #ff0000 存成 #ff0003 那种「我明明粘对了」。
  const c = round(Math.hypot(A, B), 4);
  const hue = c === 0 ? 0 : round(h < 0 ? h + 360 : h, 2);
  return `oklch(${round(L * 100, 2)}% ${c} ${hue})`;
}

function round(n, decimals) {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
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

  const changed = useMemo(() => {
    if (!theme || !draft) return [];
    return THEME_FIELDS.filter((f) => norm(theme[f.key]) !== norm(draft[f.key]));
  }, [theme, draft]);
  const dirty = changed.length > 0;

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
      for (const f of changed) {
        patch[f.key] = draft[f.key] === '' ? null : draft[f.key];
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
      <style>{LAYOUT_CSS}</style>
      <SectionHead
        title="主题"
        lead="公开站点的四个 OKLCH 颜色变量。可以直接粘十六进制、用系统取色器，或用 L / C / H 精调；上方预览条实时反映改动。"
      />

      <form onSubmit={save} className="a-stack">
        <ThemePreview theme={draft} />

        <section className="a-panel">
          <div className="a-panel-head">
            <b>颜色</b>
            <span className="a-muted a-num">PUT /theme</span>
          </div>
          <div className="a-panel-body">
            {THEME_FIELDS.map((f) => (
              <ColorRow
                key={f.key}
                field={f}
                value={draft[f.key] ?? ''}
                onChange={(v) => setField(f.key, v)}
                onReset={() => resetField(f.key)}
                isDefault={draft[f.key] === THEME_DEFAULTS[f.key]}
                isChanged={norm(theme?.[f.key]) !== norm(draft[f.key])}
              />
            ))}
          </div>
        </section>

        <div className="a-bulkbar" data-testid="save-bar">
          <span className={dirty ? 'count' : 'a-muted'}>
            {dirty ? `${changed.length} 个颜色待保存` : '已与后端一致'}
          </span>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm"
            disabled={saving || !dirty}
            onClick={() => setDraft({ ...theme })}
          >
            重置改动
          </button>
          <button
            type="submit"
            className={`a-btn sm${dirty ? ' primary' : ''}`}
            disabled={saving || !dirty}
            data-testid="save-theme-btn"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>

      {toast && (
        <div className="a-panel" style={toastStyle}>{toast}</div>
      )}
    </div>
  );
}

function ColorRow({ field, value, onChange, onReset, isDefault, isChanged }) {
  const parsed = parseOklch(value) || { l: 70, c: 0.15, h: 200 };
  const hex = oklchToHex(value) || '#000000';
  // hex 输入是自由文本(要能删到一半),所以留一份本地草稿;上游值一变
  // (滑块、重置、保存回填)就同步回来。
  const [hexDraft, setHexDraft] = useState(hex);
  useEffect(() => { setHexDraft(hex); }, [hex]);

  function setLCH(next) {
    onChange(formatOklch(next));
  }

  function onHexInput(raw) {
    setHexDraft(raw);
    const next = hexToOklch(raw);
    if (next) onChange(next);
  }

  return (
    <div className="th-row" data-testid={`color-${field.key}`}>
      <div
        className="th-swatch"
        style={{ background: value || 'transparent' }}
        aria-hidden
        data-testid={`swatch-${field.key}`}
      />
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 13, fontWeight: 500 }}>{field.label}</b>
          {isChanged && <span className="a-pill draft"><i />已改动</span>}
          <span className="a-muted" style={{ marginLeft: 'auto' }}>{field.hint}</span>
        </div>

        <div className="th-controls">
          <input
            type="color"
            className="th-color"
            value={hex}
            onChange={(e) => onHexInput(e.target.value)}
            aria-label={`${field.label}取色器`}
            data-testid={`picker-${field.key}`}
          />
          <input
            type="text"
            className="a-input mono"
            value={hexDraft}
            style={{ width: 104, flex: 'none' }}
            onChange={(e) => onHexInput(e.target.value)}
            placeholder="#7ce0a5"
            aria-label={`${field.label}十六进制`}
            data-testid={`hex-${field.key}`}
            spellCheck={false}
          />
          <input
            type="text"
            className="a-input mono"
            value={value ?? ''}
            style={{ flex: 1, minWidth: 170 }}
            onChange={(e) => onChange(e.target.value)}
            placeholder="oklch(72% 0.18 295)"
            aria-label={`${field.label} OKLCH 值`}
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

        <div className="th-sliders">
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
        </div>
      </div>
    </div>
  );
}

function Slider({ label, min, max, step, value, onChange, suffix = '', decimals = 0, testid }) {
  const display = decimals > 0 ? Number(value).toFixed(decimals) : Math.round(value);
  return (
    <label style={sliderRowStyle}>
      <span className="a-num" style={{ color: 'var(--ink3)' }}>{label}</span>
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

// 预览条:公开站上这四个颜色真正出现的地方 —— 按钮、pill、链接、正文
// 里的强调字。改色即刷新(值走内联 CSS 变量,不碰全局样式表)。
function ThemePreview({ theme }) {
  const previewVars = {
    '--accent': theme.accent_color || THEME_DEFAULTS.accent_color,
    '--accent-2': theme.accent2_color || THEME_DEFAULTS.accent2_color,
    '--violet': theme.violet_color || THEME_DEFAULTS.violet_color,
    '--danger': theme.danger_color || THEME_DEFAULTS.danger_color,
  };
  return (
    <section className="a-panel" data-testid="theme-preview">
      <div className="a-panel-head">
        <b>预览</b>
        <span className="a-muted">公开站的按钮 / 标签 / 链接 / 正文</span>
      </div>
      <div className="a-panel-body">
        <div style={{ ...previewBoxStyle, ...previewVars }}>
          <div className="th-bar-row">
            <span style={previewDotStyle} aria-hidden />
            <b style={{ fontSize: 13, fontWeight: 600 }}>myblog</b>
            <button type="button" style={previewBtnAccentStyle}>主按钮</button>
            <button type="button" style={previewBtnAccent2Style}>次要</button>
            <span style={previewTagVioletStyle}>#ai</span>
            <button type="button" style={previewBtnDangerStyle}>删除</button>
          </div>
          <p style={previewTextStyle}>
            正文里的一段话，其中有一个
            <a href="#preview" style={previewLinkStyle} onClick={(e) => e.preventDefault()}>行内链接</a>
            ，以及
            <b style={{ color: 'var(--accent-2)', fontWeight: 600 }}>被强调的词</b>
            。这几个颜色最终会出现在读者眼前。
          </p>
          <div style={previewMeterStyle}>
            <span style={previewMeterFillStyle} />
          </div>
        </div>
      </div>
    </section>
  );
}

const sliderRowStyle = {
  display: 'grid',
  gridTemplateColumns: '16px 1fr 54px',
  alignItems: 'center',
  gap: 8,
  fontSize: 11,
};
const previewBoxStyle = {
  padding: 18,
  background: 'var(--bg0)',
  border: '1px solid var(--line)',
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
  padding: '3px 10px',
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
const previewTextStyle = {
  margin: 0,
  fontSize: 13,
  lineHeight: 1.8,
  color: 'var(--ink2)',
  maxWidth: '62ch',
};
const previewLinkStyle = {
  color: 'var(--accent)',
  textDecoration: 'underline',
  textUnderlineOffset: 3,
  margin: '0 2px',
};
const previewMeterStyle = {
  height: 6,
  borderRadius: 3,
  background: 'color-mix(in oklab, var(--accent) 14%, transparent)',
  overflow: 'hidden',
};
const previewMeterFillStyle = {
  display: 'block',
  height: '100%',
  width: '62%',
  borderRadius: 3,
  background: 'var(--accent)',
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
