import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import { useSite, usePosts, useTags } from './api/hooks.js';
import { setDocumentMeta } from './utils/documentMeta.js';
import { applyAccent } from './utils/accent.js';
import TopBar from './components/TopBar.jsx';
import HomeA from './components/HomeA.jsx';
import Reader from './components/Reader.jsx';
import Palette from './components/Palette.jsx';
import Konami from './components/Konami.jsx';
import AsciiPet from './components/AsciiPet.jsx';
import CopyText from './components/CopyText.jsx';

const KONAMI = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight',
  'b', 'a',
];

// 首页各区块的锚点 id —— 同时也是它们的 URL 路径（`/writing` ↔ `id="writing"`）。
// 顺序与 DOM 无关：滚动定位按元素实际位置计算。
export const SECTION_IDS = ['writing', 'projects', 'now', 'contact'];

// 顶栏是 sticky 的，滚动落点要往上留出它的高度，否则区块标题会被盖住。
const SCROLL_OFFSET = 80;

// 程序化滚动期间冻结「滚动监听改 URL」的时长（ms）。smooth 滚动会横穿
// 中间区块，不冻结的话 URL 会一路闪烁。
const SPY_FREEZE_MS = 900;

export function sectionFromPath(pathname) {
  const seg = (pathname || '').replace(/^\/+/, '').replace(/\/+$/, '');
  return SECTION_IDS.includes(seg) ? seg : null;
}

