import { defineConfig } from 'vite';

// One or more preview hostnames, comma-separated.
const previewHosts = (process.env.PREVIEW_HOST || '').split(',').map((h) => h.trim()).filter(Boolean);

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: previewHosts,
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: previewHosts,
  },
});
