import { defineConfig } from 'vite';

const SERVER = process.env.DEV_SERVER_URL || 'http://localhost:3001';

export default defineConfig({
  root: 'client',
  base: process.env.VITE_BASE || '/',
  publicDir: 'public',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/socket.io': { target: SERVER, ws: true },
    },
  },
});
