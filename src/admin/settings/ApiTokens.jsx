import { useEffect, useState } from 'react';
import { apiTokens } from '../../api/apiTokens.js';
import { useConfirm } from '../ui/UIProvider.jsx';
import { fmtDate as isoDate, fmtDateTime as isoDateTime } from '../dates.js';

export default function ApiTokens() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [name, setName] = useState('');
  const [scope, setScope] = useState('read');
  const [creating, setCreating] = useState(false);

  const [secret, setSecret] = useState(null); // ApiTokenCreateResponse on success
  const [revokingId, setRevokingId] = useState(null);
  const [usageOpenId, setUsageOpenId] = useState(null); // id of expanded usage row
  const [usageRows, setUsageRows] = useState({});       // id → list[ApiTokenUsageItem] | null while loading
  const [usageError, setUsageError] = useState({});      // id → string (error detail)
  const confirm = useConfirm();

  async function refresh() {
    setLoading(true);
    try {
      const list = await apiTokens.list();
      setRows(list);
      setError(null);
    } catch (err) {
      setError(err?.detail || err?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    apiTokens
      .list()
      .then((list) => {
        if (!mounted) return;
        setRows(list);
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

  async function onCreate(e) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await apiTokens.create({ name: name.trim(), scope });
      setSecret(res);
      setName('');
      setScope('read');
      await refresh();
    } catch (err) {
      setError(err?.detail || err?.message || '创建失败');
    } finally {
      setCreating(false);
    }
  }

  async function toggleUsage(id) {
    if (usageOpenId === id) {
      setUsageOpenId(null);
      return;
    }
    setUsageOpenId(id);
    if (usageRows[id]) return; // cached
    setUsageRows((prev) => ({ ...prev, [id]: null }));
    setUsageError((prev) => ({ ...prev, [id]: null }));
    try {
      const list = await apiTokens.usage(id, 50);
      setUsageRows((prev) => ({ ...prev, [id]: list }));
    } catch (err) {
      setUsageError((prev) => ({
        ...prev,
        [id]: err?.detail || err?.message || '加载调用记录失败',
      }));
      setUsageRows((prev) => ({ ...prev, [id]: [] }));
    }
  }

  async function onRevoke(id) {
    const ok = await confirm({
      title: '吊销 token',
      message: `确定吊销 token #${id} 吗？此操作不可撤销。`,
      confirmLabel: '吊销',
      destructive: true,
    });
    if (!ok) return;
    setRevokingId(id);
    setError(null);
    try {
      await apiTokens.remove(id);
      await refresh();
    } catch (err) {
      setError(err?.detail || err?.message || '吊销失败');
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div>
      <section className="a-panel" style={{ marginBottom: 14 }}>
        <div className="a-panel-head">
          <b>已有令牌</b>
          {rows && <span className="a-muted a-num">{rows.length}</span>}
        </div>
        {loading && <div className="a-empty">加载中…</div>}
        {error && !loading && (
          <div className="a-panel-body"><div className="a-error">{error}</div></div>
        )}
        {!loading && rows && rows.length === 0 && (
          <div className="a-empty">还没有创建任何令牌。</div>
        )}
        {!loading && rows && rows.length > 0 && (
          <table className="a-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>权限</th>
                <th>创建时间</th>
                <th>最近使用</th>
                <th className="c-num">调用次数</th>
                <th>状态</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.flatMap((t) => {
                const revoked = Boolean(t.revoked_at);
                const isOpen = usageOpenId === t.id;
                const usageList = usageRows[t.id];
                const tokenRow = (
                  <tr key={`row-${t.id}`}>
                    <td>{t.name}</td>
                    <td>
                      <span className={`a-pill ${t.scope === 'write' ? 'ok' : 'neutral'}`}>
                        <i />{t.scope}
                      </span>
                    </td>
                    <td className="a-num">{fmtDate(t.created_at)}</td>
                    <td className="a-num">{t.last_used_at ? fmtDate(t.last_used_at) : '—'}</td>
                    <td className="c-num a-num" data-testid={`api-token-usage-${t.id}`}>
                      {Number(t.usage_count || 0).toLocaleString()}
                    </td>
                    <td>
                      {revoked ? (
                        <span className="a-muted">已吊销</span>
                      ) : (
                        <span style={{ color: 'var(--acc)', fontSize: 12 }}>活动</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => toggleUsage(t.id)}
                        className="a-btn sm"
                        data-testid={`api-token-usage-toggle-${t.id}`}
                        aria-expanded={isOpen}
                      >
                        {isOpen ? '收起' : '查看记录'}
                      </button>
                      {!revoked && (
                        <button
                          type="button"
                          onClick={() => onRevoke(t.id)}
                          disabled={revokingId === t.id}
                          className="a-btn danger sm"
                          style={{ marginLeft: 6 }}
                        >
                          {revokingId === t.id ? '吊销中…' : '吊销'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
                if (!isOpen) return [tokenRow];
                return [
                  tokenRow,
                  <tr key={`usage-${t.id}`}>
                    <td colSpan={7} style={usageCellStyle} data-testid={`api-token-usage-panel-${t.id}`}>
                      {usageList === null && <div className="a-muted">加载中…</div>}
                      {usageList && usageError[t.id] && (
                        <div className="a-error">{usageError[t.id]}</div>
                      )}
                      {usageList && !usageError[t.id] && usageList.length === 0 && (
                        <div className="a-muted">该 token 还没有任何调用记录。</div>
                      )}
                      {usageList && usageList.length > 0 && (
                        <table className="a-table">
                          <thead>
                            <tr>
                              <th>时间</th>
                              <th>方法</th>
                              <th>路径</th>
                            </tr>
                          </thead>
                          <tbody>
                            {usageList.map((u, i) => (
                              <tr key={i} data-testid={`api-token-usage-row-${t.id}-${i}`}>
                                <td className="a-num">{fmtDate(u.used_at)}</td>
                                <td className="a-num">{u.method}</td>
                                <td className="a-num">{u.path}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="a-panel">
        <div className="a-panel-head">
          <b>创建令牌</b>
        </div>
        <div className="a-panel-body">
          <form onSubmit={onCreate} style={{ maxWidth: 360 }} noValidate>
            <div className="a-field">
              <label htmlFor="token-name">名称</label>
              <input
                id="token-name"
                className="a-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ci-deploy"
                required
              />
              <span className="hint">用于分辨令牌用途，例如某台机器或某个脚本。</span>
            </div>
            <div className="a-field">
              <label htmlFor="token-scope">权限</label>
              <select
                id="token-scope"
                className="a-select"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="read">read(只读)</option>
                <option value="write">write(读写)</option>
              </select>
            </div>
            <button type="submit" disabled={creating || !name.trim()} className="a-btn primary">
              {creating ? '创建中…' : '创建'}
            </button>
          </form>
        </div>
      </section>

      {secret && <SecretModal secret={secret} onClose={() => setSecret(null)} />}
    </div>
  );
}

function SecretModal({ secret, onClose }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(secret.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard might be unavailable in non-https — user can copy manually */
    }
  }

  return (
    <div style={modalShellStyle} role="dialog" aria-modal="true">
      <div className="a-panel" style={modalStyle}>
        <div className="a-panel-head">
          <b>令牌已创建</b>
          <button type="button" onClick={onClose} className="a-btn ghost sm">×</button>
        </div>
        <div className="a-panel-body">
          <div style={warnStyle}>
            密钥只会显示这一次，请立即复制保存。
          </div>
          <div style={kvStyle}>
            <span className="a-muted">名称</span>
            <span>{secret.name}</span>
          </div>
          <div style={kvStyle}>
            <span className="a-muted">权限</span>
            <span className="a-num">{secret.scope}</span>
          </div>
          <div style={tokenBoxStyle}>
            <code className="a-num" style={tokenCodeStyle}>{secret.token}</code>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="button" onClick={onCopy} className="a-btn primary">
              {copied ? '已复制 ✓' : '复制令牌'}
            </button>
            <button type="button" onClick={onClose} className="a-btn">
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return isoDateTime(iso);
  } catch {
    return iso;
  }
}

const usageCellStyle = { background: 'var(--bg0)', padding: '10px 14px' };
const modalShellStyle = {
  position: 'fixed',
  inset: 0,
  background: 'color-mix(in oklab, #000 68%, transparent)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  zIndex: 50,
};
const modalStyle = { width: '100%', maxWidth: 520 };
const warnStyle = {
  fontSize: 12,
  color: 'var(--amber)',
  border: '1px solid rgba(229, 165, 75, 0.4)',
  background: 'var(--amber-dim)',
  padding: '8px 12px',
  borderRadius: 7,
  marginBottom: 14,
};
const kvStyle = { display: 'grid', gridTemplateColumns: '72px 1fr', gap: 10, fontSize: 13, padding: '3px 0' };
const tokenBoxStyle = {
  background: 'var(--bg0)',
  border: '1px solid var(--line)',
  borderRadius: 7,
  padding: '10px 12px',
  overflowX: 'auto',
  marginTop: 10,
};
const tokenCodeStyle = { fontSize: 12, color: 'var(--acc)', wordBreak: 'break-all', whiteSpace: 'pre-wrap' };
