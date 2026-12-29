import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/models': {
        target: 'https://dkaraush.github.io/tinyasr',
        changeOrigin: true,
      },
      '/translate-models': {
        target: 'https://dkaraush.github.io/tinytranslate',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/translate-models/, '/models'),
      },
    },
  },
  preview: {
    port: 4173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/models': {
        target: 'https://dkaraush.github.io/tinyasr',
        changeOrigin: true,
      },
      '/translate-models': {
        target: 'https://dkaraush.github.io/tinytranslate',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/translate-models/, '/models'),
      },
    },
  },
});
