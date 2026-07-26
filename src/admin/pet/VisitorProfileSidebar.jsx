import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiPet } from '../../api/pet.js';
import { fmtDateTime as isoDateTime } from '../dates.js';

// Sidebar block on the conversation detail page surfacing the
// pet_visitor_profile row for one visitor — owner needs to see what
// the pet remembered before deciding whether to mute / reset / forget.

export default function VisitorProfileSidebar({ profile, visitorHash, onMutated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!profile) {
    return (
      <aside className="a-panel" data-testid="visitor-profile-sidebar">
        <div className="a-panel-head"><b>访客档案</b></div>
        <div className="a-empty">这位访客尚未生成档案，通常因为对话过短或来自旧版本。</div>
      </aside>
    );
  }

  async function patch(action) {
    setBusy(true);
    setError(null);
    try {
      const res = await apiPet.patchProfile(visitorHash, action);
      if (res?.ok === false) {
        throw new Error(res.error || '操作失败');
      }
      onMutated?.();
    } catch (err) {
      setError(err?.detail || err?.message || '操作失败');
    } finally {
      setBusy(false);
    }
  }

  const muted = profile.proactive_muted_until && new Date(profile.proactive_muted_until) > new Date();

  return (
    <aside className="a-panel" data-testid="visitor-profile-sidebar">
      <div className="a-panel-head"><b>访客档案</b></div>
      <div className="a-panel-body">
        <Section title="身份">
          <Row k="访客哈希" v={profile.visitor_hash} mono />
          <Row k="物种" v={profile.species} />
          <Row k="语言环境" v={profile.locale || '—'} mono />
          <Row k="偏好语言" v={profile.preferred_language || '—'} mono />
        </Section>

        <Section title="足迹">
          <Row k="互动次数" v={profile.interaction_count ?? 0} mono />
          <Row k="最近出现" v={fmtAgo(profile.last_seen_at)} mono />
          <Row k="最近互动" v={fmtAgo(profile.last_interaction_at)} mono />
        </Section>

        <Section title="兴趣标签">
          {profile.interest_tags && profile.interest_tags.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {profile.interest_tags.map((t) => (
                <span key={t} className="a-tag-chip">{t}</span>
              ))}
            </div>
          ) : (
            <span className="a-muted">暂无</span>
          )}
        </Section>

        <Section title="最近浏览">
          {profile.recent_post_ids && profile.recent_post_ids.length > 0 ? (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 3 }}>
              {profile.recent_post_ids.map((id) => (
                <li key={id}>
                  <Link
                    to={`/p/${id}`}
                    className="a-num"
                    style={{ color: 'var(--blue)', textDecoration: 'none', fontSize: 12 }}
                  >/p/{id}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <span className="a-muted">暂无</span>
          )}
        </Section>

        {profile.style_summary && (
          <Section title="风格摘要">
            <blockquote style={summaryQuote}>{profile.style_summary}</blockquote>
          </Section>
        )}
        {profile.memory_summary && (
          <Section title="记忆摘要">
            <blockquote style={summaryQuote}>{profile.memory_summary}</blockquote>
          </Section>
        )}

        <Section title="主动提示静默至">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="a-num" style={{ flex: 1, fontSize: 13 }}>
              {profile.proactive_muted_until
                ? isoDateTime(profile.proactive_muted_until)
                : '—'}
            </span>
            {muted && (
              <button
                type="button"
                className="a-btn sm"
                onClick={() => patch('unmute')}
                disabled={busy}
                data-testid="unmute-btn"
              >解除静默</button>
            )}
          </div>
        </Section>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            paddingTop: 14,
            marginTop: 16,
            borderTop: '1px dashed var(--line)',
          }}
        >
          {!confirmReset ? (
            <button
              type="button"
              className="a-btn sm danger"
              onClick={() => setConfirmReset(true)}
              disabled={busy}
              data-testid="reset-profile-btn"
            >重置档案</button>
          ) : (
            <>
              <span className="a-muted" style={{ flexBasis: '100%' }}>
                清空摘要、兴趣标签与计数？消息会保留。
              </span>
              <button
                type="button"
                className="a-btn sm danger"
                onClick={async () => {
                  await patch('reset');
                  setConfirmReset(false);
                }}
                disabled={busy}
                data-testid="reset-confirm-btn"
              >{busy ? '处理中…' : '确定重置'}</button>
              <button
                type="button"
                className="a-btn sm"
                onClick={() => setConfirmReset(false)}
                disabled={busy}
              >取消</button>
            </>
          )}
        </div>

        {error && <div className="a-error" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      </div>
    </aside>
  );
}

// 分区题眉沿用侧栏导航的字距拉开写法：两三个汉字的标题拉距后才不像正文。
function Section({ title, children }) {
  return (
    <section style={{ marginBottom: 16 }}>
      <h4
        style={{
          margin: '0 0 8px',
          fontSize: 10,
          fontWeight: 400,
          letterSpacing: '0.3em',
          color: 'var(--ink3)',
        }}
      >{title}</h4>
      {children}
    </section>
  );
}

function Row({ k, v, mono = false }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '76px 1fr',
        gap: 10,
        alignItems: 'baseline',
        padding: '3px 0',
      }}
    >
      <span style={{ fontSize: 12, color: 'var(--ink3)' }}>{k}</span>
      <span
        className={mono ? 'a-num' : undefined}
        style={{
          fontSize: 14,
          color: 'var(--ink)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >{v}</span>
    </div>
  );
}

function fmtAgo(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ms = Date.now() - d.getTime();
  if (ms < 0) return isoDateTime(iso);
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// 记忆/风格摘要是宠物「记住的话」，用引用块排版而不是数据 pre —— 内容是
// 自然语言，等宽字体会让它读起来像日志。
const summaryQuote = {
  margin: 0,
  padding: '8px 12px',
  background: 'var(--bg2)',
  borderLeft: '2px solid var(--acc)',
  borderRadius: '0 8px 8px 0',
  color: 'var(--ink2)',
  fontSize: 13,
  lineHeight: 1.7,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};
