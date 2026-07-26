import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiPet } from '../../api/pet.js';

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

export default function PetConversations() {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [species, setSpecies] = useState('');
  const [hashQuery, setHashQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);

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
        按访客聚合宠物助手对话，点击任一行查看完整消息时间线。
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
        <section className="a-panel">
          <div className="a-panel-head">
            <b>对话列表</b>
            <span className="a-muted">
              <span className="a-num">{items.length}</span> 位访客
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="a-table">
              <thead>
                <tr>
                  <th>访客 · 最近回复</th>
                  <th>物种</th>
                  <th className="c-num">消息</th>
                  <th className="c-num">最近</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.visitor_hash} data-testid={`conv-row-${it.visitor_hash}`}>
                    <td className="t-title">
                      <Link
                        to={`/admin/pet/conversations/${it.visitor_hash}`}
                        style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}
                      >
                        <b className="a-num">{it.visitor_hash.slice(0, 12)}…</b>
                        <span>{it.last_reply_preview}</span>
                      </Link>
                    </td>
                    <td>{it.species}</td>
                    <td className="c-num"><span className="a-num">{it.message_count}</span></td>
                    <td className="c-num">
                      <span className="a-num">{ago(it.last_msg_at)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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
