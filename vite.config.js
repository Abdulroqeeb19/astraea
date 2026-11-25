import { defineConfig } from 'vite';

const previewHost = process.env.PREVIEW_HOST ? [process.env.PREVIEW_HOST] : [];

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: previewHost,
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: previewHost,
  },
});
