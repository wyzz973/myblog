// Owner-facing editor for the pet species catalogue (Task 21d).
//
// Stays consistent with the rest of the pet tabs: rarity-grouped <details>
// sections, terse inline forms, no SaaS-template chrome. Frame editing
// lives inline in an expandable panel per row.
//
// Why per-row save instead of bulk-save like the other Pet tabs: the
// catalogue is N rows owned independently. A single Save would lose the
// "edit one row, ignore others" affordance and surface 409 conflicts in
// confusing ways.
//
// Why each row is itself a <details> (collapsed by default): there are
// ~30 species, each with ~7 fields and a frames panel. Showing them all
// expanded forces the owner to scroll past everything to find the one
// they want to edit. Collapsed summaries fit ~30 rows on one screen.

import { useEffect, useState } from 'react';
import { apiPetSpecies } from '../../api/petSpecies.js';
import { useConfirm } from '../ui/UIProvider.jsx';

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const RARITY_COLOR = {
  common: '#9aa6b3',
  uncommon: '#7dbf8e',
  rare: '#5c9ddc',
  epic: '#b89cf0',
  legendary: '#f5b44c',
};
const RARITY_LABEL = {
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
};

function groupByRarity(rows) {
  const out = {};
  for (const r of RARITY_ORDER) out[r] = [];
  for (const row of rows) {
    if (out[row.rarity]) out[row.rarity].push(row);
    else (out[row.rarity] = [row]);
  }
  return out;
}

function emptyDraft() {
  return {
    id: '',
    name: '',
    rarity: 'common',
    color: '#888',
    trait_zh: '',
    personality_zh: '',
    description_zh: '',
    frames: [],
    behavior: { proactiveLevel: 3, idleFrequency: 'normal', localLines: [] },
    stats: {},
    visible: true,
    sort_order: 999,
  };
}

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
  gap: '12px 16px',
};

// Title-text + input siblings (NOT label-wraps-input). Why: a wrapping
// <label> turns its entire bounding box into a click-target for the
// input. With a stretched flex column inside a wide grid cell, that
// means clicking on empty space below the input — or anywhere in the
// cell — opens dropdowns / focuses inputs by accident. Using
// <label htmlFor> as a sibling keeps the click-target restricted to
// the title text itself while preserving accessibility.
function Field({ id, label, span, children }) {
  return (
    <div className="a-field" style={{ marginBottom: 0, ...(span ? { gridColumn: '1 / -1' } : null) }}>
      <label htmlFor={id} style={{ width: 'max-content' }}>{label}</label>
      {children}
    </div>
  );
}

