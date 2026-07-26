import { useEffect, useState } from 'react';
import { apiPet } from '../../api/pet.js';

// All 12 modes the backend's PetModeTemplates schema accepts. The split is
// for the UX only — backend treats every mode the same. Order within each
// group reflects how a visitor encounters them.
const PROACTIVE_MODES = [
  { id: 'greet', label: 'greet', hint: '访客召唤宠物，无文章上下文' },
  { id: 'idle_monologue', label: 'idle_monologue', hint: '安静一段时间后宠物自言自语' },
  { id: 'recommend_next', label: 'recommend_next', hint: '首页视图，推荐下一篇' },
  { id: 'article_finished', label: 'article_finished', hint: '读者读到约 98%' },
  { id: 'reading_assist', label: 'reading_assist', hint: '在某段落停留过久' },
  { id: 'code_assist', label: 'code_assist', hint: '在代码块停留过久' },
  { id: 'pet_care', label: 'pet_care', hint: '访客打开宠物面板' },
];

const RESPONSIVE_MODES = [
  { id: 'summary_react', label: 'summary_react', hint: '访客在文章页，未选中文本' },
  { id: 'selection_explain', label: 'selection_explain', hint: '选中了代码片段' },
  { id: 'selection_qa', label: 'selection_qa', hint: '选中了正文' },
  { id: 'free_chat', label: 'free_chat', hint: '访客输入了消息' },
  { id: 'follow_up', label: 'follow_up', hint: '访客中途重开对话' },
];

const ALL_MODES = [...PROACTIVE_MODES, ...RESPONSIVE_MODES];
const MAX_LEN = 800;

export default function PetTemplates({ config, patch, saving, onReset }) {
  const tpl = config?.mode_templates || {};
  const [defaults, setDefaults] = useState(null);
  const [defaultsErr, setDefaultsErr] = useState(null);
  const [editing, setEditing] = useState(null); // mode id or null

  // Pull defaults lazily so a per-mode "重置默认" button can write the
  // backend default for just that mode without touching the others.
  useEffect(() => {
    let mounted = true;
    apiPet
      .fetchDefaults()
      .then((d) => mounted && setDefaults(d?.templates || d?.mode_templates || {}))
      .catch((err) => mounted && setDefaultsErr(err?.detail || err?.message || ''));
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!editing) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') setEditing(null);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editing]);

  function setTpl(mode, value) {
    patch({ mode_templates: { ...tpl, [mode]: value } });
  }

  function resetOne(mode) {
    if (!defaults || defaults[mode] == null) return;
    setTpl(mode, defaults[mode]);
  }

  const editingMode = editing ? ALL_MODES.find((m) => m.id === editing) : null;

  return (
    <div
      data-testid="pet-templates-form"
      style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
    >
      <p className="a-muted" style={{ margin: 0 }}>
        模板内可用占位符：
        {' '}<code className="a-tag-chip">{'{title}'}</code>
        {' '}<code className="a-tag-chip">{'{tag}'}</code>
        {' '}<code className="a-tag-chip">{'{summary}'}</code>
        {' '}<code className="a-tag-chip">{'{selection}'}</code>。
        系统会自动前置 persona；模板里的
        {' '}<code className="a-tag-chip">{'{persona}'}</code> 保持原样。
        点击任一张卡片编辑该模式的模板。
      </p>

      <ModeGroup
        title="主动 · proactive"
        hint="宠物不等访客发话就触发的场景"
        modes={PROACTIVE_MODES}
        tpl={tpl}
        onOpen={setEditing}
      />
      <ModeGroup
        title="响应 · responsive"
        hint="访客行为触发的回复"
        modes={RESPONSIVE_MODES}
        tpl={tpl}
        onOpen={setEditing}
      />

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" onClick={onReset} disabled={saving} className="a-btn danger">
          全部恢复默认
        </button>
        {defaultsErr && (
          <span className="a-error">默认值加载失败：{defaultsErr}</span>
        )}
        <span className="a-muted" style={{ marginLeft: 'auto' }}>
          <span className="a-num">{ALL_MODES.length}</span> 个模式 · 每条上限
          {' '}<span className="a-num">{MAX_LEN}</span> 字符
        </span>
      </div>

      {editingMode && (
        <ModeEditor
          mode={editingMode}
          value={tpl[editingMode.id] || ''}
          defaultValue={defaults ? defaults[editingMode.id] : null}
          onChange={setTpl}
          onResetOne={resetOne}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ModeGroup({ title, hint, modes, tpl, onOpen }) {
  return (
    <section data-testid={`mode-group-${title.split(' ')[0]}`}>
      <header
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 10,
          paddingBottom: 8,
          marginBottom: 12,
          borderBottom: '1px dashed var(--line)',
        }}
      >
        <b style={{ fontWeight: 500 }}>{title}</b>
        <span className="a-muted">{hint}</span>
        <span className="a-muted" style={{ marginLeft: 'auto' }}>
          <span className="a-num">{modes.length}</span> 个
        </span>
      </header>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(268px, 1fr))',
          gap: 12,
        }}
      >
        {modes.map((m, i) => (
          <ModeCard
            key={m.id}
            mode={m}
            value={tpl[m.id] || ''}
            index={i}
            onOpen={() => onOpen(m.id)}
          />
        ))}
      </div>
    </section>
  );
}

