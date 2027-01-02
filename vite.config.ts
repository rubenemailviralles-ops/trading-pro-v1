import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {indicatorPlugin} from './indicatorPlugin';

export default defineConfig(() => {
  return {
    base: '/trading-pro-v1/',
    // Every element goes through src/i18n, which translates its texts
    plugins: [react({jsxImportSource: path.resolve(__dirname, 'src/i18n')}), tailwindcss(), indicatorPlugin()],
    // The second page has no screen: the Android app runs it to check price alerts while it is closed
    build: {rollupOptions: {input: ['index.html', 'alerts.html']}},
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
