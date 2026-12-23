import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 19510,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: true,
      },
      '/mcp': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: true,
      },
      '/a2ui': {
        target: 'http://127.0.0.1:19486',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
