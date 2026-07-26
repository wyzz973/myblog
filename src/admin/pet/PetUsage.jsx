import { useEffect, useMemo, useState } from 'react';
import { apiPet } from '../../api/pet.js';
import {
  buildBars,
  buildCostLine,
  buildPieSlices,
  formatUSD,
  groupByDay,
  groupByMode,
  groupCostByDay,
  legendFromData,
  SOURCE_COLORS,
  SOURCE_LABELS,
} from './petUsageChart.js';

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
        <div style={{ flex: '0 0 240px', minWidth: 220 }}>
          <ModePieChart items={items} />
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
// Inline SVG, no chart library. Empty state renders a placeholder.
function UsageChart({ items }) {
  const daily = useMemo(() => groupByDay(items), [items]);
  const W = 720;
  const H = 180;
  const PAD_X = 28;
  const PAD_Y = 16;
  const bars = useMemo(
    () => buildBars(daily, { width: W, height: H, padX: PAD_X, padY: PAD_Y }),
    [daily],
  );
  const legend = useMemo(() => legendFromData(daily), [daily]);

  if (daily.length === 0) {
    return (
      <section className="a-panel" data-testid="pet-usage-chart-empty">
        <div className="a-panel-head"><b>调用趋势</b></div>
        <div className="a-empty">暂无图表数据。</div>
      </section>
    );
  }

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
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`pet usage: ${daily.length} days`}
        >
          <line
            x1={PAD_X}
            x2={W - PAD_X}
            y1={H - PAD_Y}
            y2={H - PAD_Y}
            stroke="var(--line)"
            strokeWidth="1"
          />
          {bars.map((bar) =>
            bar.segments.map((seg, i) => (
              <rect
                key={`${bar.day}-${seg.source}-${i}`}
                x={seg.x}
                y={seg.y}
                width={seg.w}
                height={seg.h}
                fill={SOURCE_COLORS[seg.source] || 'var(--ink3)'}
                opacity={0.85}
                data-testid={`pet-usage-bar-${bar.day}-${seg.source}`}
              >
                <title>{`${bar.day} · ${SOURCE_LABELS[seg.source] || seg.source}: ${seg.calls}`}</title>
              </rect>
            )),
          )}
          {bars.length > 0 && (
            <>
              <text
                x={PAD_X}
                y={PAD_Y - 2}
                fill="var(--ink3)"
                fontSize="10"
                fontFamily="var(--mono)"
              >
                {bars[0].day}
              </text>
              <text
                x={W - PAD_X}
                y={PAD_Y - 2}
                fill="var(--ink3)"
                fontSize="10"
                textAnchor="end"
                fontFamily="var(--mono)"
              >
                {bars[bars.length - 1].day}
              </text>
            </>
          )}
        </svg>
      </div>
    </section>
  );
}

// Per-mode donut chart. Aggregates from the same flat /pet/usage rows
// and renders an SVG path per mode + a side legend with call totals.
function ModePieChart({ items }) {
  const modes = useMemo(() => groupByMode(items), [items]);
  const SIZE = 180;
  const slices = useMemo(
    () => buildPieSlices(modes, { cx: SIZE / 2, cy: SIZE / 2, r: 80, inner: 38 }),
    [modes],
  );
  if (slices.length === 0) {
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
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`pet usage by mode (${modes.length} modes)`}
        >
          {slices.map((s) => (
            <path
              key={s.mode}
              d={s.path}
              fill={s.color}
              opacity={0.85}
              stroke="var(--bg1)"
              strokeWidth="1"
              data-testid={`pet-usage-pie-slice-${s.mode}`}
            >
              <title>{`${s.mode}: ${s.calls} (${(s.frac * 100).toFixed(1)}%)`}</title>
            </path>
          ))}
          <text
            x={SIZE / 2}
            y={SIZE / 2}
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--ink2)"
            fontSize="11"
            fontFamily="var(--mono)"
          >
            {total.toLocaleString()}
          </text>
        </svg>
        <ul
          data-testid="pet-usage-pie-legend"
          style={{
            listStyle: 'none', padding: 0, margin: '10px 0 0',
            display: 'flex', flexDirection: 'column', gap: 5,
          }}
        >
          {modes.map((m) => (
            <li
              key={m.mode}
              data-testid={`pet-usage-pie-legend-${m.mode}`}
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 8, height: 8, borderRadius: 2, background: m.color, flexShrink: 0,
                }}
              />
              <span className="a-num" style={{ flex: 1 }}>{m.mode}</span>
              <span className="a-num" style={{ color: 'var(--ink3)' }}>{m.calls}</span>
            </li>
          ))}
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
  const PAD_X = 28;
  const PAD_Y = 16;
  const line = useMemo(
    () => buildCostLine(daily, { width: W, height: H, padX: PAD_X, padY: PAD_Y }),
    [daily],
  );
  const total = useMemo(() => daily.reduce((a, d) => a + d.cost, 0), [daily]);

  if (daily.length === 0 || total === 0) {
    return (
      <section className="a-panel" data-testid="pet-usage-cost-empty">
        <div className="a-panel-head"><b>估算成本</b></div>
        <div className="a-empty">暂无估算成本（缓存或降级调用计为 $0）。</div>
      </section>
    );
  }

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
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`pet usage estimated cost across ${daily.length} days`}
        >
          <line
            x1={PAD_X} x2={W - PAD_X}
            y1={H - PAD_Y} y2={H - PAD_Y}
            stroke="var(--line)" strokeWidth="1"
          />
          <polyline
            points={line.points}
            fill="none"
            stroke="var(--acc)"
            strokeWidth="1.5"
            data-testid="pet-usage-cost-line"
          />
          {line.dots.map((d) => (
            <circle
              key={d.day}
              cx={d.cx}
              cy={d.cy}
              r="2.5"
              fill="var(--acc)"
              data-testid={`pet-usage-cost-dot-${d.day}`}
            >
              <title>{`${d.day}: ${formatUSD(d.cost)}`}</title>
            </circle>
          ))}
        </svg>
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
