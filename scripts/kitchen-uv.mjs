// CI supplies Python, but not always uv. Match the upstream lockfile tool, without a global install.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const version = /^uv = "(\d+\.\d+\.\d+)"$/mu.exec(readFileSync(path.join(root, 'mise.toml'), 'utf8'))?.[1];
if (!version) throw new Error('Missing pinned uv version in mise.toml');
const matches = exe => spawnSync(exe, ['--version'], { encoding: 'utf8' }).stdout?.trim().split(/\s+/u)[1] === version;
const run = (exe, args) => {
  const r = spawnSync(exe, args, { stdio: 'inherit', cwd: root, env: {
    ...process.env, PYTHONUTF8: '1', NLTK_DATA: path.join(root, '.nimi/local/nltk_data'),
  } });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status ?? 1);
};
let uv = 'uv';
if (!matches(uv)) {
  const folder = path.join(root, '.nimi/local', 'uv-' + version);
  const win = process.platform === 'win32';
  const python = path.join(folder, win ? 'Scripts/python.exe' : 'bin/python');
  uv = path.join(folder, win ? 'Scripts/uv.exe' : 'bin/uv');
  mkdirSync(path.dirname(folder), { recursive: true });
  if (!existsSync(python)) run(win ? 'python' : 'python3', ['-m', 'venv', folder]);
  if (!matches(uv)) run(python, ['-m', 'pip', 'install', '--only-binary=:all:', `uv==${version}`]);
}
run(uv, process.argv.slice(2));
