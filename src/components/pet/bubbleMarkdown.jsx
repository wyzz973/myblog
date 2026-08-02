// 气泡浅 markdown 渲染(Wave3 任务一)。
//
// 只认四种记号:**粗体**、*斜体*、`行内码`、```代码块```;其余一律按纯
// 文本输出。不引第三方库;全部产出 React 节点(文本都是 text node),
// 天然防 XSS——任何 HTML 标签都会原样显示成文字,绝不进 innerHTML。
//
// 视觉延续宠物气泡语言:等宽字体、bg-2 底、--line 细边、小圆角;
// 代码块最多露 12 行,超出在块内滚动,不撑爆气泡。

export const CODE_BLOCK_MAX_LINES = 12;
const CODE_LINE_HEIGHT = 1.5;

const MONO = "'JetBrains Mono', monospace";

const codeBlockStyle = {
  display: 'block',
  textAlign: 'left',
  margin: '6px 0',
  padding: '6px 8px',
  border: '1px solid var(--line)',
  borderRadius: 4,
  background: 'var(--bg-2)',
  fontFamily: MONO,
  fontSize: '0.95em',
  lineHeight: CODE_LINE_HEIGHT,
  whiteSpace: 'pre',
  // content-box + 行高 × 12:正好卡在 12 行,padding 不吃行数。
  boxSizing: 'content-box',
  maxHeight: `${CODE_BLOCK_MAX_LINES * CODE_LINE_HEIGHT}em`,
  overflow: 'auto',
};

const inlineCodeStyle = {
  fontFamily: MONO,
  fontSize: '0.95em',
  padding: '0 4px',
  border: '1px solid var(--line)',
  borderRadius: 3,
  background: 'var(--bg-2)',
};

// 行内记号:行内码优先(里面的 * 不再解析),再粗体,最后斜体。
const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)/g;

// 纯文本片段:保留换行(转 <br/>),其余原样。
function renderPlain(text, keyBase) {
  const lines = String(text).split('\n');
  const out = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push(<br key={`${keyBase}-br-${i}`} />);
    if (line) out.push(line);
  });
  return out;
}

// 解析一段不含代码块的文本里的行内记号。
function renderInline(segment, keyBase) {
  const nodes = [];
  let last = 0;
  let n = 0;
  INLINE_RE.lastIndex = 0;
  for (let m = INLINE_RE.exec(segment); m; m = INLINE_RE.exec(segment)) {
    if (m.index > last) {
      nodes.push(...renderPlain(segment.slice(last, m.index), `${keyBase}-p${n}`));
    }
    const token = m[0];
    if (m[1]) {
      nodes.push(
        <code key={`${keyBase}-c${n}`} className="pet-md-code-inline" style={inlineCodeStyle}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (m[2]) {
      nodes.push(<strong key={`${keyBase}-b${n}`}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={`${keyBase}-i${n}`}>{token.slice(1, -1)}</em>);
    }
    last = m.index + token.length;
    n += 1;
  }
  if (last < segment.length) {
    nodes.push(...renderPlain(segment.slice(last), `${keyBase}-tail`));
  }
  return nodes;
}

/**
 * 把气泡文本渲染成 React 节点数组。
 * 代码块先切出来,剩下的段落走行内解析;没有任何记号时等价于纯文本。
 */
export function renderBubbleMarkdown(text) {
  const src = String(text ?? '');
  if (!src) return [];
  const nodes = [];
  let i = 0;
  let n = 0;
  while (i < src.length) {
    const open = src.indexOf('```', i);
    if (open < 0) {
      nodes.push(...renderInline(src.slice(i), `seg${n}`));
      break;
    }
    if (open > i) {
      nodes.push(...renderInline(src.slice(i, open), `seg${n}`));
      n += 1;
    }
    const close = src.indexOf('```', open + 3);
    const nl = src.indexOf('\n', open + 3);
    let body;
    if (nl >= 0 && (close < 0 || nl < close)) {
      // fence 行带语言标记(```js):标记丢弃,正文从下一行起。
      body = close < 0 ? src.slice(nl + 1) : src.slice(nl + 1, close);
    } else {
      // 单行 ```code``` 或没闭合的裸 fence。
      body = close < 0 ? src.slice(open + 3) : src.slice(open + 3, close);
    }
    body = body.replace(/\n$/, '');
    if (body) {
      nodes.push(
        <pre key={`code${n}`} className="pet-md-code" style={codeBlockStyle}>{body}</pre>,
      );
    }
    n += 1;
    i = close < 0 ? src.length : close + 3;
  }
  return nodes;
}

export default function BubbleMarkdown({ text }) {
  return <>{renderBubbleMarkdown(text)}</>;
}
