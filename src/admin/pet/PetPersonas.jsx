// The catalogue itself comes from /api/pet/species (Task 21e); we group by
// rarity here just for form layout. While the catalogue is loading, we show
// a small placeholder rather than an empty 0-count tree.
import { useState } from 'react';
import { RARITY_COLOR, RARITY_ORDER, useSpecies } from '../../components/pet/species.js';

const RARITY_LABEL = {
  common: '普通',
  uncommon: '罕见',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
};

export default function PetPersonas({ config, patch, saving, onReset }) {
  const personas = config.personas || {};
  const { ready, species } = useSpecies();
  // 展开状态自己管：折叠时不希望面板底部残留一条 a-panel-head 的分隔线。
  const [openRarity, setOpenRarity] = useState(() => new Set(['common']));

  function setPersona(speciesKey, value) {
    patch({ personas: { ...personas, [speciesKey]: value } });
  }

  function toggleRarity(rarity) {
    setOpenRarity((prev) => {
      const next = new Set(prev);
      if (next.has(rarity)) next.delete(rarity);
      else next.add(rarity);
      return next;
    });
  }

  const speciesByRarity = RARITY_ORDER.reduce((acc, r) => {
    acc[r] = Object.keys(species).filter((k) => species[k].rarity === r);
    return acc;
  }, {});

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p className="a-muted" style={{ margin: 0 }}>
        每个物种都有独立说话风格。人格文本会在每次回复前注入系统提示词。
      </p>

      {!ready ? (
        <div className="a-empty">加载物种目录中…</div>
      ) : (
        RARITY_ORDER.map((rarity) => {
          const list = speciesByRarity[rarity];
          if (!list || list.length === 0) return null;
          const open = openRarity.has(rarity);
          return (
            <section className="a-panel" key={rarity}>
              <button
                type="button"
                className="a-panel-head"
                onClick={() => toggleRarity(rarity)}
                aria-expanded={open}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 0,
                  borderBottom: open ? '1px solid var(--line)' : 0,
                  color: 'inherit',
                  font: 'inherit',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <b style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <i
                    aria-hidden="true"
                    style={{
                      width: 8, height: 8, borderRadius: '50%', flex: 'none',
                      background: RARITY_COLOR[rarity],
                    }}
                  />
                  {RARITY_LABEL[rarity] || rarity}
                </b>
                <span className="a-muted">
                  <span className="a-num">{list.length}</span> 个物种
                </span>
              </button>
              {open && (
                <div className="a-panel-body" style={{ display: 'grid', gap: 12 }}>
                  {list.map((s) => (
                    <div
                      key={s}
                      style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 12 }}
                    >
                      <label className="a-num" htmlFor={`persona-${s}`} style={{ paddingTop: 8 }}>
                        {s}
                      </label>
                      <textarea
                        id={`persona-${s}`}
                        className="a-textarea"
                        rows={3}
                        maxLength={400}
                        style={{ minHeight: 66 }}
                        value={personas[s] || ''}
                        onChange={(e) => setPersona(s, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}

      <div>
        <button type="button" onClick={onReset} disabled={saving} className="a-btn danger">
          将全部人格重置为默认值
        </button>
      </div>
    </div>
  );
}
