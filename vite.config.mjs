import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: 'apps/desktop',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        panel: path.resolve('apps/desktop/index.html'),
        launcher: path.resolve('apps/desktop/launcher.html'),
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});
