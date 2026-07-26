import { useEffect, useMemo, useState } from 'react';
import { apiProfile } from '../api/profile.js';
import { mediaUrl } from '../api/media.js';
import SectionHead from './ui/SectionHead.jsx';

// Field set per backend `ProfileIn` (routers/admin/site.py). The admin
// /profile endpoint manages the *author* identity (display name, bio,
// avatar). It is distinct from /session (the admin account info).
//
// 2026-07 重设计:左表单 / 右预览双栏。右栏是文章页作者卡的实时镜像,
// 让「这段 bio 到底多长」在写的时候就有答案。
const TEXT_FIELDS = [
  { key: 'name', label: '姓名', placeholder: '汪洋' },
  { key: 'name_en', label: '英文名', placeholder: 'Wang Yang' },
  { key: 'role', label: '角色', placeholder: 'software engineer' },
  { key: 'location', label: '所在地', placeholder: 'Beijing, CN' },
  { key: 'pronouns', label: '称谓', placeholder: 'they/them' },
  { key: 'typing_line', label: '打字机文案', placeholder: 'building things...' },
];

// 结构性 CSS —— 双栏断点无法用内联样式表达;视觉全部走 admin.css 令牌。
const LAYOUT_CSS = `
.pf-split { display: grid; gap: 16px; align-items: start; }
.pf-aside { min-width: 0; }
@media (min-width: 1100px) {
  .pf-split { grid-template-columns: minmax(0, 1fr) 352px; }
  .pf-aside { position: sticky; top: 62px; }
}
.pf-chip { animation: a-pop-in 0.2s cubic-bezier(0.2, 0.7, 0.3, 1) both; }
`;