export default function App() {
  const [theme, setThemeRaw] = useState(() => localStorage.getItem('bl.theme') || 'dark');
  const [accent, setAccentRaw] = useState(() => localStorage.getItem('bl.accent') || 'green');
  // Task 54: URL-driven tag filter so `/?tag=devtools` deep-links to a
  // filtered home view. `activeTag` is now derived from the search
  // param ('all' when missing/empty), and setActiveTag pushes the new
  // value back into the URL so back/forward + sharing both work.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTag = searchParams.get('tag') || 'all';
  const setActiveTag = useCallback((next) => {
    setSearchParams((prev) => {
      const sp = new URLSearchParams(prev);
      if (!next || next === 'all') sp.delete('tag');
      else sp.set('tag', next);
      return sp;
    }, { replace: false });
  }, [setSearchParams]);
  const [focusIdx, setFocusIdx] = useState(0);
  const [readingId, setReadingId] = useState(() => {
    const m = window.location.pathname.match(/^\/p\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [konamiOn, setKonamiOn] = useState(false);
  const [petHint, setPetHint] = useState(null);

  // ——— 区块路由(/writing /projects /now /contact) ———
  // 首屏就把 URL 里的区块记下来：数据还没回来时锚点可能不存在，
  // 真正的滚动交给下面的 rAF 轮询，等锚点出现并且高度稳定了再落位。
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingScroll, setPendingScroll] = useState(() => {
    const sec = sectionFromPath(window.location.pathname);
    return sec ? { id: sec, smooth: false } : null;
  });
  // 已经处理过的区块，用来区分「真的换了区块」和「只是 query 变了(?tag=)」。
  const handledSectionRef = useRef(sectionFromPath(window.location.pathname));
  // 滚动监听自己发起的 replace 不该再触发一次滚动。
  const spyNavRef = useRef(false);
  const spyFrozenUntilRef = useRef(0);
  const spyRebindTriesRef = useRef(0);
  const [spyRebindTick, setSpyRebindTick] = useState(0);

  const setTheme = useCallback((v) => {
    setThemeRaw((prev) => {
      const val = typeof v === 'function' ? v(prev) : v;
      localStorage.setItem('bl.theme', val);
      return val;
    });
  }, []);
  const setAccent = useCallback((v) => {
    setAccentRaw(v);
    localStorage.setItem('bl.accent', v);
  }, []);

  useEffect(() => {
    document.body.classList.toggle('theme-light', theme === 'light');
    applyAccent(accent);
  }, [theme, accent]);

  const { data: siteData } = useSite();
  const { data: postsResp, loading: postsLoading } = usePosts({
    tag: activeTag === 'all' ? undefined : activeTag,
    limit: 100,
  });
  const { data: tagsData } = useTags();
  const posts = postsResp?.items || [];

  useEffect(() => { setFocusIdx(0); }, [activeTag]);

  // Resolve current article from URL: prefer the loaded summary so the
  // sidebar/related lists work without a second fetch; fall back to a stub
  // so the URL still works on direct hits / refreshes.
  const reading = readingId
    ? (posts.find((p) => p.id === readingId) || { id: readingId })
    : null;

  useEffect(() => {
    // Task 69: 同时更新 OG/Twitter meta，让 SPA 内部跳转后 head 跟得上。
    // 文章没有独立封面字段，og:image 统一兜底为 GitHub 头像 ——
    // 分享卡片至少带图，好过纯文字。
    const ogImage = siteData?.github
      ? `https://github.com/${encodeURIComponent(siteData.github)}.png?size=256`
      : undefined;
    if (reading?.title) {
      setDocumentMeta({
        title: `${reading.title} — ${siteData?.name_en || 'myblog'}`,
        description: reading.summary || siteData?.tagline || 'A self-hosted personal blog.',
        type: 'article',
        image: ogImage,
      });
    } else {
      setDocumentMeta({
        title: siteData?.name_en || 'myblog',
        description: siteData?.tagline || 'A self-hosted personal blog.',
        type: 'website',
        image: ogImage,
      });
    }
  }, [reading?.title, reading?.summary, siteData?.name_en, siteData?.tagline, siteData?.github]);

  useEffect(() => {
    if (reading) return;
    const focusedPost = posts[focusIdx] || posts[0] || null;
    const visiblePosts = posts.slice(0, 8).map((p) => {
      const subtitle = p.subtitle ? ` — ${p.subtitle}` : '';
      return `${p.title}${subtitle} [${p.tag || 'untagged'}]`;
    });
    const activeTagMeta = (tagsData || []).find((t) => t.id === activeTag);
    const activeTagLabel = activeTag === 'all'
      ? 'all'
      : (activeTagMeta?.label || activeTag);
    window.__petScene = () => ({
      page_type: 'home',
      path: window.location.pathname,
      title: document.title,
      active_tag: activeTagLabel,
      tag: activeTagLabel,
      post_count: posts.length,
      focused_post_title: focusedPost?.title,
      focused_post_tag: focusedPost?.tag,
      focused_post_subtitle: focusedPost?.subtitle,
      active_heading: focusedPost?.title,
      visible_posts: visiblePosts,
      home_digest: visiblePosts.length
        ? `Home index filtered by ${activeTagLabel}; focused: ${focusedPost?.title || 'none'}; candidates: ${visiblePosts.join(' | ')}`
        : `Home index filtered by ${activeTagLabel}; posts are still loading or empty.`,
      recent_action: 'browsing_home_index',
      locale: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  }, [reading, posts, focusIdx, activeTag, tagsData]);

  // Apply backend-managed theme variables to the root element so admin
  // theme edits land on the public site without a deploy. utils/accent.js
  // still owns the per-visitor `green / amber / violet` overlay; the
  // root vars below set the *defaults* that overlay sits on top of.
  useEffect(() => {
    if (!siteData) return;
    const root = document.documentElement;
    const map = {
      '--accent': siteData.accent_color,
      '--accent-2': siteData.accent2_color,
      '--violet': siteData.violet_color,
      '--danger': siteData.danger_color,
    };
    for (const [name, value] of Object.entries(map)) {
      if (typeof value === 'string' && value.length > 0) {
        root.style.setProperty(name, value);
      }
    }
    if (typeof siteData.accent_color === 'string') {
      root.style.setProperty(
        '--accent-glow',
        `color-mix(in oklab, ${siteData.accent_color} 40%, transparent)`,
      );
    }
  }, [
    siteData?.accent_color,
    siteData?.accent2_color,
    siteData?.violet_color,
    siteData?.danger_color,
  ]);

  // Sync the browser tab favicon to the configured GitHub avatar — auto-
  // updates whenever the user changes their avatar on github.com. The
  // handle is also cached so main.jsx can prime the favicon BEFORE React
  // mounts on subsequent loads (no flash of the inline pixel icon).
  useEffect(() => {
    const gh = siteData?.github;
    if (!gh) return;
    try {
      if (localStorage.getItem('myblog.site.github') !== gh) {
        localStorage.setItem('myblog.site.github', gh);
      }
    } catch { /* localStorage blocked */ }
    const link = document.querySelector("link[rel='icon']");
    if (!link) return;
    link.type = 'image/png';
    link.href = `https://github.com/${encodeURIComponent(gh)}.png?size=64`;
  }, [siteData?.github]);

  // Sync route changes triggered by browser back/forward.
  useEffect(() => {
    const onPop = () => {
      const m = window.location.pathname.match(/^\/p\/([^/]+)/);
      setReadingId(m ? decodeURIComponent(m[1]) : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const openPost = useCallback((p) => {
    if (!p?.id) return;
    const url = `/p/${encodeURIComponent(p.id)}`;
    if (window.location.pathname !== url) {
      window.history.pushState({}, '', url);
    }
    setReadingId(p.id);
    window.scrollTo(0, 0);
  }, []);
  const closePost = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    handledSectionRef.current = null;
    setReadingId(null);
  }, []);

  // 顶栏导航：先把 URL 换成 /writing 之类，再滚过去。两件事都做，
  // 所以连点同一项也会重新滚(pendingScroll 每次都是新对象)。
  const goSection = useCallback((id) => {
    const target = id === 'top' ? '/' : `/${id}`;
    handledSectionRef.current = id === 'top' ? null : id;
    spyFrozenUntilRef.current = Date.now() + SPY_FREEZE_MS;
    setReadingId(null);
    if (window.location.pathname !== target) {
      // 保留 ?tag= 之类的查询参数，标签筛选不该被导航吞掉。
      navigate({ pathname: target, search: window.location.search });
    }
    if (id === 'top') {
      setPendingScroll(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setPendingScroll({ id, smooth: true });
    }
  }, [navigate]);

  // 路由本身变了(浏览器前进/后退、或别处 navigate)时同步滚动目标。
  // 只有区块真的换了才滚：`?tag=` 变化会产生新的 location，但不该乱跳。
  useEffect(() => {
    const sec = sectionFromPath(location.pathname);
    if (spyNavRef.current) {
      spyNavRef.current = false;
      handledSectionRef.current = sec;
      return;
    }
    if (sec === handledSectionRef.current) return;
    handledSectionRef.current = sec;
    if (!sec) return;
    spyFrozenUntilRef.current = Date.now() + SPY_FREEZE_MS;
    setPendingScroll({ id: sec, smooth: true });
  }, [location.key, location.pathname]);

  // 把 pendingScroll 落到实处。区块高度由异步数据撑开，两件事都会变：
  // 锚点的位置会往下漂，页面还没被撑够高时浏览器会把滚动夹在底部。
  // 所以按帧轮询，两个条件都满足才收手：目标连续几帧不动了，且真的滚到了
  // (或已经到页面底部)。目标漂了就重新对准；被夹住(位置不动又没到位)就重发。
  // 3 秒兜底，避免锚点始终不出现时死循环。
  useEffect(() => {
    if (!pendingScroll || reading) return undefined;
    const { id, smooth } = pendingScroll;
    const startedAt = Date.now();
    let raf = 0;
    let lastTop = null;
    let stableFrames = 0;
    let idleFrames = 0;
    let lastY = window.scrollY;
    const step = () => {
      // 定位期间不让滚动监听改 URL —— 否则中途经过的区块会把它冲掉。
      spyFrozenUntilRef.current = Date.now() + SPY_FREEZE_MS;
      const el = document.getElementById(id);
      if (el) {
        const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - SCROLL_OFFSET);
        const moved = lastTop === null || Math.abs(top - lastTop) >= 1;
        lastTop = top;
        stableFrames = moved ? 0 : stableFrames + 1;

        const y = window.scrollY;
        idleFrames = Math.abs(y - lastY) >= 1 ? 0 : idleFrames + 1;
        lastY = y;

        const maxY = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight,
        );
        const arrived = Math.abs(y - top) <= 2 || y >= maxY - 2;

        if (moved || (!arrived && idleFrames >= 6)) {
          idleFrames = 0;
          window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
        }
        if (stableFrames >= 4 && arrived) {
          setPendingScroll(null);
          return;
        }
      }
      if (Date.now() - startedAt > 3000) {
        setPendingScroll(null);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [pendingScroll, reading]);

  // 手动滚动时把 URL 同步成当前区块 —— 用 replace，不往历史里灌垃圾。
  // IntersectionObserver 只当「该重算了」的触发器，落哪个区块由实际
  // 几何位置决定(取顶栏线之上最靠下的那个)，不依赖回调里的 entries。
  useEffect(() => {
    if (reading || pendingScroll) return undefined;
    if (typeof IntersectionObserver !== 'function') return undefined;
    const els = SECTION_IDS
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    // 锚点是异步数据撑出来的，第一次绑定时可能还缺几个：隔一会儿重绑，
    // 最多重试若干次(有的区块本来就可能不渲染，比如 now 为空时)。
    let retry = 0;
    if (els.length < SECTION_IDS.length && spyRebindTriesRef.current < 12) {
      spyRebindTriesRef.current += 1;
      retry = setTimeout(() => setSpyRebindTick((t) => t + 1), 400);
    }
    if (els.length === 0) return () => clearTimeout(retry);

    const recompute = () => {
      if (Date.now() < spyFrozenUntilRef.current) return;
      const line = window.scrollY + SCROLL_OFFSET + 40;
      const maxY = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      // 最后一个区块常常离页面底部不足一屏，判定线永远够不着它。
      // 滚到底了就直接算最靠下的那个，否则 /contact 永远选不中。
      const atBottom = window.scrollY >= maxY - 2;
      let current = null;
      let bestTop = -Infinity;
      let lastId = null;
      let lastTop = -Infinity;
      for (const el of els) {
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top > lastTop) {
          lastTop = top;
          lastId = el.id;
        }
        if (top <= line && top > bestTop) {
          bestTop = top;
          current = el.id;
        }
      }
      if (atBottom && lastId) current = lastId;
      const nextPath = current ? `/${current}` : '/';
      if (nextPath === window.location.pathname) return;
      spyNavRef.current = true;
      navigate(
        { pathname: nextPath, search: window.location.search },
        { replace: true },
      );
    };

    const io = new IntersectionObserver(recompute, {
      rootMargin: `-${SCROLL_OFFSET + 40}px 0px 0px 0px`,
      threshold: [0, 1],
    });
    for (const el of els) io.observe(el);

    // IO 只在元素跨过观察带时才响；一次跳很远(锚点点击、拖滚动条、
    // 页内 hash 跳转)会整段跳过那条带子，所以再挂个按帧节流的 scroll
    // 兜底。两条路都只是"该重算了"的信号，结论仍由 recompute 给。
    let scrollRaf = 0;
    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        recompute();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      clearTimeout(retry);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
    };
  }, [reading, pendingScroll, navigate, posts.length, postsLoading, siteData, spyRebindTick]);

  // Keyboard shortcuts
  useEffect(() => {
    let buf = [];
    const handler = (e) => {
      // ⌘K / ^K — toggle palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (paletteOpen) return;
      if (reading) {
        if (e.key === 'Escape') closePost();
        return;
      }
      if (e.target && /input|textarea/i.test(e.target.tagName)) return;

      if (e.key === '/') { e.preventDefault(); setPaletteOpen(true); return; }
      if (e.key === 'j') setFocusIdx((i) => Math.min(posts.length - 1, i + 1));
      if (e.key === 'k') setFocusIdx((i) => Math.max(0, i - 1));
      if (e.key === 'Enter' && posts[focusIdx]) openPost(posts[focusIdx]);
      if (e.key === 't') setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

      // Konami
      buf.push(e.key);
      if (buf.length > KONAMI.length) buf = buf.slice(buf.length - KONAMI.length);
      if (buf.length === KONAMI.length && buf.every((k, i) => k === KONAMI[i])) {
        setKonamiOn(true);
        setTimeout(() => setKonamiOn(false), 2400);
        buf = [];
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [paletteOpen, reading, posts, focusIdx, openPost, closePost, setTheme]);

  const Page = reading ? (
    <Reader post={reading} onBack={closePost} onOpenPost={openPost} onSelection={setPetHint} />
  ) : (
    <>
      <HomeA
        posts={posts}
        tags={tagsData || []}
        activeTag={activeTag}
        setTag={setActiveTag}
        focusIdx={focusIdx}
        onOpenPost={openPost}
        loading={postsLoading}
      />
      <div className="wrap">
        <footer className="footer">
          <div data-testid="footer-note">
            © {new Date().getFullYear()} {siteData?.name_en || siteData?.handle || 'myblog'} ·{' '}
            {siteData?.footer_note?.trim()
              ? siteData.footer_note
              : (
                <>
                  hand-coded · no trackers ·{' '}
                  <span className="accent">powered by coffee</span>
                </>
              )}
          </div>
          <div className="footer-links">
            {siteData?.github && (
              <>
                <a
                  href={`https://github.com/${siteData.github}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >github</a>
                {' · '}
              </>
            )}
            {siteData?.email && (
              <CopyText label="email" value={siteData.email} />
            )}
          </div>
          {siteData?.icp_beian?.trim() && (
            <div className="footer-beian" data-testid="footer-beian">
              <a
                href="https://beian.miit.gov.cn/"
                target="_blank"
                rel="noopener noreferrer"
              >{siteData.icp_beian}</a>
            </div>
          )}
        </footer>
      </div>
    </>
  );

  return (
    <div className="app" data-screen-label={reading ? `Reading: ${reading.title || reading.id}` : 'Home · Terminal'}>
      <TopBar
        theme={theme}
        setTheme={setTheme}
        onOpenPalette={() => setPaletteOpen(true)}
        onNav={goSection}
      />
      {Page}
      <Palette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenPost={openPost}
        setTheme={setTheme}
        setAccent={setAccent}
      />
      <Konami on={konamiOn} />
      <AsciiPet hint={petHint} />
    </div>
  );
}
