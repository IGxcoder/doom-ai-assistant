import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Web build: AO.  APK build (APP=1): relative base, no service worker in bundle (it is copied as sw.js), plus
// a tiny "tokens" plugin that injects the local-mode credentials into dist/index.html for the Android APK.
export default defineConfig(({ mode }) => {
  const forApp = process.env.DOOM_APP === '1';
  const inject = () => ({
    name: 'doom-inject',
    transformIndexHtml(html) {
      if (!forApp) return html;
      const cfg = {
        mode: 'local',
        key: process.env.DOOM_OPENAI_KEY || '',
        model: process.env.DOOM_OPENAI_MODEL || 'gpt-4o-mini',
        ttsModel: process.env.DOOM_TTS_MODEL || 'gpt-4o-mini-tts'
      };
      return html.replace('</head>', `<script>window.DOOM_LOCAL=${JSON.stringify(cfg)}</script></head>`);
    }
  });
  return {
    base: forApp ? './' : '/',
    plugins: [react(), inject()],
    server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/auth': 'http://localhost:3000' } },
    build: { outDir: forApp ? 'dist-app' : 'dist', chunkSizeWarningLimit: 2000, emptyOutDir: true }
  };
});
