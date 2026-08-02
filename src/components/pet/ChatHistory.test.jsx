// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import ChatHistory, { CHAT_HISTORY_MAX_ENTRIES, historyOpacity } from './ChatHistory.jsx';

const entry = (id, role, text) => ({ id, role, text });

describe('historyOpacity', () => {
  it('最旧 0.5、最新 1,中间线性;单条直接 1', () => {
    expect(historyOpacity(0, 1)).toBe(1);
    expect(historyOpacity(0, 2)).toBe(0.5);
    expect(historyOpacity(1, 2)).toBe(1);
    expect(historyOpacity(0, 5)).toBe(0.5);
    expect(historyOpacity(2, 5)).toBe(0.75);
    expect(historyOpacity(4, 5)).toBe(1);
  });
});

describe('ChatHistory', () => {
  it('空记录不渲染任何东西', () => {
    const { container } = render(<ChatHistory log={[]} color="#7dbf8e" />);
    expect(container.firstChild).toBeNull();
  });

  it('访客靠右、宠物靠左,宠物气泡用 --c 主题色描边', () => {
    const log = [entry(1, 'visitor', '你好'), entry(2, 'pet', '喵。')];
    const { container } = render(<ChatHistory log={log} color="#7dbf8e" />);
    const rows = container.querySelectorAll('.pet-chat-history-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].className).toContain('visitor');
    expect(rows[0].style.justifyContent).toBe('flex-end');
    expect(rows[1].className).toContain('pet');
    expect(rows[1].style.justifyContent).toBe('flex-start');
    const petBubble = rows[1].querySelector('.pet-chat-history-bubble');
    // jsdom 会把 hex 规整成 rgb();#7dbf8e === rgb(125, 191, 142)。
    expect(petBubble.style.border).toContain('rgb(125, 191, 142)');
    // 透明度:旧的 0.5,新的 1。
    expect(rows[0].style.opacity).toBe('0.5');
    expect(rows[1].style.opacity).toBe('1');
  });

  it('超过 4 轮(8 条)只展示最近 8 条', () => {
    const log = Array.from({ length: 11 }, (_, i) => (
      entry(i + 1, i % 2 === 0 ? 'visitor' : 'pet', `第 ${i + 1} 条`)
    ));
    const { container } = render(<ChatHistory log={log} color="#7dbf8e" />);
    const rows = container.querySelectorAll('.pet-chat-history-row');
    expect(rows).toHaveLength(CHAT_HISTORY_MAX_ENTRIES);
    expect(container.textContent).not.toContain('第 3 条');
    expect(container.textContent).toContain('第 4 条');
    expect(container.textContent).toContain('第 11 条');
  });

  it('气泡内容走浅 markdown 渲染', () => {
    const log = [entry(1, 'pet', '注意 **这里** 和 `x=1`')];
    const { container } = render(<ChatHistory log={log} color="#7dbf8e" />);
    expect(container.querySelector('strong')).toHaveTextContent('这里');
    expect(container.querySelector('code')).toHaveTextContent('x=1');
  });
});
