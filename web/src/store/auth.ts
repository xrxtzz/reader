import { create } from 'zustand';
import { api, clearTokens } from '../api/client';
import type { User } from '../api/client';

interface AuthState {
  isAuthenticated: boolean;
  isReady: boolean;
  user: User | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  checkAuth: () => Promise<void>;
}

const hasToken = () => typeof window !== 'undefined' && !!localStorage.getItem('access_token');

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: hasToken(),
  isReady: false,
  user: null,

  login: async (username: string, password: string) => {
    const session = await api.login(username, password);
    localStorage.setItem('access_token', session.access_token);
    localStorage.setItem('refresh_token', session.refresh_token);
    const user = await api.getMe();
    set({ isAuthenticated: true, isReady: true, user });
  },

  logout: () => {
    clearTokens();
    set({ isAuthenticated: false, isReady: true, user: null });
  },

  checkAuth: async () => {
    if (!hasToken()) {
      set({ isAuthenticated: false, isReady: true, user: null });
      return;
    }

    try {
      const user = await api.getMe();
      set({ isAuthenticated: true, isReady: true, user });
    } catch {
      clearTokens();
      set({ isAuthenticated: false, isReady: true, user: null });
    }
  },
}));
