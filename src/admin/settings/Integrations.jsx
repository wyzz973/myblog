import { useEffect, useState } from 'react';
import { apiIntegrations } from '../../api/integrations.js';
import { apiPet } from '../../api/pet.js';
import { fmtDateTime as isoDateTime } from '../dates.js';

const PROVIDERS = [
  {
    name: 'zhipu',
    title: '智谱 AI',
    subtitle: '宠物对话备用模型',
    tokenPlaceholder: '请输入智谱 API Key',
    modelPlaceholder: 'glm-4-flash',
    modelRequired: false,
  },
  {
    name: 'qwen',
    title: '通义千问',
    subtitle: 'OpenAI 兼容模型',
    tokenPlaceholder: '请输入 DashScope API Key',
    modelPlaceholder: 'qwen-turbo',
    modelRequired: false,
  },
  {
    name: 'doubao',
    title: '豆包',
    subtitle: '火山方舟 Endpoint ID',
    tokenPlaceholder: '请输入火山方舟 API Key',
    modelPlaceholder: '请输入 Endpoint ID',
    modelRequired: true,
  },
  {
    name: 'deepseek',
    title: 'DeepSeek',
    subtitle: 'OpenAI 兼容模型',
    tokenPlaceholder: '请输入 DeepSeek API Key',
    modelPlaceholder: 'deepseek-v4-flash',
    modelRequired: false,
  },
];

export default function Integrations() {
  return (
    <div>
      <ProviderOrderBar />
      <div style={gridStyle}>
        <GithubCard />
        <AnthropicCard />
        {PROVIDERS.map((provider) => (
          <ProviderCard key={provider.name} provider={provider} />
        ))}
      </div>
    </div>
  );
}

// All known LLM providers wired to the pet gateway. Order in this list
// is the *initial* fallback when the persisted PetConfig.providers is
// missing or empty — the UI below lets the owner reorder.
const ORDERABLE_PROVIDERS = ['zhipu', 'qwen', 'doubao', 'deepseek', 'anthropic'];
const PROVIDER_LABELS = {
  zhipu: '智谱 AI',
  qwen: '通义千问',
  doubao: '豆包',
  deepseek: 'DeepSeek',
  anthropic: 'Anthropic',
};

