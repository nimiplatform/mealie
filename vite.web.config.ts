import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import vue from '@vitejs/plugin-vue';
import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite';

const appRoot = import.meta.dirname;
const outDir = path.resolve(appRoot, 'dist-web');

export default defineConfig(({ mode }) => ({
  plugins: [
    nimiAppVitePlugin({
      credentialMode: 'same-origin-cookie',
      root: appRoot,
      env: { ...loadEnv(mode, appRoot, ''), ...process.env },
      release: mode === 'web-release',
    }),
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag.startsWith('nimi-'),
        },
      },
    }),
  ],
  publicDir: false,
  build: { outDir, emptyOutDir: true },
  resolve: { dedupe: ['vue'] },
}));
