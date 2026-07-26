import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiAdmin } from '../api/admin.js';
import { apiAnalytics } from '../api/analytics.js';
import { activityApi } from '../api/activity.js';
import SectionHead from './ui/SectionHead.jsx';
import useCountUp from './ui/useCountUp.js';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from './dates.js';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // 近 30 天按日 hits,只供英雄条的 sparkline 与同比使用。
  // 拿不到就不画 —— 宁可留白也不编数据。
  const [trend, setTrend] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiAdmin
      .dashboard()
      .then((res) => {
        if (!mounted) return;
        setData(res);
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
  }, []);

  useEffect(() => {
    let mounted = true;
    apiAnalytics
      .bundle('30d')
      .then((res) => {
        if (mounted) setTrend(res?.timeseries || null);
      })
      .catch(() => {
        /* sparkline 是锦上添花，失败时静默留白 */
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) return <div className="a-muted">正在加载仪表盘…</div>;
  if (error) return <div className="a-error">错误:{error}</div>;
  if (!data) return <div className="a-muted">暂无数据</div>;

  return (
    <div>
      <SectionHead title={greeting()} lead={todayLabel()} />
      <Hero d={data} trend={trend} />
      <TodoRow d={data} />
      <QuietRow d={data} />
      <RecentActivity />
    </div>
  );
}

function Hero({ d, trend }) {
  const delta = deltaPct(trend);
  // 英雄数字进场时从 0 滚上来,数值刷新时从旧值滚到新值。
  const today = useCountUp(
    typeof d.hits?.today === 'number' ? d.hits.today : null,
  );
  return (
    <section className="a-hero" data-testid="dashboard-hero">
      <div>
        <div className="a-hero-label">今日访问</div>
        <div className="a-hero-big" data-testid="dashboard-tile-hits">
          {fmt(typeof today === 'number' ? today : d.hits?.today)}
        </div>
        {delta && (
          <div className="a-hero-delta" data-testid="dashboard-hits-delta">
            较上周同日 <span className="a-num">{delta}</span>
          </div>
        )}
      </div>
      <div className="a-hero-spark" data-testid="dashboard-spark">
        <Sparkline series={trend} />
      </div>
      <div className="a-hero-side">
        <div className="row">
          <span>近 7 天</span>
          <b>{fmt(d.hits?.last_7d)}</b>
        </div>
        <div className="row">
          <span>近 30 天</span>
          <b>{fmt(d.hits?.last_30d)}</b>
        </div>
        <div className="row" data-testid="dashboard-tile-likes">
          <span>点赞累计</span>
          <b>{fmt(d.likes?.total)}</b>
        </div>
      </div>
    </section>
  );
}

// 近 30 天访问趋势:面积折线 + 终点圆点。viewBox 与设计稿一致,
// 基线 y=60,数据带压在 [8, 60],面积收到 y=76。
function Sparkline({ series }) {
  const pts = (series || []).map((p) => Number(p?.hits ?? 0));
  if (pts.length < 2) return null;
  const W = 560;
  const TOP = 8;
  const BASE = 60;
  const FOOT = 76;
  const max = Math.max(1, ...pts);
  const step = W / (pts.length - 1);
  const round = (n) => Math.round(n * 10) / 10;
  const xy = pts.map((v, i) => [round(i * step), round(BASE - (v / max) * (BASE - TOP))]);
  const line = xy.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
  const area = `${line} L${W},${FOOT} L0,${FOOT} Z`;
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg
      viewBox={`0 0 ${W} ${FOOT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`近 ${pts.length} 天访问趋势，单日最高 ${max}`}
    >
      <line x1="0" y1={BASE} x2={W} y2={BASE} stroke="var(--line)" strokeWidth="1" />
      <path d={area} fill="var(--acc)" fillOpacity="0.12" />
      <path d={line} fill="none" stroke="var(--acc)" strokeWidth="2" strokeLinejoin="round" />
      <circle cx={lastX} cy={lastY} r="3.5" fill="var(--acc)" />
    </svg>
  );
}

// 待处理行动。计数为 0 的卡不渲染，全为 0 时整行消失 —— 空状态本身
// 就是「没事要做」这条信息。
function TodoRow({ d }) {
  const items = [
    {
      key: 'comments',
      count: d.comments?.pending ?? 0,
      tone: 'amber',
      title: '评论待审核',
      hint: '审核通过后才会在公开页出现',
      to: '/admin/comments',
      action: '去审核',
    },
    {
      key: 'drafts',
      count: d.posts?.draft ?? 0,
      tone: 'amber',
      title: '草稿未完成',
      hint: '写完就可以发布',
      to: '/admin/posts',
      action: '去完成',
    },
    {
      key: 'scheduled',
      count: d.posts?.scheduled ?? 0,
      tone: 'blue',
      title: '定时发布',
      hint: '到点自动上线，无需人工干预',
      to: '/admin/posts',
      action: '查看',
    },
  ].filter((it) => it.count > 0);

  if (items.length === 0) return null;

  return (
    <div className="a-todo-row" data-testid="dashboard-todo">
      {items.map((it) => (
        <div className="a-todo-card" key={it.key} data-testid={`dashboard-todo-${it.key}`}>
          <div className={`a-todo-num ${it.tone}`}>{it.count}</div>
          <div className="a-todo-body">
            <b>{it.title}</b>
            <span>{it.hint}</span>
          </div>
          <Link to={it.to} className="a-btn sm">{it.action}</Link>
        </div>
      ))}
    </div>
  );
}

// 静态库存指标:不需要行动，只是「站点现在有多少东西」。
function QuietRow({ d }) {
  const items = [
    { key: 'posts', label: '已发布文章', value: d.posts?.published, to: '/admin/posts' },
    { key: 'media', label: '媒体文件', value: d.media?.count, to: '/admin/media' },
    { key: 'comments', label: '评论总数', value: d.comments?.total, to: '/admin/comments' },
    // Task 57: 老部署 / 测试没有 pet 字段时整格隐藏。
    ...(d.pet
      ? [
        {
          key: 'pet',
          label: '宠物对话',
          value: d.pet.conversations,
          to: '/admin/pet?tab=conversations',
        },
        {
          key: 'pet-messages',
          label: '宠物消息 / 7 天',
          value: d.pet.messages_last_7d,
          to: '/admin/pet?tab=conversations',
        },
      ]
      : []),
  ];
  return (
    <div className="a-quiet-row">
      {items.map((it) => (
        <Link
          key={it.key}
          to={it.to}
          className="a-quiet"
          data-testid={`dashboard-tile-${it.key}`}
        >
          <span>{it.label}</span>
          <b>{fmt(it.value)}</b>
        </Link>
      ))}
    </div>
  );
}

function RecentActivity() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    activityApi
      .recent({ limit: 20 })
      .then((data) => {
        if (!mounted) return;
        setRows(data || []);
        setError(null);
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
  }, []);

  return (
    <section className="a-panel" data-testid="dashboard-activity">
      <div className="a-panel-head">
        <b>最近活动</b>
        <Link to="/admin/activity-log">查看全部 →</Link>
      </div>
      {error && <div className="a-error">{error}</div>}
      {!error && loading && rows.length === 0 && <div className="a-empty">加载中…</div>}
      {!error && !loading && rows.length === 0 && <div className="a-empty">暂无事件</div>}
      {!error
        && rows.map((it) => (
          <div className="a-act-row" key={it.id}>
            <span className="a-act-type">{it.type}</span>
            <span className="a-act-what">
              <em>{it.actor || '—'}</em>
              {it.target ? ` ${it.target}` : ''}
            </span>
            <span className="a-act-ago">{ago(it.created_at)}</span>
          </div>
        ))}
    </section>
  );
}

function ago(iso) {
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
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d`;
  return isoDate(iso);
}

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早上好';
  if (h < 18) return '下午好';
  return '晚上好';
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function todayLabel(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${ymd} · ${WEEKDAYS[now.getDay()]}`;
}

// 今日 vs 上周同一天（序列末尾往前数 7 格）。序列不够长或基数为 0
// 时返回 null,不显示同比 —— 除以 0 得不出有意义的百分比。
function deltaPct(series) {
  if (!Array.isArray(series) || series.length < 8) return null;
  const today = Number(series[series.length - 1]?.hits ?? 0);
  const prev = Number(series[series.length - 8]?.hits ?? 0);
  if (!prev) return null;
  const pct = Math.round(((today - prev) / prev) * 100);
  return `${pct >= 0 ? '+' : ''}${pct}%`;
}

function fmt(v) {
  if (v == null) return '—';
  if (typeof v === 'number') return v.toLocaleString();
  return String(v);
}

export { greeting, todayLabel, deltaPct };
