// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import BubbleMarkdown, {
  CODE_BLOCK_MAX_LINES,
  renderBubbleMarkdown,
} from './bubbleMarkdown.jsx';

describe('bubbleMarkdown', () => {
  it('纯文本原样输出,不加任何标记元素', () => {
    const { container } = render(<BubbleMarkdown text="就是一句普通话。" />);
    expect(container.textContent).toBe('就是一句普通话。');
    expect(container.querySelector('strong, em, code, pre')).toBeNull();
  });

  it('空文本渲染为空', () => {
    expect(renderBubbleMarkdown('')).toEqual([]);
    expect(renderBubbleMarkdown(null)).toEqual([]);
    expect(renderBubbleMarkdown(undefined)).toEqual([]);
  });

  it('**粗体** 与 *斜体* 分别转 strong/em,记号本身不显示', () => {
    const { container } = render(
      <BubbleMarkdown text="这里 **很重要**,那里 *轻一点*。" />,
    );
    expect(container.querySelector('strong')).toHaveTextContent('很重要');
    expect(container.querySelector('em')).toHaveTextContent('轻一点');
    expect(container.textContent).toBe('这里 很重要,那里 轻一点。');
    expect(container.textContent).not.toContain('*');
  });

  it('`行内码` 转 code,等宽 + bg-2 底', () => {
    const { container } = render(<BubbleMarkdown text="试试 `pip install x` 吧" />);
    const code = container.querySelector('code');
    expect(code).toHaveTextContent('pip install x');
    expect(code.style.fontFamily).toContain('JetBrains Mono');
    expect(code.style.background).toBe('var(--bg-2)');
    expect(container.textContent).not.toContain('`');
  });

  it('```代码块``` 转 pre:等宽、bg-2 底、12 行封顶块内滚动', () => {
    const { container } = render(
      <BubbleMarkdown text={'看这段:\n```js\nconst a = 1;\nconst b = 2;\n```\n就这样。'} />,
    );
    const pre = container.querySelector('pre');
    expect(pre.textContent).toBe('const a = 1;\nconst b = 2;');
    // 语言标记(js)被丢弃,不出现在正文里。
    expect(pre.textContent).not.toContain('js\n');
    expect(pre.style.fontFamily).toContain('JetBrains Mono');
    expect(pre.style.background).toBe('var(--bg-2)');
    expect(pre.style.maxHeight).toBe(`${CODE_BLOCK_MAX_LINES * 1.5}em`);
    expect(pre.style.overflow).toBe('auto');
    // 代码块前后的普通文本还在。
    expect(container.textContent).toContain('看这段:');
    expect(container.textContent).toContain('就这样。');
  });

  it('代码块里的 markdown 记号不再解析', () => {
    const { container } = render(
      <BubbleMarkdown text={'```\n**不是粗体** `不是行内码`\n```'} />,
    );
    expect(container.querySelector('strong')).toBeNull();
    expect(container.querySelector('code')).toBeNull();
    expect(container.querySelector('pre').textContent).toBe('**不是粗体** `不是行内码`');
  });

  it('没闭合的 fence 把剩余部分都当代码,不崩', () => {
    const { container } = render(<BubbleMarkdown text={'先说一句\n```py\nprint(1)'} />);
    expect(container.querySelector('pre').textContent).toBe('print(1)');
  });

  it('防 XSS:HTML 标签一律按文字输出,绝不产生元素', () => {
    const evil = '<img src=x onerror="alert(1)"> **加粗<b>里</b>** `<script>bad()</script>`';
    const { container } = render(<BubbleMarkdown text={evil} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(container.querySelector('strong').textContent).toBe('加粗<b>里</b>');
    expect(container.querySelector('code').textContent).toBe('<script>bad()</script>');
  });

  it('普通文本里的换行转成 <br>', () => {
    const { container } = render(<BubbleMarkdown text={'第一行\n第二行'} />);
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(container.textContent).toBe('第一行第二行');
  });
});
