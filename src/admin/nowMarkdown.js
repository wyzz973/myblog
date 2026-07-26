// Minimal markdown → HTML renderer for the Now entries in the admin timeline.
// Now entries are short blurbs (≤ 5000 chars) — we don't need the full
// post pipeline. We support: paragraphs, **bold**, *italic*, `code`,
// `- item` lists, [text](url) links, and bare links. Everything else is escaped.
//
// The output is meant to be injected via dangerouslySetInnerHTML, so we
// strictly escape HTML chars first. Unit-tested in nowMarkdown.test.js.

const HTML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// 只接受这些 href 前缀，挡掉 javascript: / data: 之类。
const SAFE_HREF = /^(https?:\/\/|mailto:|\/|#)/i;

// [text](url) 转好的锚点先寄存在这个哨兵里，避免被后面的裸链接规则二次匹配。
const PARK = '\u0000';

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPE[c]);
}

function anchor(href, label) {
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function inline(s) {
  // Apply on already-escaped text — order matters: [text](url) first (its
  // href must not be re-linkified by the bare-URL rule), then code, then
  // bold (** before *), then italic, then bare links.
  const parked = [];
  let out = s.replace(/\[([^\]\n]*)\]\(([^)\s]+)\)/g, (m, label, href) => {
    if (!SAFE_HREF.test(href)) return m;
    parked.push(anchor(href, label));
    return `${PARK}${parked.length - 1}${PARK}`;
  });
  out = out
    .replace(/`([^`]+)`/g, (_, x) => `<code>${x}</code>`)
    .replace(/\*\*([^*\n]+)\*\*/g, (_, x) => `<strong>${x}</strong>`)
    .replace(/\*([^*\n]+)\*/g, (_, x) => `<em>${x}</em>`)
    .replace(/\bhttps?:\/\/[^\s<\u0000]+/g, (m) => anchor(m, m));
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => parked[Number(i)]);
}

export function renderNowMarkdown(md) {
  const text = String(md ?? '').trim();
  if (!text) return '';
  const lines = text.split(/\r?\n/);
  const out = [];
  let listBuf = [];

  function flushList() {
    if (!listBuf.length) return;
    out.push('<ul>' + listBuf.map((x) => `<li>${inline(escapeHtml(x))}</li>`).join('') + '</ul>');
    listBuf = [];
  }

  let paraBuf = [];
  function flushPara() {
    if (!paraBuf.length) return;
    const joined = paraBuf.join(' ');
    out.push('<p>' + inline(escapeHtml(joined)) + '</p>');
    paraBuf = [];
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      flushList();
      flushPara();
      continue;
    }
    const liMatch = line.match(/^[-*]\s+(.*)$/);
    if (liMatch) {
      flushPara();
      listBuf.push(liMatch[1]);
      continue;
    }
    flushList();
    paraBuf.push(line);
  }
  flushList();
  flushPara();
  return out.join('\n');
}