function ModeCard({ mode, value, index, onOpen }) {
  const text = value.trim();
  return (
    <button
      type="button"
      className="a-panel a-lift"
      data-testid={`mode-${mode.id}`}
      onClick={onOpen}
      style={{
        textAlign: 'left',
        cursor: 'pointer',
        padding: '13px 15px',
        color: 'inherit',
        font: 'inherit',
        animation: 'a-fade-up 0.26s cubic-bezier(0.2, 0.7, 0.3, 1) both',
        animationDelay: `${Math.min(index, 10) * 0.03}s`,
      }}
    >
      <b className="a-num" style={{ display: 'block', fontSize: 13, fontWeight: 600 }}>
        {mode.label}
      </b>
      <span style={{ display: 'block', marginTop: 2, fontSize: 11, color: 'var(--ink3)' }}>
        {mode.hint}
      </span>
      <span
        style={{
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          marginTop: 9,
          minHeight: '3.9em',
          fontSize: 13,
          lineHeight: 1.6,
          color: text ? 'var(--ink2)' : 'var(--ink3)',
        }}
      >{text || '未设置 · 点击撰写'}</span>
      <span
        style={{
          display: 'block',
          marginTop: 10,
          paddingTop: 8,
          borderTop: '1px solid var(--line)',
          fontSize: 11,
          color: 'var(--ink3)',
        }}
      >
        <span className="a-num">{value.length}</span> / <span className="a-num">{MAX_LEN}</span> 字符
      </span>
    </button>
  );
}

// 弹层编辑一条模板。遮罩沿用命令面板的 palette-bg，面板挂 a-modal-panel；
// 改动直接写回 config，由页头的「保存提示词模板」统一提交。
function ModeEditor({ mode, value, defaultValue, onChange, onResetOne, onClose }) {
  const len = (value || '').length;
  const overflowSoon = len > MAX_LEN * 0.9;
  const dirty = defaultValue != null && value !== defaultValue;

  return (
    <div
      className="palette-bg"
      data-shortcut-suppress="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${mode.label} 模板`}
        className="a-modal-panel"
        data-testid={`mode-editor-${mode.id}`}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: 'min(680px, 94vw)',
          background: 'var(--bg1)',
          border: '1px solid var(--line2)',
          borderRadius: 10,
          boxShadow: '0 20px 80px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden',
        }}
      >
        <div className="a-panel-head">
          <b className="a-num">{mode.label}</b>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="a-muted">{mode.hint}</span>
            <button
              type="button"
              className="a-btn sm ghost"
              onClick={onClose}
              aria-label="关闭"
            >×</button>
          </span>
        </div>
        <div className="a-panel-body">
          <textarea
            className="a-textarea"
            rows={10}
            maxLength={MAX_LEN}
            autoFocus
            value={value}
            onChange={(e) => onChange(mode.id, e.target.value)}
            aria-label={`${mode.label} 模板`}
            data-testid={`textarea-${mode.id}`}
          />
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 18px',
            borderTop: '1px solid var(--line)',
          }}
        >
          <span
            className="a-num"
            style={{ fontSize: 12, color: overflowSoon ? 'var(--amber)' : 'var(--ink3)' }}
          >
            {len} / {MAX_LEN}
          </span>
          <span style={{ marginLeft: 'auto' }} />
          <button
            type="button"
            className="a-btn sm"
            onClick={() => onResetOne(mode.id)}
            disabled={defaultValue == null || !dirty}
            data-testid={`reset-${mode.id}`}
            title={defaultValue == null ? '默认值未加载' : dirty ? '恢复后端默认' : '已是默认'}
          >
            重置默认
          </button>
          <button type="button" className="a-btn sm" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  );
}
