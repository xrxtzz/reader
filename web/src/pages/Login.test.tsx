import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../store/auth';
import Login from './Login';

const initialAuthState = useAuthStore.getState();

function renderLogin() {
  render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<h1>首页</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Login', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    useAuthStore.setState(initialAuthState);
  });

  it('submits credentials through the auth store', async () => {
    const login = vi.fn().mockResolvedValue(undefined);
    const checkAuth = vi.fn().mockResolvedValue(undefined);
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: false,
      isReady: true,
      user: null,
      login,
      checkAuth,
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'reader' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    await waitFor(() => {
      expect(login).toHaveBeenCalledWith('reader', 'secret');
    });
    expect(checkAuth).not.toHaveBeenCalled();
  });

  it('keeps users on the login page and shows auth errors', async () => {
    const login = vi.fn().mockRejectedValue(new Error('invalid credentials'));
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: false,
      isReady: true,
      user: null,
      login,
      checkAuth: vi.fn().mockResolvedValue(undefined),
    });

    renderLogin();

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'reader' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByText('invalid credentials')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '进入工作站' })).toBeInTheDocument();
  });

  it('shows a 401 from the login API without redirecting the page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid credentials' }), { status: 401, headers: { 'Content-Type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    localStorage.setItem('access_token', 'stale');
    localStorage.setItem('refresh_token', 'stale');
    useAuthStore.setState({ ...initialAuthState, isAuthenticated: false, isReady: true, user: null });
    const before = window.location.href;

    renderLogin();

    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'reader' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByText('用户名或密码错误')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('Authorization')).toBe(false);
    expect(window.location.href).toBe(before);
  });

  it('redirects authenticated users away from the login page', () => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'user-1',
        username: 'reader',
        role: 'user',
        created_at: '2026-04-20T00:00:00Z',
      },
    });

    renderLogin();

    expect(screen.getByRole('heading', { name: '首页' })).toBeInTheDocument();
  });
});
