import { useEffect, useMemo, useRef, useState } from 'react';
import { postsApi } from '../api/posts.js';
import {
  parseFrontmatter,
  serializeFrontmatter,
  setFmField,
  STATUS_VALUES,
} from './frontmatter.js';
import MediaPicker from './MediaPicker.jsx';
import { buildImageMarkdown, insertAt } from './markdownInsert.js';
import { clearDraft, draftIsNewerThan, loadDraft, saveDraft } from './draftStore.js';
import { countWords, readingMinutes } from './wordCount.js';
import { useToast } from './ui/UIProvider.jsx';

const NEW_POST_TEMPLATE = `---
id: my-new-post
n: "001"
title: "My new post"
subtitle: ""
tag: notes
date: ${new Date().toISOString().slice(0, 10)}
lang: en
read: "5 min"
status: draft
summary: ""
tldr: ""
---

Write your post body here in **markdown**.
`;

export default function PostEditor({ id, onClose, onSaved }) {
  const isNew = id == null;
  const toast = useToast();
  const [markdown, setMarkdown] = useState(isNew ? NEW_POST_TEMPLATE : '');
  const [originalId] = useState(id);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [overwrite, setOverwrite] = useState(false);

  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const debounceRef = useRef(null);

  const textareaRef = useRef(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Autosave + recovery state.
  // `draftCandidate` is non-null only on initial load when a stale
  // localStorage draft was newer than the server copy — the UI shows a
  // banner with 恢复 / 丢弃 buttons. After the user picks one, we
  // clear it and proceed normally.
  const [draftCandidate, setDraftCandidate] = useState(null);
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const autosaveRef = useRef(null);
  const dirtyRef = useRef(false);

  const draftKey = isNew ? '__new__' : id;

  function insertImage(item) {
    const md = buildImageMarkdown(item);
    if (!md) return;
    const ta = textareaRef.current;
    const start = ta?.selectionStart ?? markdown.length;
    const end = ta?.selectionEnd ?? markdown.length;
    const { value, cursor } = insertAt(markdown, start, end, md);
    dirtyRef.current = true;
    setMarkdown(value);
    setPickerOpen(false);
    // Restore caret just past the inserted directive on next paint.
    requestAnimationFrame(() => {
      const t = textareaRef.current;
      if (!t) return;
      t.focus();
      t.setSelectionRange(cursor, cursor);
    });
  }

  // ⌘ / Ctrl + I opens the picker. Bound to the textarea element to
  // avoid swallowing the global browser shortcut elsewhere on the page.
  function onTextareaKeyDown(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      setPickerOpen(true);
    }
  }

  useEffect(() => {
    if (isNew) {
      // For a brand-new post, surface a banner if a previous "__new__"
      // draft was left behind by an earlier session.
      const draft = loadDraft('__new__');
      if (draft && draft.markdown !== NEW_POST_TEMPLATE) {
        setDraftCandidate(draft);
      }
      // Task 49: ask the backend for the next free 3-digit `n`. We only
      // overwrite the template if the user hasn't typed yet (dirtyRef)
      // and hasn't elected to recover a stale draft — otherwise their
      // input wins.
      let mounted = true;
      postsApi
        .nextN()
        .then((res) => {
          if (!mounted || dirtyRef.current) return;
          const n = res?.n;
          if (typeof n !== 'string' || n === '001') return;
          setMarkdown((cur) => {
            // Only substitute if the editor still holds the pristine
            // template — the user may have already pasted something or
            // recovered a draft while the request was in flight.
            if (cur !== NEW_POST_TEMPLATE) return cur;
            try {
              return setFmField(cur, 'n', n);
            } catch {
              return cur;
            }
          });
        })
        .catch(() => {
          /* keep the "001" default — backend will 409 if it's taken */
        });
      return () => {
        mounted = false;
      };
    }
    let mounted = true;
    setLoading(true);
    postsApi
      .get(id)
      .then((p) => {
        if (!mounted) return;
        // Build the initial markdown from the canonical fields. Lifecycle
        // fields (status / scheduled_at / featured / private /
        // comments_enabled) are surfaced in GUI controls; they round-trip
        // through frontmatter the same as everything else.
        const fm = {
          id: p.id,
          n: p.n,
          title: p.title,
          subtitle: p.subtitle,
          tag: p.tag,
          date: p.date,
          lang: p.lang,
          read: p.read,
          summary: p.summary,
          tldr: p.tldr,
          status: p.status,
          scheduled_at: p.scheduled_at,
          featured: p.featured,
          private: p.private,
          comments_enabled: p.comments_enabled,
        };
        // Drop nulls and falsy booleans — serializer filters them, but
        // dropping here keeps the live state object compact.
        Object.keys(fm).forEach((k) => {
          if (fm[k] == null) delete fm[k];
        });
        const initial = serializeFrontmatter(fm, [], p.body_md ?? '');
        setMarkdown(initial);
        setLoadError(null);
        // Recovery check: did a previous session leave behind a draft
        // that's newer than the server's last write? If so, surface it
        // — the user picks 恢复 (replace markdown with draft) or 丢弃
        // (clear localStorage and stay with server).
        const draft = loadDraft(id);
        const serverTs = p.updated_at || p.date || null;
        if (
          draft
          && draft.markdown !== initial
          && draftIsNewerThan(draft, serverTs)
        ) {
          setDraftCandidate(draft);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(err?.detail || err?.message || '加载失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [id, isNew]);

  // Autosave loop: write the current markdown to localStorage every ~5s
  // when the editor is dirty. Reset on successful save.
  useEffect(() => {
    if (loading) return undefined;
    if (autosaveRef.current) clearTimeout(autosaveRef.current);
    autosaveRef.current = setTimeout(() => {
      if (!dirtyRef.current) return;
      const ts = Date.now();
      saveDraft(draftKey, markdown, ts);
      setDraftSavedAt(ts);
    }, 5000);
    return () => {
      if (autosaveRef.current) clearTimeout(autosaveRef.current);
    };
  }, [markdown, loading, draftKey]);

  function recoverDraft() {
    if (!draftCandidate) return;
    setMarkdown(draftCandidate.markdown);
    setDraftCandidate(null);
    setDraftSavedAt(draftCandidate.savedAt);
  }

  function discardDraft() {
    clearDraft(draftKey);
    setDraftCandidate(null);
    setDraftSavedAt(null);
  }

  // Debounced live preview.
  useEffect(() => {
    if (!markdown.trim()) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setPreviewing(true);
      postsApi
        .renderPreview(markdown)
        .then((res) => {
          setPreview(res);
          setPreviewError(null);
        })
        .catch((err) => {
          setPreviewError(err?.detail || err?.message || '预览失败');
        })
        .finally(() => setPreviewing(false));
    }, 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [markdown]);

  // Derived GUI state — single source of truth is the markdown text.
  const fm = useMemo(() => parseFrontmatter(markdown).fm, [markdown]);

  function updateField(name, value) {
    dirtyRef.current = true;
    setMarkdown((prev) => setFmField(prev, name, value));
  }

  // datetime-local needs `YYYY-MM-DDTHH:MM`. Backend round-trips full ISO,
  // so accept both shapes when populating the input.
  const scheduledLocal = useMemo(() => {
    const v = fm.scheduled_at;
    if (!v) return '';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return v;
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }, [fm.scheduled_at]);

  async function onSave() {
    setSaving(true);
    setSaveError(null);
    try {
      // Validate scheduled posts before round-tripping through the
      // backend so the user gets a fast, specific error.
      if (fm.status === 'scheduled') {
        if (!fm.scheduled_at) {
          throw new Error('scheduled posts need a scheduled_at date');
        }
        const at = new Date(fm.scheduled_at).getTime();
        if (Number.isNaN(at)) throw new Error('scheduled_at is not a valid date');
        if (at <= Date.now()) throw new Error('scheduled_at must be in the future');
      }
      if (isNew) {
        await postsApi.create(markdown, { overwrite });
      } else {
        await postsApi.patch(originalId, markdown);
      }
      // Successful save → flush the autosave snapshot. Subsequent edits
      // will start a fresh draft.
      clearDraft(draftKey);
      dirtyRef.current = false;
      setDraftSavedAt(null);
      onSaved?.();
    } catch (err) {
      setSaveError(err?.detail || err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  const fmInfo = preview?.frontmatter || null;

  // Task 66: live word count + reading time. useMemo 避免每次按键
  // setState 都重算（虽然函数 O(n) 也快）。指标和后端 compute_derived
  // 一致：words = ASCII 词块 + CJK 字符；read = max(1, ceil(total/240))。
  const wcStats = useMemo(() => {
    const total = countWords(markdown);
    return { total, read: readingMinutes(total) };
  }, [markdown]);

  return (
    <div>
      <header className="a-page-head" style={styles.header}>
        <div style={{ minWidth: 0 }}>
          <div className="a-page-head-row">
            <h2>{isNew ? '新建文章' : '编辑文章'}</h2>
            <StatusPill status={fm.status} />
          </div>
          <div className="a-page-sub">
            {!isNew && originalId && (
              <>
                <span className="a-num">{originalId}</span>
                {' · '}
              </>
            )}
            <span
              data-testid="editor-word-count"
              title="字数 / 阅读时长（前端实时估算，与后端 compute_derived 一致）"
            >
              <span className="a-num">{wcStats.total.toLocaleString()}</span> 字 ·{' '}
              <span className="a-num">{wcStats.read}</span> min 阅读
            </span>
          </div>
        </div>
        <div style={styles.headerBtns}>
          {!isNew && originalId && (
            <a
              href={`/p/${encodeURIComponent(originalId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="a-btn"
              title="在新标签页打开公开页"
              data-testid="editor-public-link"
            >
              ↗ 公开页
            </a>
          )}
          {!isNew && originalId && fm.status && fm.status !== 'published' && (
            <button
              type="button"
              className="a-btn"
              data-testid="editor-preview-token-btn"
              onClick={async () => {
                try {
                  const resp = await postsApi.issuePreviewToken(originalId);
                  const url = `${window.location.origin}/p/${encodeURIComponent(originalId)}?preview_token=${encodeURIComponent(resp.token)}`;
                  await navigator.clipboard.writeText(url);
                  toast.success('预览链接已复制（24h 内有效）');
                } catch (e) {
                  toast.error(`无法生成预览链接：${e?.detail || e?.message || '未知错误'}`);
                }
              }}
              title="生成 24h 预览链接（复制到剪贴板，可分享给任何人）"
            >
              复制预览链接
            </button>
          )}
          <button type="button" className="a-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="a-btn primary"
            onClick={onSave}
            disabled={saving || loading}
          >
            {saving ? '保存中…' : isNew ? '创建' : '保存'}
          </button>
        </div>
      </header>

      {loadError && <div className="a-error" style={styles.banner}>{loadError}</div>}
      {saveError && <div className="a-error" style={styles.banner}>{saveError}</div>}

      {draftCandidate && (
        <div
          className="a-panel a-panel-body"
          style={styles.draftBanner}
          data-testid="draft-banner"
        >
          <span>发现未保存的草稿({fmtAgo(draftCandidate.savedAt)})。</span>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            onClick={recoverDraft}
            className="a-btn primary sm"
            data-testid="draft-recover"
          >
            恢复
          </button>
          <button
            type="button"
            onClick={discardDraft}
            className="a-btn sm"
            data-testid="draft-discard"
          >
            丢弃
          </button>
        </div>
      )}

      {draftSavedAt && !draftCandidate && (
        <div className="a-muted" style={styles.banner} data-testid="draft-status">
          已自动保存 · {fmtAgo(draftSavedAt)}
        </div>
      )}

      <div
        className="a-panel a-panel-body"
        style={styles.fieldsStrip}
        data-testid="post-fields-strip"
      >
        <label className="a-field" style={styles.fieldGroup}>
          <span className="a-muted">状态</span>
          <select
            value={fm.status || ''}
            onChange={(e) => updateField('status', e.target.value)}
            className="a-select"
            data-testid="status-select"
          >
            {!fm.status && <option value="">—</option>}
            {STATUS_VALUES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s] || s}
              </option>
            ))}
          </select>
        </label>

        {fm.status === 'scheduled' && (
          <label className="a-field" style={styles.fieldGroup}>
            <span className="a-muted">发布时间</span>
            <input
              type="datetime-local"
              value={scheduledLocal}
              onChange={(e) => updateField('scheduled_at', e.target.value)}
              className="a-input mono"
              data-testid="scheduled-at-input"
            />
          </label>
        )}

        <ToggleField
          name="featured"
          checked={fm.featured === true}
          onChange={(v) => updateField('featured', v)}
        />
        <ToggleField
          name="private"
          checked={fm.private === true}
          onChange={(v) => updateField('private', v)}
        />
        <ToggleField
          name="comments_enabled"
          checked={fm.comments_enabled !== false}
          onChange={(v) => updateField('comments_enabled', v ? null : false)}
          // comments_enabled defaults to true; we represent the "off" state
          // explicitly, the "on" state implicitly (omitted line).
          tristate
        />
      </div>

      {isNew && (
        <label className="a-muted" style={styles.overwriteRow}>
          <button
            type="button"
            role="checkbox"
            aria-checked={overwrite}
            className={`a-cb${overwrite ? ' on' : ''}`}
            onClick={() => setOverwrite((v) => !v)}
            data-testid="overwrite-toggle"
          />
          <span>id 已存在时覆盖</span>
        </label>
      )}

      <div style={styles.cols}>
        <div className="a-field" style={styles.col}>
          <span className="a-muted" style={styles.colHead}>
            Markdown 源码
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="a-btn sm"
              title="从媒体库插入图片 (⌘ I)"
              data-testid="insert-image-btn"
            >
              插入图片
            </button>
          </span>
          <textarea
            ref={textareaRef}
            value={markdown}
            onChange={(e) => {
              dirtyRef.current = true;
              setMarkdown(e.target.value);
            }}
            onKeyDown={onTextareaKeyDown}
            spellCheck={false}
            className="a-input a-textarea mono"
            style={styles.textarea}
            placeholder="--- frontmatter ---&#10;正文…"
          />
        </div>
        <div className="a-field" style={styles.col}>
          <span className="a-muted" style={styles.colHead}>
            预览 {previewing && <span>· 渲染中…</span>}
          </span>
          <div className="a-panel" style={styles.preview}>
            <div className="a-panel-body">
              {previewError && (
                <div className="a-error" style={styles.banner}>预览失败：{previewError}</div>
              )}
              {preview?.errors?.length > 0 && (
                <div className="a-error" style={styles.banner}>
                  <strong>解析错误</strong>
                  <ul style={styles.errList}>
                    {preview.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
              {fmInfo && (
                <div className="a-panel a-panel-body a-page-head" style={styles.fmCard}>
                  <div className="a-page-head-row">
                    <h2>{fmInfo.title}</h2>
                  </div>
                  {fmInfo.subtitle && <div className="a-page-sub">{fmInfo.subtitle}</div>}
                  <div className="a-muted" style={styles.fmMeta}>
                    <span className="a-num">{fmInfo.id}</span>
                    <span>{fmInfo.tag}</span>
                    <span className="a-num">{fmInfo.date}</span>
                    <span className="a-num">{fmInfo.lang}</span>
                    {fmInfo.read && <span className="a-num">{fmInfo.read}</span>}
                    {fmInfo.status && <StatusPill status={fmInfo.status} />}
                  </div>
                </div>
              )}
              {preview?.body && <BlockRenderer blocks={preview.body} />}
              {!preview && !previewError && (
                <div className="a-empty">开始输入即可看到预览…</div>
              )}
            </div>
          </div>
        </div>
      </div>

      <MediaPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={insertImage}
        title="插入图片"
      />
    </div>
  );
}

function fmtAgo(ts) {
  if (!ts) return '刚刚';
  const ms = Date.now() - ts;
  if (ms < 0 || ms < 60_000) return '刚刚';
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

function ToggleField({ name, checked, onChange }) {
  return (
    <label className="a-field" style={styles.fieldGroup} data-testid={`toggle-${name}`}>
      <span className="a-muted">{TOGGLE_LABELS[name] || name}</span>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={TOGGLE_LABELS[name] || name}
        className={`a-cb${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}
        data-testid={`toggle-input-${name}`}
      />
    </label>
  );
}

// 状态 / 开关的中文文案。frontmatter 里存的仍是英文枚举值，只有 UI 换皮。
const STATUS_LABELS = { published: '已发布', draft: '草稿', scheduled: '定时' };
const STATUS_PILL = {
  published: { cls: 'ok', label: '已发布' },
  draft: { cls: 'draft', label: '草稿' },
  scheduled: { cls: 'sched', label: '定时' },
};
const TOGGLE_LABELS = {
  featured: '精选',
  private: '私密',
  comments_enabled: '开放评论',
};

function StatusPill({ status }) {
  const meta = STATUS_PILL[status] || { cls: 'neutral', label: status || '未设置' };
  return (
    <span className={`a-pill ${meta.cls}`} data-testid="editor-status-pill">
      <i />
      {meta.label}
    </span>
  );
}

// Cheap block renderer — handles the common block types emitted by the
// markdown_pipeline parser. Covers ~90% of post content; rare/exotic types
// fall through to a JSON dump so authors at least see something useful.
function BlockRenderer({ blocks }) {
  return (
    <div>
      {blocks.map((b, i) => (
        <Block key={i} block={b} />
      ))}
    </div>
  );
}

// body_json 的真实块结构与公开站 Reader.jsx 一致:
//   块:  { t: 'h1'|'h2'|'h3'|'h4'|'code'|'quote'|'ul'|'ol'|'table'|'hr'|其他→段落,
//          c: 纯文本, inline?: 行内节点, items?/header?/rows?/align? }
//   行内:{ kind: 'text'|'code'|'b'|'i'|'a', s?, children?, href? }
function Block({ block }) {
  const b = block;
  const content = () => (b.inline ? renderInlines(b.inline) : b.c);
  switch (b.t) {
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4': {
      const Tag = b.t;
      return <Tag style={blockStyles.heading}>{content()}</Tag>;
    }
    case 'code':
      return (
        <pre className="a-panel" style={blockStyles.code}>
          <code>{b.c || ''}</code>
        </pre>
      );
    case 'quote':
      return <blockquote style={blockStyles.quote}>{content()}</blockquote>;
    case 'ul':
    case 'ol': {
      const Tag = b.t;
      return (
        <Tag style={blockStyles.list}>
          {(b.items || []).map((it, i) => (
            <li key={i}>{it.inline ? renderInlines(it.inline) : it.c}</li>
          ))}
        </Tag>
      );
    }
    case 'table':
      return (
        <div style={blockStyles.tableWrap}>
          <table className="a-table">
            {b.header && b.header.length > 0 && (
              <thead>
                <tr>
                  {b.header.map((h, i) => (
                    <th key={i} style={{ textAlign: (b.align && b.align[i]) || 'left' }}>{h}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {(b.rows || []).map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} style={{ textAlign: (b.align && b.align[ci]) || 'left' }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'hr':
      return <hr className="a-divider" style={blockStyles.hr} />;
    default:
      // 未知块型按段落渲染纯文本；真拿不出文本才落 JSON,作者至少能看到内容。
      if (b.c != null || b.inline) return <p style={blockStyles.p}>{content()}</p>;
      return (
        <pre className="a-panel" style={blockStyles.unknown}>
          {JSON.stringify(b, null, 2)}
        </pre>
      );
  }
}

function renderInlines(items) {
  if (!items) return null;
  if (typeof items === 'string') return items;
  if (!Array.isArray(items)) return String(items);
  return items.map((c, i) => {
    if (typeof c === 'string') return <span key={i}>{c}</span>;
    if (!c || !c.kind) return null;
    switch (c.kind) {
      case 'text':
        return <span key={i}>{c.s || ''}</span>;
      case 'code':
        return (
          <code key={i} style={blockStyles.codespan}>{c.s || ''}</code>
        );
      case 'b':
        return <strong key={i}>{renderInlines(c.children)}</strong>;
      case 'i':
        return <em key={i}>{renderInlines(c.children)}</em>;
      case 'a':
        return (
          <a key={i} href={c.href} className="a-link" target="_blank" rel="noopener noreferrer">
            {renderInlines(c.children)}
          </a>
        );
      default:
        return <span key={i}>{c.s || ''}</span>;
    }
  });
}

// 只保留布局（排布/间距/尺寸）。颜色、字体、边框、圆角一律走 a-* 类与
// admin.css 的令牌。
const styles = {
  header: {
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerBtns: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  banner: { marginBottom: 12 },
  draftBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  fieldsStrip: {
    display: 'flex',
    gap: 18,
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    marginBottom: 14,
  },
  fieldGroup: { margin: 0, minWidth: 0 },
  overwriteRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  cols: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    gap: 14,
    minHeight: 540,
  },
  col: { margin: 0, minWidth: 0 },
  colHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 28,
  },
  textarea: { flex: 1, minHeight: 500 },
  preview: { flex: 1, overflow: 'auto', minHeight: 500 },
  errList: { margin: '4px 0 0 16px', padding: 0 },
  fmCard: { marginBottom: 12 },
  fmMeta: {
    marginTop: 8,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
};

// 预览区渲染的是文章正文，不是后台控件:排版靠 UA 默认 + 布局内联,
// 代码块/行内码用浏览器默认等宽字体，链接用 .a-link。
const blockStyles = {
  heading: { margin: '14px 0 8px' },
  p: { margin: '8px 0', lineHeight: 1.6 },
  list: { margin: '8px 0', paddingLeft: 22 },
  code: { padding: '10px 12px', overflow: 'auto' },
  codespan: { padding: '0 4px' },
  quote: { margin: '8px 0', padding: '0 12px' },
  hr: { margin: '14px 0' },
  img: { maxWidth: '100%' },
  tableWrap: { margin: '10px 0', overflowX: 'auto' },
  unknown: { padding: '6px 8px', overflow: 'auto' },
};
