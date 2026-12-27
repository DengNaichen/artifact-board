const AUTH_ERRORS: Record<string, string> = {
  google_denied: '已取消 Google 授权登录。',
  invalid_state: '登录会话已失效，请重新点击登录。',
  unverified_email: 'Google 账号邮箱未完成验证，无法登录。',
  token_exchange_failed: 'Google 授权校验失败，请重试。',
  userinfo_failed: '无法读取 Google 账号信息，请重试。',
};

export function SignIn({ googleEnabled }: { googleEnabled: boolean }) {
  const params = new URLSearchParams(window.location.search),
    authErr = params.get('auth_error'),
    email = params.get('email');
  const authMsg =
    authErr === 'not_allowed'
      ? email
        ? `账号 ${email} 不在访问白名单内，请切换账号或联系管理员开通。`
        : '当前 Google 账号不在访问白名单内，请切换账号或联系管理员开通。'
      : authErr
        ? (AUTH_ERRORS[authErr] ?? '登录失败，请重试。')
        : null;
  params.delete('auth_error');
  params.delete('email');
  const qs = params.toString(),
    href = `/auth/google/start?next=${encodeURIComponent(`${window.location.pathname}${qs ? `?${qs}` : ''}`)}`;
  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-head">
          <div className="auth-title">Artifact Board</div>
          <div className="auth-sub">使用授权白名单内的账号登录协作看板</div>
        </div>
        {authMsg && (
          <div className="auth-notice" role="alert">
            {authMsg}
          </div>
        )}
        {googleEnabled ? (
          <a className="btn-accent auth-google-btn" href={href}>
            使用 Google 账号登录
          </a>
        ) : (
          <p className="auth-notice">此实例尚未配置 Google 登录。</p>
        )}
      </div>
    </div>
  );
}
