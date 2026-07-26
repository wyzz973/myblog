import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiPet } from '../../api/pet.js';
import { useSpecies } from '../../components/pet/species.js';

function ago(iso) {
  const t = Date.now() - new Date(iso).getTime();
  const m = Math.floor(t / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  return `${d} 天前`;
}

// 物种小脸：从目录里那只精灵的第一帧取出「眼睛」那一行（含 {E} 的行），
// 把 {E} 换成 idle 眼神字符再去掉两侧留白。目录尚未加载或该物种已被删除
// 时退回一张通用脸——卡片布局不能因为缺目录而塌掉。
const FALLBACK_FACE = '( ·  · )';

export function speciesFace(key, catalogue) {
  const frames = catalogue && catalogue[key] ? catalogue[key].frames : null;
  const first = Array.isArray(frames) ? frames[0] : null;
  const line = Array.isArray(first)
    ? first.find((l) => typeof l === 'string' && l.includes('{E}'))
    : null;
  if (!line) return FALLBACK_FACE;
  return line.replaceAll('{E}', '·').trim() || FALLBACK_FACE;
}

// 详情页也要同一张脸（宠物气泡的头像），所以做成可复用的小组件。
export function SpeciesFace({ speciesKey, catalogue, title }) {
  return (
    <pre
      aria-hidden="true"
      title={title}
      style={{
        margin: 0,
        fontFamily: 'var(--mono)',
        fontSize: 12,
        lineHeight: 1.2,
        color: 'var(--acc)',
        whiteSpace: 'pre',
      }}
    >{speciesFace(speciesKey, catalogue)}</pre>
  );
}

export default function PetConversations() {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [species, setSpecies] = useState('');
  const [hashQuery, setHashQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const { species: catalogue } = useSpecies();

  async function loadPage(reset = false) {
    setLoading(true);
    try {
      const params = {};
      if (!reset && cursor) params.cursor = cursor;
      if (species) params.species = species;
      if (hashQuery.trim()) params.q = hashQuery.trim();
      const r = await apiPet.listConversations(params);
      setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
      setCursor(r.next_cursor);
      setHasMore(!!r.next_cursor);
      setError(null);
    } catch (e) {
      setError(e?.detail || e?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [species, hashQuery]);

  const filtered = Boolean(species || hashQuery.trim());

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p className="a-muted" style={{ margin: 0 }}>
        按访客聚合宠物助手对话，点击任一张卡片查看完整消息时间线。
      </p>

      <div className="a-toolbar" style={{ marginBottom: 0 }}>
        <label className="a-muted" htmlFor="conv-species">物种</label>
        <input
          id="conv-species"
          type="text"
          className="a-input mono"
          value={species}
          placeholder="任意"
          onChange={(e) => setSpecies(e.target.value)}
          style={{ width: 130 }}
        />
        <span className="a-search">
          <input
            type="search"
            value={hashQuery}
            placeholder="访客哈希前缀，如 388cd0b07caa"
            onChange={(e) => setHashQuery(e.target.value)}
            aria-label="访客哈希前缀"
            data-testid="conv-search"
          />
        </span>
        {hashQuery && (
          <button
            type="button"
            className="a-btn sm"
            onClick={() => setHashQuery('')}
            data-testid="conv-search-clear"
          >清除</button>
        )}
        {items.length > 0 && (
          <span className="a-muted" style={{ marginLeft: 'auto' }}>
            <span className="a-num">{items.length}</span> 位访客
          </span>
        )}
      </div>

      {error && <div className="a-error" role="alert">{error}</div>}

      {loading && items.length === 0 && <div className="a-empty">加载中…</div>}

      {!loading && !error && items.length === 0 && (
        <div className="a-empty" data-testid="conv-empty">
          {filtered
            ? '当前筛选下没有匹配的对话。换个物种或访客哈希前缀再试。'
            : (
              <>
                尚无访客发起对话。
                <br />
                一旦访客在公开页与宠物助手聊天，会话会出现在这里。
              </>
            )}
        </div>
      )}

      {items.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(268px, 1fr))',
            gap: 12,
          }}
        >
          {items.map((it, i) => (
            <VisitorCard
              key={it.visitor_hash}
              item={it}
              catalogue={catalogue}
              index={i}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <div>
          <button
            type="button"
            className="a-btn"
            onClick={() => loadPage(false)}
            disabled={loading}
          >
            {loading ? '加载中…' : '加载更多'}
          </button>
        </div>
      )}
    </div>
  );
}

// 一位访客一张卡片。入场按序号错开，超过 10 张后统一用同一档延迟——
// 再往后拉开只会让最后一屏白等。
function VisitorCard({ item, catalogue, index }) {
  const tags = Array.isArray(item.interest_tags) ? item.interest_tags : [];
  return (
    <Link
      to={`/admin/pet/conversations/${item.visitor_hash}`}
      className="a-panel a-lift"
      data-testid={`conv-row-${item.visitor_hash}`}
      style={{
        display: 'block',
        padding: '14px 16px',
        color: 'inherit',
        textDecoration: 'none',
        animation: 'a-fade-up 0.26s cubic-bezier(0.2, 0.7, 0.3, 1) both',
        animationDelay: `${Math.min(index, 10) * 0.03}s`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <SpeciesFace speciesKey={item.species} catalogue={catalogue} />
        <span style={{ minWidth: 0 }}>
          <b
            className="a-num"
            style={{ display: 'block', fontSize: 13, fontWeight: 600 }}
          >{item.visitor_hash.slice(0, 8)}{item.visitor_hash.length > 8 ? '…' : ''}</b>
          <span className="a-tag-chip">{item.species}</span>
        </span>
      </div>

      <p
        style={{
          margin: '10px 0 0',
          fontSize: 13,
          color: 'var(--ink2)',
          lineHeight: 1.6,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          minHeight: '2.6em',
        }}
      >{item.last_reply_preview}</p>

      {tags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {tags.slice(0, 4).map((t) => (
            <span key={t} className="a-tag-chip">#{t}</span>
          ))}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
          marginTop: 12,
          paddingTop: 10,
          borderTop: '1px solid var(--line)',
          fontSize: 11,
          color: 'var(--ink3)',
        }}
      >
        <span><span className="a-num">{item.message_count}</span> 条消息</span>
        <span className="a-num" style={{ marginLeft: 'auto' }}>
          {ago(item.last_msg_at)}
        </span>
      </div>
    </Link>
  );
}
