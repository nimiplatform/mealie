import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { asNimiError } from '@nimiplatform/sdk';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import { kitchenModelFlags, runRecipeAI } from './recipe-ai.js';

export class Kitchen {
  private child?: ChildProcessWithoutNullStreams;
  private readonly lifetime = new AbortController();
  private readonly key = randomBytes(32).toString('hex');
  private readonly tasks = new Map<string, AbortController>();
  private readonly ready: Promise<number>;
  constructor(private services: NimiElectronAppBusinessServices, root: string, storage: string, packaged: boolean) {
    this.ready = this.start(root, storage, packaged);
    this.ready.catch(() => this.stop());
  }
  private async start(root: string, storage: string, packaged: boolean): Promise<number> {
    const data = path.join(storage, 'kitchens', (await kitchenWorkspace(this.services.storage.assets)).slice('sha256:'.length));
    this.lifetime.signal.throwIfAborted();
    await mkdir(data, { recursive: true, mode: 0o700 });
    this.lifetime.signal.throwIfAborted();
    const win = process.platform === 'win32';
    const workerDir = path.join(process.resourcesPath, 'mealie-kitchen');
    const bin = packaged ? path.join(workerDir, win ? 'mealie-kitchen.exe' : 'mealie-kitchen') : path.join(root, '.venv', win ? 'Scripts/python.exe' : 'bin/python');
    const child = this.child = spawn(bin, packaged ? [] : [path.join(root, 'dev/kitchen-entry.py')], {
      cwd: packaged ? data : root, stdio: 'pipe', windowsHide: true,
      env: { HOME: process.env.HOME, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR,
        PATH: packaged ? workerDir : process.env.PATH, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8:strict', PYTHONUNBUFFERED: '1', PYTHONNOUSERSITE: '1',
        LANG: 'en_US.UTF-8', PYTHON_DOTENV_DISABLED: '1', PRODUCTION: 'true', ALLOW_PASSWORD_LOGIN: 'false', DATA_DIR: data, MEALIE_HOST_KEY: this.key,
        NLTK_DATA: packaged ? path.join(workerDir, '_internal/nltk_data') : path.join(root, '.nimi/local/nltk_data'),
      },
    });
    child.stderr.pipe(process.stderr, { end: false });
    return new Promise<number>((resolve, reject) => {
      const failed = (error: Error) => { reject(error); this.stop(); };
      const timeout = setTimeout(() => failed(new Error('Mealie kitchen startup timed out')), 90_000);
      child.once('error', failed);
      child.stdin.on('error', failed);
      child.once('exit', code => { clearTimeout(timeout); failed(new Error(`Mealie kitchen stopped (${code})`)); });
      let pending = Buffer.alloc(0);
      child.stdout.on('data', (chunk: Buffer) => {
        try {
          pending = Buffer.concat([pending, chunk]);
          if (pending.length > 64 * 1024 * 1024) throw new Error('Oversized kitchen message');
          let pos: number;
          while ((pos = pending.indexOf(10)) !== -1) {
            const msg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(pending.subarray(0, pos)));
            pending = pending.subarray(pos + 1);
            if (Number.isInteger(msg?.ready) && msg.ready > 0 && msg.ready <= 65535) { clearTimeout(timeout); resolve(msg.ready); continue; }
            if (typeof msg?.cancel === 'string') { this.tasks.get(msg.cancel)?.abort(); continue; }
            if (typeof msg?.id !== 'string' || !/^[0-9a-f]{32}$/.test(msg.id) || this.tasks.has(msg.id)) throw new Error('Invalid kitchen request');
            const ac = new AbortController(); this.tasks.set(msg.id, ac);
            const reply = (payload: object) => { if (!ac.signal.aborted && !this.lifetime.signal.aborted) child.stdin.write(Buffer.from(JSON.stringify({ id: msg.id, ...payload }) + '\n', 'utf8')); };
            void runRecipeAI(this.services, msg.operation, msg.input, ac.signal).then(text => reply({ text }), error => reply({ error: asNimiError(error).reasonCode || 'MEALIE_AI_FAILED' })).finally(() => this.tasks.delete(msg.id));
          }
        } catch (error) { failed(error instanceof Error ? error : new Error('Invalid kitchen frame')); }
      });
    });
  }
  async request(pathname: string, query: string, request: Request): Promise<Response> {
    const port = await this.ready;
    const signal = AbortSignal.any([request.signal, this.lifetime.signal]);
    signal.throwIfAborted();
    const url = new URL(`http://127.0.0.1:${port}`);
    url.pathname = pathname; url.search = query;
    const headers = new Headers();
    for (const name of ['content-type', 'accept', 'accept-language', 'range']) {
      const value = request.headers.get(name); if (value) headers.set(name, value);
    }
    headers.set('x-mealie-host', this.key);
    if (/^\/api\/(?:users\/self|groups|admin\/groups|recipes|parser)(?:\/|$)/u.test(pathname)) headers.set('x-mealie-models', await kitchenModelFlags(this.services));
    return fetch(url, { method: request.method, headers, body: request.body, duplex: 'half', signal, redirect: 'manual' } as RequestInit);
  }
  stop() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort(); for (const task of this.tasks.values()) task.abort(); this.tasks.clear();
    this.child?.kill();
  }
}

/** An account/installation owns the seed through App Storage. The on-disk directory
 * exposes only its digest, which cannot be supplied as a seed to select another kitchen. */
export async function kitchenWorkspace(assets: NimiElectronAppBusinessServices['storage']['assets']): Promise<string> {
  const relativePath = 'kitchen/owner.bin';
  try {
    return (await assets.stat(relativePath)).sha256;
  } catch (error) {
    if (!['APP_STORAGE_ENTRY_NOT_FOUND', 'not-found'].includes(asNimiError(error).reasonCode)) throw error;
  }
  try {
    return (await assets.write({ relativePath, mediaType: 'application/octet-stream', body: randomBytes(32), overwrite: false })).sha256;
  } catch (error) {
    if (!['APP_STORAGE_ENTRY_ALREADY_EXISTS', 'already-exists'].includes(asNimiError(error).reasonCode)) throw error;
    return (await assets.stat(relativePath)).sha256;
  }
}
