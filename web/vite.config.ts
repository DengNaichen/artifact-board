import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    fs: { allow: ['.', '../src/shared'] },
    host: '127.0.0.1',
    port: 19510,
    proxy: {
      '/auth': {
        target: 'http://127.0.0.1:19486',
      },
      '/api': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: false,
      },
      '/mcp': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: false,
      },
      '/a2ui': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
