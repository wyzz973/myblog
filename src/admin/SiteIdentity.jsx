// Site identity — the merged workflow that owns every public-facing
// identity field on the home + reader pages. Replaces the old split
// between /admin/profile and /admin/site (PRD §5.2 04 · 首页与品牌).
//
// Backend keeps two endpoints (PUT /profile + PUT /site) — both write to
// the same site_meta singleton. This page presents one form and saves
// only the changed fields per endpoint, so a partial failure on one
// surface doesn't lose work on the other.
//
// 2026-07 重设计:左表单 / 右预览双栏。右栏是公开页头部的实时镜像 ——
// 这些字段全都只在「对外那一屏」露面,看不到结果就只能靠脑补。

import { useEffect, useMemo, useState } from 'react';
import { apiProfile } from '../api/profile.js';
import { apiSite } from '../api/site.js';
import { mediaUrl } from '../api/media.js';
import SectionHead from './ui/SectionHead.jsx';

const PROFILE_TEXT_FIELDS = [
  { key: 'name', label: '昵称', placeholder: '汪洋' },
  { key: 'name_en', label: '英文名', placeholder: 'Wang Yang' },
  { key: 'role', label: '身份', placeholder: 'software engineer' },
  { key: 'location', label: '地点', placeholder: 'Beijing, CN' },
  { key: 'pronouns', label: '人称', placeholder: 'they/them' },
  { key: 'typing_line', label: '终端动效文案', placeholder: 'building things…' },
];

const SITE_TEXT_FIELDS = [
  { key: 'handle', label: '账号 handle', placeholder: 'wangyang' },
  { key: 'tagline', label: '一句话简介', placeholder: 'a short one-liner' },
  { key: 'email', label: '联系邮箱', placeholder: 'you@example.com' },
  { key: 'github', label: 'GitHub 用户名', placeholder: 'username' },
  { key: 'footer_note', label: '页脚文案', placeholder: '' },
  { key: 'icp_beian', label: 'ICP 备案号', placeholder: '蜀ICP备XXXXXXXXX号-1' },
  { key: 'launched_at', label: '上线日期', placeholder: '2026-01-01' },
];

const THEME_OPTIONS = [
  { value: 'dark', label: '深色' },
  { value: 'light', label: '浅色' },
];

// 分组按「在公开页上出现的位置」切,而不是按后端 endpoint 切 —— 保存
// 时再按 endpoint 拆分(profilePatch / sitePatch)。
const P_META = Object.fromEntries(PROFILE_TEXT_FIELDS.map((f) => [f.key, f]));
const S_META = Object.fromEntries(SITE_TEXT_FIELDS.map((f) => [f.key, f]));
const BASIC_ROWS = [
  { src: 'p', key: 'name' },
  { src: 'p', key: 'name_en' },
  { src: 's', key: 'handle' },
  { src: 'p', key: 'role' },
  { src: 'p', key: 'location' },
  { src: 'p', key: 'pronouns' },
  { src: 's', key: 'tagline' },
  { src: 'p', key: 'typing_line' },
];
const FOOTER_ROWS = [
  { src: 's', key: 'email' },
  { src: 's', key: 'github' },
  { src: 's', key: 'footer_note' },
  { src: 's', key: 'icp_beian' },
  { src: 's', key: 'launched_at' },
];

// 结构性 CSS —— 双栏断点与预览卡的光标闪烁无法用内联样式表达。
// 视觉一律走 admin.css 的令牌。
const LAYOUT_CSS = `
.si-split { display: grid; gap: 16px; align-items: start; }
.si-aside { min-width: 0; }
@media (min-width: 1100px) {
  .si-split { grid-template-columns: minmax(0, 1fr) 352px; }
  .si-aside { position: sticky; top: 62px; }
}
.si-caret {
  display: inline-block;
  width: 7px; height: 14px;
  margin-left: 3px;
  vertical-align: -2px;
  background: var(--acc);
  animation: si-blink 1.1s steps(1) infinite;
}
@keyframes si-blink { 0%, 55% { opacity: 1; } 56%, 100% { opacity: 0; } }
.si-pv-chip { animation: a-pop-in 0.2s cubic-bezier(0.2, 0.7, 0.3, 1) both; }
`;

function norm(v) {
  if (v == null) return '';
  return String(v);
}

function chipsKey(arr) {
  if (!Array.isArray(arr)) return '';
  return arr.join('\x1f');
}

