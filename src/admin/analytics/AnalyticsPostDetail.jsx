// Per-post analytics drilldown (Task 25c, extended 25b-csv-drilldown).
// Mounted at /admin/analytics/posts/:postId — shows the post title, total
// hits in the active window, and a daily timeseries chart. Range chips
// mirror the parent Analytics page; arbitrary `since:` and `range:`
// tokens carried over from the parent's URL state are accepted as-is so
// the drilldown chart matches what the user was just looking at.

import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiAnalytics } from '../../api/analytics.js';
import SectionHead from '../ui/SectionHead.jsx';

const RANGE_PRESETS = [
  { id: '7d', label: '7 天' },
  { id: '30d', label: '30 天' },
  { id: '90d', label: '90 天' },
];

function isAcceptedRange(token) {
  if (typeof token !== 'string') return false;
  if (RANGE_PRESETS.some((p) => p.id === token)) return true;
  if (token.startsWith('since:') || token.startsWith('range:')) return true;
  return false;
}

function formatRangeLabel(token) {
  if (token.startsWith('since:')) return `自 ${token.slice('since:'.length)}`;
  if (token.startsWith('range:')) {
    const [a, b] = token.slice('range:'.length).split('..');
    return `${a} → ${b}`;
  }
  return null;
}

export default function AnalyticsPostDetail() {
  const { postId } = useParams();
  const [params, setParams] = useSearchParams();
  const rawRange = params.get('range');
  const range = isAcceptedRange(rawRange) ? rawRange : '30d';
  const customLabel = formatRangeLabel(range);

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    apiAnalytics.postTimeseries(postId, range)
      .then((res) => alive && (setData(res), setError(null)))
      .catch((e) => alive && setError(e?.detail || e?.message || 'load failed'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [postId, range]);

  return (
    <div data-testid="analytics-post-detail">
      <Link to={`/admin/analytics?range=${range}`} className="a-btn sm" style={{ marginBottom: 12 }}>
        ← 返回数据分析
      </Link>
      <SectionHead
        title={data?.title || postId}
        lead={<><span className="a-num">{postId}</span> · 单篇文章的每日访问量。今天的数字是实时的（来自 hit_events）,历史天数来自 hit_daily 汇总。</>}
      />

      <div className="a-toolbar">
        {customLabel && (
          <span
            className="a-num a-muted"
            data-testid="range-custom-label"
            title="窗口由父页 ?range=... 传递"
          >{customLabel}</span>
        )}
        {RANGE_PRESETS.map((p) => (
          <button
            type="button"
            key={p.id}
            data-testid={`range-${p.id}`}
            onClick={() => setParams({ range: p.id })}
            className={`a-chip${range === p.id ? ' on' : ''}`}
          >{p.label}</button>
        ))}
      </div>

      {loading && <div className="a-muted">加载中…</div>}

      {error && (
        <div className="a-error" role="alert" data-testid="post-detail-error">
          {error}
        </div>
      )}

      {!loading && !error && data && (
        <>
          <div className="a-quiet-row">
            <div className="a-quiet">
              <span>窗口总访问</span>
              <b data-testid="post-detail-total">{data.total.toLocaleString()}</b>
            </div>
            <div className="a-quiet">
              <span>统计天数</span>
              <b>{data.timeseries.length}</b>
            </div>
          </div>

          <section className="a-panel">
            <div className="a-panel-head"><b>每日访问</b></div>
            <div className="a-panel-body">
              <HitsChart series={data.timeseries} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function HitsChart({ series }) {
  const width = 720;
  const height = 180;
  const padX = 24;
  const padY = 16;
  const data = useMemo(() => series.map((p) => ({
    date: p.date,
    hits: Number(p.hits ?? 0),
  })), [series]);
  if (!data.length) return <div className="a-muted">这段时间内没有访问。</div>;
  const max = Math.max(1, ...data.map((d) => d.hits));
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const barGap = 2;
  const barW = Math.max(1, innerW / data.length - barGap);
  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label={`每日访问，${data.length} 天，最高 ${max}`}
      >
        <line
          x1={padX} x2={width - padX}
          y1={height - padY} y2={height - padY}
          stroke="var(--line)" strokeWidth="1"
        />
        {data.map((d, i) => {
          const h = (d.hits / max) * innerH;
          const x = padX + i * (barW + barGap);
          const y = height - padY - h;
          return (
            <rect
              key={d.date}
              data-testid={`bar-${d.date}`}
              x={x} y={y} width={barW} height={Math.max(1, h)}
              fill="var(--acc)"
            >
              <title>{`${d.date}: ${d.hits}`}</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}
