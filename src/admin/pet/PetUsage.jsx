import { useEffect, useMemo, useState } from 'react';
import { apiPet } from '../../api/pet.js';
import {
  buildBars,
  buildCostLine,
  formatUSD,
  groupByDay,
  groupByMode,
  groupCostByDay,
  legendFromData,
  SOURCE_COLORS,
  SOURCE_LABELS,
} from './petUsageChart.js';

// 入场动画。写在组件里而不是 admin.css,是因为这几条 keyframes 只服务
// 本页三张图;长度走 CSS 变量(--pu-len)由 JS 算出的折线实际长度注入,
// 所以关掉动画时元素仍是「画完」的终态,不会留下一条隐形的线。
const CHART_MOTION_CSS = `
@keyframes pu-grow-y { from { transform: scaleY(0); } }
@keyframes pu-grow-x { from { transform: scaleX(0); } }
@keyframes pu-fade { from { opacity: 0; } }
@keyframes pu-draw {
  from { stroke-dasharray: var(--pu-len); stroke-dashoffset: var(--pu-len); }
  to { stroke-dasharray: var(--pu-len); stroke-dashoffset: 0; }
}
.pu-bar {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: pu-grow-y 320ms cubic-bezier(0.2, 0.7, 0.3, 1) both;
  transition: opacity 140ms ease;
}
.pu-meter-fill {
  transform-origin: left center;
  animation: pu-grow-x 340ms cubic-bezier(0.2, 0.7, 0.3, 1) both;
}
svg .pu-line { animation: pu-draw 400ms ease-out both; }
svg .pu-dot {
  animation: pu-fade 180ms ease-out 300ms both;
  transition: r 120ms ease, opacity 120ms ease;
}
@media (prefers-reduced-motion: reduce) {
  .pu-bar, .pu-meter-fill, svg .pu-line, svg .pu-dot {
    animation: none !important;
    transition: none !important;
  }
}
`;

function ChartMotionStyles() {
  return <style data-testid="pet-usage-motion-css">{CHART_MOTION_CSS}</style>;
}

