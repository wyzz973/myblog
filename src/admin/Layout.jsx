import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import CommandPalette from './CommandPalette.jsx';
import ShortcutsHelp from './ShortcutsHelp.jsx';
import useGlobalShortcuts from './useGlobalShortcuts.js';
import UIProvider from './ui/UIProvider.jsx';
// 博客页同款宠物:动画 ASCII 本体 + 气泡 + 内置聊天,自带 fixed 定位与
// 拖拽。species 目录在 main.jsx 启动时已加载,这里直接挂载即可。
import AsciiPet from '../components/AsciiPet.jsx';
import { postsApi } from '../api/posts.js';
import { apiAdmin, getToken } from '../api/admin.js';
import './admin.css';

// 2026-07 重设计:分组不带编号（分组不是序列，编号不携带信息）。
// key 只用于 testid / React key,label 是唯一的视觉标识。
export const NAV_GROUPS = [
  {
    key: 'ops',
    label: '运营',
    items: [
      { to: '/admin/dashboard', label: '仪表盘' },
      { to: '/admin/inbox', label: '收件箱' },
    ],
  },
  {
    key: 'content',
    label: '内容',
    items: [
      { to: '/admin/posts', label: '文章' },
      { to: '/admin/tags', label: '标签' },
      { to: '/admin/media', label: '媒体' },
      { to: '/admin/now', label: '近况' },
      { to: '/admin/projects', label: '项目' },
    ],
  },
  {
    key: 'observe',
    label: '观察',
    items: [
      { to: '/admin/analytics', label: '数据分析' },
      { to: '/admin/comments', label: '评论' },
    ],
  },
  {
    key: 'brand',
    label: '品牌',
    items: [
      { to: '/admin/site-identity', label: '站点身份' },
      { to: '/admin/contacts', label: '联系方式' },
      // 主题 lives at /admin/theme; legacy /admin/site redirects there
      // so any external bookmark / analytics URL still works.
      { to: '/admin/theme', label: '主题' },
    ],
  },
  {
    key: 'pet',
    label: '宠物',
    items: [{ to: '/admin/pet', label: '宠物助手' }],
  },
  {
    key: 'system',
    label: '系统',
    items: [
      { to: '/admin/settings', label: '设置' },
      { to: '/admin/activity-log', label: '活动日志' },
    ],
  },
];

// Flat lookup so the topbar can render a breadcrumb without re-walking the
// nav tree on every render.
const ROUTE_INDEX = (() => {
  const idx = {};
  for (const g of NAV_GROUPS) {
    for (const it of g.items) {
      idx[it.to] = { group: g.label, label: it.label };
    }
  }
  return idx;
})();

// Task 48: derive per-route counters from a /api/admin/dashboard payload.
// Counters intentionally favor "needs-attention" over "inventory":
//   - comments.pending — moderation queue (blocked on owner)
//   - posts.draft      — work in progress; reminder to finish
export function pickNavCounters(dashboard) {
  if (!dashboard) return {};
  return {
    '/admin/comments': dashboard?.comments?.pending ?? 0,
    '/admin/posts': dashboard?.posts?.draft ?? 0,
  };
}

// 深层路由在面包屑末尾追加的一段(此时叶子变成可点击的返回链接)。
function tailLabel(pathname, route) {
  const rest = pathname.slice(route.length);
  if (!rest || rest === '/') return null;
  if (rest.endsWith('/edit')) return '编辑';
  if (rest === '/new' || rest.endsWith('/new')) return '新建';
  return '详情';
}

function findCrumb(pathname) {
  if (!pathname) return null;
  // Exact match first; fall back to the longest registered prefix so
  // /admin/posts/xxx/edit still resolves to the 文章 entry.
  if (ROUTE_INDEX[pathname]) return { ...ROUTE_INDEX[pathname], route: pathname, tail: null };
  let best = null;
  for (const route of Object.keys(ROUTE_INDEX)) {
    if (pathname === route || pathname.startsWith(route + '/')) {
      if (!best || route.length > best.length) best = route;
    }
  }
  if (!best) return null;
  return { ...ROUTE_INDEX[best], route: best, tail: tailLabel(pathname, best) };
}


