// 01 · 运营中枢 / 收件箱 —— 统一 triage 流。页面按「一件事」组织:
// 待审评论是主角(卡片 + 就地处置),宠物对话与登录异常收成两列紧凑
// 列表(只提供线索与入口)。顶部三张摘要卡把「今天有多少事」压成一行,
// 点一下滚到对应分区。
//
// 记忆点:评论卡处置后做移出动画(高度塌缩 + 淡出 0.25s)再从列表移除,
// 让「我刚处理掉一条」这件事在界面上留下痕迹。
//
// 全部由既有端点组合而成,无后端改动:
//   commentsApi.list/patch · apiPet.listConversations · activityApi.list

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { commentsApi } from '../api/comments.js';
import { apiPet } from '../api/pet.js';
import { activityApi } from '../api/activity.js';
import SectionHead from './ui/SectionHead.jsx';
import useCountUp from './ui/useCountUp.js';
import { useToast } from './ui/UIProvider.jsx';
import { fmtDateTime as isoDateTime } from './dates.js';

const LAST_SEEN_KEY = 'bl.admin.inbox.last_seen';
const DISMISSED_KEY = 'bl.admin.inbox.dismissed';
const SECTION_LIMIT = 10;
const AUTH_TYPES = ['auth.login.fail', 'auth.login.success', 'auth.2fa.fail'];
// 移出动画时长；卡片在此之后才真正从列表里删掉。与 CSS transition 同步,
// 减弱动效时 admin.css 关掉 transition,这里的计时仍然负责删除。
const EXIT_MS = 250;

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
// in localStorage so individual rows can be marked read without nuking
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
  // 正在播移出动画的评论 id;动画结束后从 comments 里删除。
  const [leaving, setLeaving] = useState(() => new Set());
  const [busyId, setBusyId] = useState(null);
  const [replyOpen, setReplyOpen] = useState(null);
  const [replyText, setReplyText] = useState('');
  const toast = useToast();
  const sectionRefs = useRef({});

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
        setLeaving(new Set());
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

  // 摘要卡的三个数:待审总量 + 今天新增的对话/事件。
  const stats = useMemo(() => {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const t0 = dayStart.getTime();
    return {
      comments: comments.length,
      conversations: conversations.filter((c) => msTs(c.last_msg_at) >= t0).length,
      auth: authEvents.filter((e) => msTs(e.created_at) >= t0).length,
    };
  }, [comments, conversations, authEvents]);

  function markAllRead() {
    const now = Date.now();
    writeLastSeen(now);
    setLastSeen(now);
  }

  function focusSection(key) {
    const el = sectionRefs.current[key];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // 动画结束的收尾:真正把卡片从数据里摘掉。身份必须稳定,
  // 否则 CardShell 的退场 effect 会被反复重启。
  const dropComment = useCallback((id) => {
    setComments((arr) => arr.filter((c) => c.id !== id));
    setLeaving((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  function startLeave(id) {
    setLeaving((prev) => new Set(prev).add(id));
    if (replyOpen === id) {
      setReplyOpen(null);
      setReplyText('');
    }
  }

  // 通过 / 垃圾:先等服务端确认再播移出动画 —— 失败的卡片不该先飞走再飞回来。
  async function moderate(c, status) {
    setBusyId(c.id);
    try {
      await commentsApi.patch(c.id, { status });
      startLeave(c.id);
      toast.success(status === 'approved' ? `已通过 ${c.who} 的评论` : '已标为垃圾');
    } catch (err) {
      toast.error(`操作失败：${err?.detail || err?.message}`);
    } finally {
      setBusyId(null);
    }
  }

  // 回复不改审核状态(后端语义如此),但在收件箱里算「已处置」,
  // 所以卡片同样移出；文案里说明它仍在评论页待审。
  async function submitReply(c) {
    const text = replyText.trim();
    if (!text) return;
    setBusyId(c.id);
    try {
      await commentsApi.patch(c.id, { reply_body: text });
      startLeave(c.id);
      toast.success('已回复，该评论仍在评论页待审');
    } catch (err) {
      toast.error(`回复失败：${err?.detail || err?.message}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div data-testid="inbox-page">
      <div style={styles.head}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <SectionHead
            n="01"
            title="收件箱"
            lead="待审评论在这里就地处置；宠物对话与登录异常只给线索和入口。"
          />
        </div>
        <div style={styles.headActions}>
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
        <div className="a-error" style={{ marginBottom: 14 }}>
          部分模块加载失败:{error}(其他模块仍可用)
        </div>
      )}

      <div className="a-todo-row" data-testid="inbox-summary">
        <StatCard
          testid="inbox-stat-comments"
          value={stats.comments}
          tone="amber"
          title="待审评论"
          hint="通过后才会出现在公开页"
          onClick={() => focusSection('comments')}
        />
        <StatCard
          testid="inbox-stat-conversations"
          value={stats.conversations}
          tone="blue"
          title="今日宠物对话"
          hint="访客今天和宠物聊了几轮"
          onClick={() => focusSection('conversations')}
        />
        <StatCard
          testid="inbox-stat-auth"
          value={stats.auth}
          tone=""
          title="今日事件"
          hint="登录成功 / 失败与二次验证"
          onClick={() => focusSection('auth')}
        />
      </div>

      {/* 主角区不套面板:每条评论自己就是一张卡,再包一层同色面板只会糊成一团。 */}
      <section
        data-testid="inbox-comments"
        ref={(el) => {
          sectionRefs.current.comments = el;
        }}
        style={{ marginBottom: 18 }}
      >
        <div className="a-panel-head" style={styles.sectionHead}>
          <b>
            评论待审
            <span className="a-muted" style={{ marginLeft: 8 }}>{comments.length} 条</span>
          </b>
          <Link to="/admin/comments">前往评论 →</Link>
        </div>
        <div style={styles.cardList}>
          {comments.length === 0 ? (
            <div className="a-panel"><EmptyInbox loading={loading} /></div>
          ) : (
            comments.map((c) => (
              <CommentCard
                key={c.id}
                c={c}
                leaving={leaving.has(c.id)}
                onLeft={dropComment}
                isNew={msTs(c.created_at) > lastSeen && !isDismissed('comments', c.id)}
                busy={busyId === c.id}
                replyOpen={replyOpen === c.id}
                replyText={replyText}
                onReplyText={setReplyText}
                onToggleReply={() => {
                  setReplyOpen(replyOpen === c.id ? null : c.id);
                  setReplyText('');
                }}
                onApprove={() => moderate(c, 'approved')}
                onSpam={() => moderate(c, 'spam')}
                onSubmitReply={() => submitReply(c)}
                onDismiss={() => dismissOne('comments', c.id)}
              />
            ))
          )}
        </div>
      </section>

      <div style={styles.grid}>
        <CompactSection
          testid="inbox-conversations"
          title="宠物新对话"
          link={{ to: '/admin/pet?tab=conversations', label: '查看全部 →' }}
          rows={conversations}
          empty="暂无对话"
          innerRef={(el) => {
            sectionRefs.current.conversations = el;
          }}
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

        <CompactSection
          testid="inbox-auth"
          title="登录与异常"
          link={{ to: '/admin/activity-log', label: '查看全部 →' }}
          rows={authEvents}
          empty="暂无登录事件"
          innerRef={(el) => {
            sectionRefs.current.auth = el;
          }}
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

// 摘要卡:大号数字(滚动)+ 标题 + 一句解释,整卡可点跳到分区。
function StatCard({ testid, value, tone, title, hint, onClick }) {
  const shown = useCountUp(value);
  return (
    <button
      type="button"
      className="a-todo-card a-lift"
      style={styles.statCard}
      onClick={onClick}
      data-testid={testid}
    >
      <div className={`a-todo-num ${tone}`}>
        {typeof shown === 'number' ? shown : value}
      </div>
      <div className="a-todo-body">
        <b>{title}</b>
        <span>{hint}</span>
      </div>
    </button>
  );
}

// 待审评论卡。左边是内容(谁 / 何时 / 正文 / 所在文章),右边是处置。
// 处置后由 leaving 触发退场,退场结束才 onLeft 摘掉数据。
function CommentCard({
  c, leaving, onLeft, isNew, busy, replyOpen, replyText,
  onReplyText, onToggleReply, onApprove, onSpam, onSubmitReply, onDismiss,
}) {
  const testid = `inbox-row-comments-${c.id}`;
  return (
    <CollapseOut leaving={leaving} onDone={() => onLeft(c.id)}>
      <article
        className="a-panel"
        style={{ borderLeft: `2px solid ${isNew ? 'var(--acc)' : 'var(--line)'}` }}
        data-isnew={isNew ? 'true' : 'false'}
        data-testid={testid}
      >
        <div className="a-panel-body" style={styles.cardBody}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={styles.cardMeta}>
              <b style={{ fontWeight: 500 }}>{c.who}</b>
              <span className="a-num a-muted">#{c.id}</span>
              <span className="a-num a-muted">{isoDateTime(c.created_at)}</span>
              {isNew && <span className="a-pill draft"><i />新</span>}
            </div>
            <p style={styles.cardText}>{c.body}</p>
            <a
              className="a-link"
              href={`/p/${encodeURIComponent(c.post_id || '')}#comment-${c.id}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: 12 }}
              data-testid={`${testid}-post`}
            >
              {c.post_title || c.post_id || '未知文章'} ↗
            </a>
          </div>
          <div style={styles.cardActions}>
            <button
              type="button"
              className="a-btn sm primary"
              onClick={onApprove}
              disabled={busy}
              data-testid={`${testid}-approve`}
            >
              通过
            </button>
            <button
              type="button"
              className="a-btn sm danger"
              onClick={onSpam}
              disabled={busy}
              data-testid={`${testid}-spam`}
            >
              垃圾
            </button>
            <button
              type="button"
              className="a-btn sm"
              onClick={onToggleReply}
              disabled={busy}
              data-testid={`${testid}-reply`}
            >
              {replyOpen ? '收起' : '回复'}
            </button>
            <button
              type="button"
              className="a-btn sm ghost"
              title="标为已读（不改审核状态）"
              onClick={onDismiss}
              disabled={busy}
              data-testid={`${testid}-dismiss`}
            >
              忽略
            </button>
          </div>
        </div>
        {replyOpen && (
          <div className="a-panel-body" style={styles.replyBox} data-testid={`${testid}-replybox`}>
            <textarea
              className="a-textarea"
              rows={3}
              value={replyText}
              onChange={(e) => onReplyText(e.target.value)}
              placeholder="以站长身份回复…"
              aria-label={`回复 ${c.who}`}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <button
                type="button"
                className="a-btn sm primary"
                onClick={onSubmitReply}
                disabled={busy || !replyText.trim()}
                data-testid={`${testid}-reply-send`}
              >
                {busy ? '发送中…' : '发送回复'}
              </button>
            </div>
          </div>
        )}
      </article>
    </CollapseOut>
  );
}

// 退场容器:量出当前高度 → 下一帧收到 0,同时淡出并右移一点。
// 删除时机由 timer 决定,与 transition 是否真的跑起来无关(减弱动效下
// admin.css 会关掉 transition,卡片仍然会按时消失)。
function CollapseOut({ leaving, onDone, children }) {
  const ref = useRef(null);
  const doneRef = useRef(onDone);
  const [box, setBox] = useState(null);
  doneRef.current = onDone;

  useEffect(() => {
    if (!leaving) return undefined;
    const h = ref.current ? ref.current.offsetHeight : 0;
    setBox({ height: h, opacity: 1, transform: 'none' });
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() =>
        setBox({ height: 0, opacity: 0, transform: 'translateX(12px)' }));
    });
    const timer = setTimeout(() => doneRef.current(), EXIT_MS + 10);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      clearTimeout(timer);
    };
  }, [leaving]);

  return (
    <div
      ref={ref}
      style={{
        overflow: 'hidden',
        marginBottom: leaving ? 0 : 12,
        transition: `height ${EXIT_MS}ms cubic-bezier(0.2, 0.7, 0.3, 1),`
          + ` opacity ${EXIT_MS}ms linear, transform ${EXIT_MS}ms ease-in,`
          + ` margin-bottom ${EXIT_MS}ms ease-in`,
        ...(box || {}),
      }}
    >
      {children}
    </div>
  );
}

// 空状态:终端彩蛋一枚 —— 没事可做时宠物就该睡觉。
function EmptyInbox({ loading }) {
  if (loading) return <div className="a-empty">加载中…</div>;
  return (
    <div className="a-empty" data-testid="inbox-empty">
      <pre style={styles.pet}>
        {'   ╱|、    z\n  (˚ˎ 。7   z\n   |、˜〵   z\n   じしˍ,)ノ'}
      </pre>
      <b style={{ color: 'var(--ink2)', fontWeight: 500 }}>收件箱清空了</b>
      <div style={{ marginTop: 2 }}>暂无待审评论</div>
    </div>
  );
}

// 紧凑分区:宠物对话 / 登录异常。这里只做「扫一眼 + 点进去」。
function CompactSection({ testid, title, link, rows, empty, renderRow, innerRef }) {
  return (
    <section className="a-panel" style={{ minWidth: 0 }} data-testid={testid} ref={innerRef}>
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
  head: { display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' },
  headActions: { display: 'flex', alignItems: 'center', gap: 10 },
  statCard: { font: 'inherit', textAlign: 'left', cursor: 'pointer', width: '100%' },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
    gap: 14,
  },
  sectionHead: { padding: '10px 2px' },
  cardList: { paddingTop: 14 },
  cardBody: { display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' },
  cardMeta: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, lineHeight: 1.5 },
  cardText: { margin: '6px 0 8px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  cardActions: { display: 'flex', flexDirection: 'column', gap: 6, flex: 'none', width: 78 },
  replyBox: { borderTop: '1px solid var(--line)', paddingTop: 12 },
  pet: {
    fontFamily: 'var(--mono)',
    fontSize: 11,
    lineHeight: 1.35,
    color: 'var(--acc)',
    margin: '0 0 10px',
  },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  rowWrap: { display: 'flex', alignItems: 'stretch', paddingRight: 10 },
  rowLink: { textDecoration: 'none', color: 'inherit', display: 'block', flex: 1, minWidth: 0 },
};
