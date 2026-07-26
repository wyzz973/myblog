import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { activityApi } from '../api/activity.js';
import SectionHead from './ui/SectionHead.jsx';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from './dates.js';

const PAGE_SIZE = 50;

// type → 人话模板。{actor}/{target} 是占位符,渲染时替换成节点;
// 没有 target 的事件模板里带 {target} 也安全 —— 该段会被整体删掉。
// 这份表同时决定 chips 的顺序与短标签,未列出的 type 回退显示原始串。
const EVENTS = {
  // 登录与账号
  'auth.login.success': { text: '{actor} 登录' },
  'auth.login.fail': { text: '{actor} 登录失败', cat: 'danger' },
  'auth.2fa.success': { text: '{actor} 通过两步验证' },
  'auth.2fa.fail': { text: '{actor} 两步验证失败', cat: 'danger' },
  'auth.magic_link.requested': { text: '{actor} 申请了登录链接' },
  'auth.magic_link.consumed': { text: '{actor} 用登录链接登录' },
  'auth.refresh': { text: '{actor} 刷新了登录态' },
  'auth.logout': { text: '{actor} 退出登录' },
  'account.password.changed': { text: '{actor} 修改了密码' },
  'account.email.change_requested': { text: '{actor} 申请更换邮箱' },
  'account.email.changed': { text: '{actor} 更换了邮箱' },
  'account.2fa.enabled': { text: '{actor} 开启了两步验证' },
  'account.2fa.disabled': { text: '{actor} 关闭了两步验证' },
  'account.recovery_codes.regenerated': { text: '{actor} 重新生成了恢复码' },
  'account.notify.updated': { text: '{actor} 调整了通知设置' },
  'api_token.created': { text: '{actor} 创建了 API Token {target}' },
  'api_token.revoked': { text: '{actor} 吊销了 API Token {target}', cat: 'danger' },
  // 文章
  'post.created': { text: '{actor} 新建了文章 {target}' },
  'post.updated': { text: '{actor} 更新了文章 {target}' },
  'post.published': { text: '发布了文章 {target}' },
  'post.deleted': { text: '{actor} 删除了文章 {target}', cat: 'danger' },
  'post.liked': { text: '访客点赞了文章 {target}' },
  'post.bulk_status': { text: '{actor} 批量改了文章状态' },
  'post.bulk_deleted': { text: '{actor} 批量删除了文章', cat: 'danger' },
  // 评论
  // 评论 id 单独看没意义,统一渲染成 #id 并链回评论页
  'comment.created': { text: '{actor} 发表了评论 {target}', label: commentRef },
  'comment.replied': { text: '{actor} 回复了评论 {target}', label: commentRef },
  'comment.moderated': { text: '{actor} 审核了评论 {target}', label: commentRef },
  'comment.flagged': { text: '{actor} 标记了评论 {target}', label: commentRef },
  'comment.deleted': { text: '{actor} 删除了评论 {target}', cat: 'danger', label: commentRef },
  'comment.bulk_moderated': { text: '{actor} 批量审核了评论' },
  'comment.bulk_deleted': { text: '{actor} 批量删除了评论', cat: 'danger' },
  // 媒体
  'media.uploaded': { text: '上传了 {target}', label: (it) => it.meta?.filename },
  'media.alt_updated': { text: '改了 {target} 的 alt 文本', label: (it) => it.meta?.filename },
  'media.deleted': { text: '删除了媒体 {target}', cat: 'danger', label: (it) => it.meta?.filename },
  // 宠物
  'pet.summoned': { text: '访客召唤了宠物' },
  'pet.species.created': { text: '{actor} 新增了宠物物种 {target}' },
  'pet.species.updated': { text: '{actor} 更新了宠物物种 {target}' },
  'pet.species.deleted': { text: '{actor} 删除了宠物物种 {target}', cat: 'danger' },
  'pet.cost_rates.updated': { text: '{actor} 调整了宠物计费费率' },
  // 集成
  'integration.github.synced': { text: '同步了 GitHub 贡献数据' },
  'integration.github.repos_synced': { text: '同步了 GitHub 仓库列表' },
  'integration.github.tested': { text: '{actor} 测试了 GitHub 连接' },
  'integration.github.failed': { text: 'GitHub 同步失败', cat: 'danger' },
  'integration.anthropic.tested': { text: '{actor} 测试了 Anthropic 连接' },
  'integration.deepseek.tested': { text: '{actor} 测试了 DeepSeek 连接' },
  'integration.doubao.tested': { text: '{actor} 测试了豆包连接' },
  'integration.qwen.tested': { text: '{actor} 测试了通义千问连接' },
  'integration.zhipu.tested': { text: '{actor} 测试了智谱连接' },
  // 内容与站点设置
  'tag.created': { text: '{actor} 新建了标签 {target}' },
  'tag.updated': { text: '{actor} 改了标签 {target}' },
  'tag.reordered': { text: '{actor} 重排了标签' },
  'tag.deleted': { text: '{actor} 删除了标签 {target}', cat: 'danger' },
  'now.created': { text: '{actor} 发了一条近况 {target}' },
  'now.updated': { text: '{actor} 改了近况 {target}' },
  'now.deleted': { text: '{actor} 删除了近况 {target}', cat: 'danger' },
  'project.created': { text: '{actor} 新建了项目 {target}' },
  'project.updated': { text: '{actor} 更新了项目 {target}' },
  'project.reordered': { text: '{actor} 重排了项目' },
  'project.deleted': { text: '{actor} 删除了项目 {target}', cat: 'danger' },
  'contact.created': { text: '{actor} 新增了联系方式 {target}' },
  'contact.updated': { text: '{actor} 更新了联系方式 {target}' },
  'contact.reordered': { text: '{actor} 重排了联系方式' },
  'contact.deleted': { text: '{actor} 删除了联系方式 {target}', cat: 'danger' },
  'site.updated': { text: '{actor} 改了站点设置' },
  'theme.updated': { text: '{actor} 调整了主题' },
  'identity.updated': { text: '{actor} 更新了站点标识' },
  'analytics.rollup': { text: '汇总了访问统计' },
  'analytics.rollup_failed': { text: '访问统计汇总失败', cat: 'danger' },
  // 危险操作
  'danger.export_requested': { text: '{actor} 请求导出全站数据' },
  'danger.export_completed': { text: '全站数据导出完成' },
  'danger.export_failed': { text: '全站数据导出失败', cat: 'danger' },
  'danger.import_completed': { text: '全站数据导入完成' },
  'danger.delete_scheduled': { text: '{actor} 预约了删除站点', cat: 'danger' },
  'danger.delete_canceled': { text: '{actor} 取消了删除站点' },
  'danger.site_wiped': { text: '站点数据已清空', cat: 'danger' },
};

