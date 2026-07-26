import { useEffect, useState } from 'react';
import { apiAccount } from '../../api/account.js';

export default function Account() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <TfaSection />
      <MagicLinkSection />
      <EmailSection />
      <NotifySection />
      <PasswordSection />
    </div>
  );
}

// --- 2FA ---------------------------------------------------------------------

function TfaSection() {
  // Phases: idle → setup-pending (qr shown) → enabled (after enable) → disabling
  const [phase, setPhase] = useState('idle');
  const [setup, setSetup] = useState(null); // { secret, otpauth_uri, qr_svg }
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(null); // string[]
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // Disable form
  const [disableCode, setDisableCode] = useState('');

  // Regenerate
  const [regenCode, setRegenCode] = useState('');

  async function onSetup() {
    setError(null);
    setBusy(true);
    try {
      const res = await apiAccount.setupTfa();
      setSetup(res);
      setPhase('setup-pending');
    } catch (err) {
      setError(err?.detail || err?.message || '设置失败');
    } finally {
      setBusy(false);
    }
  }

  async function onEnable(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiAccount.enableTfa(code.trim());
      setRecovery(res?.recovery_codes || []);
      setPhase('enabled');
      setCode('');
      setSetup(null);
    } catch (err) {
      setError(err?.detail || err?.message || '启用失败');
    } finally {
      setBusy(false);
    }
  }

  async function onDisable(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiAccount.disableTfa(disableCode.trim());
      setPhase('idle');
      setRecovery(null);
      setDisableCode('');
    } catch (err) {
      setError(err?.detail || err?.message || '停用失败');
    } finally {
      setBusy(false);
    }
  }

  async function onRegenerate(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiAccount.regenerateRecovery(regenCode.trim());
      setRecovery(res?.recovery_codes || []);
      setRegenCode('');
    } catch (err) {
      setError(err?.detail || err?.message || '重新生成失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="两步验证" subtitle="使用认证器应用生成 TOTP 验证码">
      {phase === 'idle' && (
        <div style={rowStyle}>
          <span className="a-muted">当前账号未启用两步验证。</span>
          <button type="button" onClick={onSetup} disabled={busy} className="a-btn primary">
            {busy ? '启动中…' : '设置两步验证'}
          </button>
        </div>
      )}

      {phase === 'setup-pending' && setup && (
        <div style={tfaSetupStyle}>
          <div style={qrShellStyle}>
            {/* qr_svg is server-rendered SVG markup for the otpauth URI. */}
            <div
              style={{ width: 144, height: 144, display: 'block' }}
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: setup.qr_svg }}
            />
          </div>
          <div>
            <div className="a-muted" style={{ marginBottom: 8 }}>
              使用认证器扫描二维码,或手动输入下面的密钥:
            </div>
            <code className="a-num" style={secretBoxStyle}>{setup.secret}</code>
            <form onSubmit={onEnable} style={{ maxWidth: 280, marginTop: 12 }} noValidate>
              <div className="a-field">
                <label htmlFor="tfa-enable-code">6 位验证码</label>
                <input
                  id="tfa-enable-code"
                  className="a-input a-num"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  required
                />
              </div>
              {error && <div className="a-error" style={{ marginBottom: 14 }}>{error}</div>}
              <div style={actionsStyle}>
                <button type="submit" disabled={busy || code.length !== 6} className="a-btn primary">
                  {busy ? '验证中…' : '验证并启用'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhase('idle');
                    setSetup(null);
                    setCode('');
                    setError(null);
                  }}
                  className="a-btn"
                >
                  取消
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {phase === 'enabled' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <span className="a-pill ok"><i />两步验证已启用</span>

          {recovery && recovery.length > 0 && (
            <div style={recoveryBoxStyle}>
              <div style={warnStyle}>
                请立即保存这些恢复码,每个恢复码只能使用一次。
              </div>
              <div style={recoveryGridStyle}>
                {recovery.map((c) => (
                  <code key={c} className="a-num" style={recoveryCodeStyle}>{c}</code>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRecovery(null)}
                className="a-btn sm"
                style={{ alignSelf: 'flex-start' }}
              >
                隐藏
              </button>
            </div>
          )}

          <div style={subSectionStyle}>
            <div style={subTitleStyle}>重新生成恢复码</div>
            <form onSubmit={onRegenerate} style={{ maxWidth: 280 }} noValidate>
              <div className="a-field">
                <label htmlFor="tfa-regen-code">当前 6 位验证码</label>
                <input
                  id="tfa-regen-code"
                  className="a-input a-num"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={regenCode}
                  onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
              <button
                type="submit"
                disabled={busy || regenCode.length !== 6}
                className="a-btn"
              >
                {busy ? '处理中…' : '重新生成'}
              </button>
            </form>
          </div>

          <div style={subSectionStyle}>
            <div style={{ ...subTitleStyle, color: 'var(--red)' }}>停用两步验证</div>
            <form onSubmit={onDisable} style={{ maxWidth: 280 }} noValidate>
              <div className="a-field">
                <label htmlFor="tfa-disable-code">当前 6 位验证码</label>
                <input
                  id="tfa-disable-code"
                  className="a-input a-num"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                  required
                />
              </div>
              <button
                type="submit"
                disabled={busy || disableCode.length !== 6}
                className="a-btn danger"
              >
                {busy ? '停用中…' : '停用两步验证'}
              </button>
            </form>
          </div>
          {error && <div className="a-error">{error}</div>}
        </div>
      )}
    </Card>
  );
}

