import { spawnSync, spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const frontend = fileURLToPath(new URL('../frontend/', import.meta.url));
const mode = process.argv[2];
if (!['dev', 'build'].includes(mode)) throw new Error('Choose dev or build');
const windows = process.platform === 'win32';
// The supervised profile's TMPDIR can exceed macOS's Unix socket address limit.
const env = { ...process.env, NITRO_NO_UNIX_SOCKET: '1', NUXT_TELEMETRY_DISABLED: '1', MEALIE_RENDERER: 'desktop' };
// The upstream frontend owns its independent frozen pnpm 12 lock. The Host uses pnpm 10.
const options = { cwd: frontend, env, shell: windows, stdio: 'inherit' };
const install = spawnSync('corepack', ['pnpm', 'install', '--frozen-lockfile'], options);
if (install.status !== 0) throw install.error || new Error('Mealie frontend installation failed');
const args = mode === 'dev' ? ['dev', '--host', '127.0.0.1', '--port', '1506', '--no-fork'] : ['generate', '--spa'];
const processNuxt = spawn('corepack', ['pnpm', 'exec', 'nuxt', ...args], options);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => processNuxt.kill(signal));
const code = await new Promise((resolve, reject) => { processNuxt.once('error', reject); processNuxt.once('exit', resolve); });
if (code !== 0) process.exit(code ?? 1);
if (mode === 'build') {
  await realpath(new URL('../frontend/.output/public/index.html', import.meta.url));
}
