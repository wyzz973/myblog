const PRESETS = {
  strict:    { per_ip_per_min: 6,  per_ip_per_day: 30,   global_per_day: 500,  unlimited: false },
  relaxed:   { per_ip_per_min: 30, per_ip_per_day: 500,  global_per_day: 5000, unlimited: false },
  unlimited: { per_ip_per_min: 30, per_ip_per_day: 500,  global_per_day: 5000, unlimited: true  },
};

const PRESET_LABEL = { strict: '严格', relaxed: '宽松', unlimited: '不限量' };

function detectPreset(config) {
  for (const [name, p] of Object.entries(PRESETS)) {
    if (
      config.per_ip_per_min === p.per_ip_per_min
      && config.per_ip_per_day === p.per_ip_per_day
      && config.global_per_day === p.global_per_day
      && !!config.unlimited === p.unlimited
    ) return name;
  }
  return 'custom';
}

// 面板容器：标题栏 + 内容区，复用 admin.css 的 a-panel 系列。
function Panel({ title, aside, children }) {
  return (
    <section className="a-panel">
      <div className="a-panel-head">
        <b>{title}</b>
        {aside}
      </div>
      <div className="a-panel-body">{children}</div>
    </section>
  );
}

function Check({ checked, onChange, children }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        style={{ accentColor: 'var(--acc)', width: 15, height: 15, flex: 'none' }}
      />
      <span>{children}</span>
    </label>
  );
}

// 高级项默认折叠：常用开关留在面板正文，细粒度数字藏在这层下面。
function Fold({ label, children }) {
  return (
    <details style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <summary className="a-muted" style={{ cursor: 'pointer' }}>{label}</summary>
      <div style={{ marginTop: 12 }}>{children}</div>
    </details>
  );
}

