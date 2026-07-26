import { useEffect, useMemo, useState } from 'react';
import { activityApi } from '../api/activity.js';
import SectionHead from './ui/SectionHead.jsx';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from './dates.js';

const PAGE_SIZE = 50;
// Anchor types — a curated list of the most useful event categories.
// Anything outside this list still appears under "其他" if seen.
const KNOWN_TYPES = [
  'auth.login.success',
  'auth.login.fail',
  'auth.2fa.success',
  'auth.refresh',
  'auth.logout',
  'post.created',
  'post.updated',
  'post.deleted',
  'comment.status',
  'comment.replied',
  'media.uploaded',
  'media.deleted',
  'media.alt_updated',
  'tag.created',
  'tag.updated',
  'tag.deleted',
  'profile.updated',
  'site.updated',
  'theme.updated',
  'integration.updated',
  'pet.updated',
  'now.created',
  'now.updated',
  'now.deleted',
  'project.updated',
  'project.deleted',
  'contact.updated',
];

export default function ActivityLog() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [filterType, setFilterType] = useState(null);
  const [textQuery, setTextQuery] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    activityApi
      .list({
        types: filterType ? [filterType] : undefined,
        q: textQuery.trim() || undefined,
        limit: PAGE_SIZE,
        offset,
      })
      .then((rows) => {
        if (!mounted) return;
        setItems((prev) => (offset === 0 ? rows : [...prev, ...rows]));
        setReachedEnd((rows || []).length < PAGE_SIZE);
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
  }, [offset, filterType, textQuery]);

  // Reset pagination when the filter changes.
  function pickFilter(t) {
    setFilterType(t);
    setOffset(0);
    setItems([]);
    setReachedEnd(false);
  }

  function pickQuery(q) {
    setTextQuery(q);
    setOffset(0);
    setItems([]);
    setReachedEnd(false);
  }

  function toggle(id) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Surface event types actually seen in the loaded items so the chip bar
  // adapts to the user's site without listing every theoretical type.
  const seenTypes = useMemo(() => {
    const set = new Set();
    items.forEach((it) => set.add(it.type));
    return set;
  }, [items]);

  return (
    <div>
      <SectionHead
        n="06"
        title="活动日志"
        lead="后台所有写操作都会写入 event_log。这里按时间倒序展示，可按类型筛选并展开 meta。"
      />

      <div className="a-toolbar">
        <div className="a-search" style={{ width: 320, maxWidth: '100%' }}>
          <input
            type="search"
            value={textQuery}
            onChange={(e) => pickQuery(e.target.value)}
            placeholder="搜 actor / target(如邮箱、文章 id、token 名)"
            data-testid="activity-search"
            aria-label="搜索 actor 或 target"
          />
        </div>
        {textQuery && (
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={() => pickQuery('')}
            data-testid="activity-search-clear"
          >清除</button>
        )}
      </div>

      <div className="a-toolbar" data-testid="activity-chips">
        <FilterChip
          label="全部"
          active={filterType == null}
          onClick={() => pickFilter(null)}
        />
        {KNOWN_TYPES.filter((t) => seenTypes.has(t)).map((t) => (
          <FilterChip
            key={t}
            label={t}
            active={filterType === t}
            onClick={() => pickFilter(t)}
          />
        ))}
        {[...seenTypes]
          .filter((t) => !KNOWN_TYPES.includes(t))
          .sort()
          .map((t) => (
            <FilterChip
              key={t}
              label={t}
              active={filterType === t}
              onClick={() => pickFilter(t)}
            />
          ))}
      </div>

      {error && <div className="a-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="a-panel">
        <table className="a-table" data-testid="activity-table">
          <thead>
            <tr>
              <th>类型</th>
              <th>操作者</th>
              <th>目标</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && !loading ? (
              <tr>
                <td colSpan={4}>
                  <div className="a-empty">暂无事件</div>
                </td>
              </tr>
            ) : (
              items.map((it) => (
                <Row
                  key={it.id}
                  item={it}
                  expanded={expanded.has(it.id)}
                  onToggle={() => toggle(it.id)}
                  onPickQuery={pickQuery}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      <div style={styles.footer}>
        {loading && <span className="a-muted">加载中…</span>}
        {!loading && !reachedEnd && (
          <button
            type="button"
            className="a-btn"
            onClick={() => setOffset(items.length)}
          >
            加载更多
          </button>
        )}
        {!loading && reachedEnd && items.length > 0 && (
          <span className="a-muted">— 末尾 —</span>
        )}
      </div>
    </div>
  );
}

function FilterChip({ label, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`a-chip${active ? ' on' : ''}`}
      aria-pressed={active}
      data-testid={`chip-${label}`}
    >
      {label}
    </button>
  );
}

function Row({ item, expanded, onToggle, onPickQuery }) {
  const hasMeta = item.meta && Object.keys(item.meta).length > 0;
  function pick(e, value) {
    e.stopPropagation();
    if (value) onPickQuery?.(value);
  }
  return (
    <>
      <tr style={{ cursor: 'pointer' }} onClick={onToggle} data-testid={`row-${item.id}`}>
        <td><span className="a-act-type">{item.type}</span></td>
        <td>
          {item.actor ? (
            <button
              type="button"
              style={styles.cellLink}
              onClick={(e) => pick(e, item.actor)}
              title="按此 actor 过滤"
              data-testid={`pick-actor-${item.id}`}
            >
              {item.actor}
            </button>
          ) : '—'}
        </td>
        <td className="a-act-what" style={{ maxWidth: 380 }}>
          {item.target ? (
            <button
              type="button"
              style={styles.cellLink}
              onClick={(e) => pick(e, item.target)}
              title="按此 target 过滤"
              data-testid={`pick-target-${item.id}`}
            >
              {item.target}
            </button>
          ) : '—'}
        </td>
        <td><span className="a-act-ago">{ago(item.created_at)}</span></td>
      </tr>
      {expanded && (
        <tr data-testid={`meta-${item.id}`}>
          <td colSpan={4} style={{ padding: 0 }}>
            {hasMeta ? (
              <pre className="a-num" style={styles.metaPre}>{JSON.stringify(item.meta, null, 2)}</pre>
            ) : (
              <div className="a-empty" style={{ padding: '12px 16px' }}>
                无 meta —— 后端未附加额外字段
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ago(iso) {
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
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return isoDate(iso);
}

// 只剩布局与两处无对应类的细节（单元格里的可点击文本、meta 折叠区）。
const styles = {
  footer: { marginTop: 12, display: 'flex', justifyContent: 'center' },
  cellLink: {
    background: 'transparent', border: 0, padding: 0, margin: 0,
    color: 'inherit', font: 'inherit', cursor: 'pointer',
    textDecoration: 'underline dotted var(--ink3)',
    textUnderlineOffset: 3,
  },
  metaPre: {
    margin: 0,
    padding: '10px 16px',
    fontSize: 11,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
};
