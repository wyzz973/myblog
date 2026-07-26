import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiPet } from '../../api/pet.js';
import VisitorProfileSidebar from './VisitorProfileSidebar.jsx';
import SectionHead from '../ui/SectionHead.jsx';
import { useConfirm, useToast } from '../ui/UIProvider.jsx';
import { fmtDateTime as isoDateTime } from '../dates.js';

export default function PetConversationDetail() {
  const { visitorHash } = useParams();
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  const [profile, setProfile] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const confirm = useConfirm();
  const toast = useToast();

  async function loadPage(reset = false) {
    setLoading(true);
    try {
      const params = {};
      if (!reset && cursor) params.cursor = cursor;
      const r = await apiPet.getConversation(visitorHash, params);
      setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
      setCursor(r.next_cursor);
      setHasMore(!!r.next_cursor);
      // The detail endpoint includes the visitor's profile snapshot.
      // Keep it on every fetch so a "load older" doesn't drop the sidebar.
      if (r.profile !== undefined) setProfile(r.profile);
      setError(null);
    } catch (e) {
      setError(e?.detail || e?.message || 'failed to load');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPage(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitorHash]);

  async function handleExport(format) {
    try {
      const { filename } = await apiPet.downloadConversation(visitorHash, format);
      toast.success(`已导出 ${filename}`);
    } catch (e) {
      toast.error(`导出失败：${e?.detail || e?.message || '未知错误'}`);
    }
  }

  async function handleDelete() {
    const ok = await confirm({
      title: '删除整条对话',
      message: `确定删除 ${visitorHash} 的所有消息吗？此操作不可撤销。`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiPet.deleteConversation(visitorHash);
      toast.success('对话已删除');
      nav('/admin/pet?tab=conversations');
    } catch (e) {
      toast.error(`删除失败：${e?.detail || e?.message || '未知错误'}`);
      setError(e?.detail || e?.message || 'delete failed');
    }
  }

  if (loading && items.length === 0) return <div className="a-empty">加载中…</div>;
  if (error) return <div className="a-error" role="alert">{error}</div>;

  const species = items.length > 0 ? items[0].species : '';

  return (
    <div>
      <SectionHead
        title="对话详情"
        count={<>共 <span className="a-num">{items.length}</span> 条消息</>}
        lead={`${visitorHash}${species ? ` · ${species}` : ''}`}
      />

      <div className="a-toolbar">
        <Link to="/admin/pet?tab=conversations" className="a-btn sm">← 返回对话列表</Link>
        <span className="spacer" />
        <button
          type="button"
          className="a-btn sm"
          onClick={() => handleExport('json')}
          data-testid="conv-export-json"
        >导出 JSON</button>
        <button
          type="button"
          className="a-btn sm"
          onClick={() => handleExport('md')}
          data-testid="conv-export-md"
        >导出 Markdown</button>
        <button
          type="button"
          className="a-btn sm danger"
          onClick={handleDelete}
          data-testid="conv-delete-all"
        >删除全部消息</button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 320px',
          gap: 16,
          alignItems: 'start',
        }}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((m) => <Message key={m.id} m={m} />)}
          {hasMore && (
            <div>
              <button
                type="button"
                className="a-btn"
                onClick={() => loadPage(false)}
                disabled={loading}
              >
                {loading ? '加载中…' : '加载更早的消息'}
              </button>
            </div>
          )}
        </div>
        <VisitorProfileSidebar
          profile={profile}
          visitorHash={visitorHash}
          onMutated={() => loadPage(true)}
        />
      </div>
    </div>
  );
}

// 单条消息：头部是元数据（时间/模式/来源），正文是访客提问 + 宠物回复。
// 选中文本与 debug 面板保持 mono —— 那是原始数据，不是中文文案。
function Message({ m }) {
  const meta = [];
  if (m.intent) meta.push(`意图 ${m.intent}`);
  if (m.cache_hit) meta.push('命中缓存');
  if (m.fallback_level) meta.push(`降级 ${m.fallback_level}`);
  if (m.estimated_total_tokens != null) meta.push(`tokens ${m.estimated_total_tokens}`);
  if (m.client_context?.read_progress != null) {
    meta.push(`阅读进度 ${m.client_context.read_progress}%`);
  }
  if (m.client_context?.active_heading) meta.push(`章节 ${m.client_context.active_heading}`);

  return (
    <article className="a-panel">
      <div className="a-panel-head">
        <span className="a-num" style={{ color: 'var(--ink3)' }}>
          {isoDateTime(m.created_at)}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="a-pill neutral"><i />{m.mode}</span>
          {m.post_id && <span className="a-num" style={{ color: 'var(--blue)' }}>/p/{m.post_id}</span>}
          <span className="a-muted">{m.source}</span>
        </span>
      </div>
      <div className="a-panel-body">
        {m.selection && (
          <pre
            style={{
              margin: '0 0 10px',
              padding: '8px 10px',
              background: 'var(--bg2)',
              borderLeft: '2px solid var(--acc)',
              borderRadius: 6,
              fontFamily: 'var(--mono)',
              color: 'var(--ink2)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflowX: 'auto',
            }}
          >{m.selection}</pre>
        )}
        {m.message && (
          <div
            style={{
              display: 'flex',
              gap: 10,
              alignItems: 'baseline',
              marginBottom: 10,
              padding: '8px 10px',
              background: 'var(--bg2)',
              border: '1px solid var(--line)',
              borderRadius: 8,
              color: 'var(--ink2)',
            }}
          >
            <strong className="a-muted" style={{ flex: 'none' }}>访客</strong>
            <span>{m.message}</span>
          </div>
        )}
        {meta.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {meta.map((t) => (
              <span key={t} className="a-pill neutral"><i />{t}</span>
            ))}
          </div>
        )}
        <div data-testid="reply-text" style={{ whiteSpace: 'pre-wrap' }}>
          {m.reply}
        </div>
        <details style={{ marginTop: 10 }}>
          <summary className="a-muted" style={{ cursor: 'pointer' }}>调试信息</summary>
          <pre style={debugPre}>{m.system_prompt}</pre>
          <pre style={debugPre}>{JSON.stringify(m.prior_turns, null, 2)}</pre>
        </details>
      </div>
    </article>
  );
}

const debugPre = {
  margin: '8px 0 0',
  padding: '8px 10px',
  background: 'var(--bg2)',
  border: '1px solid var(--line)',
  borderRadius: 6,
  fontFamily: 'var(--mono)',
  color: 'var(--ink2)',
  overflowX: 'auto',
};