// tooltip 外壳。三张图共用同一套视觉(bg3 卡片 + 阴影),定位靠 viewBox
// 百分比换算,SVG 缩放时浮层跟着走。
function ChartTooltip({ leftPct, topPct, testId, children }) {
  return (
    <div
      data-testid={testId}
      style={{
        position: 'absolute',
        left: `${leftPct}%`,
        top: `${topPct}%`,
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
    >
      {children}
    </div>
  );
}

export default function PetUsage() {
  const [items, setItems] = useState([]);
  const [rates, setRates] = useState(null); // null until first /cost-rates fetch lands
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  async function reloadRates() {
    try {
      const r = await apiPet.getCostRates();
      setRates(r?.rates || null);
    } catch {
      // Cost-rates endpoint failure is non-fatal — chart falls back to
      // the bundled defaults in petUsageChart.js.
      setRates(null);
    }
  }

  useEffect(() => {
    let mounted = true;
    Promise.all([apiPet.getUsage(), apiPet.getCostRates().catch(() => null)])
      .then(([usage, rateRes]) => {
        if (!mounted) return;
        setItems(usage?.items || []);
        setRates(rateRes?.rates || null);
        setError(null);
      })
      .catch((e) => mounted && setError(e?.detail || e?.message || '加载用量失败'))
      .finally(() => mounted && setLoading(false));
    return () => { mounted = false; };
  }, []);

  if (loading) return <div className="a-empty">加载中…</div>;
  if (error) return <div className="a-error" role="alert">{error}</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ChartMotionStyles />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
        <div
          style={{
            flex: '1 1 480px',
            minWidth: 320,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <UsageChart items={items} />
          <CostChart items={items} rates={rates} />
          <CostRatesEditor rates={rates} onChanged={reloadRates} />
        </div>
        <div style={{ flex: '0 0 300px', minWidth: 260 }}>
          <ModeShareChart items={items} />
        </div>
      </div>

      <section className="a-panel">
        <div className="a-panel-head">
          <b>调用明细</b>
          <span className="a-muted"><span className="a-num">{items.length}</span> 行</span>
        </div>
        {items.length === 0 ? (
          <div className="a-empty">暂无用量记录。</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="a-table">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>模式</th>
                  <th>来源</th>
                  <th className="c-num">调用</th>
                  <th className="c-num">Token</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row, i) => (
                  <tr key={`${row.day}-${row.mode}-${row.source}-${i}`}>
                    <td><span className="a-num">{row.day}</span></td>
                    <td><span className="a-num">{row.mode}</span></td>
                    <td><span className="a-num">{row.source}</span></td>
                    <td className="c-num"><span className="a-num">{row.calls}</span></td>
                    <td className="c-num">
                      <span className="a-num">{row.estimated_total_tokens}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// Daily stacked bar — one column per day, segments per source.
// Inline SVG, no chart library. 交互对齐 Analytics 的 HitsChart:整列全高
// 命中区、hover 提亮当前列并压暗其余、虚线参考线、HTML tooltip。
// Empty state renders a placeholder.
function UsageChart({ items }) {
  const daily = useMemo(() => groupByDay(items), [items]);
  const W = 720;
  const H = 180;
  const PAD_X = 24;
  const PAD_Y = 16;
  const GAP = 2;
  const baselineY = H - PAD_Y;
  const innerH = H - PAD_Y * 2;
  const [hover, setHover] = useState(null);
  const bars = useMemo(() => {
    const raw = buildBars(daily, { width: W, height: H, padX: PAD_X, padY: PAD_Y });
    if (raw.length !== 1) return raw;
    // 单日:等分算法会给出一根占满整轴的柱子,收窄居中(同 HitsChart 规则)。
    const innerW = W - PAD_X * 2;
    const w = Math.min(64, innerW / 2);
    const x = PAD_X + (innerW - w) / 2;
    return [{
      ...raw[0],
      x,
      w,
      segments: raw[0].segments.map((s) => ({ ...s, x, w })),
    }];
  }, [daily]);
  const legend = useMemo(() => legendFromData(daily), [daily]);
  // tooltip 里的 token 数:groupByDay 只聚合调用次数,token 单独按天汇总。
  const tokensByDay = useMemo(() => {
    const m = new Map();
    for (const r of items || []) {
      if (!r.day) continue;
      m.set(r.day, (m.get(r.day) || 0) + (Number(r.estimated_total_tokens) || 0));
    }
    return m;
  }, [items]);

  if (daily.length === 0) {
    return (
      <section className="a-panel" data-testid="pet-usage-chart-empty">
        <div className="a-panel-head"><b>调用趋势</b></div>
        <div className="a-empty">暂无图表数据。</div>
      </section>
    );
  }

  const maxTotal = Math.max(1, ...bars.map((b) => b.total));
  const hovered = hover != null ? bars[hover] : null;
  // 堆叠柱的顶边 = 最高一段的 y;空列(总数 0)贴基线。
  const hoveredTopY = hovered && hovered.segments.length
    ? Math.min(...hovered.segments.map((s) => s.y))
    : baselineY;
  const hoveredTokens = hovered ? (tokensByDay.get(hovered.day) || 0) : 0;

  return (
    <section className="a-panel" data-testid="pet-usage-chart">
      <div className="a-panel-head">
        <b>调用趋势</b>
        <span
          data-testid="pet-usage-legend"
          style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}
        >
          {legend.map((e) => (
            <span
              key={e.source}
              className="a-muted"
              data-testid={`pet-usage-legend-${e.source}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  background: e.color,
                }}
              />
              {e.label}
            </span>
          ))}
        </span>
      </div>
      <div className="a-panel-body">
        <div style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}
            role="img"
            aria-label={`pet usage: ${daily.length} days`}
            onMouseLeave={() => setHover(null)}
          >
            <line
              x1={PAD_X}
              x2={W - PAD_X}
              y1={baselineY}
              y2={baselineY}
              stroke="var(--line)"
              strokeWidth="1"
            />
            {/* 悬停参考线:柱顶到图顶,虚线弱化 */}
            {hovered && (
              <line
                x1={hovered.x + hovered.w / 2}
                x2={hovered.x + hovered.w / 2}
                y1={PAD_Y}
                y2={hoveredTopY}
                stroke="var(--line2)"
                strokeWidth="1"
                strokeDasharray="3 3"
                pointerEvents="none"
              />
            )}
            {bars.map((bar, bi) => {
              const active = hover === bi;
              return (
                <g key={bar.day}>
                  {bar.segments.map((seg, i) => (
                    <rect
                      key={`${bar.day}-${seg.source}-${i}`}
                      className="pu-bar"
                      x={seg.x}
                      y={seg.y}
                      width={seg.w}
                      height={seg.h}
                      fill={SOURCE_COLORS[seg.source] || 'var(--ink3)'}
                      opacity={active ? 1 : hover != null ? 0.42 : 0.85}
                      pointerEvents="none"
                      style={{ animationDelay: `${Math.min(bi * 8, 80)}ms` }}
                      data-testid={`pet-usage-bar-${bar.day}-${seg.source}`}
                    />
                  ))}
                  {/* 命中区:整列全高、宽含间隙 —— 不必精确压在细柱上 */}
                  <rect
                    x={bar.x - GAP / 2}
                    y={PAD_Y}
                    width={bar.w + GAP}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHover(bi)}
                    onMouseOver={() => setHover(bi)}
                    data-testid={`pet-usage-bar-hit-${bar.day}`}
                  />
                </g>
              );
            })}
            <text x={PAD_X} y={PAD_Y - 2} fill="var(--ink3)" fontSize="10" fontFamily="var(--mono)">
              最高 {maxTotal.toLocaleString()} 次 / 天
            </text>
          </svg>
          {hovered && (
            <ChartTooltip
              testId="pet-usage-tooltip"
              leftPct={((hovered.x + hovered.w / 2) / W) * 100}
              topPct={(hoveredTopY / H) * 100}
            >
              <div className="a-num" style={{ fontSize: 11, color: 'var(--ink3)' }}>
                {hovered.day}
              </div>
              <div style={{ fontSize: 13 }}>
                <span className="a-num" style={{ color: 'var(--ink)', fontWeight: 600 }}>
                  {hovered.total.toLocaleString()}
                </span>
                <span className="a-muted"> 次调用</span>
              </div>
              {hoveredTokens > 0 && (
                <div style={{ fontSize: 11 }}>
                  <span className="a-num" style={{ color: 'var(--ink2)' }}>
                    {hoveredTokens.toLocaleString()}
                  </span>
                  <span className="a-muted"> tokens</span>
                </div>
              )}
              {hovered.segments.length > 1 && (
                <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {hovered.segments.map((seg) => (
                    <div
                      key={seg.source}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 2,
                          background: SOURCE_COLORS[seg.source] || 'var(--ink3)',
                        }}
                      />
                      <span className="a-muted" style={{ flex: 1 }}>
                        {SOURCE_LABELS[seg.source] || seg.source}
                      </span>
                      <span className="a-num" style={{ color: 'var(--ink2)' }}>{seg.calls}</span>
                    </div>
                  ))}
                </div>
              )}
            </ChartTooltip>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
          <span className="a-num a-muted">{bars[0].day}</span>
          <span className="a-num a-muted">{bars[bars.length - 1].day}</span>
        </div>
      </div>
    </section>
  );
}

// Per-mode share list. 早期版本是环形图,单模式时退化成一个没有信息量的
// 大色块;换成水平条后 1 个模式和 N 个模式读起来是同一套规则。
// 颜色只做区分不承载语义(色点 + 模式名双编码)。
const MODE_COLORS = ['var(--violet)', 'var(--blue)', 'var(--acc)'];

function ModeShareChart({ items }) {
  const modes = useMemo(() => groupByMode(items), [items]);
  if (modes.length === 0) {
    return (
      <section className="a-panel" data-testid="pet-usage-pie-empty">
        <div className="a-panel-head"><b>按模式分布</b></div>
        <div className="a-empty">暂无模式分布。</div>
      </section>
    );
  }
  const total = modes.reduce((a, m) => a + m.calls, 0);
  return (
    <section className="a-panel" data-testid="pet-usage-pie">
      <div className="a-panel-head">
        <b>按模式分布</b>
        <span className="a-muted"><span className="a-num">{total.toLocaleString()}</span> 次</span>
      </div>
      <div className="a-panel-body">
        <ul
          data-testid="pet-usage-pie-legend"
          style={{
            listStyle: 'none', padding: 0, margin: 0,
            display: 'flex', flexDirection: 'column', gap: 12,
          }}
        >
          {modes.map((m, i) => {
            const frac = total > 0 ? m.calls / total : 0;
            const color = MODE_COLORS[i % MODE_COLORS.length];
            return (
              <li key={m.mode} data-testid={`pet-usage-pie-legend-${m.mode}`}>
                <div
                  style={{
                    display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 5,
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 2,
                      background: color,
                      flexShrink: 0,
                      alignSelf: 'center',
                    }}
                  />
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      color: 'var(--ink2)',
                      fontSize: 12,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={m.mode}
                  >{m.mode}</span>
                  <span className="a-num" style={{ color: 'var(--ink)', fontSize: 12 }}>
                    {m.calls.toLocaleString()}
                  </span>
                  <span className="a-num" style={{ color: 'var(--ink3)', fontSize: 11, width: 38, textAlign: 'right' }}>
                    {(frac * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="a-meter" aria-hidden="true">
                  <div
                    className="a-meter-fill pu-meter-fill"
                    data-testid={`pet-usage-pie-slice-${m.mode}`}
                    style={{
                      width: `${Math.max(frac * 100, 1.5)}%`,
                      background: color,
                      animationDelay: `${Math.min(i * 40, 160)}ms`,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

// Daily estimated-cost line chart (Task 26c). The math lives in
// petUsageChart.js (rowCostUSD + groupCostByDay + buildCostLine) and
// applies per-provider $/M token rates to in/out token splits. Cache
// hits / fallbacks / rate-limited calls cost zero.
function CostChart({ items, rates }) {
  // rates is either null (use built-in defaults) or a {provider: {in_per_m, out_per_m}} map.
  const daily = useMemo(() => groupCostByDay(items, rates || undefined), [items, rates]);
  const W = 720;
  const H = 120;
  const PAD_X = 24;
  const PAD_Y = 16;
  const baselineY = H - PAD_Y;
  const innerH = H - PAD_Y * 2;
  const [hover, setHover] = useState(null);
  const line = useMemo(() => {
    const raw = buildCostLine(daily, { width: W, height: H, padX: PAD_X, padY: PAD_Y });
    // 单日:等分步长为 0,点会贴在左边缘;居中更像一张图而不是一处噪点。
    if (raw.dots.length !== 1) return raw;
    const d = { ...raw.dots[0], cx: W / 2 };
    return { ...raw, dots: [d], points: `${d.cx.toFixed(1)},${d.cy.toFixed(1)}` };
  }, [daily]);
  // 描线动画需要真实线长;坐标已在手上,直接累加线段长度,不用 getTotalLength。
  const lineLen = useMemo(() => {
    let sum = 0;
    for (let i = 1; i < line.dots.length; i++) {
      const a = line.dots[i - 1];
      const b = line.dots[i];
      sum += Math.hypot(b.cx - a.cx, b.cy - a.cy);
    }
    return Math.max(1, sum);
  }, [line]);
  const total = useMemo(() => daily.reduce((a, d) => a + d.cost, 0), [daily]);

  if (daily.length === 0 || total === 0) {
    return (
      <section className="a-panel" data-testid="pet-usage-cost-empty">
        <div className="a-panel-head"><b>估算成本</b></div>
        <div className="a-empty">暂无估算成本（缓存或降级调用计为 $0）。</div>
      </section>
    );
  }

  const hovered = hover != null ? line.dots[hover] : null;

  return (
    <section className="a-panel" data-testid="pet-usage-cost">
      <div className="a-panel-head">
        <b>估算成本</b>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <strong
            data-testid="pet-usage-cost-total"
            className="a-num"
            style={{ color: 'var(--acc)' }}
          >{formatUSD(total)}</strong>
          <span className="a-muted">
            <span className="a-num">{daily.length}</span> 天 · 按提供商 $/M token 估算
          </span>
        </span>
      </div>
      <div className="a-panel-body">
        <div style={{ position: 'relative' }}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}
            role="img"
            aria-label={`pet usage estimated cost across ${daily.length} days`}
            onMouseLeave={() => setHover(null)}
          >
            <line
              x1={PAD_X} x2={W - PAD_X}
              y1={baselineY} y2={baselineY}
              stroke="var(--line)" strokeWidth="1"
            />
            {hovered && (
              <line
                x1={hovered.cx}
                x2={hovered.cx}
                y1={PAD_Y}
                y2={baselineY}
                stroke="var(--line2)"
                strokeWidth="1"
                strokeDasharray="3 3"
                pointerEvents="none"
              />
            )}
            <polyline
              className="pu-line"
              points={line.points}
              fill="none"
              stroke="var(--acc)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
              style={{ '--pu-len': lineLen }}
              data-testid="pet-usage-cost-line"
            />
            {line.dots.map((d, i) => {
              const active = hover === i;
              return (
                <circle
                  key={d.day}
                  className="pu-dot"
                  cx={d.cx}
                  cy={d.cy}
                  r={active ? 4.5 : 2.5}
                  fill="var(--acc)"
                  opacity={hover == null || active ? 1 : 0.3}
                  pointerEvents="none"
                  data-testid={`pet-usage-cost-dot-${d.day}`}
                />
              );
            })}
            {/* 命中区:按 x 均分成全高竖条,鼠标不必压在 2.5px 的圆点上 */}
            {line.dots.map((d, i) => {
              const prev = line.dots[i - 1];
              const next = line.dots[i + 1];
              const left = prev ? (prev.cx + d.cx) / 2 : 0;
              const right = next ? (d.cx + next.cx) / 2 : W;
              return (
                <rect
                  key={`hit-${d.day}`}
                  x={left}
                  y={PAD_Y}
                  width={Math.max(1, right - left)}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseOver={() => setHover(i)}
                  data-testid={`pet-usage-cost-hit-${d.day}`}
                />
              );
            })}
          </svg>
          {hovered && (
            <ChartTooltip
              testId="pet-usage-cost-tooltip"
              leftPct={(hovered.cx / W) * 100}
              topPct={(hovered.cy / H) * 100}
            >
              <div className="a-num" style={{ fontSize: 11, color: 'var(--ink3)' }}>
                {hovered.day}
              </div>
              <div style={{ fontSize: 13 }}>
                <span className="a-num" style={{ color: 'var(--ink)', fontWeight: 600 }}>
                  {formatUSD(hovered.cost)}
                </span>
              </div>
            </ChartTooltip>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
          <span className="a-num a-muted">{daily[0].day}</span>
          <span className="a-num a-muted">{daily[daily.length - 1].day}</span>
        </div>
      </div>
    </section>
  );
}

// Task 36: per-provider cost-rate editor.
//
// Collapsed by default behind ⚙ to keep the usage page focused on the
// charts. Saving one provider's rates triggers a parent reload so the
// cost line redraws against the new rate immediately.
const RATES_PROVIDERS = ['anthropic', 'zhipu', 'qwen', 'doubao', 'deepseek'];

function CostRatesEditor({ rates, onChanged }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({});      // provider -> {in_per_m, out_per_m}
  const [savingFor, setSavingFor] = useState(null);
  const [error, setError] = useState(null);

  function valueFor(provider, field) {
    if (draft[provider] && draft[provider][field] !== undefined) {
      return draft[provider][field];
    }
    if (rates && rates[provider] && rates[provider][field] !== undefined) {
      return rates[provider][field];
    }
    return '';
  }

  function setField(provider, field, raw) {
    setDraft((prev) => ({
      ...prev,
      [provider]: { ...(prev[provider] || {}), [field]: raw },
    }));
  }

  async function saveOne(provider) {
    const cur = draft[provider];
    if (!cur) return;
    setSavingFor(provider);
    setError(null);
    try {
      const inN = Number(cur.in_per_m ?? rates?.[provider]?.in_per_m ?? 0);
      const outN = Number(cur.out_per_m ?? rates?.[provider]?.out_per_m ?? 0);
      if (Number.isNaN(inN) || Number.isNaN(outN) || inN < 0 || outN < 0) {
        throw new Error('rate must be a non-negative number');
      }
      await apiPet.setCostRate({ provider, in_per_m: inN, out_per_m: outN });
      setDraft((prev) => {
        const { [provider]: _, ...rest } = prev;
        return rest;
      });
      if (typeof onChanged === 'function') await onChanged();
    } catch (e) {
      setError(`${provider}: ${e?.detail || e?.message || 'save failed'}`);
    } finally {
      setSavingFor(null);
    }
  }

  return (
    <section className="a-panel" data-testid="pet-cost-rates-editor">
      <div className="a-panel-head">
        <b>成本费率</b>
        <button
          type="button"
          className="a-btn sm"
          onClick={() => setOpen(!open)}
          data-testid="pet-cost-rates-toggle"
          aria-expanded={open}
        >{open ? '收起' : '设置费率'}</button>
      </div>

      {open && (
        <div className="a-panel-body" data-testid="pet-cost-rates-panel">
          <p className="a-muted" style={{ margin: '0 0 12px' }}>
            按 USD / 1M tokens 设置每个提供商的输入价与输出价。未配置 API key 的提供商无法设置费率（404）。
          </p>
          {error && (
            <div
              className="a-error"
              role="alert"
              data-testid="pet-cost-rates-error"
              style={{ marginBottom: 12 }}
            >{error}</div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table className="a-table">
              <thead>
                <tr>
                  <th>提供商</th>
                  <th className="c-num">输入 $/M</th>
                  <th className="c-num">输出 $/M</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {RATES_PROVIDERS.map((p) => {
                  const isDirty = Boolean(draft[p]);
                  return (
                    <tr key={p} data-testid={`pet-cost-rate-row-${p}`}>
                      <td><span className="a-num">{p}</span></td>
                      <td className="c-num">
                        <input
                          type="number"
                          className="a-input mono"
                          step="0.01"
                          min={0}
                          value={valueFor(p, 'in_per_m')}
                          onChange={(e) => setField(p, 'in_per_m', e.target.value)}
                          aria-label={`${p} 输入价`}
                          data-testid={`pet-cost-rate-in-${p}`}
                          style={{ width: 92, textAlign: 'right' }}
                        />
                      </td>
                      <td className="c-num">
                        <input
                          type="number"
                          className="a-input mono"
                          step="0.01"
                          min={0}
                          value={valueFor(p, 'out_per_m')}
                          onChange={(e) => setField(p, 'out_per_m', e.target.value)}
                          aria-label={`${p} 输出价`}
                          data-testid={`pet-cost-rate-out-${p}`}
                          style={{ width: 92, textAlign: 'right' }}
                        />
                      </td>
                      <td className="c-num">
                        <button
                          type="button"
                          className="a-btn sm primary"
                          disabled={!isDirty || savingFor === p}
                          onClick={() => saveOne(p)}
                          data-testid={`pet-cost-rate-save-${p}`}
                        >{savingFor === p ? '保存中…' : '保存'}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
