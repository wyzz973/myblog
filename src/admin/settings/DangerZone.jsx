import { useEffect, useRef, useState } from 'react';
import { apiDanger } from '../../api/danger.js';
import { fmtDateTime as isoDateTime } from '../dates.js';

export default function DangerZone() {
  const [status, setStatus] = useState(null);
  const [statusErr, setStatusErr] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);

  async function refreshStatus() {
    try {
      const s = await apiDanger.status();
      setStatus(s);
      setStatusErr(null);
    } catch (err) {
      setStatusErr(err?.detail || err?.message || '加载状态失败');
    } finally {
      setStatusLoading(false);
    }
  }

  useEffect(() => {
    refreshStatus();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <header style={bannerStyle}>
        <span className="a-pill danger"><i />危险操作</span>
        <span className="a-muted">
          高风险操作。大部分操作需要输入账号密码，并按 IP 限制每小时 1 次。
        </span>
      </header>

      {statusLoading && <div className="a-muted">正在加载状态…</div>}
      {statusErr && !statusLoading && <div className="a-error">{statusErr}</div>}

      <ExportSection />
      <ImportSection />
      <DeleteSection
        status={status}
        onChange={refreshStatus}
      />
    </div>
  );
}

// --- Export ------------------------------------------------------------------

function ExportSection() {
  const [jobs, setJobs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [password, setPassword] = useState('');
  const [requesting, setRequesting] = useState(false);

  // Active job we're polling
  const [activeId, setActiveId] = useState(null);
  const pollRef = useRef(null);

  async function refresh() {
    try {
      const list = await apiDanger.listExports();
      setJobs(list);
      setError(null);
    } catch (err) {
      setError(err?.detail || err?.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  function startPoll(jobId) {
    if (pollRef.current) clearInterval(pollRef.current);
    setActiveId(jobId);
    pollRef.current = setInterval(async () => {
      try {
        const r = await apiDanger.getExport(jobId);
        setJobs((prev) => {
          if (!prev) return prev;
          const idx = prev.findIndex((j) => j.id === jobId);
          if (idx === -1) return [r, ...prev];
          const next = prev.slice();
          next[idx] = r;
          return next;
        });
        if (r.status === 'done' || r.status === 'failed') {
          clearInterval(pollRef.current);
          pollRef.current = null;
          setActiveId(null);
        }
      } catch {
        /* keep polling — transient errors recover */
      }
    }, 2000);
  }

  async function onRequest(e) {
    e.preventDefault();
    setError(null);
    setRequesting(true);
    try {
      const res = await apiDanger.requestExport(password);
      setPassword('');
      await refresh();
      if (res?.job_id) startPoll(res.job_id);
    } catch (err) {
      setError(err?.detail || err?.message || '导出失败');
    } finally {
      setRequesting(false);
    }
  }

  async function onDownload(jobId) {
    try {
      const blob = await apiDanger.downloadExport(jobId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `myblog-export-${jobId}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err?.detail || err?.message || '下载失败');
    }
  }

  return (
    <Section title="导出站点" subtitle="生成包含全部数据的 zip 快照">
      <form onSubmit={onRequest} style={{ maxWidth: 360 }} noValidate>
        <div className="a-field">
          <label htmlFor="export-password">账号密码</label>
          <input
            id="export-password"
            className="a-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>
        <button
          type="submit"
          disabled={requesting || !password}
          className="a-btn danger"
        >
          {requesting ? '请求中…' : '请求导出'}
        </button>
        {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
      </form>

      <hr className="a-divider" />

      <div className="a-muted" style={{ marginBottom: 10 }}>最近任务</div>
      {loading && <div className="a-muted">加载中…</div>}
      {!loading && (!jobs || jobs.length === 0) && (
        <div className="a-empty">暂无导出任务。</div>
      )}
      {!loading && jobs && jobs.length > 0 && (
        <table className="a-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>状态</th>
              <th>请求时间</th>
              <th>完成时间</th>
              <th>大小</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td>
                  <code className="a-num" title={j.id}>{j.id.slice(0, 10)}…</code>
                </td>
                <td>
                  <StatusPill status={j.status} polling={activeId === j.id} />
                </td>
                <td className="a-num">{fmtDate(j.created_at)}</td>
                <td className="a-num">{j.completed_at ? fmtDate(j.completed_at) : '—'}</td>
                <td className="a-num">{j.file_size ? fmtBytes(j.file_size) : '—'}</td>
                <td style={{ textAlign: 'right' }}>
                  {j.status === 'done' && (
                    <button
                      type="button"
                      onClick={() => onDownload(j.id)}
                      className="a-btn sm"
                    >
                      下载
                    </button>
                  )}
                  {j.status === 'failed' && j.error && (
                    <span style={{ color: 'var(--red)', fontSize: 12 }} title={j.error}>
                      失败
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}

// --- Import ------------------------------------------------------------------

function ImportSection() {
  const [file, setFile] = useState(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function actuallyImport() {
    setConfirmOpen(false);
    setError(null);
    setBusy(true);
    try {
      const res = await apiDanger.importSite({ file, password });
      setResult(res);
      setFile(null);
      setPassword('');
    } catch (err) {
      setError(err?.detail || err?.message || '导入失败');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!file || !password) return;
    setConfirmOpen(true);
  }

  return (
    <Section title="导入站点" subtitle="从 zip 导出恢复，会替换当前数据">
      <form onSubmit={onSubmit} style={{ maxWidth: 360 }} noValidate>
        <div className="a-field">
          <label htmlFor="import-file">导出 zip 文件</label>
          <input
            id="import-file"
            className="a-input"
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            required
          />
        </div>
        <div className="a-field">
          <label htmlFor="import-password">账号密码</label>
          <input
            id="import-password"
            className="a-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>
        <button
          type="submit"
          disabled={busy || !file || !password}
          className="a-btn danger"
        >
          {busy ? '导入中…' : '导入 zip'}
        </button>
        {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
        {result && (
          <div style={{ ...noticeStyle, marginTop: 12 }}>
            导入完成:{result.tables_imported} 张表、{result.posts_imported} 篇文章、{' '}
            {result.media_imported} 个媒体文件。
          </div>
        )}
      </form>

      {confirmOpen && (
        <ConfirmModal
          title="确认导入"
          body="这会用 zip 内容替换当前全部站点数据，且不可恢复。确定继续?"
          confirmLabel="确认替换站点"
          onConfirm={actuallyImport}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </Section>
  );
}

// --- Delete Site -------------------------------------------------------------

function DeleteSection({ status, onChange }) {
  const [password, setPassword] = useState('');
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);

  const pendingAt = status?.pending_delete_at;
  const daysRem = status?.days_remaining;

  async function actuallyDelete() {
    setConfirmOpen(false);
    setError(null);
    setBusy(true);
    try {
      await apiDanger.scheduleDelete({ password, handle: handle.trim() });
      setPassword('');
      setHandle('');
      await onChange();
    } catch (err) {
      setError(err?.detail || err?.message || '删除失败');
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!password || !handle.trim()) return;
    setConfirmOpen(true);
  }

  async function onCancel() {
    setError(null);
    setCancelBusy(true);
    try {
      await apiDanger.cancelDelete();
      await onChange();
    } catch (err) {
      setError(err?.detail || err?.message || '取消失败');
    } finally {
      setCancelBusy(false);
    }
  }

  if (pendingAt) {
    return (
      <Section title="删除站点" subtitle="站点删除已进入排程">
        <div style={scheduledBoxStyle}>
          <span className="a-pill danger"><i />站点删除已排程</span>
          <div className="a-muted">
            排程时间 <span className="a-num" style={{ color: 'var(--ink)' }}>{fmtDate(pendingAt)}</span>
          </div>
          {daysRem != null && (
            <div className="a-muted">
              剩余天数 <span className="a-num" style={{ color: 'var(--acc)' }}>{daysRem}</span>
            </div>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelBusy}
            className="a-btn primary"
            style={{ alignSelf: 'flex-start' }}
          >
            {cancelBusy ? '取消中…' : '取消删除'}
          </button>
          {error && <div className="a-error">{error}</div>}
        </div>
      </Section>
    );
  }

  return (
    <Section title="删除站点" subtitle="排程 7 天宽限期后的永久删除">
      <form onSubmit={onSubmit} style={{ maxWidth: 360 }} noValidate>
        <div className="a-field">
          <label htmlFor="delete-password">账号密码</label>
          <input
            id="delete-password"
            className="a-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>
        <div className="a-field">
          <label htmlFor="delete-handle">输入站点标识以确认</label>
          <input
            id="delete-handle"
            className="a-input mono"
            type="text"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="my-site-handle"
            required
          />
        </div>
        <button
          type="submit"
          disabled={busy || !password || !handle.trim()}
          className="a-btn danger"
        >
          {busy ? '排程中…' : '排程删除'}
        </button>
        {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
      </form>

      {confirmOpen && (
        <ConfirmModal
          title="确认删除站点"
          body={`确定排程删除「${handle}」?数据永久删除前有 7 天可取消。`}
          confirmLabel="确认排程删除"
          onConfirm={actuallyDelete}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </Section>
  );
}

// --- chrome -----------------------------------------------------------------

function Section({ title, subtitle, children }) {
  return (
    <section className="a-panel" style={dangerPanelStyle}>
      <div className="a-panel-head">
        <b style={{ color: 'var(--red)' }}>{title}</b>
        {subtitle && <span className="a-muted">{subtitle}</span>}
      </div>
      <div className="a-panel-body">{children}</div>
    </section>
  );
}

function StatusPill({ status, polling }) {
  const tone = { pending: 'neutral', running: 'sched', done: 'ok', failed: 'danger' }[status] || 'neutral';
  return (
    <span className={`a-pill ${tone}`}>
      <i />{statusLabel(status)}{polling ? ' …' : ''}
    </span>
  );
}

function statusLabel(status) {
  const labels = {
    pending: '等待中',
    running: '运行中',
    done: '已完成',
    failed: '失败',
  };
  return labels[status] || status;
}

function ConfirmModal({ title, body, confirmLabel, onConfirm, onCancel }) {
  return (
    <div style={modalShellStyle} role="dialog" aria-modal="true">
      <div className="a-panel" style={{ ...modalStyle, ...dangerPanelStyle }}>
        <div className="a-panel-head">
          <b style={{ color: 'var(--red)' }}>{title}</b>
          <button type="button" onClick={onCancel} className="a-btn ghost sm">×</button>
        </div>
        <div className="a-panel-body">
          <div style={{ marginBottom: 14 }}>{body}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={onConfirm} className="a-btn danger">
              {confirmLabel}
            </button>
            <button type="button" onClick={onCancel} className="a-btn">
              取消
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

function fmtBytes(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

// 危险区统一用红色描边区分于普通面板。
const dangerPanelStyle = { borderColor: 'rgba(224, 108, 85, 0.4)' };
const bannerStyle = {
  display: 'flex',
  gap: 12,
  alignItems: 'center',
  flexWrap: 'wrap',
  padding: '12px 16px',
  border: '1px solid rgba(224, 108, 85, 0.4)',
  borderRadius: 10,
  background: 'var(--red-dim)',
};
const scheduledBoxStyle = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 10,
  padding: 14,
  border: '1px solid rgba(224, 108, 85, 0.4)',
  borderRadius: 7,
  background: 'var(--red-dim)',
};
// admin.css 还没有「成功/提示」条的公共类，先用令牌拼一个本地样式。
const noticeStyle = {
  fontSize: 12,
  color: 'var(--acc)',
  border: '1px solid rgba(87, 217, 147, 0.4)',
  background: 'var(--acc-dim)',
  padding: '8px 12px',
  borderRadius: 7,
};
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
const modalStyle = { width: '100%', maxWidth: 480 };
