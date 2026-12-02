import { defineConfig, loadEnv, mergeConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { nimiWebViteConfig } from '@nimiplatform/app-tools/web';
export default defineConfig(({ command, mode }) => mergeConfig({
  plugins: [vue()], publicDir: false, build: { outDir: 'dist-web' },
  resolve: { dedupe: ['vue'] },
}, nimiWebViteConfig({ credentialMode: 'same-origin-cookie', root: import.meta.dirname,
  env: { ...loadEnv(mode, import.meta.dirname, ''), ...process.env }, serve: command === 'serve', release: mode === 'web-release' })));
