import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiAnalytics } from '../api/analytics.js';
import SectionHead from './ui/SectionHead.jsx';

const RANGES = [
  { id: '7d', label: '7 天' },
  { id: '30d', label: '30 天' },
  { id: '90d', label: '90 天' },
];

export default function Analytics() {
  const [range, setRange] = useState('30d');
  const [bundle, setBundle] = useState(null);
  const [posts, setPosts] = useState(null);
  const [tags, setTags] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    Promise.all([
      apiAnalytics.bundle(range),
      apiAnalytics.posts(range),
      apiAnalytics.tags(range),
    ])
      .then(([b, p, t]) => {
        if (!mounted) return;
        setBundle(b);
        setPosts(p);
        setTags(t);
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
  }, [range]);

  return (
    <div>
      <SectionHead title="数据分析" lead="查看所选时间窗口内的访问趋势与内容表现。" />

      <div className="a-toolbar">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRange(r.id)}
            className={`a-chip${r.id === range ? ' on' : ''}`}
          >
            {r.label}
          </button>
        ))}
        <SinceDatePicker range={range} onChange={setRange} />
        <span className="spacer" />
        <ExportCsvButton range={range} />
      </div>

      {loading && <div className="a-muted">正在加载数据…</div>}
      {error && !loading && <div className="a-error">错误:{error}</div>}

      {!loading && !error && bundle && (
        <>
          <Panel title="每日访问">
            <div className="a-panel-body">
              <HitsChart series={bundle.timeseries || []} />
            </div>
          </Panel>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
            <Panel title="热门路径">
              <RankTable
                rows={(bundle.top_paths || []).map((r) => ({
                  label: r.path,
                  count: r.hits,
                }))}
              />
            </Panel>
            <Panel title="来源排行">
              <RankTable
                rows={(bundle.top_referrers || []).map((r) => ({
                  label: r.referrer || '直接访问',
                  count: r.hits,
                }))}
              />
            </Panel>
            <Panel title="国家 / 地区排行">
              <RankTable
                rows={(bundle.top_countries || []).map((r) => ({
                  label: r.country || '未知',
                  count: r.hits,
                }))}
              />
            </Panel>
            <Panel title="热门文章">
              <RankTable
                rows={(posts || []).map((r) => ({
                  label: r.title || r.post_id,
                  count: r.hits,
                  href: `/admin/analytics/posts/${encodeURIComponent(r.post_id)}?range=${range}`,
                  testId: `hot-post-${r.post_id}`,
                }))}
              />
            </Panel>
            <Panel title="热门标签">
              <RankTable
                rows={(tags || []).map((r) => ({
                  label: r.name || r.slug,
                  count: r.hits,
                }))}
              />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

function Panel({ title, children }) {
  return (
    <section className="a-panel" style={{ marginBottom: 14 }}>
      <div className="a-panel-head"><b>{title}</b></div>
      {children}
    </section>
  );
}

function HitsChart({ series }) {
  // Inline SVG bar chart. No libraries.
  const width = 720;
  const height = 180;
  const padX = 24;
  const padY = 16;
  // 悬停交互:hover 存当前柱的下标;命中区是整列(比柱子本身宽、
  // 贯穿全高),鼠标不必精确压在细柱上。
  const [hover, setHover] = useState(null);

  const data = useMemo(() => series.map((p) => ({
    date: p.date,
    hits: Number(p.hits ?? 0),
  })), [series]);

  if (!data.length) {
    return <div className="a-muted">这个时间范围内暂无访问。</div>;
  }
  const max = Math.max(1, ...data.map((d) => d.hits));
  const nonZero = data.reduce((n, d) => n + (d.hits > 0 ? 1 : 0), 0);
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const barGap = 2;
  // 单点的特殊情况：把柱宽限到合理上限并居中渲染，否则 1 根柱占满整个轴
  // 视觉空旷。多点时按等分计算。
  let barW;
  let barX0;
  if (data.length === 1) {
    barW = Math.min(64, innerW / 2);
    barX0 = padX + (innerW - barW) / 2;
  } else {
    barW = Math.max(1, innerW / data.length - barGap);
    barX0 = padX;
  }
  // 「零访问日」用 1px baseline tick（var(--line2)）来让轴上每一天都有
  // 可见标记，避免 30 天里只有一根柱时主视图看起来像是断的。
  const baselineY = height - padY;
  const tickH = 2;

  const hovered = hover != null ? data[hover] : null;
  const slotW = data.length === 1 ? barW : barW + barGap;
  const hoverX = hover != null
    ? barX0 + hover * (data.length === 1 ? 0 : slotW) + barW / 2
    : 0;
  const hoverBarH = hovered ? (hovered.hits / max) * innerH : 0;

  return (
    // viewBox 等比缩放:不设上限宽度的话,宽屏上 180 高的图会被吹到 400+px,
    // 里面的字号和柱宽全跟着放大。880px 上限 ≈ 220px 渲染高,密度刚好。
    // 外层 relative:tooltip 是 HTML 浮层,用 viewBox 坐标换算成百分比定位,
    // 跟着 SVG 一起缩放不会漂。
    <div style={{ maxWidth: 880, position: 'relative' }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label={`每日访问，${data.length} 天，最高 ${max}`}
        onMouseLeave={() => setHover(null)}
      >
        <line
          x1={padX}
          x2={width - padX}
          y1={baselineY}
          y2={baselineY}
          stroke="var(--line)"
          strokeWidth="1"
        />
        {/* 悬停参考线:从柱顶延伸到顶部,弱化为虚线 */}
        {hovered && (
          <line
            x1={hoverX}
            x2={hoverX}
            y1={padY}
            y2={baselineY - (hovered.hits > 0 ? hoverBarH : tickH)}
            stroke="var(--line2)"
            strokeWidth="1"
            strokeDasharray="3 3"
            pointerEvents="none"
          />
        )}
        {data.map((d, i) => {
          const h = (d.hits / max) * innerH;
          const x = barX0 + i * (data.length === 1 ? 0 : slotW);
          const y = baselineY - h;
          const active = hover === i;
          return (
            <g key={`${d.date}-${i}`}>
              {d.hits === 0 ? (
                <rect
                  x={x}
                  y={baselineY - tickH}
                  width={Math.max(1, barW)}
                  height={tickH}
                  fill={active ? 'var(--ink3)' : 'var(--line2)'}
                  pointerEvents="none"
                />
              ) : (
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  fill="var(--acc)"
                  opacity={active ? 1 : hover != null ? 0.5 : 0.85}
                  pointerEvents="none"
                />
              )}
              {/* 命中区:整列全高,宽含间隙 —— 命中目标大于图形本身 */}
              <rect
                x={x - barGap / 2}
                y={padY}
                width={slotW}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                data-testid={`hits-bar-hit-${d.date}`}
              />
            </g>
          );
        })}
        <text x={padX} y={padY - 2} fill="var(--ink3)" fontSize="10" fontFamily="var(--mono)">
          最高 {max.toLocaleString()}
          {nonZero < data.length && ` · 仅 ${nonZero} / ${data.length} 天有访问`}
        </text>
      </svg>
      {hovered && (
        <div
          style={{
            position: 'absolute',
            left: `${(hoverX / width) * 100}%`,
            top: `${((baselineY - (hovered.hits > 0 ? hoverBarH : 0)) / height) * 100}%`,
            transform: 'translate(-50%, calc(-100% - 8px))',
            background: 'var(--bg3)',
            border: '1px solid var(--line2)',
            borderRadius: 7,
            padding: '5px 10px',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            zIndex: 3,
          }}
          data-testid="hits-tooltip"
        >
          <div className="a-num" style={{ fontSize: 11, color: 'var(--ink3)' }}>{hovered.date}</div>
          <div style={{ fontSize: 13 }}>
            <span className="a-num" style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {hovered.hits.toLocaleString()}
            </span>
            <span className="a-muted"> 次访问</span>
          </div>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
        <span className="a-num a-muted">{data[0].date}</span>
        <span className="a-num a-muted">{data[data.length - 1].date}</span>
      </div>
    </div>
  );
}

function RankTable({ rows }) {
  if (!rows || rows.length === 0) {
    return <div className="a-empty">暂无数据。</div>;
  }
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <table className="a-table">
      <tbody>
        {rows.map((r, i) => {
          const labelCell = r.href ? (
            <Link to={r.href} data-testid={r.testId} title={r.label}><b>{r.label}</b></Link>
          ) : (
            <b title={r.label}>{r.label}</b>
          );
          return (
            <tr key={`${r.label}-${i}`}>
              <td className="c-num" style={{ width: 28 }}>
                <span className="a-num">{i + 1}</span>
              </td>
              <td
                className="t-title"
                style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {labelCell}
              </td>
              <td className="c-num" style={{ width: 64 }}>
                <span className="a-num">{r.count.toLocaleString()}</span>
              </td>
              <td style={{ width: '38%' }}>
                <ShareBar ratio={r.count / max} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// 占比条。用 SVG 而不是 div 是为了让配色留在 var() 令牌里（与图表同一
// 套规则）,不必在样式对象里写死颜色。
function ShareBar({ ratio }) {
  const pct = Math.max(0, Math.min(1, ratio || 0));
  return (
    <svg
      viewBox="0 0 100 6"
      preserveAspectRatio="none"
      style={{ width: '100%', height: 6, display: 'block' }}
      aria-hidden="true"
    >
      <rect x="0" y="0" width="100" height="6" rx="1" fill="var(--bg3)" />
      <rect x="0" y="0" width={pct * 100} height="6" rx="1" fill="var(--acc)" fillOpacity="0.75" />
    </svg>
  );
}

// Task 25a: download per-post hits as CSV. Uses the authenticated
// `apiAnalytics.downloadPostsCsv(range)` which builds a blob URL and
// triggers a synthetic <a download> click — works in plain browsers
// without any extra deps.
// Task 25b: custom since-date picker. The active range is encoded as
// `since:YYYY-MM-DD` so the same `range` prop drives bundle/posts/tags
// fetches AND the CSV download. Value clears (=> falls back to a chip
// preset) when the input is emptied.
function SinceDatePicker({ range, onChange }) {
  // Decode the active range into (from, to). `since:YYYY-MM-DD` and
  // `range:YYYY-MM-DD..YYYY-MM-DD` both populate the from box; only
  // `range:` also populates the to box.
  let fromVal = '';
  let toVal = '';
  if (typeof range === 'string') {
    if (range.startsWith('since:')) {
      fromVal = range.slice('since:'.length);
    } else if (range.startsWith('range:')) {
      const [a, b] = range.slice('range:'.length).split('..');
      if (a && b) { fromVal = a; toVal = b; }
    }
  }
  const todayUtc = (() => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    return d.toISOString().slice(0, 10);
  })();

  function emit(nextFrom, nextTo) {
    if (!nextFrom && !nextTo) {
      onChange('30d');
      return;
    }
    if (nextFrom && nextTo) {
      // Inverted dates: keep the existing token; let the user fix the input.
      if (nextTo < nextFrom) return;
      onChange(`range:${nextFrom}..${nextTo}`);
      return;
    }
    if (nextFrom) onChange(`since:${nextFrom}`);
    else onChange('30d'); // only `to` filled is meaningless on its own
  }

  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <input
        type="date"
        value={fromVal}
        max={todayUtc}
        onChange={(e) => emit(e.target.value, toVal)}
        className="a-input mono"
        style={{ width: 'auto' }}
        data-testid="analytics-since-date"
        data-active={fromVal ? 'true' : undefined}
        aria-label="自定义起始日期"
      />
      <span className="a-muted">→</span>
      <input
        type="date"
        value={toVal}
        max={todayUtc}
        min={fromVal || undefined}
        onChange={(e) => emit(fromVal, e.target.value)}
        className="a-input mono"
        style={{ width: 'auto' }}
        data-testid="analytics-to-date"
        data-active={toVal ? 'true' : undefined}
        aria-label="自定义结束日期 (可选)"
        placeholder="今天"
      />
    </span>
  );
}

function ExportCsvButton({ range }) {
  const [busy, setBusy] = useState(false);
  async function onClick() {
    setBusy(true);
    try {
      await apiAnalytics.downloadPostsCsv(range);
    } catch {
      /* surface via inline status next round; for now silent */
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="a-btn sm"
      data-testid="analytics-export-csv"
      title="导出 per-post CSV"
    >
      {busy ? '导出中…' : '导出 CSV'}
    </button>
  );
}