export default function Layout() {
  const { email, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const crumb = findCrumb(location.pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // 移动端 sidebar 抽屉；桌面 ≥768px 时一直展开。
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useEffect(() => { setMobileNavOpen(false); }, [location.pathname]);
  // Task 47/48: per-route actionable counters from /api/admin/dashboard.
  // Polled every 60s and refreshed on route change. statusline 也共享
  // 这份数据（待审计数）,所以保留完整 payload。
  const [dashboard, setDashboard] = useState(null);
  useEffect(() => {
    let alive = true;
    function refresh() {
      apiAdmin.dashboard()
        .then((res) => { if (alive) setDashboard(res); })
        .catch(() => { /* silent — sidebar still works */ });
    }
    refresh();
    const id = setInterval(refresh, 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [location.pathname]);
  const navCounters = useMemo(() => pickNavCounters(dashboard), [dashboard]);
  const pendingComments = dashboard?.comments?.pending ?? 0;
  const showHelp = useCallback(() => setHelpOpen(true), []);
  useGlobalShortcuts({ navigate, onShowHelp: showHelp });

  function onLogout() {
    logout();
    navigate('/admin', { replace: true });
  }

  // ⌘K / Ctrl+K toggles the palette (still works from editor inputs — it
  // overrides browser history search; we simply don't insert a "k").
  useEffect(() => {
    function onKey(e) {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key !== 'k' && e.key !== 'K') return;
      e.preventDefault();
      e.stopPropagation();
      setPaletteOpen((o) => !o);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadPosts = useCallback(
    () => postsApi.list({ limit: 100 }).then((r) => r?.items || []),
    [],
  );

  const runners = useMemo(
    () => ({
      go: (path) => navigate(path),
      newPost: () => navigate('/admin/posts/new'),
      openPost: (id) => navigate(`/admin/posts/${encodeURIComponent(id)}/edit`),
      copyToken: async () => {
        try {
          await navigator.clipboard?.writeText?.(getToken() || '');
        } catch {
          /* clipboard may be blocked — silent */
        }
      },
      openPublic: () => window.open('/', '_blank', 'noopener,noreferrer'),
      logout: onLogout,
    }),
    [navigate], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <UIProvider>
    <div className="admin-shell">
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navGroups={NAV_GROUPS}
        currentPath={location.pathname}
        runners={runners}
        loadPosts={loadPosts}
      />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      {mobileNavOpen && (
        <div
          className="a-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden
          data-testid="admin-backdrop"
        />
      )}
      <aside
        className="admin-sidebar"
        data-open={mobileNavOpen ? 'true' : 'false'}
        data-testid="admin-sidebar"
      >
        <div className="a-brand">
          <span className="a-brand-dot" />
          <b>myblog</b>
        </div>
        <nav aria-label="admin navigation" className="a-side-scroll">
          {NAV_GROUPS.map((group) => (
            <div key={group.key} className="a-nav-group" data-testid={`nav-group-${group.key}`}>
              <div className="a-nav-group-label">{group.label}</div>
              {group.items.map((item) => {
                const count = navCounters[item.to] ?? 0;
                // 评论待审是「需要行动」→ amber;文章草稿是「库存提醒」→ 灰。
                const quiet = item.to === '/admin/posts';
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) => `a-nav-item${isActive ? ' active' : ''}`}
                  >
                    <span>{item.label}</span>
                    {count > 0 && (
                      <span
                        className={`a-nav-badge${quiet ? ' quiet' : ''}`}
                        data-testid={`nav-badge-${item.to.replace(/\//g, '-')}`}
                        aria-label={`${count} 待处理`}
                      >{count}</span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="a-side-pet" aria-hidden="true">
          <pre>{` /\\_/\\\n${pendingComments > 0 ? '( o.o )' : '( -.- )'}`}</pre>
          <div className="a-side-pet-meta">
            <b>小绿</b>
            {pendingComments > 0 ? `盯着 ${pendingComments} 条待审评论` : '在右下角晃悠'}
          </div>
        </div>
      </aside>

      {/* 右下角的真宠物 —— 与公开站完全同一只(点它说话/聊天/拖动) */}
      <AsciiPet />

      <div className="admin-main">
        <header className="a-topbar">
          <button
            type="button"
            className="a-burger"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label={mobileNavOpen ? '关闭导航' : '打开导航'}
            aria-expanded={mobileNavOpen}
            data-testid="admin-burger"
          >
            {mobileNavOpen ? '×' : '☰'}
          </button>
          <div className="a-crumb" data-testid="breadcrumb">
            {/* 全链可点:根回仪表盘;深层路由时叶子回它的列表页 */}
            <NavLink to="/admin/dashboard" className="a-crumb-link">管理后台</NavLink>
            {crumb && (
              <>
                <span>/</span>
                <span>{crumb.group}</span>
                <span>/</span>
                {crumb.tail ? (
                  <>
                    <NavLink to={crumb.route} className="a-crumb-link">{crumb.label}</NavLink>
                    <span>/</span>
                    <b>{crumb.tail}</b>
                  </>
                ) : (
                  <b>{crumb.label}</b>
                )}
              </>
            )}
          </div>
          <button
            type="button"
            className="a-cmdk"
            onClick={() => setPaletteOpen(true)}
            data-testid="cmdk-trigger"
          >
            搜索或跳转…
            <span className="a-kbd">⌘K</span>
          </button>
          <span className="a-account">{email || '未知账号'}</span>
          <button type="button" onClick={onLogout} className="a-btn sm">
            退出
          </button>
        </header>

        <main className="admin-content">
          <Outlet />
        </main>
      </div>

      <footer className="a-statusline" data-testid="statusline">
        {pendingComments > 0 ? (
          <button
            type="button"
            className="a-sl-mode attention"
            onClick={() => navigate('/admin/comments')}
            title="去处理待审评论"
            data-testid="statusline-mode"
          >
            待办 {pendingComments}
          </button>
        ) : (
          <span className="a-sl-mode" data-testid="statusline-mode">就绪</span>
        )}
        <span className="a-sl-seg">~{location.pathname}</span>
        <span className="a-sl-right">
          {pendingComments > 0 && (
            <button
              type="button"
              className="a-sl-seg amber"
              onClick={() => navigate('/admin/comments')}
            >● 评论待审 {pendingComments}</button>
          )}
          <button type="button" className="a-sl-seg" onClick={() => setPaletteOpen(true)}>
            命令面板 <span className="a-kbd">⌘K</span>
          </button>
          <button type="button" className="a-sl-seg" onClick={showHelp}>
            快捷键 <span className="a-kbd">?</span>
          </button>
        </span>
      </footer>
    </div>
    </UIProvider>
  );
}