// --- Magic link --------------------------------------------------------------

function MagicLinkSection() {
  const [enabled, setEnabled] = useState(null); // unknown until first toggle
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function onToggle(next) {
    setError(null);
    setBusy(true);
    try {
      const res = await apiAccount.setMagicLink(next);
      setEnabled(Boolean(res?.magic_link_enabled));
    } catch (err) {
      setError(err?.detail || err?.message || '切换失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="邮件登录链接" subtitle="发送一次性登录链接到邮箱">
      <div style={rowStyle}>
        <span className="a-muted">
          {enabled === null
            ? '点击按钮更新偏好,后端状态为最终准则。'
            : enabled
            ? '邮件登录链接已启用。'
            : '邮件登录链接已停用。'}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(true)}
            className={enabled === true ? 'a-btn primary' : 'a-btn'}
          >
            启用
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(false)}
            className={enabled === false ? 'a-btn primary' : 'a-btn'}
          >
            停用
          </button>
        </div>
      </div>
      {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
    </Card>
  );
}

// --- Notify (Task 43) -------------------------------------------------------

// Comment-notification preferences: master toggle + optional override
// address. Without this, owners had to set ADMIN_NOTIFY_EMAIL in .env and
// restart — now it's a runtime setting.
function NotifySection() {
  const [prefs, setPrefs] = useState(null); // null while loading
  const [override, setOverride] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [savedHint, setSavedHint] = useState(null);

  useEffect(() => {
    let alive = true;
    apiAccount.getNotifyPrefs()
      .then((res) => {
        if (!alive) return;
        setPrefs(res);
        setOverride(res?.notify_email || '');
      })
      .catch((e) => alive && setError(e?.detail || e?.message || '加载失败'));
    return () => { alive = false; };
  }, []);

  async function save(next) {
    setBusy(true);
    setError(null);
    setSavedHint(null);
    try {
      const res = await apiAccount.setNotifyPrefs({
        notify_comments: next.notify_comments,
        notify_email: next.notify_email,
      });
      setPrefs(res);
      setOverride(res?.notify_email || '');
      setSavedHint(res.effective_email
        ? `通知将发送到 ${res.effective_email}`
        : '通知已停用');
    } catch (e) {
      setError(e?.detail || e?.message || '保存失败');
    } finally {
      setBusy(false);
    }
  }

  if (prefs === null && error) {
    return (
      <Card title="评论邮件通知" subtitle="新评论时是否发送邮件提醒">
        <div className="a-error" data-testid="notify-error">{error}</div>
      </Card>
    );
  }
  if (prefs === null) {
    return (
      <Card title="评论邮件通知" subtitle="新评论时是否发送邮件提醒">
        <div className="a-muted">加载中…</div>
      </Card>
    );
  }

  return (
    <Card title="评论邮件通知" subtitle="新评论时是否发送邮件提醒">
      <div data-testid="notify-form">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <input
            type="checkbox"
            checked={prefs.notify_comments}
            disabled={busy}
            onChange={(e) =>
              save({ notify_comments: e.target.checked, notify_email: override })
            }
            data-testid="notify-master-toggle"
          />
          <span>新评论时发邮件给我</span>
        </label>
        <div className="a-field" style={{ maxWidth: 380 }}>
          <label htmlFor="notify-override">覆盖收件邮箱</label>
          <input
            id="notify-override"
            className="a-input"
            type="email"
            value={override}
            onChange={(e) => setOverride(e.target.value)}
            placeholder="alt@example.com"
            disabled={!prefs.notify_comments || busy}
            data-testid="notify-override-input"
          />
          <span className="hint">可选;留空则用登录邮箱或 .env 默认值。</span>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="a-btn primary"
            disabled={busy || !prefs.notify_comments}
            onClick={() => save({ notify_comments: prefs.notify_comments, notify_email: override })}
            data-testid="notify-save"
          >{busy ? '保存中…' : '保存'}</button>
          <span className="a-muted" data-testid="notify-effective">
            {prefs.effective_email
              ? `当前:${prefs.effective_email}`
              : '当前:通知已停用'}
          </span>
        </div>
        {savedHint && (
          <div style={{ ...successStyle, marginTop: 12 }} data-testid="notify-saved">{savedHint}</div>
        )}
        {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
      </div>
    </Card>
  );
}

// --- Password ---------------------------------------------------------------

// Task 28b: rotate the admin login email. Direct write (no magic-link
// confirmation in this revision); on success we ask the owner to log in
// again because the JWT still claims the old email — the access token
// keeps working for now but new logins use the new address.
function EmailSection() {
  const [current, setCurrent] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sentTo, setSentTo] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setSentTo(null);
    setBusy(true);
    try {
      // Task 28c: use the magic-link request flow. Backend mails a confirm
      // link to the new address; rotation only happens after the user
      // clicks it (validates they own the new mailbox).
      const res = await apiAccount.requestEmailChange(current, newEmail);
      setCurrent('');
      setSentTo(res?.to || newEmail);
      setNewEmail('');
    } catch (err) {
      setError(err?.detail || err?.message || '修改失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="登录邮箱" subtitle="修改用于后台登录的邮箱地址(通过新邮箱里的链接确认)">
      <form
        onSubmit={onSubmit}
        style={{ maxWidth: 380 }}
        data-testid="email-change-form"
      >
        <div className="a-field">
          <label htmlFor="email-change-current">当前密码</label>
          <input
            id="email-change-current"
            className="a-input"
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
            data-testid="email-change-current"
          />
        </div>
        <div className="a-field">
          <label htmlFor="email-change-new">新邮箱</label>
          <input
            id="email-change-new"
            className="a-input"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            required
            placeholder="new@example.com"
            data-testid="email-change-new"
          />
        </div>
        <button
          type="submit"
          className="a-btn primary"
          disabled={busy}
          data-testid="email-change-submit"
        >
          {busy ? '发送中…' : '发送确认邮件'}
        </button>
        {sentTo && (
          <div style={{ ...successStyle, marginTop: 12 }} data-testid="email-change-sent">
            ✓ 已发送确认链接到 {sentTo}。15 分钟内点开链接才会真正切换邮箱;
            在那之前现有登录仍然可用。
          </div>
        )}
        {error && (
          <div className="a-error" style={{ marginTop: 12 }} data-testid="email-change-error">
            {error}
          </div>
        )}
      </form>
    </Card>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next.length < 8) {
      setError('新密码至少需要 8 个字符');
      return;
    }
    if (next !== confirm) {
      setError('新密码和确认密码不一致');
      return;
    }
    if (next === current) {
      setError('新密码不能与当前密码相同');
      return;
    }
    setBusy(true);
    try {
      await apiAccount.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      setError(err?.detail || err?.message || '修改失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="密码" subtitle="修改当前账号密码">
      <form onSubmit={onSubmit} style={{ maxWidth: 380 }}>
        <div className="a-field">
          <label htmlFor="pw-current">当前密码</label>
          <input
            id="pw-current"
            className="a-input"
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="a-field">
          <label htmlFor="pw-next">新密码</label>
          <input
            id="pw-next"
            className="a-input"
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
          <span className="hint">至少 8 个字符。</span>
        </div>
        <div className="a-field">
          <label htmlFor="pw-confirm">确认新密码</label>
          <input
            id="pw-confirm"
            className="a-input"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
        <button type="submit" className="a-btn primary" disabled={busy}>
          {busy ? '保存中…' : '修改密码'}
        </button>
        {done && <div style={{ ...successStyle, marginTop: 12 }}>密码已修改</div>}
        {error && <div className="a-error" style={{ marginTop: 12 }}>{error}</div>}
      </form>
    </Card>
  );
}

// --- chrome ----------------------------------------------------------------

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

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
};
const actionsStyle = { display: 'flex', gap: 8, flexWrap: 'wrap' };
const subSectionStyle = { paddingTop: 14, borderTop: '1px dashed var(--line)' };
const subTitleStyle = { fontSize: 13, marginBottom: 10 };
const tfaSetupStyle = {
  display: 'grid',
  gridTemplateColumns: '160px 1fr',
  gap: 16,
  alignItems: 'flex-start',
};
const qrShellStyle = { background: '#fff', padding: 8, borderRadius: 7 };
const secretBoxStyle = {
  display: 'block',
  background: 'var(--bg0)',
  border: '1px solid var(--line)',
  borderRadius: 7,
  padding: '8px 12px',
  fontSize: 12,
  color: 'var(--acc)',
  wordBreak: 'break-all',
};
const recoveryBoxStyle = {
  border: '1px solid var(--line)',
  borderRadius: 7,
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  background: 'var(--bg0)',
};
const recoveryGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
  gap: 6,
};
const recoveryCodeStyle = {
  fontSize: 12,
  color: 'var(--acc)',
  background: 'var(--bg2)',
  border: '1px solid var(--line2)',
  padding: '4px 8px',
  borderRadius: 6,
  textAlign: 'center',
};
// admin.css 还没有「警示条」「成功条」的公共类,先用令牌拼本地样式。
const warnStyle = {
  fontSize: 12,
  color: 'var(--amber)',
  border: '1px solid rgba(229, 165, 75, 0.4)',
  background: 'var(--amber-dim)',
  padding: '8px 12px',
  borderRadius: 7,
};
const successStyle = {
  fontSize: 12,
  color: 'var(--acc)',
  border: '1px solid rgba(87, 217, 147, 0.4)',
  background: 'var(--acc-dim)',
  padding: '8px 12px',
  borderRadius: 7,
};