function commentRef(it) {
  return it.target ? `#${it.target}` : null;
}

const CHIP_ORDER = Object.keys(EVENTS);

const CAT_COLOR = {
  post: 'var(--acc)',
  comment: 'var(--amber)',
  pet: 'var(--violet)',
  info: 'var(--blue)',
  danger: 'var(--red)',
  other: 'var(--ink3)',
};

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export default function ActivityLog() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [filterType, setFilterType] = useState(null);
  const [textQuery, setTextQuery] = useState('');
  const [openMeta, setOpenMeta] = useState(() => new Set());
  const [openCluster, setOpenCluster] = useState(() => new Set());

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

  function toggleMeta(id) {
    setOpenMeta((prev) => toggled(prev, id));
  }

  function toggleCluster(key) {
    setOpenCluster((prev) => toggled(prev, key));
  }

  // Surface event types actually seen in the loaded items so the chip bar
  // adapts to the user's site without listing every theoretical type.
  const seenTypes = useMemo(() => {
    const set = new Set();
    items.forEach((it) => set.add(it.type));
    return set;
  }, [items]);

  const groups = useMemo(() => groupByDay(items), [items]);

  return (
    <div>
      <SectionHead
        n="06"
        title="活动日志"
        lead="后台与访客的每一次写操作都记进 event_log。这里按日倒序排列，相邻的同类事件自动合并，展开可看原始 meta。"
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
          type={null}
          active={filterType == null}
          onClick={() => pickFilter(null)}
        />
        {CHIP_ORDER.filter((t) => seenTypes.has(t)).map((t) => (
          <FilterChip
            key={t}
            type={t}
            active={filterType === t}
            onClick={() => pickFilter(t)}
          />
        ))}
        {[...seenTypes]
          .filter((t) => !EVENTS[t])
          .sort()
          .map((t) => (
            <FilterChip
              key={t}
              type={t}
              active={filterType === t}
              onClick={() => pickFilter(t)}
            />
          ))}
      </div>

      {error && <div className="a-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="a-panel" data-testid="activity-timeline">
        {items.length === 0 ? (
          <div className="a-empty">{loading ? '加载中…' : '暂无事件'}</div>
        ) : (
          <div style={styles.timeline}>
            {groups.map((g) => (
              <section key={g.key} data-testid={`day-${g.key}`}>
                <header style={styles.dayHead}>
                  <span>{dayLabel(g.key)}</span>
                  <span className="a-num" style={styles.dayCount}>{g.items.length} 条</span>
                </header>
                {g.clusters.map((c) => (c.items.length > 1 ? (
                  <ClusterRow
                    key={c.key}
                    cluster={c}
                    open={openCluster.has(c.key)}
                    onToggle={() => toggleCluster(c.key)}
                    openMeta={openMeta}
                    onToggleMeta={toggleMeta}
                  />
                ) : (
                  <EventRow
                    key={c.key}
                    item={c.items[0]}
                    open={openMeta.has(c.items[0].id)}
                    onToggle={() => toggleMeta(c.items[0].id)}
                  />
                )))}
              </section>
            ))}
          </div>
        )}
      </div>

      <div style={styles.footer}>
        {loading && items.length > 0 && <span className="a-muted">加载中…</span>}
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

function FilterChip({ type, active, onClick }) {
  const known = type == null || !!EVENTS[type];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`a-chip${active ? ' on' : ''}`}
      aria-pressed={active}
      title={type || '不筛选类型'}
      data-testid={`chip-${type ?? 'all'}`}
    >
      <span className={known ? undefined : 'a-num'}>
        {type == null ? '全部' : shortLabel(type)}
      </span>
    </button>
  );
}

