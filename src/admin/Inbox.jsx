// 01 · 运营中枢 / 收件箱 — unified triage page that pulls visitor-derived
// signals (待审评论 / 最新宠物对话 / 登录与异常) into one place so the
// owner doesn't bounce between three pages just to see what needs
// attention. Composed entirely from existing endpoints; no backend
// changes.

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { commentsApi } from '../api/comments.js';
import { apiPet } from '../api/pet.js';
import { activityApi } from '../api/activity.js';
import SectionHead from './ui/SectionHead.jsx';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from './dates.js';

const LAST_SEEN_KEY = 'bl.admin.inbox.last_seen';
const DISMISSED_KEY = 'bl.admin.inbox.dismissed';
const SECTION_LIMIT = 10;
const AUTH_TYPES = ['auth.login.fail', 'auth.login.success', 'auth.2fa.fail'];

function readLastSeen() {
  try {
    const v = localStorage.getItem(LAST_SEEN_KEY);
    return v ? Number(v) : 0;
  } catch {
    return 0;
  }
}

function writeLastSeen(ts) {
  try {
    localStorage.setItem(LAST_SEEN_KEY, String(ts));
  } catch {
    /* ignore */
  }
}

// Task 63: per-row dismiss state. Stored as a Set of "section:id" strings
// in localStorage so individual cards can be marked read without nuking
// every "new" badge via the global markAllRead.
function readDismissed() {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw));
  } catch {
    return new Set();
  }
}

function writeDismissed(set) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    /* ignore */
  }
}

export default function Inbox() {
  const [comments, setComments] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [authEvents, setAuthEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastSeen, setLastSeen] = useState(readLastSeen);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [tick, setTick] = useState(0);

  function dismissOne(section, rowId) {
    if (!rowId) return;
    const key = `${section}:${rowId}`;
    const next = new Set(dismissed);
    next.add(key);
    writeDismissed(next);
    setDismissed(next);
  }
  function isDismissed(section, rowId) {
    return rowId != null && dismissed.has(`${section}:${rowId}`);
  }

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.allSettled([
      commentsApi.list({ status: 'pending', limit: SECTION_LIMIT }),
      apiPet.listConversations({ limit: SECTION_LIMIT }),
      activityApi.list({ types: AUTH_TYPES, limit: SECTION_LIMIT }),
    ])
      .then(([c, p, a]) => {
        if (!mounted) return;
        setComments(c.status === 'fulfilled' ? c.value || [] : []);
        const pVal = p.status === 'fulfilled' ? p.value : null;
        setConversations(pVal?.items || pVal || []);
        setAuthEvents(a.status === 'fulfilled' ? a.value || [] : []);
        // Surface the first failure (if any) so the owner knows a section is empty.
        const failed = [c, p, a].filter((r) => r.status === 'rejected');
        setError(failed.length ? failed[0].reason?.detail || failed[0].reason?.message : null);
      })
      .finally(() => mounted && setLoading(false));
    return () => {
      mounted = false;
    };
  }, [tick]);

  const totalNew = useMemo(() => {
    const count = (rows, getTs) =>
      rows.filter((r) => Number(getTs(r)) > lastSeen).length;
    return (
      count(comments, (c) => msTs(c.created_at)) +
      count(conversations, (c) => msTs(c.last_msg_at)) +
      count(authEvents, (e) => msTs(e.created_at))
    );
  }, [comments, conversations, authEvents, lastSeen]);

  function markAllRead() {
    const now = Date.now();
    writeLastSeen(now);
    setLastSeen(now);
  }

  return (
    <div data-testid="inbox-page">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <SectionHead
            n="01"
            title="收件箱"
            lead="把待审评论、最新宠物对话、登录异常合并到一屏。点击行跳转到原位继续处理。"
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="a-muted" data-testid="inbox-new-count">
            {totalNew > 0 ? `${totalNew} 条新` : '已全部查看'}
          </span>
          <button
            type="button"
            className="a-btn sm"
            onClick={() => setTick((t) => t + 1)}
            disabled={loading}
          >
            刷新
          </button>
          <button
            type="button"
            className="a-btn sm primary"
            onClick={markAllRead}
            disabled={loading || totalNew === 0}
            data-testid="mark-all-read"
          >
            全部已读
          </button>
        </div>
      </div>

      {error && (
        <div className="a-error" style={{ marginBottom: 12 }}>
          部分模块加载失败:{error}(其他模块仍可用)
        </div>
      )}

      <div style={styles.grid}>
        <Section
          testid="inbox-comments"
          title="评论待审"
          link={{ to: '/admin/comments', label: '前往评论 →' }}
          rows={comments}
          empty="暂无待审评论"
          renderRow={(c) => (
            <RowWrap
              isNew={msTs(c.created_at) > lastSeen && !isDismissed('comments', c.id)}
              testid={`inbox-row-comments-${c.id}`}
              onDismiss={() => dismissOne('comments', c.id)}
              to="/admin/comments"
              who={c.who}
              what={
                <>
                  <em>{c.post_title || c.post_id}</em> · {c.body}
                </>
              }
              ago={ago(c.created_at)}
            />
          )}
        />

        <Section
          testid="inbox-conversations"
          title="宠物新对话"
          link={{ to: '/admin/pet?tab=conversations', label: '前往对话 →' }}
          rows={conversations}
          empty="暂无对话"
          renderRow={(c) => (
            <RowWrap
              isNew={msTs(c.last_msg_at) > lastSeen && !isDismissed('conversations', c.visitor_hash)}
              testid={`inbox-row-conversations-${c.visitor_hash}`}
              onDismiss={() => dismissOne('conversations', c.visitor_hash)}
              to={`/admin/pet/conversations/${c.visitor_hash}`}
              who={String(c.visitor_hash || '').slice(0, 12)}
              what={
                <>
                  <em>{c.species}</em> · {c.message_count} 条 · {c.last_reply_preview || '—'}
                </>
              }
              ago={ago(c.last_msg_at)}
            />
          )}
        />

        <Section
          testid="inbox-auth"
          title="登录与异常"
          link={{ to: '/admin/activity-log', label: '前往活动日志 →' }}
          rows={authEvents}
          empty="暂无登录事件"
          renderRow={(e) => (
            <RowWrap
              isNew={msTs(e.created_at) > lastSeen && !isDismissed('auth', e.id)}
              testid={`inbox-row-auth-${e.id}`}
              onDismiss={() => dismissOne('auth', e.id)}
              to="/admin/activity-log"
              who={e.type}
              what={
                <>
                  <em>{e.actor || '—'}</em>
                  {e.meta?.ip ? ` · ip ${e.meta.ip}` : ''}
                  {e.meta?.reason ? ` · ${e.meta.reason}` : ''}
                </>
              }
              ago={ago(e.created_at)}
            />
          )}
        />
      </div>
    </div>
  );
}

