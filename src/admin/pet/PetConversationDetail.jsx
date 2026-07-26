import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiPet } from '../../api/pet.js';
import { useSpecies } from '../../components/pet/species.js';
import VisitorProfileSidebar from './VisitorProfileSidebar.jsx';
import { SpeciesFace } from './PetConversations.jsx';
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
  const { species: catalogue } = useSpecies();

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
      {/* 哈希与物种在下方的画像摘要条里有更完整的呈现，题头只留一句人话。 */}
      <SectionHead
        title="对话详情"
        count={<>共 <span className="a-num">{items.length}</span> 条消息</>}
        lead={species ? `物种 ${species} · 由旧到新` : '暂无消息'}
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

      <ProfileStrip
        profile={profile}
        visitorHash={visitorHash}
        species={species}
        catalogue={catalogue}
        messageCount={items.length}
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 320px',
          gap: 16,
          alignItems: 'start',
        }}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {items.map((m, i) => (
            <Message key={m.id} m={m} catalogue={catalogue} index={i} />
          ))}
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

// 聊天记录上方的画像摘要条：读这页之前先知道「对面是谁」。
// 详细字段仍归右侧 VisitorProfileSidebar，这里只留一眼能记住的几项。
function ProfileStrip({ profile, visitorHash, species, catalogue, messageCount }) {
  const tags = profile?.interest_tags || [];
  return (
    <div
      className="a-panel"
      data-testid="conv-profile-strip"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        flexWrap: 'wrap',
        padding: '12px 18px',
        marginBottom: 16,
      }}
    >
      <SpeciesFace speciesKey={profile?.species || species} catalogue={catalogue} />
      <span style={{ minWidth: 0 }}>
        <b className="a-num" style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>
          {visitorHash}
        </b>
        <span className="a-tag-chip">{profile?.species || species || 'unknown'}</span>
      </span>
      <span style={{ display: 'flex', gap: 18, marginLeft: 'auto', flexWrap: 'wrap' }}>
        <StripStat label="本页消息" value={messageCount} />
        <StripStat label="互动次数" value={profile?.interaction_count ?? '—'} />
        <StripStat label="语言" value={profile?.preferred_language || profile?.locale || '—'} />
      </span>
      {tags.length > 0 && (
        <span
          style={{
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
            flexBasis: '100%',
            paddingTop: 10,
            borderTop: '1px solid var(--line)',
          }}
        >
          {tags.map((t) => <span key={t} className="a-tag-chip">#{t}</span>)}
        </span>
      )}
    </div>
  );
}

function StripStat({ label, value }) {
  return (
    <span style={{ display: 'block' }}>
      <span style={{ display: 'block', fontSize: 11, color: 'var(--ink3)' }}>{label}</span>
      <b className="a-num" style={{ fontSize: 14, fontWeight: 600 }}>{value}</b>
    </span>
  );
}

// 单条往返：访客说的话贴右（中性 bg2 气泡），宠物的回复贴左（acc-dim 气泡
// 加物种小脸头像）。元数据（时间/token/缓存）降到气泡下方的小字，调试信息
// 仍藏在 details 里 —— 原始 prompt 是数据，保持 mono。
function Message({ m, catalogue, index }) {
  const meta = [];
  if (m.intent) meta.push(`意图 ${m.intent}`);
  if (m.fallback_level) meta.push(`降级 ${m.fallback_level}`);
  if (m.client_context?.read_progress != null) {
    meta.push(`阅读进度 ${m.client_context.read_progress}%`);
  }
  if (m.client_context?.active_heading) meta.push(`章节 ${m.client_context.active_heading}`);

  const hasVisitorTurn = Boolean(m.selection || m.message);

  return (
    <article
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        animation: 'a-fade-up 0.26s cubic-bezier(0.2, 0.7, 0.3, 1) both',
        animationDelay: `${Math.min(index, 10) * 0.04}s`,
      }}
    >
      {hasVisitorTurn && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ maxWidth: '78%', minWidth: 0 }}>
            {m.selection && (
              <pre style={selectionPre}>{m.selection}</pre>
            )}
            {m.message && (
              <div
                style={{
                  background: 'var(--bg2)',
                  border: '1px solid var(--line)',
                  borderRadius: '12px 12px 4px 12px',
                  padding: '9px 13px',
                  color: 'var(--ink)',
                  lineHeight: 1.65,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >{m.message}</div>
            )}
            <div style={{ ...metaLine, justifyContent: 'flex-end' }}>
              <span className="a-num">{isoDateTime(m.created_at)}</span>
              <span>访客</span>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span style={{ flex: 'none', paddingTop: 6 }}>
          <SpeciesFace speciesKey={m.species} catalogue={catalogue} title={m.species} />
        </span>
        <div style={{ maxWidth: '78%', minWidth: 0 }}>
          <div
            style={{
              background: 'var(--acc-dim)',
              border: '1px solid var(--line)',
              borderRadius: '12px 12px 12px 4px',
              padding: '9px 13px',
              lineHeight: 1.65,
            }}
          >
            <div data-testid="reply-text" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {m.reply}
            </div>
          </div>

          <div style={metaLine}>
            {!hasVisitorTurn && <span className="a-num">{isoDateTime(m.created_at)}</span>}
            <span className="a-tag-chip">{m.mode}</span>
            {m.post_id && (
              <span className="a-num" style={{ color: 'var(--blue)' }}>/p/{m.post_id}</span>
            )}
            {m.estimated_total_tokens != null && (
              <span className="a-num">{m.estimated_total_tokens} tok</span>
            )}
            {m.cache_hit && <span style={{ color: 'var(--acc)' }}>缓存命中</span>}
            <span>{m.source}</span>
            {meta.map((t) => <span key={t}>{t}</span>)}
            <details style={{ marginLeft: 'auto' }}>
              <summary style={{ cursor: 'pointer', color: 'var(--ink3)' }}>调试信息</summary>
              <pre style={debugPre}>{m.system_prompt}</pre>
              <pre style={debugPre}>{JSON.stringify(m.prior_turns, null, 2)}</pre>
            </details>
          </div>
        </div>
      </div>
    </article>
  );
}

const metaLine = {
  display: 'flex',
  alignItems: 'baseline',
  flexWrap: 'wrap',
  gap: 10,
  marginTop: 5,
  fontSize: 11,
  color: 'var(--ink3)',
};

const selectionPre = {
  margin: '0 0 6px',
  padding: '8px 10px',
  background: 'var(--bg2)',
  borderRight: '2px solid var(--acc)',
  borderRadius: 8,
  fontFamily: 'var(--mono)',
  fontSize: 12,
  color: 'var(--ink2)',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  overflowX: 'auto',
};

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