function ProviderOrderBar() {
  const [config, setConfig] = useState(null); // full PetConfig for PUT round-trip
  const [order, setOrder] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let mounted = true;
    apiPet
      .get()
      .then((cfg) => {
        if (!mounted) return;
        setConfig(cfg);
        // Persisted order first, then any unseen providers appended.
        const persisted = Array.isArray(cfg?.providers) ? cfg.providers : [];
        const merged = [...persisted];
        for (const p of ORDERABLE_PROVIDERS) {
          if (!merged.includes(p)) merged.push(p);
        }
        // Drop any persisted name that isn't in our known list (defensive).
        setOrder(merged.filter((p) => ORDERABLE_PROVIDERS.includes(p)));
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载 PetConfig 失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  function move(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= order.length) return;
    const next = order.slice();
    [next[idx], next[target]] = [next[target], next[idx]];
    setOrder(next);
    setNotice(null);
  }

  const dirty = config && JSON.stringify(order) !== JSON.stringify(config.providers);

  async function onSave() {
    if (!config) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      // Send the full PetConfig back with the new providers list.
      const next = await apiPet.put({ ...config, providers: order });
      setConfig(next);
      setNotice('优先级已保存');
    } catch (err) {
      setError(err?.detail || err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="a-panel" style={{ marginBottom: 14 }} data-testid="provider-order-bar">
      <div className="a-panel-head">
        <b>调用优先级</b>
        <span className="a-muted">宠物对话依次尝试各 provider;越靠前，优先级越高。</span>
      </div>
      <div className="a-panel-body">
        {loading && <div className="a-muted">加载中…</div>}
        {!loading && (
          <div style={orderListStyle} data-testid="provider-order-list">
            {order.map((name, idx) => (
              <div
                key={name}
                style={orderItemStyle}
                data-testid={`provider-order-${idx}`}
                data-name={name}
              >
                <span className="a-num" style={{ color: 'var(--acc)', fontSize: 11 }}>{idx + 1}</span>
                <span style={{ marginRight: 2 }}>{PROVIDER_LABELS[name] || name}</span>
                <button
                  type="button"
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0 || saving}
                  className="a-btn sm"
                  title="上移"
                  data-testid={`provider-up-${name}`}
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(idx, +1)}
                  disabled={idx === order.length - 1 || saving}
                  className="a-btn sm"
                  title="下移"
                  data-testid={`provider-down-${name}`}
                >
                  ↓
                </button>
              </div>
            ))}
          </div>
        )}
        {!loading && (
          <div style={orderActionsStyle}>
            {notice && <Notice>{notice}</Notice>}
            {error && <div className="a-error">{error}</div>}
            <span style={{ flex: 1 }} />
            <button
              type="button"
              onClick={onSave}
              disabled={!dirty || saving}
              className="a-btn primary"
              data-testid="provider-order-save"
            >
              {saving ? '保存中…' : '保存优先级'}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function GithubCard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState(null);

  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  async function onTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiIntegrations.test('github', { username, token });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err?.detail || err?.message || '测试失败' });
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    apiIntegrations
      .getGithub()
      .then((res) => {
        if (!mounted) return;
        setData(res);
        setUsername(res?.username || '');
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function onSave(e) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setSaving(true);
    try {
      const res = await apiIntegrations.putGithub({
        username: username.trim(),
        token,
      });
      setData(res);
      setToken('');
      setNotice('已保存，并已触发首次同步。');
    } catch (err) {
      setError(err?.detail || err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function onSync() {
    setNotice(null);
    setError(null);
    setSyncing(true);
    try {
      await apiIntegrations.syncGithub();
      const fresh = await apiIntegrations.getGithub();
      setData(fresh);
      setNotice('同步完成。');
    } catch (err) {
      setError(err?.detail || err?.message || '同步失败');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Card title="GitHub" subtitle="贡献图和仓库同步">
      {loading && <div className="a-muted">加载中…</div>}
      {!loading && (
        <>
          <StatusRow
            connected={Boolean(data?.username)}
            status={data?.last_status}
            lastAt={data?.last_synced_at}
            error={data?.last_error}
          />
          <form onSubmit={onSave} noValidate>
            <div className="a-field">
              <label htmlFor="gh-username">用户名</label>
              <input
                id="gh-username"
                className="a-input"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="octocat"
                required
              />
            </div>
            <div className="a-field">
              <label htmlFor="gh-token">访问令牌</label>
              <input
                id="gh-token"
                className="a-input mono"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={data?.username ? '已保存，重新输入可更新' : 'ghp_...'}
                autoComplete="new-password"
                required
              />
            </div>
            {notice && <Notice>{notice}</Notice>}
            {error && <div className="a-error">{error}</div>}
            {testResult && (
              <div
                className={testResult.ok ? undefined : 'a-error'}
                style={testResult.ok ? noticeStyle : null}
                data-testid="test-github-result"
                data-ok={testResult.ok ? 'true' : 'false'}
              >
                {testResult.ok ? '✓ 连接正常' : `✗ ${testResult.error || '失败'}`}
              </div>
            )}
            <div style={actionsStyle}>
              <button type="submit" disabled={saving || !token} className="a-btn primary">
                {saving ? '保存中…' : '保存'}
              </button>
              <button
                type="button"
                onClick={onTest}
                disabled={testing || !username || !token}
                className="a-btn"
                data-testid="test-github"
              >
                {testing ? '测试中…' : '测试连接'}
              </button>
              <button
                type="button"
                onClick={onSync}
                disabled={syncing || !data?.username}
                className="a-btn"
              >
                {syncing ? '同步中…' : '立即同步'}
              </button>
            </div>
          </form>
        </>
      )}
    </Card>
  );
}

function AnthropicCard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  async function onTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiIntegrations.test('anthropic', {
        api_key: apiKey,
        model: model.trim() || null,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err?.detail || err?.message || '测试失败' });
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    apiIntegrations
      .getAnthropic()
      .then((res) => {
        if (!mounted) return;
        setData(res);
        setModel(res?.model || '');
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function onSave(e) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setSaving(true);
    try {
      const res = await apiIntegrations.putAnthropic({
        api_key: apiKey,
        model: model.trim() || null,
      });
      setData(res);
      setApiKey('');
      setNotice('已保存并验证通过。');
    } catch (err) {
      setError(err?.detail || err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card title="Anthropic" subtitle="宠物对话主模型">
      {loading && <div className="a-muted">加载中…</div>}
      {!loading && (
        <>
          <StatusRow
            connected={Boolean(data?.model || data?.last_status === 'ok')}
            status={data?.last_status}
            error={data?.last_error}
          />
          <form onSubmit={onSave} noValidate>
            <div className="a-field">
              <label htmlFor="anthropic-key">API Key</label>
              <input
                id="anthropic-key"
                className="a-input mono"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={data?.model ? '已保存，重新输入可更新' : 'sk-ant-...'}
                autoComplete="new-password"
                required
              />
            </div>
            <div className="a-field">
              <label htmlFor="anthropic-model">模型（可选）</label>
              <input
                id="anthropic-model"
                className="a-input mono"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="claude-haiku-4-5-20251001"
              />
            </div>
            {notice && <Notice>{notice}</Notice>}
            {error && <div className="a-error">{error}</div>}
            {testResult && (
              <div
                className={testResult.ok ? undefined : 'a-error'}
                style={testResult.ok ? noticeStyle : null}
                data-testid="test-anthropic-result"
                data-ok={testResult.ok ? 'true' : 'false'}
              >
                {testResult.ok ? '✓ 连接正常' : `✗ ${testResult.error || '失败'}`}
              </div>
            )}
            <div style={actionsStyle}>
              <button type="submit" disabled={saving || !apiKey} className="a-btn primary">
                {saving ? '保存中…' : '保存'}
              </button>
              <button
                type="button"
                onClick={onTest}
                disabled={testing || !apiKey}
                className="a-btn"
                data-testid="test-anthropic"
              >
                {testing ? '测试中…' : '测试连接'}
              </button>
            </div>
          </form>
        </>
      )}
    </Card>
  );
}

function ProviderCard({ provider }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  const [token, setToken] = useState('');
  const [model, setModel] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  async function onTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiIntegrations.test(provider.name, {
        token,
        model: model.trim() || null,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, error: err?.detail || err?.message || '测试失败' });
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    apiIntegrations
      .getProvider(provider.name)
      .then((res) => {
        if (!mounted) return;
        setData(res);
        setModel(res?.model || '');
      })
      .catch((err) => {
        if (!mounted) return;
        setError(err?.detail || err?.message || '加载失败');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [provider.name]);

  async function onSave(e) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    setSaving(true);
    try {
      const res = await apiIntegrations.putProvider(provider.name, {
        token,
        model: model.trim() || null,
      });
      setData(res);
      setToken('');
      setModel(res?.model || model);
      setNotice('已保存并验证通过。');
    } catch (err) {
      setError(err?.detail || err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  }

  const missingRequiredModel = provider.modelRequired && !model.trim();

  return (
    <Card title={provider.title} subtitle={provider.subtitle}>
      {loading && <div className="a-muted">加载中…</div>}
      {!loading && (
        <>
          <StatusRow
            connected={Boolean(data?.configured)}
            status={data?.last_status}
            lastAt={data?.last_synced_at}
            error={data?.last_error}
          />
          <form onSubmit={onSave} noValidate>
            <div className="a-field">
              <label htmlFor={`${provider.name}-key`}>API Key</label>
              <input
                id={`${provider.name}-key`}
                className="a-input mono"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={data?.configured ? '已保存，重新输入可更新' : provider.tokenPlaceholder}
                autoComplete="new-password"
                required
              />
            </div>
            <div className="a-field">
              <label htmlFor={`${provider.name}-model`}>
                {provider.modelRequired ? '模型 / Endpoint ID' : '模型（可选）'}
              </label>
              <input
                id={`${provider.name}-model`}
                className="a-input mono"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={provider.modelPlaceholder}
                required={provider.modelRequired}
              />
              {provider.modelRequired && (
                <span className="hint">豆包需要填写火山方舟 Endpoint ID,不能使用默认模型。</span>
              )}
            </div>
            {notice && <Notice>{notice}</Notice>}
            {error && <div className="a-error">{error}</div>}
            {testResult && (
              <div
                className={testResult.ok ? undefined : 'a-error'}
                style={testResult.ok ? noticeStyle : null}
                data-testid={`test-${provider.name}-result`}
                data-ok={testResult.ok ? 'true' : 'false'}
              >
                {testResult.ok ? '✓ 连接正常' : `✗ ${testResult.error || '失败'}`}
              </div>
            )}
            <div style={actionsStyle}>
              <button
                type="submit"
                disabled={saving || !token || missingRequiredModel}
                className="a-btn primary"
              >
                {saving ? '保存中…' : '保存并验证'}
              </button>
              <button
                type="button"
                onClick={onTest}
                disabled={testing || !token || missingRequiredModel}
                className="a-btn"
                data-testid={`test-${provider.name}`}
              >
                {testing ? '测试中…' : '测试连接'}
              </button>
            </div>
          </form>
        </>
      )}
    </Card>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <section className="a-panel">
      <div className="a-panel-head">
        <b>{title}</b>
        {subtitle && <span className="a-muted">{subtitle}</span>}
      </div>
      <div className="a-panel-body">{children}</div>
    </section>
  );
}

function StatusRow({ connected, status, lastAt, error }) {
  const tone = error ? 'danger' : connected ? 'ok' : 'neutral';
  const label = error ? '异常' : connected ? '已配置' : '未配置';
  return (
    <div style={statusRowStyle}>
      <span className={`a-pill ${tone}`}><i />{label}</span>
      {status && (
        <span className="a-muted">
          状态 <span className="a-num">{status}</span>
        </span>
      )}
      {lastAt && (
        <span className="a-muted">
          上次同步 <span className="a-num">{fmtDate(lastAt)}</span>
        </span>
      )}
      {error && <span style={{ color: 'var(--red)', fontSize: 12 }}>{error}</span>}
    </div>
  );
}

// admin.css 还没有「成功/提示」条的公共类，先用令牌拼一个本地样式。
function Notice({ children }) {
  return <div style={noticeStyle}>{children}</div>;
}

function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return isoDateTime(iso);
  } catch {
    return iso;
  }
}

const gridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
  gap: 14,
};
const orderListStyle = { display: 'flex', flexWrap: 'wrap', gap: 8 };
const orderItemStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '4px 8px',
  background: 'var(--bg2)',
  border: '1px solid var(--line2)',
  borderRadius: 7,
  fontSize: 13,
};
const orderActionsStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  marginTop: 12,
  flexWrap: 'wrap',
};
const statusRowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  flexWrap: 'wrap',
  marginBottom: 14,
};
const actionsStyle = { display: 'flex', gap: 8, flexWrap: 'wrap' };
const noticeStyle = {
  fontSize: 12,
  color: 'var(--acc)',
  border: '1px solid rgba(87, 217, 147, 0.4)',
  background: 'var(--acc-dim)',
  padding: '8px 12px',
  borderRadius: 7,
  marginBottom: 14,
};