function Section({ testid, title, link, rows, empty, renderRow }) {
  return (
    <section className="a-panel" style={{ minWidth: 0 }} data-testid={testid}>
      <div className="a-panel-head">
        <b>
          {title}
          <span className="a-muted" style={{ marginLeft: 8 }}>{rows.length} 条</span>
        </b>
        <Link to={link.to}>{link.label}</Link>
      </div>
      <ul style={styles.list}>
        {rows.length === 0 ? (
          <li className="a-empty">{empty}</li>
        ) : (
          rows.map((r, i) => <li key={r.id ?? r.visitor_hash ?? i}>{renderRow(r)}</li>)
        )}
      </ul>
    </section>
  );
}

// Task 63: 行容器 — Link 包裹的 a-act-row + 右侧 ✓ dismiss 按钮。
// 按钮的 onClick 必须 stopPropagation/preventDefault，否则会被 Link 吞掉。
// 未读行靠左侧 accent 竖条标记，已读行留同宽透明边避免文字位移。
function RowWrap({ isNew, who, what, ago: agoText, to, onDismiss, testid }) {
  return (
    <div style={styles.rowWrap} data-testid={testid}>
      <Link to={to} style={styles.rowLink}>
        <div
          className="a-act-row"
          style={{ borderLeft: `2px solid ${isNew ? 'var(--acc)' : 'transparent'}` }}
          data-isnew={isNew ? 'true' : 'false'}
        >
          <span className="a-act-type">{who}</span>
          <span className="a-act-what">{what}</span>
          <span className="a-act-ago">{agoText}</span>
        </div>
      </Link>
      <button
        type="button"
        title="标为已读"
        className="a-btn sm ghost"
        style={{ alignSelf: 'center', marginLeft: 6 }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDismiss?.();
        }}
        data-testid={`${testid}-dismiss`}
      >
        ✓
      </button>
    </div>
  );
}

function msTs(iso) {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function ago(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ms = Date.now() - d.getTime();
  if (ms < 0) return isoDateTime(iso);
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// 只剩布局（grid / flex / 列表复位）,视觉一律走 admin.css 类。
const styles = {
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
    gap: 14,
  },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  rowWrap: { display: 'flex', alignItems: 'stretch', paddingRight: 10 },
  rowLink: { textDecoration: 'none', color: 'inherit', display: 'block', flex: 1, minWidth: 0 },
};
