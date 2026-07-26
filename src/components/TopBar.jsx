import { useSite } from '../api/hooks.js';
import Avatar from './Avatar.jsx';

function Logo({ github }) {
  return (
    <div className="logo" aria-label="myblog">
      <Avatar github={github} pixelSize={16} />
    </div>
  );
}

export default function TopBar({ theme, setTheme, onOpenPalette, onNav }) {
  const { data: site } = useSite();
  // 导航只负责报出目标区块，URL 同步和滚动时序都交给 App —— 区块高度
  // 由异步数据撑开，只有 App 知道数据什么时候到齐。
  const go = (e, id) => {
    // 允许 ⌘/ctrl+点击、中键在新标签页打开真实 URL。
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNav?.(id);
  };
  return (
    <header className="topbar">
      <a className="brand" href="/" onClick={(e) => go(e, 'top')}>
        <Logo github={site?.github} />
        <span>my<span className="accent">blog</span></span>
      </a>
      <nav>
        <a href="/" onClick={(e) => go(e, 'top')}>~/</a>
        <a href="/writing" onClick={(e) => go(e, 'writing')}>/writing</a>
        <a href="/projects" onClick={(e) => go(e, 'projects')}>/projects</a>
        <a href="/now" onClick={(e) => go(e, 'now')}>/now</a>
        <a href="/contact" onClick={(e) => go(e, 'contact')}>/contact</a>
      </nav>
      <div className="spacer" />
      <span className="row" style={{ gap: 6 }}>
        <span className="dot" />
        <span>online{site?.location ? ` · ${site.location}` : ''}</span>
      </span>
      <button className="kbd-hint" onClick={onOpenPalette}>
        <kbd>⌘</kbd><kbd>K</kbd> search
      </button>
      <button
        className="kbd-hint"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        title="Toggle theme"
      >
        {theme === 'dark' ? '☾ dark' : '☀ light'}
      </button>
    </header>
  );
}