export default function SiteIdentity() {
  const [profile, setProfile] = useState(null);
  const [site, setSite] = useState(null);
  const [pDraft, setPDraft] = useState(null);
  const [sDraft, setSDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([apiProfile.get(), apiSite.getSite()])
      .then(([p, s]) => {
        if (!mounted) return;
        setProfile(p);
        setSite(s);
        setPDraft({ ...p, stack_chips: Array.isArray(p?.stack_chips) ? p.stack_chips : [] });
        setSDraft({ ...s });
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
    const id = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(id);
  }, [toast]);

  const profilePatch = useMemo(() => {
    if (!profile || !pDraft) return null;
    const patch = {};
    for (const f of PROFILE_TEXT_FIELDS) {
      if (norm(profile[f.key]) !== norm(pDraft[f.key])) {
        patch[f.key] = pDraft[f.key] === '' ? null : pDraft[f.key];
      }
    }
    if (norm(profile.bio) !== norm(pDraft.bio)) patch.bio = pDraft.bio || '';
    if ((profile.avatar_id ?? null) !== (pDraft.avatar_id ?? null)) {
      patch.avatar_id = pDraft.avatar_id ?? null;
    }
    if (chipsKey(profile.stack_chips) !== chipsKey(pDraft.stack_chips)) {
      patch.stack_chips = pDraft.stack_chips || [];
    }
    return patch;
  }, [profile, pDraft]);

  const sitePatch = useMemo(() => {
    if (!site || !sDraft) return null;
    const patch = {};
    for (const f of SITE_TEXT_FIELDS) {
      if (norm(site[f.key]) !== norm(sDraft[f.key])) {
        patch[f.key] = sDraft[f.key] === '' ? null : sDraft[f.key];
      }
    }
    if (norm(site.default_theme) !== norm(sDraft.default_theme)) {
      patch.default_theme = sDraft.default_theme;
    }
    return patch;
  }, [site, sDraft]);

  const dirty = useMemo(() => {
    return (
      (profilePatch && Object.keys(profilePatch).length > 0) ||
      (sitePatch && Object.keys(sitePatch).length > 0)
    );
  }, [profilePatch, sitePatch]);

  const changedCount = useMemo(() => {
    return Object.keys(profilePatch || {}).length + Object.keys(sitePatch || {}).length;
  }, [profilePatch, sitePatch]);

  function setProfileField(k, v) {
    setPDraft((d) => ({ ...d, [k]: v }));
  }
  function setSiteField(k, v) {
    setSDraft((d) => ({ ...d, [k]: v }));
  }

  function reset() {
    if (profile) {
      setPDraft({
        ...profile,
        stack_chips: Array.isArray(profile.stack_chips) ? profile.stack_chips : [],
      });
    }
    if (site) setSDraft({ ...site });
  }

  async function save(e) {
    e?.preventDefault?.();
    if (!dirty) return;
    setSaving(true);
    const failures = [];
    try {
      // Save in parallel — order doesn't matter; partial success is
      // surfaced explicitly so the owner knows which surface needs retry.
      const tasks = [];
      const profileChanges = Object.keys(profilePatch || {}).length > 0;
      const siteChanges = Object.keys(sitePatch || {}).length > 0;
      if (profileChanges) {
        tasks.push(
          apiProfile.put(profilePatch).then((updated) => {
            setProfile(updated);
            setPDraft({
              ...updated,
              stack_chips: Array.isArray(updated?.stack_chips) ? updated.stack_chips : [],
            });
          }).catch((err) => failures.push(['profile', err])),
        );
      }
      if (siteChanges) {
        tasks.push(
          apiSite.putSite(sitePatch).then((updated) => {
            setSite(updated);
            setSDraft({ ...updated });
          }).catch((err) => failures.push(['site', err])),
        );
      }
      await Promise.all(tasks);
      if (failures.length === 0) {
        setToast('已保存');
      } else {
        const summary = failures.map(([sec, err]) => `${sec}: ${err?.detail || err.message}`).join(' · ');
        setToast(`部分保存失败 — ${summary}`);
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="a-empty">加载站点身份中…</div>;
  if (error) return <div className="a-error">错误:{error}</div>;
  if (!pDraft || !sDraft) return <div className="a-empty">暂无数据</div>;

  // 双栏共用的取值器:分组行按 src 落到各自的 draft 上。
  function rowProps({ src, key }) {
    const f = src === 'p' ? P_META[key] : S_META[key];
    return {
      f,
      value: src === 'p' ? pDraft[key] : sDraft[key],
      onChange: (v) => (src === 'p' ? setProfileField(key, v) : setSiteField(key, v)),
      testid: `${src}-${key}`,
    };
  }

  return (
    <div data-testid="site-identity">
      <style>{LAYOUT_CSS}</style>
      <SectionHead
        title="站点身份"
        lead="首页、阅读页、顶栏和页脚的对外身份在这里集中维护；一次保存会同时写入 PUT /profile 和 PUT /site。"
      />

      <form onSubmit={save}>
        <div className="si-split">
          <div className="a-stack">
            <Panel title="基本信息" hint="头像、称呼与首屏文案">
              <div style={avatarRowStyle}>
                <AvatarPreview path={pDraft.avatar_path} />
                <div style={avatarActionsStyle}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="a-btn" onClick={() => setPickerOpen(true)}>
                      从媒体库选择…
                    </button>
                    {pDraft.avatar_id != null && (
                      <button
                        type="button"
                        className="a-btn danger"
                        onClick={() => setPDraft((d) => ({ ...d, avatar_id: null, avatar_path: null }))}
                      >
                        移除头像
                      </button>
                    )}
                  </div>
                  <div className="a-muted a-num" style={ellipsisStyle}>
                    {pDraft.avatar_path || <span className="a-muted">未设置头像</span>}
                  </div>
                </div>
              </div>

              <div style={gridStyle}>
                {BASIC_ROWS.map((r) => (
                  <Field key={`${r.src}-${r.key}`} {...rowProps(r)} />
                ))}
              </div>

              <div className="a-field" style={{ marginTop: 14, marginBottom: 0 }}>
                <label htmlFor="p-bio">个人简介</label>
                <textarea
                  id="p-bio"
                  className="a-textarea"
                  rows={4}
                  value={pDraft.bio ?? ''}
                  onChange={(e) => setProfileField('bio', e.target.value)}
                  placeholder="一段描述你自己的话。"
                  data-testid="p-bio"
                />
              </div>
            </Panel>

            <Panel title="技术栈" hint="首页身份卡下方的标签行">
              <StackChipsEditor
                value={pDraft.stack_chips || []}
                onChange={(next) => setProfileField('stack_chips', next)}
              />
            </Panel>

            <Panel title="页脚与联系方式" hint="每一页底部都会出现">
              <div style={gridStyle}>
                {FOOTER_ROWS.map((r) => (
                  <Field key={`${r.src}-${r.key}`} {...rowProps(r)} />
                ))}
                <div className="a-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="s-default_theme">默认主题</label>
                  <select
                    id="s-default_theme"
                    className="a-select"
                    value={sDraft.default_theme || 'dark'}
                    onChange={(e) => setSiteField('default_theme', e.target.value)}
                    data-testid="s-default_theme"
                  >
                    {THEME_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </Panel>
          </div>

          <aside className="si-aside">
            <HeaderPreview p={pDraft} s={sDraft} />
          </aside>
        </div>

        <div className="a-bulkbar" data-testid="save-bar">
          <span className={dirty ? 'count' : 'a-muted'}>
            {dirty ? `${changedCount} 项待保存` : '已与后端一致'}
          </span>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm"
            onClick={reset}
            disabled={saving || !dirty}
          >
            重置
          </button>
          <button
            type="submit"
            className={`a-btn sm${dirty ? ' primary' : ''}`}
            disabled={saving || !dirty}
            data-testid="save-btn"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>

      {pickerOpen && (
        <AvatarPicker
          current={pDraft.avatar_id}
          onClose={() => setPickerOpen(false)}
          onPick={(item) => {
            setPDraft((d) => ({ ...d, avatar_id: item.id, avatar_path: item.url }));
            setPickerOpen(false);
          }}
        />
      )}

      {toast && <div className="a-panel" style={toastStyle}>{toast}</div>}
    </div>
  );
}

// 公开页头部的镜像:头像 / 站名 / tagline / 打字行,输入即变。
// 刻意用公开站的排版比例(大字号 + 宽行距),而不是后台的紧凑表格感。
function HeaderPreview({ p, s }) {
  const chips = Array.isArray(p.stack_chips) ? p.stack_chips : [];
  const footBits = [s.footer_note, s.icp_beian].filter(Boolean);
  return (
    <section className="a-panel" data-testid="identity-preview">
      <div className="a-panel-head">
        <b>公开页头部</b>
        <span className="a-muted">实时预览</span>
      </div>
      <div className="a-panel-body">
        <div style={pvSurfaceStyle}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
            <AvatarPreview path={p.avatar_path} size={54} round />
            <div style={{ minWidth: 0 }}>
              <div style={pvNameStyle}>
                {p.name || <span style={pvGhostStyle}>你的名字</span>}
                {p.name_en && <span style={pvNameEnStyle}>{p.name_en}</span>}
              </div>
              <div style={pvMetaStyle}>
                {[s.handle && `@${s.handle}`, p.role, p.location, p.pronouns]
                  .filter(Boolean)
                  .join(' · ') || <span style={pvGhostStyle}>handle · 身份 · 地点</span>}
              </div>
            </div>
          </div>

          <div style={pvTaglineStyle}>
            {s.tagline || <span style={pvGhostStyle}>这里是一句话简介</span>}
          </div>

          <div style={pvTypingStyle}>
            {p.typing_line || <span style={pvGhostStyle}>终端动效文案</span>}
            <i className="si-caret" aria-hidden />
          </div>

          {chips.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {chips.map((c, i) => (
                <span key={`${c}-${i}`} className="a-pill neutral si-pv-chip"><i />{c}</span>
              ))}
            </div>
          )}

          {footBits.length > 0 && (
            <div style={pvFootStyle}>{footBits.join(' · ')}</div>
          )}
        </div>
        <p className="a-muted" style={{ margin: '10px 0 0' }}>
          仅示意排版关系；实际字体与配色以公开站主题为准。
        </p>
      </div>
    </section>
  );
}

function Panel({ title, hint, children }) {
  return (
    <section className="a-panel">
      <div className="a-panel-head">
        <b>{title}</b>
        {hint && <span className="a-muted">{hint}</span>}
      </div>
      <div className="a-panel-body">{children}</div>
    </section>
  );
}

function Field({ f, value, onChange, testid }) {
  return (
    <div className="a-field" style={{ marginBottom: 0 }}>
      <label htmlFor={testid}>{f.label}</label>
      <input
        id={testid}
        className="a-input"
        type="text"
        value={value ?? ''}
        placeholder={f.placeholder}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testid}
      />
    </div>
  );
}

function AvatarPreview({ path, size = 96, round = false }) {
  const box = {
    ...avatarBoxStyle,
    width: size,
    height: size,
    borderRadius: round ? '50%' : 10,
  };
  if (!path) {
    return (
      <div style={box}>
        <span className="a-muted" style={{ fontSize: size >= 72 ? 12 : 10 }}>无头像</span>
      </div>
    );
  }
  const url = /^https?:\/\//i.test(path) ? path : mediaUrl(path);
  return (
    <div style={box}>
      <img src={url} alt="头像预览" style={avatarImgStyle} />
    </div>
  );
}

function StackChipsEditor({ value, onChange }) {
  const [draft, setDraft] = useState('');

  function add() {
    const v = draft.trim();
    if (!v) return;
    if (value.includes(v)) {
      setDraft('');
      return;
    }
    onChange([...value, v]);
    setDraft('');
  }

  function remove(i) {
    onChange(value.filter((_, j) => j !== i));
  }

  return (
    <div className="a-field" style={{ marginBottom: 0 }}>
      <div style={chipsWrapStyle} data-testid="stack-chips">
        {value.map((chip, i) => (
          <span key={`${chip}-${i}`} className="a-pill ok si-pv-chip">
            {chip}
            <button
              type="button"
              onClick={() => remove(i)}
              className="a-btn ghost sm"
              style={chipXStyle}
              aria-label={`移除 ${chip}`}
            >
              ×
            </button>
          </span>
        ))}
        {value.length === 0 && <span className="a-muted">暂无标签</span>}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          className="a-input"
          value={draft}
          style={{ flex: 1 }}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="例如 typescript,回车添加"
          aria-label="新增技术标签"
        />
        <button type="button" onClick={add} className="a-btn">添加</button>
      </div>
    </div>
  );
}

function AvatarPicker({ current, onClose, onPick }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    apiProfile
      .listImages()
      .then((list) => {
        if (!mounted) return;
        const images = (list || []).filter(
          (m) => typeof m.mime_type === 'string' && m.mime_type.startsWith('image/'),
        );
        setItems(images);
      })
      .catch((err) => mounted && setError(err?.detail || err?.message || '加载失败'));
    return () => { mounted = false; };
  }, []);

  return (
    <div style={modalShellStyle} onClick={onClose}>
      <div className="a-panel a-modal-panel" style={modalStyle} onClick={(e) => e.stopPropagation()}>
        <div className="a-panel-head">
          <b>选择头像</b>
          <button type="button" onClick={onClose} className="a-btn sm">关闭 ✕</button>
        </div>
        <div className="a-panel-body" style={{ overflow: 'auto' }}>
          {items === null && !error && <div className="a-empty">加载图片中…</div>}
          {error && <div className="a-error">错误:{error}</div>}
          {items && items.length === 0 && (
            <div className="a-empty">媒体库还没有图片，请先在「媒体」上传。</div>
          )}
          {items && items.length > 0 && (
            <div style={pickerGridStyle}>
              {items.map((m) => {
                const active = m.id === current;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onPick(m)}
                    style={{ ...pickerTileStyle, ...(active ? pickerTileActiveStyle : null) }}
                    title={m.filename}
                  >
                    <img src={mediaUrl(m)} alt={m.alt || m.filename} style={pickerImgStyle} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div style={modalFootStyle}>
          <span style={{ flex: 1 }} />
          <button type="button" className="a-btn" onClick={onClose}>取消</button>
        </div>
      </div>
    </div>
  );
}

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
  gap: 12,
};
const avatarRowStyle = {
  display: 'flex',
  gap: 14,
  alignItems: 'center',
  flexWrap: 'wrap',
  marginBottom: 16,
};
const avatarActionsStyle = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0, flex: 1 };
const avatarBoxStyle = {
  border: '1px solid var(--line)',
  background: 'var(--bg0)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
  flexShrink: 0,
};
const avatarImgStyle = { width: '100%', height: '100%', objectFit: 'cover' };
const ellipsisStyle = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const chipsWrapStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  minHeight: 34,
  padding: '6px 8px',
  border: '1px dashed var(--line2)',
  borderRadius: 7,
  alignItems: 'center',
  marginBottom: 8,
};
const chipXStyle = { padding: 0, marginLeft: 2, minHeight: 0, lineHeight: 1 };

/* 预览卡 —— 公开站的排版比例,不是后台的。 */
const pvSurfaceStyle = {
  background: 'var(--bg0)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  padding: '18px 18px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};
const pvNameStyle = {
  fontSize: 17,
  fontWeight: 600,
  lineHeight: 1.35,
  display: 'flex',
  alignItems: 'baseline',
  gap: 7,
  flexWrap: 'wrap',
};
const pvNameEnStyle = { fontSize: 12, fontWeight: 400, color: 'var(--ink3)' };
const pvMetaStyle = {
  fontSize: 12,
  color: 'var(--ink3)',
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};
const pvGhostStyle = { color: 'var(--ink3)', opacity: 0.55 };
const pvTaglineStyle = { fontSize: 14, color: 'var(--ink2)', lineHeight: 1.6 };
const pvTypingStyle = {
  fontSize: 13,
  color: 'var(--acc)',
  background: 'var(--acc-dim)',
  border: '1px solid rgba(87, 217, 147, 0.22)',
  borderRadius: 7,
  padding: '6px 10px',
  lineHeight: 1.5,
};
const pvFootStyle = {
  fontSize: 11,
  color: 'var(--ink3)',
  borderTop: '1px solid var(--line)',
  paddingTop: 10,
  lineHeight: 1.6,
};

const modalShellStyle = {
  position: 'fixed',
  inset: 0,
  background: 'color-mix(in oklab, #000 62%, transparent)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  zIndex: 50,
};
const modalStyle = {
  width: '100%',
  maxWidth: 720,
  maxHeight: '85vh',
  display: 'flex',
  flexDirection: 'column',
};
const modalFootStyle = {
  padding: '12px 18px',
  borderTop: '1px solid var(--line)',
  display: 'flex',
  gap: 8,
  alignItems: 'center',
};
const pickerGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
  gap: 10,
};
const pickerTileStyle = {
  background: 'var(--bg0)',
  border: '1px solid var(--line)',
  borderRadius: 8,
  padding: 0,
  overflow: 'hidden',
  cursor: 'pointer',
  aspectRatio: '1 / 1',
};
const pickerTileActiveStyle = {
  borderColor: 'var(--acc)',
  boxShadow: '0 0 0 1px var(--acc) inset',
};
const pickerImgStyle = { width: '100%', height: '100%', objectFit: 'cover' };
const toastStyle = {
  position: 'fixed',
  bottom: 44,
  right: 20,
  padding: '10px 14px',
  fontSize: 13,
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
  zIndex: 60,
};