// 一条独立事件:色点 + 人话 + 相对时间(+ meta 展开钮)。
function EventRow({ item, open, onToggle, nested = false }) {
  const hasMeta = item.meta && Object.keys(item.meta).length > 0;
  return (
    <>
      <div
        style={nested ? styles.rowNested : styles.row}
        data-testid={`event-${item.id}`}
      >
        <Dot cat={catOf(item.type)} small={nested} />
        <div style={styles.body} title={item.type}>
          <Description item={item} />
          {hasMeta && (
            <button
              type="button"
              className="a-btn sm ghost"
              style={styles.metaBtn}
              aria-expanded={open}
              aria-label={open ? '收起 meta' : '展开 meta'}
              onClick={onToggle}
              data-testid={`meta-toggle-${item.id}`}
            >
              meta
            </button>
          )}
        </div>
        <span className="a-act-ago" title={isoDateTime(item.created_at)}>
          {ago(item.created_at)}
        </span>
      </div>
      {open && (
        <div style={styles.metaWrap} data-testid={`meta-${item.id}`}>
          <pre className="a-num" style={styles.metaPre}>
            {JSON.stringify(item.meta, null, 2)}
          </pre>
        </div>
      )}
    </>
  );
}

// 相邻的同 type + 同 actor 事件合成一行,点开才铺明细。
function ClusterRow({ cluster, open, onToggle, openMeta, onToggleMeta }) {
  const first = cluster.items[0];
  const known = !!EVENTS[cluster.type];
  return (
    <>
      <div style={styles.row} data-testid={`cluster-${cluster.key}`}>
        <Dot cat={catOf(cluster.type)} />
        <div style={styles.body} title={cluster.type}>
          <button
            type="button"
            style={styles.clusterBtn}
            aria-expanded={open}
            onClick={onToggle}
            data-testid={`cluster-toggle-${cluster.key}`}
          >
            <span className={known ? undefined : 'a-num'}>{summaryText(cluster)}</span>
            <span className="a-num" style={styles.times}>×{cluster.items.length}</span>
            <span style={styles.caret} aria-hidden="true">{open ? '⌃' : '⌄'}</span>
          </button>
        </div>
        <span className="a-act-ago" title={isoDateTime(first.created_at)}>
          {ago(first.created_at)}
        </span>
      </div>
      {open && cluster.items.map((it) => (
        <EventRow
          key={it.id}
          item={it}
          nested
          open={openMeta.has(it.id)}
          onToggle={() => onToggleMeta(it.id)}
        />
      ))}
    </>
  );
}

