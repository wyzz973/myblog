import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiPet } from '../api/pet.js';
import { useConfirm } from './ui/UIProvider.jsx';
import SectionHead from './ui/SectionHead.jsx';

import PetBehavior from './pet/PetBehavior.jsx';
import PetConversations from './pet/PetConversations.jsx';
import PetPersonas from './pet/PetPersonas.jsx';
import PetSpeciesEditor from './pet/PetSpeciesEditor.jsx';
import PetTemplates from './pet/PetTemplates.jsx';
import PetUsage from './pet/PetUsage.jsx';

// tab id 保持英文（URL 契约 ?tab=behavior），label 走中文无衬线。
const TABS = [
  { id: 'behavior', label: '行为' },
  { id: 'species', label: '物种' },
  { id: 'personas', label: '人格' },
  { id: 'templates', label: '提示词模板' },
  { id: 'conversations', label: '对话' },
  { id: 'usage', label: '用量' },
];

// Conversations / Usage 是只读视图（数据从 endpoint 拉，不存在 PUT
// /api/admin/pet 全量保存的概念）；那两 tab 下面把 Save 按钮藏起来，
// 避免给用户一个永远 disabled 的按钮制造困惑。
const TABS_WITHOUT_SAVE = new Set(['conversations', 'usage']);

export default function Pet() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'behavior';

  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const confirm = useConfirm();
  const [saving, setSaving] = useState(false);
  const [savedTick, setSavedTick] = useState(0);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    apiPet.get()
      .then((res) => mounted && (setConfig(res), setError(null)))
      .catch((err) => mounted && setError(err?.detail || err?.message || 'failed to load'))
      .finally(() => mounted && setLoading(false));
    return () => { mounted = false; };
  }, []);

  function patch(partial) {
    setConfig((prev) => ({ ...prev, ...partial }));
  }

  async function save() {
    if (!config) return;
    setSaving(true);
    try {
      const next = await apiPet.put(config);
      setConfig(next);
      setSavedTick((t) => t + 1);
      setError(null);
    } catch (e) {
      setError(e?.detail || e?.message || 'save failed');
    } finally {
      setSaving(false);
    }
  }

  async function resetSection(section, label) {
    const ok = await confirm({
      title: `重置「${label}」`,
      message: `确定把全部${label}恢复为默认值吗？此操作不可撤销。`,
      confirmLabel: '重置',
      destructive: true,
    });
    if (!ok) return;
    setSaving(true);
    try {
      const next = await apiPet.resetSection(section);
      setConfig(next);
      setSavedTick((t) => t + 1);
      setError(null);
    } catch (e) {
      setError(e?.detail || e?.message || 'reset failed');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="a-empty">加载中…</div>;
  // Initial-load failure (no config to edit): full-page error.
  if (error && !config) return <div className="a-error" role="alert">{error}</div>;
  if (!config) return null;

  const activeTab = TABS.find((t) => t.id === tab);

  return (
    <div data-testid="pet-page">
      <SectionHead
        title="宠物助手"
        lead={config.enabled ? '已启用 · 访客可召唤' : '已停用 · 公开站不显示宠物'}
      />

      <nav className="a-toolbar" aria-label="宠物助手分区">
        {TABS.map((t) => (
          <button
            type="button"
            key={t.id}
            className={`a-chip${tab === t.id ? ' on' : ''}`}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => setParams({ tab: t.id })}
          >{t.label}</button>
        ))}
        <span className="spacer" />
        {!TABS_WITHOUT_SAVE.has(tab) && (
          <>
            {savedTick > 0 && (
              <span className="a-pill ok" data-testid="pet-saved-hint"><i />已保存</span>
            )}
            <button type="button" className="a-btn primary" onClick={save} disabled={saving}>
              {saving ? '保存中…' : `保存${activeTab ? activeTab.label : ''}`}
            </button>
          </>
        )}
      </nav>

      {/* Inline error banner (save / reset failure) — keeps the form usable. */}
      {error && config && (
        <div
          className="a-error"
          role="alert"
          style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12 }}
        >
          <span style={{ flex: 1 }}>{error}</span>
          <button type="button" className="a-btn sm" onClick={() => setError(null)}>
            忽略
          </button>
        </div>
      )}

      {tab === 'behavior' && <PetBehavior config={config} patch={patch} />}
      {tab === 'species' && <PetSpeciesEditor />}
      {tab === 'personas' && (
        <PetPersonas
          config={config} patch={patch} saving={saving}
          onReset={() => resetSection('personas', '人格')}
        />
      )}
      {tab === 'templates' && (
        <PetTemplates
          config={config} patch={patch} saving={saving}
          onReset={() => resetSection('templates', '提示词模板')}
        />
      )}
      {tab === 'conversations' && <PetConversations />}
      {tab === 'usage' && <PetUsage />}
    </div>
  );
}
