// 聊天历史迷你叠层(Wave3 任务二)。
//
// chatOpen 时浮在输入框上方,回放本次会话最近 4 轮(8 条)迷你气泡:
// 访客靠右、宠物靠左,小号字,透明度随年龄递减(最旧 0.5)。沿用宠物
// 现有的气泡视觉语言(圆角、mono、--c 边框、clawdPop 进场),纯展示层,
// 不可交互——这不是聊天面板,只是「刚才说过什么」的余影。
import BubbleMarkdown from './bubbleMarkdown.jsx';

export const CHAT_HISTORY_MAX_ENTRIES = 8; // 4 轮 × 2 条

// 最旧 0.5,最新 1,中间线性过渡;只有一条时直接 1。
export function historyOpacity(index, total) {
  if (total <= 1) return 1;
  return Math.round((0.5 + 0.5 * (index / (total - 1))) * 100) / 100;
}

const MONO = "'JetBrains Mono', monospace";

export default function ChatHistory({ log, color, flipped = false }) {
  const entries = (log || []).slice(-CHAT_HISTORY_MAX_ENTRIES);
  if (entries.length === 0) return null;
  return (
    <div
      className="pet-chat-history"
      aria-hidden="true"
      style={{
        position: 'absolute',
        // flipped:宠物在屏幕左半区,叠层改从右侧展开,避免伸出视口。
        ...(flipped ? { left: '105%' } : { right: '105%' }),
        // 输入框(.pet-chat)在 bottom:32,高约 46px,叠层贴着它上方。
        bottom: 86,
        width: 260,
        maxWidth: 'min(260px, calc(100vw - 32px))',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        pointerEvents: 'none',
        fontFamily: MONO,
      }}
    >
      {entries.map((m, i) => (
        <div
          key={m.id}
          className={`pet-chat-history-row ${m.role}`}
          style={{
            display: 'flex',
            justifyContent: m.role === 'visitor' ? 'flex-end' : 'flex-start',
            opacity: historyOpacity(i, entries.length),
            animation: 'clawdPop 0.16s ease-out',
          }}
        >
          <div
            className="pet-chat-history-bubble"
            style={{
              maxWidth: '85%',
              fontSize: 10,
              lineHeight: 1.45,
              padding: '4px 7px',
              border: `1px solid ${m.role === 'pet' ? color : 'var(--line)'}`,
              borderRadius: 6,
              background: 'var(--bg-2)',
              color: m.role === 'pet' ? color : 'var(--fg-2)',
              textAlign: 'left',
              wordBreak: 'break-word',
              overflowWrap: 'anywhere',
            }}
          >
            <BubbleMarkdown text={m.text} />
          </div>
        </div>
      ))}
    </div>
  );
}
