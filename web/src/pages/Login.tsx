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
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-panel">
        <div className="auth-copy">
          <div className="brand-lockup auth-brand">
            <div className="brand-mark" aria-hidden="true">
              <span>XR</span>
            </div>
            <div className="brand-copy">
              <p className="eyebrow">Self-hosted reading service</p>
              <h1>Sign in to your reading workstation</h1>
              <p>
                A calmer web surface for personal books, manga, and papers. Reading stays focused; ingest and runtime
                operations stay legible.
              </p>
            </div>
          </div>

          <div className="auth-principles">
            <div className="auth-principle">
              <h2>Quiet</h2>
              <p>Paper-toned surfaces, readable typography, and low-noise navigation.</p>
            </div>
            <div className="auth-principle">
              <h2>Structured</h2>
              <p>Stable paths for dashboard, collections, detail, reader, and workbench.</p>
            </div>
            <div className="auth-principle">
              <h2>Operable</h2>
              <p>Mounted sources, jobs, and metadata flow stay visible instead of hidden behind one-off actions.</p>
            </div>
          </div>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span className="field-label">Username</span>
            <input
              className="text-input"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">Password</span>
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
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
