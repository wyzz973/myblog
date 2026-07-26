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
      <div className="a-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <Row k="访客哈希" v={profile.visitor_hash} mono />
        <Row k="物种" v={profile.species} />
        <Row k="语言环境" v={profile.locale || '—'} mono />
        <Row k="偏好语言" v={profile.preferred_language || '—'} mono />
        <Row k="互动次数" v={profile.interaction_count ?? 0} mono />
        <Row k="最近出现" v={fmtAgo(profile.last_seen_at)} mono />
        <Row k="最近互动" v={fmtAgo(profile.last_interaction_at)} mono />

        <Section title="兴趣标签">
          {profile.interest_tags && profile.interest_tags.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {profile.interest_tags.map((t) => (
                <span key={t} className="a-pill neutral">{t}</span>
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
                    style={{ color: 'var(--blue)', textDecoration: 'none' }}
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
            <pre style={summaryPre}>{profile.style_summary}</pre>
          </Section>
        )}
        {profile.memory_summary && (
          <Section title="记忆摘要">
            <pre style={summaryPre}>{profile.memory_summary}</pre>
          </Section>
        )}

        <Section title="主动提示静默至">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="a-num" style={{ flex: 1 }}>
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
            paddingTop: 12,
            marginTop: 8,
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

function Section({ title, children }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div className="a-muted" style={{ marginBottom: 5 }}>{title}</div>
      {children}
    </div>
  );
}

function Row({ k, v, mono = false }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', gap: 8, padding: '3px 0' }}>
      <span className="a-muted">{k}</span>
      <span
        className={mono ? 'a-num' : undefined}
        style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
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

const summaryPre = {
  margin: 0,
  padding: '6px 8px',
  background: 'var(--bg2)',
  border: '1px solid var(--line)',
  borderRadius: 6,
  color: 'var(--ink2)',
  fontFamily: 'var(--sans)',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
};
