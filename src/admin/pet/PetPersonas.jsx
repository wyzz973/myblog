// The catalogue itself comes from /api/pet/species (Task 21e); we group by
// rarity here just for layout. While the catalogue is loading, we show
// a small placeholder rather than an empty 0-count grid.
//
// 卡片网格 + 弹层编辑：一屏能扫完全部物种的人格是否写过、写了什么，
// 真要改的时候才把那一条抬进弹层专注编辑（父级的「保存人格」照旧提交）。
import { useEffect, useState } from 'react';
import { RARITY_COLOR, RARITY_ORDER, useSpecies } from '../../components/pet/species.js';

const RARITY_LABEL = {
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
};

const MAX_LEN = 400;

export default function PetPersonas({ config, patch, saving, onReset }) {
  const personas = config.personas || {};
  const { ready, species } = useSpecies();
  const [editing, setEditing] = useState(null); // species key or null

  function setPersona(speciesKey, value) {
    patch({ personas: { ...personas, [speciesKey]: value } });
  }

  useEffect(() => {
    if (!editing) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') setEditing(null);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editing]);

  const speciesByRarity = RARITY_ORDER.reduce((acc, r) => {
    acc[r] = Object.keys(species).filter((k) => species[k].rarity === r);
    return acc;
  }, {});

  const written = Object.keys(species).filter((k) => (personas[k] || '').trim()).length;
  const total = Object.keys(species).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <p className="a-muted" style={{ margin: 0 }}>
          每个物种都有独立说话风格。人格文本会在每次回复前注入系统提示词。
        </p>
        {total > 0 && (
          <span className="a-muted" style={{ marginLeft: 'auto' }}>
            已撰写 <span className="a-num">{written}</span> / <span className="a-num">{total}</span>
          </span>
        )}
      </div>

      {!ready ? (
        <div className="a-empty">加载物种目录中…</div>
      ) : (
        RARITY_ORDER.map((rarity) => {
          const list = speciesByRarity[rarity];
          if (!list || list.length === 0) return null;
          return (
            <section key={rarity}>
              <header
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  paddingBottom: 8,
                  marginBottom: 12,
                  borderBottom: '1px dashed var(--line)',
                }}
              >
                <i
                  aria-hidden="true"
                  style={{
                    width: 8, height: 8, borderRadius: '50%', flex: 'none',
                    background: RARITY_COLOR[rarity],
                  }}
                />
                <b style={{ fontWeight: 500 }}>{RARITY_LABEL[rarity] || rarity}</b>
                <span className="a-muted">
                  <span className="a-num">{list.length}</span> 个物种
                </span>
              </header>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                  gap: 12,
                }}
              >
                {list.map((s, i) => (
                  <PersonaCard
                    key={s}
                    speciesKey={s}
                    name={species[s]?.name}
                    rarity={rarity}
                    value={personas[s] || ''}
                    index={i}
                    onOpen={() => setEditing(s)}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}

      <div>
        <button type="button" onClick={onReset} disabled={saving} className="a-btn danger">
          将全部人格重置为默认值
        </button>
      </div>

      {editing && (
        <PersonaEditor
          speciesKey={editing}
          name={species[editing]?.name}
          rarity={species[editing]?.rarity}
          value={personas[editing] || ''}
          onChange={(v) => setPersona(editing, v)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function PersonaCard({ speciesKey, name, rarity, value, index, onOpen }) {
  const text = value.trim();
  return (
    <button
      type="button"
      className="a-panel a-lift"
      data-testid={`persona-card-${speciesKey}`}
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
      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <i
          aria-hidden="true"
          style={{
            width: 6, height: 6, borderRadius: '50%', flex: 'none',
            background: RARITY_COLOR[rarity],
          }}
        />
        <b className="a-num" style={{ fontSize: 13, fontWeight: 600 }}>{speciesKey}</b>
        {name && <span className="a-muted">{name}</span>}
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

// 弹层编辑：遮罩沿用命令面板的 palette-bg，面板挂 a-modal-panel 拿到统一
// 的缩放入场。改动直接写回 config，由页头那颗「保存人格」统一提交。
function PersonaEditor({ speciesKey, name, rarity, value, onChange, onClose }) {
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
        aria-label={`${speciesKey} 人格`}
        className="a-modal-panel"
        data-testid={`persona-editor-${speciesKey}`}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: 'min(560px, 92vw)',
          background: 'var(--bg1)',
          border: '1px solid var(--line2)',
          borderRadius: 10,
          boxShadow: '0 20px 80px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden',
        }}
      >
        <div className="a-panel-head">
          <b style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <i
              aria-hidden="true"
              style={{
                width: 8, height: 8, borderRadius: '50%', flex: 'none',
                background: RARITY_COLOR[rarity],
              }}
            />
            <span className="a-num">{speciesKey}</span>
            {name && <span className="a-muted">{name}</span>}
          </b>
          <button
            type="button"
            className="a-btn sm ghost"
            onClick={onClose}
            aria-label="关闭"
          >×</button>
        </div>
        <div className="a-panel-body">
          <div className="a-field" style={{ marginBottom: 0 }}>
            <label htmlFor={`persona-${speciesKey}`}>说话风格</label>
            <textarea
              id={`persona-${speciesKey}`}
              className="a-textarea"
              rows={7}
              maxLength={MAX_LEN}
              autoFocus
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
            <span className="hint" style={{ textAlign: 'right' }}>
              <span className="a-num">{value.length}</span> / <span className="a-num">{MAX_LEN}</span>
            </span>
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            padding: '12px 18px',
            borderTop: '1px solid var(--line)',
          }}
        >
          <span className="a-muted">改动会随页头的「保存人格」一起提交。</span>
          <button type="button" className="a-btn sm" onClick={onClose}>完成</button>
        </div>
      </div>
    </div>
  );
}
