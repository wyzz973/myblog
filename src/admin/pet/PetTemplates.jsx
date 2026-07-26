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

  function setTpl(mode, value) {
    patch({ mode_templates: { ...tpl, [mode]: value } });
  }

  function resetOne(mode) {
    if (!defaults || defaults[mode] == null) return;
    setTpl(mode, defaults[mode]);
  }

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
      </p>

      <ModeGroup
        title="主动 · proactive"
        hint="宠物不等访客发话就触发的场景"
        modes={PROACTIVE_MODES}
        tpl={tpl}
        defaults={defaults}
        onChange={setTpl}
        onResetOne={resetOne}
      />
      <ModeGroup
        title="响应 · responsive"
        hint="访客行为触发的回复"
        modes={RESPONSIVE_MODES}
        tpl={tpl}
        defaults={defaults}
        onChange={setTpl}
        onResetOne={resetOne}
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
    </div>
  );
}

function ModeGroup({ title, hint, modes, tpl, defaults, onChange, onResetOne }) {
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
      </header>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {modes.map((m) => (
          <Mode
            key={m.id}
            mode={m}
            value={tpl[m.id] || ''}
            defaultValue={defaults ? defaults[m.id] : null}
            onChange={onChange}
            onResetOne={onResetOne}
          />
        ))}
      </div>
    </section>
  );
}

function Mode({ mode, value, defaultValue, onChange, onResetOne }) {
  const len = (value || '').length;
  const overflowSoon = len > MAX_LEN * 0.9;
  const dirty = defaultValue != null && value !== defaultValue;
  return (
    <section className="a-panel" data-testid={`mode-${mode.id}`}>
      <div className="a-panel-head">
        <b className="a-num">{mode.label}</b>
        <span className="a-muted">{mode.hint}</span>
      </div>
      <div className="a-panel-body">
        <textarea
          className="a-textarea"
          rows={6}
          maxLength={MAX_LEN}
          value={value}
          onChange={(e) => onChange(mode.id, e.target.value)}
          aria-label={`${mode.label} 模板`}
          data-testid={`textarea-${mode.id}`}
        />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 10,
            marginTop: 8,
          }}
        >
          <span
            className="a-num"
            style={{ color: overflowSoon ? 'var(--amber)' : 'var(--ink3)' }}
          >
            {len} / {MAX_LEN}
          </span>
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
        </div>
      </div>
    </section>
  );
}
