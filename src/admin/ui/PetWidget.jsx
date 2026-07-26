import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// 后台宠物:侧栏底部的小绿从装饰变成入口 —— 点击弹出聊天窗,
// 直连公开站同一条 /api/pet/summon/stream(free_chat 模式,SSE 流式)。
// 待办>0 时睁眼盯着你,清空时打盹;聊天中变开心脸。

const FACES = {
  sleep: '( -.- )',
  watch: '( o.o )',
  happy: '( ^.^ )',
};

function parseSSE(buf) {
  const events = [];
  let rest = buf;
  while (true) {
    const i = rest.indexOf('\n\n');
    if (i < 0) break;
    const frame = rest.slice(0, i);
    rest = rest.slice(i + 2);
    for (const line of frame.split('\n')) {
      if (line.startsWith('data: ')) {
        try { events.push(JSON.parse(line.slice(6))); } catch { /* skip */ }
      }
    }
  }
  return { events, rest };
}

export default function PetWidget({ pending = 0 }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]); // {role: 'user'|'pet', text}
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const face = streaming || open ? FACES.happy : pending > 0 ? FACES.watch : FACES.sleep;

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;
    setInput('');
    setMessages((m) => [...m, { role: 'user', text }, { role: 'pet', text: '' }]);
    setStreaming(true);
    abortRef.current?.abort();
    abortRef.current = new AbortController();

    const patchLast = (t) => setMessages((m) => {
      const next = m.slice();
      next[next.length - 1] = { role: 'pet', text: t };
      return next;
    });

    let acc = '';
    try {
      const r = await fetch('/api/pet/summon/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'free_chat', message: text, intent: 'question' }),
        signal: abortRef.current.signal,
      });
      if (!r.ok || !r.body) throw new Error(`http ${r.status}`);
      const reader = r.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSSE(buffer);
        buffer = rest;
        for (const evt of events) {
          if (evt.type === 'chunk') {
            acc += evt.text || '';
            patchLast(acc);
          } else if (evt.type === 'fallback' || evt.type === 'rate_limited') {
            acc = (evt.text || '').trim() || '(小绿被限流了,歇一会儿再来)';
            patchLast(acc);
            finished = true;
          } else if (evt.type === 'done') {
            finished = true;
          } else if (evt.type === 'error') {
            throw new Error('stream error');
          }
        }
      }
      if (!acc) patchLast('(小绿没想好怎么回,换个问法试试?)');
    } catch (e) {
      if (e?.name !== 'AbortError') {
        patchLast('(连不上宠物大脑 —— 检查模型提供商配置,或稍后再试)');
      }
    } finally {
      setStreaming(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="a-side-pet"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="打开宠物聊天"
        data-testid="pet-widget-trigger"
      >
        <pre aria-hidden="true">{` /\\_/\\\n${face}`}</pre>
        <span className="a-side-pet-meta">
          <b>小绿</b>
          {open ? '正在听你说' : pending > 0 ? `盯着 ${pending} 条待审评论` : '在打盹 · 点我聊聊'}
        </span>
      </button>

      {open && createPortal(
        <div className="a-petwidget a-modal-panel" role="dialog" aria-label="宠物聊天" data-testid="pet-widget-panel">
          <div className="a-petwidget-head">
            <pre aria-hidden="true">{FACES.happy}</pre>
            <b>小绿</b>
            <span className="a-muted">后台直连 · free_chat</span>
            <button
              type="button"
              className="a-btn ghost sm"
              onClick={() => setOpen(false)}
              aria-label="关闭"
            >×</button>
          </div>
          <div className="a-petwidget-list" ref={listRef} data-testid="pet-widget-messages">
            {messages.length === 0 && (
              <div className="a-empty">问点什么吧 —— 它读过站里所有文章。</div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`a-petwidget-msg ${m.role}`}>
                {m.role === 'pet' && <pre aria-hidden="true">{FACES.happy}</pre>}
                <span className="bubble">
                  {m.text || (streaming && i === messages.length - 1 ? '…' : m.text)}
                </span>
              </div>
            ))}
          </div>
          <form
            className="a-petwidget-input"
            onSubmit={(e) => { e.preventDefault(); send(); }}
          >
            <input
              ref={inputRef}
              className="a-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={streaming ? '小绿正在回…' : '和小绿说点什么'}
              maxLength={500}
              data-testid="pet-widget-input"
            />
            <button
              type="submit"
              className="a-btn primary sm"
              disabled={streaming || !input.trim()}
            >发送</button>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}