function NumField({ label, value, onChange, min, max }) {
  return (
    <div className="a-field" style={{ marginBottom: 0 }}>
      <label>{label}</label>
      <input
        type="number"
        className="a-input mono"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

// 与后端 ProactiveThresholds 的默认值保持一致;旧配置缺这一段时,
// 前端展示与提交都按默认值补齐。
const THRESHOLD_DEFAULTS = {
  max_per_visit: 4,
  code_dwell_s: 20,
  end_progress: 98,
  home_dwell_s: 20,
};

export default function PetBehavior({ config, patch }) {
  const preset = detectPreset(config);
  const modes = Object.keys(config.per_mode_output_budget || {});
  const thresholds = { ...THRESHOLD_DEFAULTS, ...(config.proactive_thresholds || {}) };
  const patchThreshold = (key, v) => patch({
    proactive_thresholds: { ...thresholds, [key]: v },
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Panel title="功能开关">
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '10px 20px',
          }}
        >
          <Check
            checked={config.enabled}
            onChange={(e) => patch({ enabled: e.target.checked })}
          >启用宠物助手</Check>
          <Check
            checked={config.visitor_can_change}
            onChange={(e) => patch({ visitor_can_change: e.target.checked })}
          >允许访客切换物种</Check>
          <Check
            checked={config.enable_article_context}
            onChange={(e) => patch({ enable_article_context: e.target.checked })}
          >启用文章上下文感知</Check>
          <Check
            checked={config.enable_free_chat !== false}
            onChange={(e) => patch({ enable_free_chat: e.target.checked })}
          >启用自由聊天</Check>
          <Check
            checked={config.enable_proactive !== false}
            onChange={(e) => patch({ enable_proactive: e.target.checked })}
          >启用主动提示</Check>
          <Check
            checked={config.enable_long_term_memory !== false}
            onChange={(e) => patch({ enable_long_term_memory: e.target.checked })}
          >启用匿名长期记忆</Check>
        </div>
      </Panel>

      <Panel title="主动提示阈值">
        <p className="a-muted" style={{ margin: '0 0 12px' }}>
          宠物在访客端主动开口的触发条件，保存后随公开配置下发。
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 14,
          }}
        >
          <NumField
            label="单次访问提示上限（次）" min="0" max="50"
            value={thresholds.max_per_visit}
            onChange={(v) => patchThreshold('max_per_visit', v)}
          />
          <NumField
            label="代码区停留触发（秒）" min="1" max="600"
            value={thresholds.code_dwell_s}
            onChange={(v) => patchThreshold('code_dwell_s', v)}
          />
          <NumField
            label="读完判定进度（%）" min="50" max="100"
            value={thresholds.end_progress}
            onChange={(v) => patchThreshold('end_progress', v)}
          />
          <NumField
            label="首页停留触发（秒）" min="1" max="600"
            value={thresholds.home_dwell_s}
            onChange={(v) => patchThreshold('home_dwell_s', v)}
          />
        </div>
      </Panel>

      <Panel title="模型提供商">
        <div className="a-field" style={{ marginBottom: 0 }}>
          <label htmlFor="pet-providers">按顺序兜底，逗号分隔</label>
          <input
            id="pet-providers"
            type="text"
            className="a-input mono"
            value={(config.providers || []).join(', ')}
            onChange={(e) => patch({
              providers: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
            })}
            placeholder="zhipu, qwen, doubao, deepseek, anthropic"
          />
          <span className="hint">前一个提供商失败或超额时，自动尝试后一个。</span>
        </div>
      </Panel>

      <Panel
        title="限流配置"
        aside={preset === 'custom' && <span className="a-pill neutral"><i />自定义</span>}
      >
        <div className="a-toolbar" style={{ marginBottom: 0 }}>
          {['strict', 'relaxed', 'unlimited'].map((p) => (
            <button
              key={p}
              type="button"
              className={`a-chip${preset === p ? ' on' : ''}`}
              aria-pressed={preset === p}
              onClick={() => patch(PRESETS[p])}
            >{PRESET_LABEL[p]}</button>
          ))}
        </div>
        <Fold label="高级配置">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 14,
              marginBottom: 14,
            }}
          >
            <NumField
              label="每 IP 每分钟" min="1" max="120"
              value={config.per_ip_per_min}
              onChange={(v) => patch({ per_ip_per_min: v })}
            />
            <NumField
              label="每 IP 每天" min="1" max="10000"
              value={config.per_ip_per_day}
              onChange={(v) => patch({ per_ip_per_day: v })}
            />
            <NumField
              label="全站每天" min="10" max="100000"
              value={config.global_per_day}
              onChange={(v) => patch({ global_per_day: v })}
            />
            <NumField
              label="硬上限每天" min="100" max="100000"
              value={config.hard_ceiling_per_day}
              onChange={(v) => patch({ hard_ceiling_per_day: v })}
            />
          </div>
          <Check
            checked={!!config.unlimited}
            onChange={(e) => patch({ unlimited: e.target.checked })}
          >不限量（跳过三层限流，只保留硬上限）</Check>
        </Fold>
      </Panel>

      <Panel title="模式预算">
        {modes.length === 0 ? (
          <div className="a-empty">暂无按模式的预算配置。</div>
        ) : (
          <Fold label={`各模式高级限制（${modes.length} 个模式）`}>
            <div style={{ overflowX: 'auto' }}>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>模式</th>
                    <th className="c-num">每日调用</th>
                    <th className="c-num">输入预算</th>
                    <th className="c-num">输出预算</th>
                  </tr>
                </thead>
                <tbody>
                  {modes.map((mode) => (
                    <tr key={mode}>
                      <td><span className="a-num">{mode}</span></td>
                      <td className="c-num">
                        <input
                          type="number" className="a-input mono" min="0" max="10000"
                          aria-label={`${mode} 每日调用上限`}
                          style={{ width: 96, textAlign: 'right' }}
                          value={config.per_mode_daily_limit?.[mode] ?? 0}
                          onChange={(e) => patch({
                            per_mode_daily_limit: {
                              ...(config.per_mode_daily_limit || {}),
                              [mode]: Number(e.target.value),
                            },
                          })}
                        />
                      </td>
                      <td className="c-num">
                        <input
                          type="number" className="a-input mono" min="100" max="4000"
                          aria-label={`${mode} 输入预算`}
                          style={{ width: 96, textAlign: 'right' }}
                          value={config.per_mode_input_budget?.[mode] ?? 1000}
                          onChange={(e) => patch({
                            per_mode_input_budget: {
                              ...(config.per_mode_input_budget || {}),
                              [mode]: Number(e.target.value),
                            },
                          })}
                        />
                      </td>
                      <td className="c-num">
                        <input
                          type="number" className="a-input mono" min="10" max="500"
                          aria-label={`${mode} 输出预算`}
                          style={{ width: 96, textAlign: 'right' }}
                          value={config.per_mode_output_budget?.[mode] ?? 100}
                          onChange={(e) => patch({
                            per_mode_output_budget: {
                              ...(config.per_mode_output_budget || {}),
                              [mode]: Number(e.target.value),
                            },
                          })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
      </Panel>

      <Panel title="兜底回复">
        <div className="a-field" style={{ marginBottom: 0 }}>
          <label htmlFor="pet-fallback-lines">模型全部失败时随机挑一条，每行一条</label>
          <textarea
            id="pet-fallback-lines"
            className="a-textarea"
            rows={4}
            value={(config.fallback_lines || []).join('\n')}
            onChange={(e) => patch({
              fallback_lines: e.target.value.split('\n').filter((l) => l.trim()),
            })}
          />
        </div>
      </Panel>

      <Panel title="限流回复">
        <div className="a-field" style={{ marginBottom: 0 }}>
          <label htmlFor="pet-tired-lines">触发限流时随机挑一条，每行一条</label>
          <textarea
            id="pet-tired-lines"
            className="a-textarea"
            rows={4}
            value={(config.tired_lines || []).join('\n')}
            onChange={(e) => patch({
              tired_lines: e.target.value.split('\n').filter((l) => l.trim()),
            })}
          />
        </div>
      </Panel>
    </div>
  );
}
