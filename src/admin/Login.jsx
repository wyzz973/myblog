import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import './admin.css';

const RECOVERY_PATTERN = /^[a-z0-9]{4}-[a-z0-9]{4}$/i;
const TOTP_PATTERN = /^\d{6}$/;

export default function Login() {
  const { login, verifyTfa } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || '/admin/dashboard';

  // 'creds' = email + password; 'tfa' = TOTP / recovery challenge.
  const [step, setStep] = useState('creds');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const codeInputRef = useRef(null);

  useEffect(() => {
    if (step === 'tfa') codeInputRef.current?.focus();
  }, [step, useRecovery]);

  async function onSubmitCreds(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const resp = await login(email.trim(), password);
      if (resp?.tfa_required && resp?.challenge) {
        setChallenge(resp.challenge);
        setCode('');
        setUseRecovery(false);
        setStep('tfa');
        return;
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err?.detail || err?.message || '登录失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function onSubmitTfa(e) {
    e.preventDefault();
    setError(null);
    const trimmed = code.trim();
    if (useRecovery) {
      if (!RECOVERY_PATTERN.test(trimmed)) {
        setError('恢复码格式为 xxxx-xxxx(4 + 4 位字符)');
        return;
      }
    } else if (!TOTP_PATTERN.test(trimmed)) {
      setError('认证器验证码为 6 位数字');
      return;
    }
    setSubmitting(true);
    try {
      await verifyTfa(challenge, trimmed, email.trim());
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err?.detail || err?.message || '验证失败');
    } finally {
      setSubmitting(false);
    }
  }

  function backToCreds() {
    setStep('creds');
    setChallenge(null);
    setCode('');
    setUseRecovery(false);
    setError(null);
  }

  function toggleRecovery() {
    setUseRecovery((v) => !v);
    setCode('');
    setError(null);
  }

  return (
    <div className="admin-shell" style={shellStyle}>
      {step === 'creds' ? (
        <form className="a-panel" style={cardStyle} onSubmit={onSubmitCreds} noValidate>
          <div className="a-panel-head">
            <div style={brandRowStyle}>
              <span className="a-brand-dot" />
              <b>myblog</b>
            </div>
            <span className="a-muted">管理后台</span>
          </div>
          <div className="a-panel-body">
            <h2 style={titleStyle}>登录</h2>
            <p className="a-muted" style={subtitleStyle}>请输入管理员账号和密码继续。</p>

            <div className="a-field">
              <label htmlFor="login-email">邮箱</label>
              <input
                id="login-email"
                className="a-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                required
                placeholder="you@example.com"
              />
            </div>
            <div className="a-field">
              <label htmlFor="login-password">密码</label>
              <input
                id="login-password"
                className="a-input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
                placeholder="••••••••"
              />
            </div>

            {error && <div className="a-error" style={{ marginBottom: 14 }}>{error}</div>}

            <button type="submit" disabled={submitting} className="a-btn primary" style={wideBtnStyle}>
              {submitting ? '登录中…' : '登录'}
            </button>

            <div style={footerStyle}>
              <a href="/" className="a-muted">返回公开站点</a>
            </div>
          </div>
        </form>
      ) : (
        <form
          className="a-panel"
          style={cardStyle}
          onSubmit={onSubmitTfa}
          noValidate
          data-testid="tfa-form"
        >
          <div className="a-panel-head">
            <div style={brandRowStyle}>
              <span className="a-brand-dot" />
              <b>myblog</b>
            </div>
            <span className="a-muted">管理后台</span>
          </div>
          <div className="a-panel-body">
            <h2 style={titleStyle}>两步验证</h2>
            <p className="a-muted" style={subtitleStyle}>
              {useRecovery
                ? '粘贴一个恢复码(xxxx-xxxx)。'
                : '输入认证器应用里的 6 位验证码。'}
            </p>

            <div className="a-field">
              <label htmlFor="login-code">{useRecovery ? '恢复码' : '验证码'}</label>
              <input
                id="login-code"
                ref={codeInputRef}
                className="a-input a-num"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                inputMode={useRecovery ? 'text' : 'numeric'}
                maxLength={useRecovery ? 9 : 6}
                required
                style={{ letterSpacing: '0.4em', textAlign: 'center', fontSize: 16 }}
                placeholder={useRecovery ? 'abcd-efgh' : '••••••'}
              />
            </div>

            {error && <div className="a-error" style={{ marginBottom: 14 }}>{error}</div>}

            <button type="submit" disabled={submitting} className="a-btn primary" style={wideBtnStyle}>
              {submitting ? '验证中…' : '验证'}
            </button>

            <div style={linksRowStyle}>
              <button type="button" onClick={toggleRecovery} className="a-btn ghost sm">
                {useRecovery ? '改用认证器' : '改用恢复码'}
              </button>
              <button type="button" onClick={backToCreds} className="a-btn ghost sm">
                ← 返回
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}

// Login 不在 Layout 的 grid 里，借 .admin-shell 拿到令牌和无衬线字体,
// 再用内联布局把它从 grid 改成居中的单列。
const shellStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
};
const cardStyle = { width: '100%', maxWidth: 400 };
const brandRowStyle = { display: 'flex', alignItems: 'center', gap: 9 };
const titleStyle = { fontSize: 20, fontWeight: 600, margin: 0 };
const subtitleStyle = { margin: '4px 0 18px' };
const wideBtnStyle = { width: '100%', justifyContent: 'center' };
const footerStyle = { marginTop: 14, textAlign: 'center' };
const linksRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  marginTop: 12,
};
