import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import './admin.css';

const RECOVERY_PATTERN = /^[a-z0-9]{4}-[a-z0-9]{4}$/i;
const TOTP_PATTERN = /^\d{6}$/;

// 只服务登录页的两条动效:卡片入场(复用 admin.css 的 a-pop-in)和失败
// 时的水平抖动。写在组件里而不是 admin.css,是因为 lg-shake 全站只有这
// 一个用处。reduced-motion 下两条都关掉,错误只剩红字,卡片不动。
const LOGIN_MOTION_CSS = `
@keyframes lg-shake {
  0%, 100% { transform: translateX(0); }
  15% { transform: translateX(-4px); }
  35% { transform: translateX(4px); }
  55% { transform: translateX(-3px); }
  75% { transform: translateX(2px); }
}
.lg-card { animation: a-pop-in 280ms cubic-bezier(0.2, 0.7, 0.3, 1) both; }
.lg-card[data-shake='true'] {
  animation: lg-shake 300ms cubic-bezier(0.36, 0.07, 0.19, 0.97);
}
.lg-body { animation: a-fade-up 220ms cubic-bezier(0.2, 0.7, 0.3, 1) both; }
@media (prefers-reduced-motion: reduce) {
  .lg-card, .lg-card[data-shake='true'], .lg-body { animation: none !important; }
}
`;

export default function Login() {
  const { login, verifyTfa } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || '/admin/dashboard';

  // 'creds' = email + password; 'tfa' = TOTP / recovery challenge.
  const [step, setStep] = useState('creds');
  const isTfa = step === 'tfa';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  // 每次失败自增,驱动一次抖动;宠物脸在任意输入框聚焦时睁眼。
  const [shakeNonce, setShakeNonce] = useState(0);
  const [awake, setAwake] = useState(false);

  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const codeInputRef = useRef(null);
  const cardRef = useRef(null);

  useEffect(() => {
    if (isTfa) codeInputRef.current?.focus();
  }, [isTfa, useRecovery]);

  // 连续失败要能重放同一条动画:先摘掉属性、强制一次回流,再挂回去。
  useEffect(() => {
    const el = cardRef.current;
    if (!shakeNonce || !el) return;
    el.removeAttribute('data-shake');
    void el.offsetWidth;
    el.dataset.shake = 'true';
  }, [shakeNonce]);

  function fail(message) {
    setError(message);
    setShakeNonce((n) => n + 1);
  }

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
      fail(err?.detail || err?.message || '登录失败');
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
        fail('恢复码格式为 xxxx-xxxx(4 + 4 位字符)');
        return;
      }
    } else if (!TOTP_PATTERN.test(trimmed)) {
      fail('认证器验证码为 6 位数字');
      return;
    }
    setSubmitting(true);
    try {
      await verifyTfa(challenge, trimmed, email.trim());
      navigate(redirectTo, { replace: true });
    } catch (err) {
      fail(err?.detail || err?.message || '验证失败');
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

  const wake = {
    onFocus: () => setAwake(true),
    onBlur: () => setAwake(false),
  };

  return (
    <div className="admin-shell" style={shellStyle}>
      <style data-testid="login-motion-css">{LOGIN_MOTION_CSS}</style>

      <form
        ref={cardRef}
        className="a-panel lg-card"
        style={cardStyle}
        onSubmit={isTfa ? onSubmitTfa : onSubmitCreds}
        noValidate
        data-testid={isTfa ? 'tfa-form' : 'login-form'}
      >
        <div style={brandBlockStyle}>
          <div style={brandRowStyle}>
            <span className="a-brand-dot" />
            <b style={brandNameStyle}>myblog</b>
          </div>
          <span className="a-num" style={petStyle} data-testid="login-pet" aria-hidden="true">
            {awake ? '( o.o )' : '( -.- )'}
          </span>
        </div>

        {/* key={step} 让换步时正文重放一次 fade-up,卡片本身不动。 */}
        <div key={step} className="lg-body" style={bodyStyle}>
          <h2 style={titleStyle}>{isTfa ? '两步验证' : '登录'}</h2>
          <p className="a-muted" style={subtitleStyle}>
            {!isTfa
              ? '管理后台 · 输入账号与密码继续。'
              : useRecovery
                ? '粘贴一个恢复码(xxxx-xxxx)。'
                : '输入认证器应用里的 6 位验证码。'}
          </p>

          {isTfa ? (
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
                style={useRecovery ? recoveryInputStyle : codeInputStyle}
                placeholder={useRecovery ? 'abcd-efgh' : '••••••'}
                {...wake}
              />
            </div>
          ) : (
            <>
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
                  {...wake}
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
                  {...wake}
                />
              </div>
            </>
          )}

          {error && (
            <div className="a-error" style={errorStyle} role="alert">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="a-btn primary" style={wideBtnStyle}>
            {isTfa ? (submitting ? '验证中…' : '验证') : submitting ? '登录中…' : '登录'}
          </button>

          {isTfa ? (
            <div style={linksRowStyle}>
              <button type="button" onClick={toggleRecovery} className="a-btn ghost sm">
                {useRecovery ? '改用认证器' : '改用恢复码'}
              </button>
              <button type="button" onClick={backToCreds} className="a-btn ghost sm">
                ← 返回
              </button>
            </div>
          ) : (
            <div style={footerStyle}>
              <a href="/" className="a-muted">
                返回公开站点
              </a>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}

// Login 不在 Layout 的 grid 里，借 .admin-shell 拿到令牌和无衬线字体,
// 再用内联布局把它从 grid 改成居中的单列。
const shellStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '24px 16px',
};
const cardStyle = {
  width: '100%',
  maxWidth: 360,
  boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
};
const brandBlockStyle = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 12,
  padding: '28px 24px 0',
};
const brandRowStyle = { display: 'flex', alignItems: 'center', gap: 9 };
const brandNameStyle = { fontSize: 14, fontWeight: 600 };
const petStyle = {
  fontSize: 15,
  color: 'var(--acc)',
  letterSpacing: '0.06em',
  lineHeight: 1.2,
};
const bodyStyle = { padding: '20px 24px 24px' };
const titleStyle = { fontSize: 17, fontWeight: 600, margin: 0, textAlign: 'center' };
const subtitleStyle = { margin: '5px 0 20px', textAlign: 'center' };
// 验证码是这页唯一该用 mono 的地方:字距拉开到 0.3em,再用同量 text-indent
// 抵消末位字符右侧的空隙,否则居中会整体偏右。
const codeInputStyle = {
  textAlign: 'center',
  fontSize: 20,
  padding: '11px 12px',
  letterSpacing: '0.3em',
  textIndent: '0.3em',
};
const recoveryInputStyle = {
  textAlign: 'center',
  fontSize: 17,
  padding: '11px 12px',
  letterSpacing: '0.16em',
  textIndent: '0.16em',
};
const errorStyle = { marginBottom: 14 };
const wideBtnStyle = { width: '100%', justifyContent: 'center' };
const footerStyle = {
  marginTop: 16,
  paddingTop: 14,
  borderTop: '1px solid var(--line)',
  textAlign: 'center',
};
const linksRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 8,
  marginTop: 16,
  paddingTop: 12,
  borderTop: '1px solid var(--line)',
};
