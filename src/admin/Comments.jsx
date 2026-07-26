import { Fragment, useCallback, useEffect, useState } from 'react';
import { commentsApi } from '../api/comments.js';
import { fmtDateTime } from './dates.js';
import { useConfirm, useToast } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';
import useSyncedSearchParams from './useSyncedSearchParams.js';

// Backend status enum is pending|approved|spam; "all" is a frontend-only
// pseudo-filter that omits the status query param.
const TABS = [
  { key: 'pending', label: '待审' },
  { key: 'approved', label: '已通过' },
  { key: 'spam', label: '垃圾' },
  { key: 'all', label: '全部' },
];

// 状态 → pill 皮肤 + 中文标签。待审=待办（黄）,通过=正常（绿）,垃圾=危险（红）。
const STATUS_META = {
  pending: { tone: 'draft', label: '待审' },
  approved: { tone: 'ok', label: '已通过' },
  spam: { tone: 'danger', label: '垃圾' },
};

const URL_SCHEMA = [
  { key: 'status', defaultValue: 'pending' },
  { key: 'post_id', defaultValue: '' },
  { key: 'q', defaultValue: '' },
];

export default function Comments() {
  // 把 tab / post_id 过滤 / 文本搜索都挂到 URL，于是
  // /admin/comments?status=all&post_id=vps 这样的深链能直接落到目标视图，
  // 也方便从 Inbox / Reader admin bar / Dashboard tile 跳过来。
  const [filters, setFilters] = useSyncedSearchParams(URL_SCHEMA);
  const tab = filters.status;
  const postFilter = filters.post_id;
  const textQuery = filters.q;
  const setTab = (v) => setFilters({ status: v });
  const setPostFilter = (v) => setFilters({ post_id: v });
  const setTextQuery = (v) => setFilters({ q: v });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [replyOpen, setReplyOpen] = useState(null); // id of comment whose reply form is open
  const [replyText, setReplyText] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setSelected(new Set());
    commentsApi
      .list({
        status: tab === 'all' ? undefined : tab,
        post_id: postFilter.trim() || undefined,
        q: textQuery.trim() || undefined,
      })
      .then((rows) => {
        if (!mounted) return;
        setItems(rows || []);
        setError(null);
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || 'failed to load');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [tab, postFilter, textQuery, reloadTick]);

  function toggleSelected(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === items.length && items.length > 0
        ? new Set()
        : new Set(items.map((c) => c.id)),
    );
  }

  async function bulkAction(action) {
    if (selected.size === 0) return;
    const verb = { approve: '通过', spam: '标垃圾', pending: '退回待审', delete: '删除' }[action];
    const ok = await confirm({
      title: `${verb}评论`,
      message: `确定${verb} ${selected.size} 条评论吗？`,
      confirmLabel: verb,
      destructive: action === 'delete',
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const ids = [...selected];
      const res = await commentsApi.bulk(action, ids);
      setSelected(new Set());
      reload();
      if (typeof res?.affected === 'number' && res.affected !== ids.length) {
        toast.info(`已处理 ${res.affected}/${ids.length} 条`);
      } else {
        toast.success(`已${verb} ${ids.length} 条评论`);
      }
    } catch (err) {
      toast.error(`批量操作失败：${err?.detail || err?.message}`);
    } finally {
      setBulkBusy(false);
    }
  }

  async function setStatus(c, status) {
    setBusyId(c.id);
    // Optimistic
    const prev = items;
    setItems((arr) =>
      arr.map((x) => (x.id === c.id ? { ...x, status } : x)),
    );
    try {
      const res = await commentsApi.patch(c.id, { status });
      // Reconcile from server response
      setItems((arr) =>
        arr.map((x) =>
          x.id === c.id ? { ...x, status: res.status, flag: res.flag } : x,
        ),
      );
      // If we just moved a comment out of the current tab, drop it.
      if (tab !== 'all' && res.status !== tab) {
        setItems((arr) => arr.filter((x) => x.id !== c.id));
      }
    } catch (err) {
      setItems(prev);
      toast.error(`更新失败：${err?.detail || err?.message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function onDelete(c) {
    const ok = await confirm({
      title: '删除评论',
      message: `确定删除 “${c.who}” 的评论吗？此操作不可撤销。`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setBusyId(c.id);
    const prev = items;
    setItems((arr) => arr.filter((x) => x.id !== c.id));
    try {
      await commentsApi.remove(c.id);
      toast.success('已删除');
    } catch (err) {
      setItems(prev);
      toast.error(`删除失败：${err?.detail || err?.message}`);
    } finally {
      setBusyId(null);
    }
  }

  async function submitReply(c) {
    const text = replyText.trim();
    if (!text) return;
    setBusyId(c.id);
    try {
      await commentsApi.patch(c.id, { reply_body: text });
      setReplyOpen(null);
      setReplyText('');
      toast.success('已回复');
      reload();
    } catch (err) {
      toast.error(`回复失败：${err?.detail || err?.message}`);
    } finally {
      setBusyId(null);
    }
  }

  const allSelected = items.length > 0 && selected.size === items.length;

  return (
    <div>
      <SectionHead
        n="03"
        title="评论"
        count={loading ? '加载中…' : `${items.length} 条`}
      />

      <div className="a-toolbar">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`a-chip${t.key === tab ? ' on' : ''}`}
            aria-pressed={t.key === tab}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
        <input
          type="text"
          className="a-input"
          value={postFilter}
          onChange={(e) => setPostFilter(e.target.value)}
          placeholder="按文章 id 过滤（如 vps）"
          aria-label="按文章 id 过滤"
          style={{ width: 190 }}
          data-testid="post-filter"
        />
        {postFilter && (
          <button type="button" className="a-btn sm ghost" onClick={() => setPostFilter('')}>
            清除
          </button>
        )}
        <div className="a-search">
          <input
            type="search"
            value={textQuery}
            onChange={(e) => setTextQuery(e.target.value)}
            placeholder="搜作者 / 正文…"
            data-testid="text-search"
            aria-label="搜索作者或评论正文"
          />
        </div>
        {textQuery && (
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={() => setTextQuery('')}
            data-testid="text-search-clear"
          >
            清除
          </button>
        )}
      </div>

      {error && <div className="a-error" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="a-panel">
        <table className="a-table">
          <thead>
            <tr>
              <th style={{ width: 34 }}>
                <button
                  type="button"
                  className={`a-cb${allSelected ? ' on' : selected.size > 0 ? ' mixed' : ''}`}
                  onClick={toggleAll}
                  aria-pressed={allSelected}
                  aria-label={allSelected ? '取消全选' : `全选 ${items.length} 条`}
                  data-testid="select-all"
                />
              </th>
              <th>评论</th>
              <th>文章</th>
              <th>状态</th>
              <th>时间</th>
              <th style={{ width: 1 }} />
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && !loading && !error && (
              <tr>
                <td colSpan={6}>
                  <div className="a-empty">
                    {tab === 'all' ? '还没有评论' : `没有${TABS.find((t) => t.key === tab)?.label}评论`}
                  </div>
                </td>
              </tr>
            )}
            {items.map((c) => {
              const isBusy = busyId === c.id;
              const replyForThis = replyOpen === c.id;
              const picked = selected.has(c.id);
              const meta = STATUS_META[c.status] || { tone: 'neutral', label: c.status };
              return (
                <Fragment key={c.id}>
                  <tr className={picked ? 'selected' : undefined} data-testid={`comment-${c.id}`}>
                    <td>
                      <button
                        type="button"
                        className={`a-cb${picked ? ' on' : ''}`}
                        onClick={() => toggleSelected(c.id)}
                        aria-pressed={picked}
                        aria-label={`选择 ${c.who} 的评论`}
                        data-testid={`select-${c.id}`}
                      />
                    </td>
                    {/* 不挂 .t-title:那条规则把后代 span 一律拍成 display:block,
                        会把「被举报」pill 撑成占满整行的长条。 */}
                    <td style={{ minWidth: 260, maxWidth: 460 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          lineHeight: 1.5,
                        }}
                      >
                        <b style={{ fontWeight: 500 }}>{c.who}</b>
                        <span className="a-num">#{c.id}</span>
                        {c.parent_id != null && (
                          <span className="a-tag-chip">回复 #{c.parent_id}</span>
                        )}
                        {c.flag && (
                          <span className="a-pill danger" data-testid={`flag-${c.id}`}>
                            <i />被举报
                          </span>
                        )}
                      </div>
                      <div
                        className="a-muted"
                        title={c.body}
                        style={{
                          marginTop: 2,
                          whiteSpace: 'pre-wrap',
                          display: '-webkit-box',
                          WebkitBoxOrient: 'vertical',
                          WebkitLineClamp: 2,
                          overflow: 'hidden',
                        }}
                      >
                        {c.body}
                      </div>
                    </td>
                    <td>
                      <a
                        href={`/p/${encodeURIComponent(c.post_id)}#comment-${c.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="a-btn sm ghost"
                        title={`在新标签页打开 ${c.post_id}`}
                        data-testid={`comment-post-link-${c.id}`}
                      >
                        {c.post_title || c.post_id} ↗
                      </a>
                    </td>
                    <td>
                      <span className={`a-pill ${meta.tone}`}><i />{meta.label}</span>
                    </td>
                    <td>
                      <span className="a-num" data-testid={`comment-time-${c.id}`}>
                        {fmtDateTime(c.created_at)}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      <span className="a-rowactions">
                        {c.status !== 'approved' && (
                          <button
                            type="button"
                            className="a-btn sm"
                            onClick={() => setStatus(c, 'approved')}
                            disabled={isBusy}
                          >
                            通过
                          </button>
                        )}
                        {c.status !== 'spam' && (
                          <button
                            type="button"
                            className="a-btn sm"
                            onClick={() => setStatus(c, 'spam')}
                            disabled={isBusy}
                          >
                            标垃圾
                          </button>
                        )}
                        {c.status !== 'pending' && (
                          <button
                            type="button"
                            className="a-btn sm"
                            onClick={() => setStatus(c, 'pending')}
                            disabled={isBusy}
                          >
                            退回待审
                          </button>
                        )}
                        <button
                          type="button"
                          className="a-btn sm"
                          onClick={() => {
                            setReplyOpen(replyForThis ? null : c.id);
                            setReplyText('');
                          }}
                          disabled={isBusy}
                        >
                          {replyForThis ? '取消回复' : '回复'}
                        </button>
                        <button
                          type="button"
                          className="a-btn sm ghost"
                          onClick={() => onDelete(c)}
                          disabled={isBusy}
                          aria-label={`删除 ${c.who} 的评论`}
                        >
                          删除
                        </button>
                      </span>
                    </td>
                  </tr>
                  {replyForThis && (
                    <tr data-testid={`reply-row-${c.id}`}>
                      <td colSpan={6}>
                        <textarea
                          className="a-textarea"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="以站长身份回复…"
                          aria-label={`回复 ${c.who}`}
                          rows={3}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                          <button
                            type="button"
                            className="a-btn primary"
                            onClick={() => submitReply(c)}
                            disabled={isBusy || !replyText.trim()}
                          >
                            {isBusy ? '发送中…' : '发送回复'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected.size > 0 && (
        <div className="a-bulkbar" data-testid="bulk-bar">
          <span>已选 <b className="count">{selected.size}</b> 条</span>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm"
            onClick={() => bulkAction('approve')}
            disabled={bulkBusy}
            data-testid="bulk-approve"
          >
            批量通过
          </button>
          <button
            type="button"
            className="a-btn sm"
            onClick={() => bulkAction('spam')}
            disabled={bulkBusy}
          >
            批量标垃圾
          </button>
          <button
            type="button"
            className="a-btn sm"
            onClick={() => bulkAction('pending')}
            disabled={bulkBusy}
          >
            批量退回待审
          </button>
          <button
            type="button"
            className="a-btn sm danger"
            onClick={() => bulkAction('delete')}
            disabled={bulkBusy}
          >
            批量删除
          </button>
          <span className="sep" />
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={() => setSelected(new Set())}
            disabled={bulkBusy}
          >
            清除选择
          </button>
        </div>
      )}
    </div>
  );
}