function Dot({ cat, small = false }) {
  const size = small ? 5 : 7;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: CAT_COLOR[cat] || CAT_COLOR.other,
        display: 'inline-block',
        justifySelf: 'center',
        transform: 'translateY(-1px)',
      }}
    />
  );
}

// 模板 → 节点。未知 type 退回原始串(mono),后面照样挂 target。
function Description({ item }) {
  const tpl = EVENTS[item.type]?.text;
  const label = targetLabel(item);
  if (!tpl) {
    return (
      <span>
        <span className="a-num" style={styles.rawType}>{item.type}</span>
        {label ? <> <TargetNode item={item} label={label} /></> : null}
      </span>
    );
  }
  const parts = splitTemplate(tpl, !!label);
  return (
    <span>
      {parts.map((p, i) => {
        if (p === '{actor}') return <ActorNode key={i} actor={item.actor} />;
        if (p === '{target}') return <TargetNode key={i} item={item} label={label} />;
        return <span key={i}>{p}</span>;
      })}
    </span>
  );
}

function ActorNode({ actor }) {
  const a = actorParts(actor);
  return <span className={a.mono ? 'a-num' : undefined} style={styles.actor}>{a.text}</span>;
}

function TargetNode({ item, label }) {
  const href = targetHref(item);
  if (href) {
    return <Link className="a-link" to={href} title={item.target}>{label}</Link>;
  }
  return <span className="a-num" style={styles.target} title={item.target}>{label}</span>;
}

// ── 纯函数 ───────────────────────────────────────────────────────

function toggled(set, key) {
  const next = new Set(set);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

function catOf(type) {
  const explicit = EVENTS[type]?.cat;
  if (explicit) return explicit;
  if (/^danger\.|\.deleted$|\.failed$|\.fail$|_deleted$|_wiped$/.test(type)) return 'danger';
  if (type.startsWith('post.')) return 'post';
  if (type.startsWith('comment.')) return 'comment';
  if (type.startsWith('pet.')) return 'pet';
  if (/^(auth|account|api_token|integration|media)\./.test(type)) return 'info';
  return 'other';
}

// 单管理员站点:邮箱 = 本人;worker/system/admin = 系统;哈希只留前 8 位。
function actorParts(actor) {
  const a = (actor || '').trim();
  if (!a) return { text: '系统' };
  if (a.includes('@')) return { text: '你' };
  if (a === 'worker' || a === 'system' || a === 'admin') return { text: '系统' };
  if (/^[0-9a-f]{8,}$/i.test(a)) return { text: a.slice(0, 8), mono: true };
  return { text: a };
}

function actorText(actor) {
  return actorParts(actor).text;
}

function targetLabel(item) {
  const custom = EVENTS[item.type]?.label?.(item);
  return custom || item.target || null;
}

// 删除类事件不给链接 —— 目标已经不存在,点进去只会 404。
function targetHref(item) {
  if (!item.target || /\.deleted$/.test(item.type)) return null;
  if (item.type.startsWith('post.')) return `/admin/posts/${encodeURIComponent(item.target)}/edit`;
  if (item.type.startsWith('comment.')) return '/admin/comments';
  if (item.type.startsWith('media.')) return '/admin/media';
  return null;
}

function splitTemplate(tpl, hasTarget) {
  const s = hasTarget ? tpl : tpl.replace(/\s*\{target\}/g, '');
  return s.split(/(\{actor\}|\{target\})/).filter((x) => x !== '');
}

function shortLabel(type) {
  const tpl = EVENTS[type]?.text;
  if (!tpl) return type;
  return tpl.replace(/\{actor\}\s*/g, '').replace(/\s*\{target\}/g, '').trim();
}

// 聚合行文案:目标全一致才留 target,否则只说做了什么。
function summaryText(cluster) {
  const tpl = EVENTS[cluster.type]?.text;
  const first = cluster.items[0];
  const same = cluster.items.every((it) => (it.target ?? null) === (first.target ?? null));
  const label = same ? targetLabel(first) : null;
  if (!tpl) return label ? `${cluster.type} ${label}` : cluster.type;
  const withTarget = label ? tpl.replace('{target}', label) : tpl.replace(/\s*\{target\}/g, '');
  return withTarget.replace('{actor}', actorText(cluster.actor)).trim();
}

function groupByDay(items) {
  const days = [];
  for (const it of items) {
    const key = isoDate(it.created_at);
    let day = days[days.length - 1];
    if (!day || day.key !== key) {
      day = { key, items: [] };
      days.push(day);
    }
    day.items.push(it);
  }
  return days.map((d) => ({ ...d, clusters: clusterize(d.items) }));
}

// 聚合只在同一天内进行,跨日的相同事件不会被卷成一行。
function clusterize(items) {
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (prev && prev.type === it.type && prev.actor === (it.actor ?? null)) {
      prev.items.push(it);
    } else {
      out.push({ key: String(it.id), type: it.type, actor: it.actor ?? null, items: [it] });
    }
  }
  return out;
}