export default function PetSpeciesEditor() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [drafts, setDrafts] = useState({});       // id -> partial overrides
  const [newDraft, setNewDraft] = useState(null); // null when add-form closed
  const [framesOpenId, setFramesOpenId] = useState(null); // id of expanded frames panel
  const [openIds, setOpenIds] = useState(() => new Set()); // ids of expanded species rows
  const [filter, setFilter] = useState('');
  const confirm = useConfirm();

  useEffect(() => {
    let mounted = true;
    apiPetSpecies.list()
      .then((res) => mounted && (setRows(res), setError(null)))
      .catch((e) => mounted && setError(e?.detail || e?.message || 'load failed'));
    return () => { mounted = false; };
  }, []);

  function rowDraft(id) {
    const base = rows.find((r) => r.id === id);
    return { ...base, ...(drafts[id] || {}) };
  }

  function setDraftField(id, key, value) {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  }

  // Task 21f: replace one frame's lines (a list of strings) inside the
  // draft. Frames is the only field where users edit a nested array, so
  // it gets a dedicated helper instead of going through setDraftField.
  function setDraftFrame(id, frameIndex, frameLines) {
    setDrafts((prev) => {
      const base = (prev[id] && prev[id].frames) ?? rows.find((r) => r.id === id)?.frames ?? [];
      const next = [...base];
      next[frameIndex] = frameLines;
      return { ...prev, [id]: { ...(prev[id] || {}), frames: next } };
    });
  }

  const dirty = (id) => Boolean(drafts[id] && Object.keys(drafts[id]).length);

  function toggleOpen(id, nextOpen) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (nextOpen) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function saveRow(id) {
    if (!dirty(id)) return;
    setSavingId(id);
    setError(null);
    try {
      const updated = await apiPetSpecies.patch(id, drafts[id]);
      setRows((prev) => prev.map((r) => (r.id === id ? updated : r)));
      setDrafts((prev) => {
        const { [id]: _, ...rest } = prev;
        return rest;
      });
    } catch (e) {
      setError(`${id}: ${e?.detail || e?.message || 'save failed'}`);
    } finally {
      setSavingId(null);
    }
  }

  async function removeRow(id) {
    const ok = await confirm({
      title: '删除物种',
      message: `确定删除物种「${id}」吗？此操作不可撤销。`,
      confirmLabel: '删除',
      destructive: true,
    });
    if (!ok) return;
    setDeletingId(id);
    setError(null);
    try {
      await apiPetSpecies.delete(id);
      setRows((prev) => prev.filter((r) => r.id !== id));
      setDrafts((prev) => {
        const { [id]: _, ...rest } = prev;
        return rest;
      });
      setOpenIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } catch (e) {
      setError(`${id}: ${e?.detail || e?.message || 'delete failed'}`);
    } finally {
      setDeletingId(null);
    }
  }

  async function createNew() {
    if (!newDraft) return;
    setSavingId('__new__');
    setError(null);
    try {
      const created = await apiPetSpecies.create(newDraft);
      setRows((prev) => [...prev, created]);
      setNewDraft(null);
      // Auto-expand the freshly created row so the owner can keep editing
      // its long-form fields without hunting for it in the list.
      setOpenIds((prev) => new Set([...prev, created.id]));
    } catch (e) {
      setError(`new: ${e?.detail || e?.message || 'create failed'}`);
    } finally {
      setSavingId(null);
    }
  }

  if (rows === null) {
    return error
      ? <div className="a-error" role="alert" data-testid="species-error">{error}</div>
      : <div className="a-empty">加载中…</div>;
  }

  const q = filter.trim().toLowerCase();
  const filteredRows = q
    ? rows.filter((r) =>
        r.id.toLowerCase().includes(q) ||
        (r.name || '').toLowerCase().includes(q) ||
        (r.trait_zh || '').toLowerCase().includes(q),
      )
    : rows;
  const groups = groupByRarity(filteredRows);

  return (
    <div
      data-testid="species-editor"
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
    >
      <p className="a-muted" style={{ margin: 0 }}>
        管理 AsciiPet 物种目录。按稀有度分组，每行点击展开后独立保存。
        隐藏的物种不会出现在公共 <code className="a-tag-chip">/api/pet/species</code>,
        但已分配的访客 cookie 仍能继续使用，直到被重新分配。
      </p>

      {error && (
        <div
          className="a-error"
          role="alert"
          data-testid="species-error"
          style={{ display: 'flex', alignItems: 'center', gap: 12 }}
        >
          <span style={{ flex: 1 }}>{error}</span>
          <button type="button" className="a-btn sm" onClick={() => setError(null)}>
            忽略
          </button>
        </div>
      )}

      <div className="a-toolbar" style={{ marginBottom: 0 }}>
        <button
          type="button"
          className="a-btn"
          data-testid="species-add-toggle"
          onClick={() => setNewDraft(newDraft ? null : emptyDraft())}
        >{newDraft ? '取消新增' : '+ 新增物种'}</button>
        <span className="a-search">
          <input
            type="search"
            placeholder="按 id / 名称 / 特点过滤…"
            value={filter}
            aria-label="过滤物种"
            data-testid="species-filter"
            onChange={(e) => setFilter(e.target.value)}
          />
        </span>
        <span className="a-muted">
          {q
            ? <><span className="a-num">{filteredRows.length}</span> / <span className="a-num">{rows.length}</span> 个</>
            : <>共 <span className="a-num">{rows.length}</span> 个</>}
        </span>
      </div>

      {newDraft && (
        <section className="a-panel" data-testid="species-new-row">
          <div className="a-panel-head"><b>新增物种</b></div>
          <div className="a-panel-body">
            <div style={gridStyle}>
              <Field id="species-new-id" label="id(slug)">
                <input
                  id="species-new-id"
                  type="text"
                  className="a-input mono"
                  data-testid="species-new-id"
                  value={newDraft.id}
                  onChange={(e) => setNewDraft({ ...newDraft, id: e.target.value })}
                  placeholder="kraken"
                />
              </Field>
              <Field id="species-new-name" label="名称">
                <input
                  id="species-new-name"
                  type="text"
                  className="a-input"
                  data-testid="species-new-name"
                  value={newDraft.name}
                  onChange={(e) => setNewDraft({ ...newDraft, name: e.target.value })}
                />
              </Field>
              <Field id="species-new-rarity" label="稀有度">
                <select
                  id="species-new-rarity"
                  className="a-select"
                  data-testid="species-new-rarity"
                  value={newDraft.rarity}
                  onChange={(e) => setNewDraft({ ...newDraft, rarity: e.target.value })}
                >
                  {RARITY_ORDER.map((r) => (
                    <option key={r} value={r}>{RARITY_LABEL[r]}</option>
                  ))}
                </select>
              </Field>
              <Field id="species-new-color" label="颜色">
                <input
                  id="species-new-color"
                  type="color"
                  className="a-input"
                  data-testid="species-new-color"
                  value={newDraft.color}
                  onChange={(e) => setNewDraft({ ...newDraft, color: e.target.value })}
                  style={{ width: 80, height: 32, padding: 2 }}
                />
              </Field>
            </div>
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="a-btn primary"
                data-testid="species-new-create"
                onClick={createNew}
                disabled={savingId === '__new__' || !newDraft.id || !newDraft.name}
              >{savingId === '__new__' ? '创建中…' : '创建'}</button>
            </div>
          </div>
        </section>
      )}

      {RARITY_ORDER.map((rarity) => {
        const list = groups[rarity];
        if (!list || list.length === 0) return null;
        return (
          <details key={rarity} open data-testid={`species-group-${rarity}`}>
            <summary style={{ cursor: 'pointer', padding: '4px 0', marginBottom: 8 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <i
                  aria-hidden="true"
                  style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: RARITY_COLOR[rarity], display: 'inline-block',
                  }}
                />
                {RARITY_LABEL[rarity] || rarity}
                <span className="a-muted"><span className="a-num">{list.length}</span> 个</span>
              </span>
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {list.map((r) => {
                const d = rowDraft(r.id);
                const isDirty = dirty(r.id);
                const isOpen = openIds.has(r.id);
                return (
                  <details
                    key={r.id}
                    className="a-panel"
                    data-testid={`species-row-${r.id}`}
                    data-dirty={isDirty ? 'true' : 'false'}
                    open={isOpen}
                    onToggle={(e) => toggleOpen(r.id, e.currentTarget.open)}
                    style={isDirty ? { borderColor: 'var(--acc)' } : undefined}
                  >
                    {/* 列表行：左边是这只精灵本体（第 1 帧的 ASCII 缩略图，
                        按物种色着色，等宽字体保留字符画的比例），右边是身份、
                        稀有度与行内操作。行操作用 preventDefault 拦住 summary
                        的默认展开，免得点「保存」顺带把面板收起来。 */}
                    <summary
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '9px 18px',
                        cursor: 'pointer',
                      }}
                    >
                      <pre
                        aria-hidden="true"
                        style={{
                          margin: 0,
                          flex: 'none',
                          width: '7.5em',
                          fontFamily: 'var(--mono)',
                          fontSize: 8,
                          lineHeight: 1.15,
                          color: r.color,
                          whiteSpace: 'pre',
                          overflow: 'hidden',
                        }}
                      >{renderFrameForPreview((r.frames || [])[0])}</pre>
                      <span style={{ flex: 'none', display: 'grid', gap: 2 }}>
                        <code className="a-num" style={{ color: 'var(--acc)', fontSize: 12 }}>
                          {r.id}
                        </code>
                        <span style={{ fontSize: 13 }}>{r.name}</span>
                      </span>
                      <span className="a-pill neutral" style={{ flex: 'none' }}>
                        <i style={{ background: RARITY_COLOR[r.rarity] }} />
                        {RARITY_LABEL[r.rarity] || r.rarity}
                      </span>
                      <span
                        className="a-muted"
                        style={{
                          flex: '1 1 auto',
                          minWidth: 0,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {!r.visible && '隐藏 · '}
                        排序 {r.sort_order}
                        {(r.frames || []).length > 0 && ` · ${(r.frames || []).length} 帧`}
                        {r.trait_zh && ` · ${r.trait_zh}`}
                      </span>
                      {isDirty && (
                        <span className="a-pill draft" title="未保存的改动"><i />未保存</span>
                      )}
                      <span style={{ flex: 'none', display: 'inline-flex', gap: 6 }}>
                        <button
                          type="button"
                          className="a-btn sm primary"
                          data-testid={`species-save-${r.id}`}
                          disabled={!isDirty || savingId === r.id}
                          onClick={(e) => { e.preventDefault(); saveRow(r.id); }}
                        >{savingId === r.id ? '保存中…' : '保存'}</button>
                        <button
                          type="button"
                          className="a-btn sm danger"
                          data-testid={`species-delete-${r.id}`}
                          disabled={deletingId === r.id}
                          onClick={(e) => { e.preventDefault(); removeRow(r.id); }}
                        >{deletingId === r.id ? '删除中…' : '删除'}</button>
                      </span>
                    </summary>

                    <div className="a-panel-body" style={{ borderTop: '1px solid var(--line)' }}>
                      <div style={gridStyle}>
                        <Field id={`sf-${r.id}-name`} label="名称">
                          <input
                            id={`sf-${r.id}-name`}
                            type="text"
                            className="a-input"
                            data-testid={`species-name-${r.id}`}
                            value={d.name}
                            onChange={(e) => setDraftField(r.id, 'name', e.target.value)}
                          />
                        </Field>
                        <Field id={`sf-${r.id}-rarity`} label="稀有度">
                          <select
                            id={`sf-${r.id}-rarity`}
                            className="a-select"
                            data-testid={`species-rarity-${r.id}`}
                            value={d.rarity}
                            onChange={(e) => setDraftField(r.id, 'rarity', e.target.value)}
                          >
                            {RARITY_ORDER.map((rr) => (
                              <option key={rr} value={rr}>{RARITY_LABEL[rr]}</option>
                            ))}
                          </select>
                        </Field>
                        <Field id={`sf-${r.id}-color`} label="颜色">
                          <input
                            id={`sf-${r.id}-color`}
                            type="color"
                            className="a-input"
                            data-testid={`species-color-${r.id}`}
                            value={d.color}
                            onChange={(e) => setDraftField(r.id, 'color', e.target.value)}
                            style={{ width: 80, height: 32, padding: 2 }}
                          />
                        </Field>
                        <Field id={`sf-${r.id}-sort`} label="排序权重">
                          <input
                            id={`sf-${r.id}-sort`}
                            type="number"
                            className="a-input mono"
                            min={0}
                            data-testid={`species-sort-${r.id}`}
                            value={d.sort_order}
                            onChange={(e) => setDraftField(r.id, 'sort_order', parseInt(e.target.value, 10) || 0)}
                          />
                        </Field>
                        <Field id={`sf-${r.id}-trait`} label="特点" span>
                          <input
                            id={`sf-${r.id}-trait`}
                            type="text"
                            className="a-input"
                            data-testid={`species-trait-${r.id}`}
                            value={d.trait_zh || ''}
                            onChange={(e) => setDraftField(r.id, 'trait_zh', e.target.value)}
                          />
                        </Field>
                        <Field id={`sf-${r.id}-personality`} label="人格" span>
                          <textarea
                            id={`sf-${r.id}-personality`}
                            className="a-textarea"
                            rows={2}
                            style={{ minHeight: 56 }}
                            data-testid={`species-personality-${r.id}`}
                            value={d.personality_zh || ''}
                            onChange={(e) => setDraftField(r.id, 'personality_zh', e.target.value)}
                          />
                        </Field>
                        <Field id={`sf-${r.id}-description`} label="描述" span>
                          <textarea
                            id={`sf-${r.id}-description`}
                            className="a-textarea"
                            rows={2}
                            style={{ minHeight: 56 }}
                            data-testid={`species-description-${r.id}`}
                            value={d.description_zh || ''}
                            onChange={(e) => setDraftField(r.id, 'description_zh', e.target.value)}
                          />
                        </Field>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                          marginTop: 16,
                        }}
                      >
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            data-testid={`species-visible-${r.id}`}
                            checked={d.visible}
                            onChange={(e) => setDraftField(r.id, 'visible', e.target.checked)}
                            style={{ accentColor: 'var(--acc)', width: 15, height: 15 }}
                          />
                          可见
                        </label>
                        <button
                          type="button"
                          className="a-btn sm"
                          data-testid={`species-frames-toggle-${r.id}`}
                          onClick={() => setFramesOpenId(framesOpenId === r.id ? null : r.id)}
                          aria-expanded={framesOpenId === r.id}
                        >
                          {framesOpenId === r.id ? '收起帧' : `编辑帧 (${(d.frames || []).length})`}
                        </button>
                      </div>

                      {framesOpenId === r.id && (
                        <FramesPanel
                          speciesId={r.id}
                          frames={d.frames || []}
                          onChange={(frameIdx, lines) => setDraftFrame(r.id, frameIdx, lines)}
                        />
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}

// Task 21f: ASCII frame editor.
//
// AsciiPet's renderer expects each frame to be a list of 5 lines, each 12
// chars wide after `{E}` is substituted with a one-char eye marker. We
// don't BLOCK saves on layout drift — sometimes a wider sprite is
// intentional — but we surface a hint per row that's off-spec so the
// owner sees what the public renderer will think is "wrong".
const SPEC_LINES = 5;
const SPEC_WIDTH = 12;

// Task 40: render a frame's lines exactly the way AsciiPet does for the
// `idle` state — the most neutral preview, since it's what visitors first
// see when no interaction is in flight. The eye marker `·` mirrors
// STATE_EYE.idle in src/components/pet/species.js (we don't import it
// to avoid coupling the admin to the pet renderer's hydration cycle).
const PREVIEW_EYE = '·';
export function renderFrameForPreview(lines) {
  if (!Array.isArray(lines)) return '';
  return lines
    .map((line) => (typeof line === 'string' ? line.replaceAll('{E}', PREVIEW_EYE) : ''))
    .join('\n');
}

export function frameLayoutHint(lines) {
  if (!Array.isArray(lines)) return null;
  const issues = [];
  if (lines.length !== SPEC_LINES) {
    issues.push(`${lines.length} 行（应 ${SPEC_LINES}）`);
  }
  for (let i = 0; i < lines.length; i++) {
    // Be defensive: stale draft state or a malformed API response could
    // hand us a non-string line. Treating it as empty just suppresses the
    // hint for that row rather than crashing the panel.
    const raw = typeof lines[i] === 'string' ? lines[i] : '';
    const w = raw.replace(/\{E\}/g, 'X').length;
    if (w !== SPEC_WIDTH) {
      issues.push(`第 ${i + 1} 行 ${w} 字符（应 ${SPEC_WIDTH}）`);
    }
  }
  return issues.length ? issues.join('；') : null;
}

// ASCII 帧是数据/图形本身，textarea 与预览都必须保持等宽字体。
const frameFieldStyle = {
  width: '100%',
  fontFamily: 'var(--mono)',
  whiteSpace: 'pre',
  overflowX: 'auto',
};

function FramesPanel({ speciesId, frames, onChange }) {
  // Pad to 3 frames so the editor always has 3 columns even for new
  // species; user can leave extras empty (saving will keep them as empty
  // arrays which AsciiPet handles by skipping that frame index).
  const slots = frames.length < 3
    ? [...frames, ...Array(3 - frames.length).fill([])]
    : frames;

  return (
    <div
      data-testid={`species-frames-panel-${speciesId}`}
      style={{
        marginTop: 16,
        padding: '12px 14px',
        border: '1px dashed var(--line)',
        borderRadius: 8,
        background: 'var(--bg0)',
      }}
    >
      <p className="a-muted" style={{ margin: '0 0 10px' }}>
        每只精灵 3 帧 ASCII，每帧 5 行 × 12 字符
        （替换 <code className="a-tag-chip">{'{E}'}</code> 后计算宽度）。
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        {slots.slice(0, 3).map((frame, idx) => {
          const text = (frame || []).join('\n');
          const hint = frameLayoutHint(frame);
          return (
            <div key={idx} className="a-field" style={{ marginBottom: 0 }}>
              <label htmlFor={`frame-${speciesId}-${idx}`}>帧 {idx + 1}</label>
              <textarea
                id={`frame-${speciesId}-${idx}`}
                className="a-textarea"
                data-testid={`species-frame-${speciesId}-${idx}`}
                value={text}
                rows={SPEC_LINES}
                onChange={(e) => onChange(idx, e.target.value.split('\n'))}
                style={{ ...frameFieldStyle, minHeight: 0, resize: 'vertical' }}
                spellCheck={false}
                wrap="off"
              />
              {/* Live preview: shows the frame as AsciiPet would render it
                  for the `idle` state (eye marker · substituted in for {E}).
                  Updates as the textarea changes. */}
              <pre
                data-testid={`species-frame-preview-${speciesId}-${idx}`}
                style={{
                  ...frameFieldStyle,
                  margin: 0,
                  padding: '6px 8px',
                  lineHeight: 1.15,
                  color: 'var(--acc)',
                  background: 'var(--bg2)',
                  border: '1px dashed var(--line)',
                  borderRadius: 6,
                  minHeight: '5em',
                }}
                aria-label={`帧 ${idx + 1} 预览`}
              >{renderFrameForPreview(frame)}</pre>
              {hint && (
                <span
                  className="hint"
                  data-testid={`species-frame-hint-${speciesId}-${idx}`}
                  style={{ color: 'var(--amber)' }}
                >{hint}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
