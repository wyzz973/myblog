import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { usePostComments } from '../api/hooks.js';

function fmtDate(iso) {
  try {
    return String(iso).slice(0, 10);
  } catch {
    return '';
  }
}

// 访客身份(昵称+邮箱)缓存在 localStorage,回访免重填。邮箱只用于
// 后端通知/去重,存储为 hash,永不公开展示。
const WHO_KEY = 'bl.comment.who';
const EMAIL_KEY = 'bl.comment.email';

export default function Comments({ postId, enabled = true }) {
  const { data: comments, loading } = usePostComments(postId);
  const [who, setWho] = useState('');
  const [email, setEmail] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: 'ok' | 'err', text }

  useEffect(() => {
    try {
      setWho(localStorage.getItem(WHO_KEY) || '');
      setEmail(localStorage.getItem(EMAIL_KEY) || '');
    } catch { /* localStorage blocked */ }
  }, []);

  const list = comments || [];
  const canSubmit = !submitting
    && who.trim().length > 0
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    && body.trim().length > 0;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setNotice(null);
    try {
      await api.posts.addComment(postId, {
        who: who.trim(),
        email: email.trim(),
        body: body.trim(),
      });
      try {
        localStorage.setItem(WHO_KEY, who.trim());
        localStorage.setItem(EMAIL_KEY, email.trim());
      } catch { /* localStorage blocked */ }
      setBody('');
      setNotice({ kind: 'ok', text: '✓ submitted — will appear after review' });
    } catch (err) {
      const msg = String(err?.message || '');
      setNotice({
        kind: 'err',
        text: msg.startsWith('429')
          ? '! too fast — wait a minute and retry'
          : msg.startsWith('403')
            ? '! comments are closed on this post'
            : '! failed to submit — try again later',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // 评论关闭且没有历史评论时整个区块不渲染,阅读页保持干净。
  if (!enabled && list.length === 0) return null;

  return (
    <div className="reader-comments" data-pet-block="comments">
      <div className="comments-head">
        comments{loading ? '' : ` · ${list.length}`}
      </div>

      {list.length === 0 && !loading && (
        <div className="comments-empty">no comments yet — start the thread ↓</div>
      )}

      <ul className="comments-list">
        {list.map((c) => (
          <li key={c.id} className="comment">
            <div className="comment-meta">
              <span className="comment-who">{c.who}</span>
              <span className="dot-sep">·</span>
              <span className="comment-date">{fmtDate(c.created_at)}</span>
            </div>
            <div className="comment-body">{c.body}</div>
            {c.admin_reply && (
              <div className="comment-reply">
                <div className="comment-meta">
                  <span className="comment-who author">↳ {c.admin_reply.who}</span>
                  <span className="comment-badge">author</span>
                  <span className="dot-sep">·</span>
                  <span className="comment-date">{fmtDate(c.admin_reply.created_at)}</span>
                </div>
                <div className="comment-body">{c.admin_reply.body}</div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {!enabled && (
        <div className="comments-empty">comments are closed</div>
      )}

      {enabled && (
        <form className="comment-form" onSubmit={onSubmit}>
          <div className="comment-form-row">
            <input
              type="text"
              placeholder="name"
              maxLength={64}
              value={who}
              onChange={(e) => setWho(e.target.value)}
              aria-label="name"
            />
            <input
              type="email"
              placeholder="email (never shown)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="email"
            />
          </div>
          <textarea
            placeholder="write a comment…"
            maxLength={4000}
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-label="comment"
          />
          <div className="comment-form-foot">
            {notice && (
              <span className={`comment-notice ${notice.kind}`}>{notice.text}</span>
            )}
            <button type="submit" className="comment-submit" disabled={!canSubmit}>
              {submitting ? '…' : '↩ submit'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