function dayLabel(key) {
  const today = isoDate(new Date());
  if (key === today) return '今天';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === isoDate(y)) return '昨天';
  const d = new Date(`${key}T00:00:00`);
  if (Number.isNaN(d.getTime())) return key;
  return `${key} · ${WEEKDAYS[d.getDay()]}`;
}

function ago(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const ms = Date.now() - d.getTime();
  if (ms < 0) return isoDateTime(iso);
  const s = Math.floor(ms / 1000);
  if (s < 60) return '刚刚';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days} 天前`;
  return isoDate(iso);
}

// 只剩布局与三处无对应类的细节(时间线行、聚合钮、meta 折叠区);
// 颜色一律走 admin.css 的令牌。
const ROW = {
  display: 'grid',
  gridTemplateColumns: '14px minmax(0, 1fr) auto',
  gap: 12,
  alignItems: 'baseline',
  padding: '9px 18px',
  borderBottom: '1px solid var(--line)',
  fontSize: 13,
  lineHeight: 1.6,
};

const styles = {
  footer: { marginTop: 12, display: 'flex', justifyContent: 'center' },
  // 最后一行的下边框刚好被面板圆角裁掉
  timeline: { marginBottom: -1 },
  dayHead: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    padding: '9px 18px',
    fontSize: 12,
    color: 'var(--ink3)',
    background: 'var(--bg2)',
    borderBottom: '1px solid var(--line)',
  },
  dayCount: { fontSize: 11 },
  row: ROW,
  rowNested: {
    ...ROW,
    gridTemplateColumns: '10px minmax(0, 1fr) auto',
    padding: '6px 18px 6px 44px',
    fontSize: 12,
  },
  body: {
    minWidth: 0,
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    flexWrap: 'wrap',
    wordBreak: 'break-word',
  },
  actor: { color: 'var(--ink)' },
  target: { fontSize: 12, color: 'var(--ink2)' },
  rawType: { fontSize: 12, color: 'var(--ink2)' },
  metaBtn: { padding: '0 6px', fontSize: 11, color: 'var(--ink3)' },
  clusterBtn: {
    background: 'transparent',
    border: 0,
    padding: 0,
    margin: 0,
    font: 'inherit',
    color: 'inherit',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: 8,
    textAlign: 'left',
  },
  times: { fontSize: 11, color: 'var(--amber)' },
  caret: { fontSize: 11, color: 'var(--ink3)' },
  metaWrap: {
    padding: '0 18px 10px 44px',
    borderBottom: '1px solid var(--line)',
    background: 'var(--bg0)',
  },
  metaPre: {
    margin: 0,
    padding: '10px 12px',
    fontSize: 12,
    lineHeight: 1.6,
    color: 'var(--ink2)',
    background: 'var(--bg2)',
    borderRadius: 8,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
};

export { shortLabel, summaryText, catOf, clusterize, dayLabel };
