import { defineConfig } from 'vite';

// One or more preview hostnames, comma-separated.
const previewHosts = (process.env.PREVIEW_HOST || '').split(',').map((h) => h.trim()).filter(Boolean);

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: previewHosts,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/auth': 'http://127.0.0.1:8787',
    },
    // Transform the app's modules when the server starts instead of one by one
    // while the page loads, so the dev preview paints sooner.
    warmup: { clientFiles: ['./src/main.js', './src/ui/*.js', './src/astro/*.js'] },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: previewHosts,
  },
});
