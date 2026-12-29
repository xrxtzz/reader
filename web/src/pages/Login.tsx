import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';

export default function Login() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isReady = useAuthStore((state) => state.isReady);
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const login = useAuthStore((state) => state.login);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isReady) {
      void checkAuth();
    }
  }, [checkAuth, isReady]);

  if (isReady && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      await login(username, password);
    } catch (err) {
      const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status?: number }).status) : 0;
      if (status === 401) {
        setError('用户名或密码不正确');
      } else {
        setError(err instanceof Error ? err.message : '登录失败');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-panel">
        <div className="auth-copy">
          <div className="auth-copy-shade" aria-hidden="true" />
          <div className="brand-lockup auth-brand">
            <div className="brand-mark" aria-hidden="true">
              <span>XR</span>
            </div>
            <div className="brand-copy">
              <h1>登录你的阅读服务器</h1>
              <p>连接个人数字书馆，继续阅读、整理馆藏和处理导入任务。</p>
            </div>
          </div>

          <div className="auth-server-meta">
            <span>本地实例</span>
            <span>REST + OPDS</span>
            <span>私有内容</span>
          </div>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="auth-form-head">
            <h2>进入工作站</h2>
            <p>使用服务端账号登录。</p>
          </div>
          <label className="field">
            <span className="field-label">用户名</span>
            <input
              className="text-input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">密码</span>
            <input
              className="text-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {error ? <p className="form-error">{error}</p> : null}

          <button type="submit" className="button button-primary button-block" disabled={submitting}>
            {submitting ? '登录中…' : '登录'}
          </button>
        </form>
      </div>
    </div>
  );
}
