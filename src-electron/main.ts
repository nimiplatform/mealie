import path from 'node:path';
import { existsSync } from 'node:fs';
import { Kitchen } from './kitchen.js';
import { KitchenCompanion } from './companion.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu, net, protocol, session, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Host profile Nimi Desktop
// prepared under the selected data root, before any session or window and
// before the rest of Kit loads: a module that failed to load first would
// leave Electron on its default paths in the OS user's profile.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  createNimiElectronAppChromeHost,
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const APP_ID = 'io.github.nimiplatform.mealie';
const NATIVE_BUNDLE_IDENTIFIER = "ai.nimi.apps.io.github.nimiplatform.mealie";
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(currentDir, process.platform === 'win32' ? 'app-icon.ico' : process.platform === 'darwin' ? 'app-icon-macos.png' : 'app-icon.png');
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) throw new Error('Packaged App icon is missing.');
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
// The reserved renderer origin serves only the bundled application.
const productionRendererUrl = 'https://mealie.invalid/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];
let resettingRenderer = false;
let quitting = false;

app.setName("Mealie");
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}
const chromeHost = createNimiElectronAppChromeHost({
  metadata: { name: "Mealie", version: app.getVersion() },
  allowedRendererUrls, app, titleBarStyle: 'native',
  menu: { buildFromTemplate: template => Menu.buildFromTemplate(template as Electron.MenuItemConstructorOptions[]), setApplicationMenu: menu => Menu.setApplicationMenu(menu as Electron.Menu | null) },
});
protocol.registerSchemesAsPrivileged([
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);
let kitchen: Kitchen | undefined;
let generation = 0;
let companion: KitchenCompanion | undefined;

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) app.dock?.setIcon(windowIcon);
  const bridge = registerNimiElectronAppBridge({
    chromeHost,
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    onSessionReady: services => {
      kitchen = new Kitchen(services, appRoot, path.join(app.getPath('appData'), 'Mealie for Nimi'), IS_PRODUCTION_BUNDLE);
      companion = new KitchenCompanion(services.integration, kitchen);
      void companion.serve().catch(e => console.warn('[mealie-companion]', e instanceof Error ? e.message : 'Unavailable'));
    },
    // Unconditionally reset Host kitchen, companion and account-scoped windows
    // on session invalidation (never gate on cause.retryable).
    onSessionInvalidated: () => { generation++; companion?.stop(); companion = undefined; kitchen?.stop(); kitchen = undefined; resetAccountScopedRenderer(); },
  });
  const renderer = new URL(rendererUrl);
  protocol.handle(renderer.protocol.slice(0, -1), async request => {
    const url = new URL(request.url);
    if (url.host !== renderer.host) return new Response(null, { status: 403 });
    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('origin');
      if ((origin && origin !== renderer.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return new Response(null, { status: 403 });
      }
      const requestGeneration = generation;
      try {
        await bridge.prepareSession(request.signal);
        if (!kitchen || requestGeneration !== generation) throw new Error('Mealie kitchen session ended');
        const response = await kitchen.request(url.pathname, url.search, request);
        const headers = new Headers(response.headers);
        headers.delete('set-cookie');
        // Node fetch decodes transfer/content encodings. Never execute a kitchen upload as a Host page.
        headers.delete('content-encoding'); headers.delete('content-length'); headers.delete('transfer-encoding');
        headers.set('content-security-policy', "sandbox; default-src 'none'");
        headers.set('x-content-type-options', 'nosniff');
        return new Response(response.body, { status: response.status, headers });
      } catch (e) {
        console.error('[mealie-kitchen]', e instanceof Error ? e.message : 'Kitchen unavailable');
        return Response.json({ detail: { message: 'Mealie kitchen is unavailable. Check the connection in Nimi Home.' } }, { status: 503 });
      }
    }
    if (developmentRendererUrl) return net.fetch(request, { bypassCustomProtocolHandlers: true });
    const base = path.join(appRoot, 'dist');
    const file = path.resolve(base, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(base + path.sep) || !existsSync(file)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) app.quit();
});
app.on('before-quit', () => { quitting = true; companion?.stop(); kitchen?.stop(); });

// A revoked/account-changed scope must not leave renderer timers or queued
// promises alive to use the rebound Host. This does not run on normal renewal.
function resetAccountScopedRenderer(): void {
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) return;
  resettingRenderer = true;
  try {
    for (const window of windows) window.destroy();
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    });
  } finally { resettingRenderer = false; }
}

async function createMainWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 360,
    minHeight: 560,
    title: "Mealie",
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  chromeHost.bindWindow(window);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedElectronRendererUrl(url, allowedRendererUrls) || new URL(url).pathname.startsWith('/api/')) event.preventDefault();
  });
  try {
    await window.loadURL(rendererUrl);
  } catch (error) {
    if (!window.isDestroyed()) throw error;
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) throw new Error('Nimi development renderer URL is missing.');
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) return '';
  if (values.length !== 1) throw new Error('Nimi development renderer URL must be singular.');
  const selected = values[0];
  if (!selected) throw new Error('Nimi development renderer URL is missing.');
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