export default function Profile() {
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([
      apiProfile.get(),
      apiProfile.session().catch(() => null),
    ])
      .then(([p, sess]) => {
        if (!mounted) return;
        setProfile(p);
        setDraft({
          ...p,
          stack_chips: Array.isArray(p?.stack_chips) ? p.stack_chips : [],
        });
        setSession(sess);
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

  // 一份 patch 同时供 dirty 判定、计数与保存使用 —— 三处口径必须一致,
  // 否则会出现「按钮亮着但 PUT 是空 body」这种状态。
  const patch = useMemo(() => {
    if (!profile || !draft) return {};
    const out = {};
    for (const f of TEXT_FIELDS) {
      if (norm(profile[f.key]) !== norm(draft[f.key])) {
        out[f.key] = draft[f.key] === '' ? null : draft[f.key];
      }
    }
    if (norm(profile.bio) !== norm(draft.bio)) out.bio = draft.bio || '';
    if ((profile.avatar_id ?? null) !== (draft.avatar_id ?? null)) {
      out.avatar_id = draft.avatar_id ?? null;
    }
    if (chipsKey(profile.stack_chips) !== chipsKey(draft.stack_chips)) {
      out.stack_chips = draft.stack_chips || [];
    }
    return out;
  }, [profile, draft]);

  const changedCount = Object.keys(patch).length;
  const dirty = changedCount > 0;

  function setField(k, v) {
    setDraft((d) => ({ ...d, [k]: v }));
  }

  function reset() {
    setDraft({
      ...profile,
      stack_chips: Array.isArray(profile?.stack_chips) ? profile.stack_chips : [],
    });
  }

  async function save(e) {
    e?.preventDefault?.();
    if (!draft) return;
    setSaving(true);
    try {
      const updated = await apiProfile.put(patch);
      setProfile(updated);
      setDraft({
        ...updated,
        stack_chips: Array.isArray(updated?.stack_chips) ? updated.stack_chips : [],
      });
      setToast('已保存');
    } catch (err) {
      setToast(`错误:${err?.detail || err.message}`);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="a-empty">正在加载作者资料…</div>;
  if (error) return <div className="a-error">错误:{error}</div>;
  if (!draft) return <div className="a-empty">暂无数据</div>;

  return (
    <div data-testid="profile-page">
      <style>{LAYOUT_CSS}</style>
      <SectionHead
        title="作者资料"
        lead="管理读者可见的公开作者身份；账号邮箱和安全设置请在「设置」中维护。"
      />

      <form onSubmit={save}>
        <div className="pf-split">
          <div className="a-stack">
            <section className="a-panel">
              <div className="a-panel-head">
                <b>身份</b>
                <span className="a-muted">头像与称呼</span>
              </div>
              <div className="a-panel-body">
                <div style={avatarRowStyle}>
                  <AvatarPreview path={draft.avatar_path} />
                  <div style={avatarActionsStyle}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="a-btn"
                        onClick={() => setPickerOpen(true)}
                      >
                        从媒体库选择…
                      </button>
                      {draft.avatar_id != null && (
                        <button
                          type="button"
                          className="a-btn danger"
                          onClick={() => setDraft((d) => ({ ...d, avatar_id: null, avatar_path: null }))}
                        >
                          移除头像
                        </button>
                      )}
                    </div>
                    <div className="a-muted a-num" style={ellipsisStyle}>
                      {draft.avatar_path || <span className="a-muted">未设置头像</span>}
                    </div>
                  </div>
                </div>

                <div style={gridStyle}>
                  {TEXT_FIELDS.map((f) => (
                    <div key={f.key} className="a-field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`profile-${f.key}`}>{f.label}</label>
                      <input
                        id={`profile-${f.key}`}
                        className="a-input"
                        type="text"
                        value={draft[f.key] ?? ''}
                        placeholder={f.placeholder}
                        onChange={(e) => setField(f.key, e.target.value)}
                        data-testid={`profile-${f.key}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="a-panel">
              <div className="a-panel-head">
                <b>简介</b>
                <span className="a-muted a-num">{(draft.bio ?? '').length} 字</span>
              </div>
              <div className="a-panel-body">
                <div className="a-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="profile-bio">正文</label>
                  <textarea
                    id="profile-bio"
                    className="a-textarea"
                    rows={5}
                    value={draft.bio ?? ''}
                    onChange={(e) => setField('bio', e.target.value)}
                    placeholder="用一小段文字介绍自己。"
                    data-testid="profile-bio"
                  />
                  <span className="hint">出现在文章页底部的作者卡里，两到三句最合适。</span>
                </div>
              </div>
            </section>

            <section className="a-panel">
              <div className="a-panel-head">
                <b>技术标签</b>
                <span className="a-muted">作者卡下方的一行 chips</span>
              </div>
              <div className="a-panel-body">
                <StackChipsEditor
                  value={draft.stack_chips || []}
                  onChange={(next) => setField('stack_chips', next)}
                />
              </div>
            </section>

            <section className="a-panel">
              <div className="a-panel-head">
                <b>账号</b>
                <span className="a-muted a-num">GET /session · 只读</span>
              </div>
              <div className="a-panel-body">
                <Row label="邮箱" value={session?.email ?? '—'} />
                <Row
                  label="两步验证"
                  value={
                    session
                      ? session.tfa_enabled
                        ? '已启用'
                        : '未启用'
                      : '—'
                  }
                />
                <p className="a-muted" style={{ margin: '10px 0 0' }}>
                  账号邮箱和密码变更请在「设置」中管理。
                </p>
              </div>
            </section>
          </div>

          <aside className="pf-aside">
            <AuthorPreview p={draft} />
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
            data-testid="save-profile-btn"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>

      {pickerOpen && (
        <AvatarPicker
          current={draft.avatar_id}
          onClose={() => setPickerOpen(false)}
          onPick={(item) => {
            setDraft((d) => ({ ...d, avatar_id: item.id, avatar_path: item.url }));
            setPickerOpen(false);
          }}
        />
      )}

      {toast && <div className="a-panel" style={toastStyle}>{toast}</div>}
    </div>
  );
}

// 文章页底部作者卡的镜像:头像 / 名字 / bio / 地点 / 称谓。
function AuthorPreview({ p }) {
  const chips = Array.isArray(p.stack_chips) ? p.stack_chips : [];
  const meta = [p.role, p.location, p.pronouns].filter(Boolean);
  return (
    <section className="a-panel" data-testid="author-preview">
      <div className="a-panel-head">
        <b>作者卡</b>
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
                {meta.length > 0
                  ? meta.join(' · ')
                  : <span style={pvGhostStyle}>角色 · 所在地 · 称谓</span>}
              </div>
            </div>
          </div>

          <div style={pvBioStyle}>
            {p.bio || <span style={pvGhostStyle}>这里会显示你的简介。</span>}
          </div>

          {p.typing_line && <div style={pvTypingStyle}>{p.typing_line}</div>}

          {chips.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {chips.map((c, i) => (
                <span key={`${c}-${i}`} className="a-pill neutral pf-chip"><i />{c}</span>
              ))}
            </div>
          )}
        </div>
        <p className="a-muted" style={{ margin: '10px 0 0' }}>
          仅示意排版关系；实际字体与配色以公开站主题为准。
        </p>
      </div>
    </section>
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
          <span key={`${chip}-${i}`} className="a-pill ok pf-chip">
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
        {value.length === 0 && (
          <span className="a-muted">暂无标签</span>
        )}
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
        <button type="button" onClick={add} className="a-btn">
          添加标签
        </button>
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
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div style={modalShellStyle} onClick={onClose}>
      <div className="a-panel a-modal-panel" style={modalStyle} onClick={(e) => e.stopPropagation()}>
        <div className="a-panel-head">
          <b>选择头像</b>
          <button type="button" onClick={onClose} className="a-btn sm">
            关闭 ✕
          </button>
        </div>
        <div className="a-panel-body" style={{ overflow: 'auto' }}>
          {items === null && !error && (
            <div className="a-empty">正在加载图片…</div>
          )}
          {error && <div className="a-error">错误:{error}</div>}
          {items && items.length === 0 && (
            <div className="a-empty">
              媒体库还没有图片，请先到「媒体」上传一张。
            </div>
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
          <button type="button" className="a-btn" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div style={factRowStyle}>
      <span className="a-muted">{label}</span>
      <span className="a-num">{value}</span>
    </div>
  );
}

function norm(v) {
  if (v == null) return '';
  return String(v);
}

function chipsKey(arr) {
  if (!Array.isArray(arr)) return '';
  return arr.join('');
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
const avatarActionsStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  minWidth: 0,
  flex: 1,
};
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
const factRowStyle = {
  display: 'grid',
  gridTemplateColumns: '120px 1fr',
  gap: 10,
  padding: '5px 0',
};

/* 作者卡预览 —— 公开站的排版比例。 */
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
const pvBioStyle = {
  fontSize: 13,
  color: 'var(--ink2)',
  lineHeight: 1.75,
  whiteSpace: 'pre-wrap',
};
const pvTypingStyle = {
  fontSize: 12,
  color: 'var(--acc)',
  background: 'var(--acc-dim)',
  border: '1px solid rgba(87, 217, 147, 0.22)',
  borderRadius: 7,
  padding: '5px 10px',
  lineHeight: 1.5,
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
