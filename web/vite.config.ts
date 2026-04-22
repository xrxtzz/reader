import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const defaultProxyTarget = 'http://127.0.0.1:8080';

function normalizeProxyTarget(value?: string) {
  if (!value) {
    return defaultProxyTarget;
  }
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxyTarget = normalizeProxyTarget(env.READER_DEV_PROXY_TARGET || env.VITE_DEV_PROXY_TARGET);

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': proxyTarget,
        '/opds': proxyTarget,
      },
    },
  };
});
