import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import AppShell from './AppShell';
import { useAuthStore } from '../store/auth';

const initialAuthState = useAuthStore.getState();

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function Placeholder({ label }: { label: string }) {
  return (
    <div>
      <h2>{label}</h2>
      <LocationProbe />
    </div>
  );
}

function renderShell(initialPath = '/') {
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route index element={<Placeholder label="概览页" />} />
          <Route path="collections" element={<Placeholder label="馆藏页" />} />
          <Route path="search" element={<Placeholder label="搜索页" />} />
          <Route path="workbench" element={<Placeholder label="工作台页" />} />
        </Route>
        <Route path="/standalone" element={<Outlet />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AppShell', () => {
  afterEach(() => {
    useAuthStore.setState(initialAuthState);
  });

  it('shows platform navigation while hiding admin routes from regular readers', () => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'user-1',
        username: 'reader',
        email: 'reader@example.test',
        role: 'user',
        created_at: '2026-04-20T00:00:00Z',
      },
    });

    renderShell('/collections');

    expect(screen.getByRole('link', { name: '概览' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: '馆藏' })).toHaveAttribute('href', '/collections');
    expect(screen.getByRole('link', { name: '搜索' })).toHaveAttribute('href', '/search');
    expect(screen.getByRole('link', { name: '书架与标签' })).toHaveAttribute('href', '/organization');
    expect(screen.queryByRole('link', { name: '工作台' })).not.toBeInTheDocument();
    expect(screen.getByText('reader · 阅读模式')).toBeInTheDocument();
    expect(screen.getByText('reader@example.test')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/collections');
  });

  it('keeps admin workbench available and submits global search through the shell', () => {
    useAuthStore.setState({
      ...initialAuthState,
      isAuthenticated: true,
      isReady: true,
      user: {
        id: 'admin-1',
        username: 'admin',
        role: 'admin',
        created_at: '2026-04-20T00:00:00Z',
      },
    });

    renderShell('/');

    expect(screen.getByRole('link', { name: '工作台' })).toHaveAttribute('href', '/workbench');
    expect(screen.getByText('admin · 管理员模式')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '  Dune Messiah  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '⌘K' }));

    expect(screen.getByRole('heading', { name: '搜索页' })).toBeInTheDocument();
    expect(decodeURIComponent(screen.getByTestId('location').textContent ?? '')).toBe('/search?q=Dune Messiah');

    fireEvent.change(screen.getByRole('textbox', { name: '全局搜索' }), {
      target: { value: '   ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '⌘K' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/search');
  });
});
