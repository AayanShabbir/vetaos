import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronBinary = process.env.VETAOS_ELECTRON_BIN || require('electron');
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = [];
if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
  args.push('--ozone-platform=wayland');
}
args.push(appRoot);

const child = spawn(electronBinary, args, { stdio: 'inherit', env: process.env });
const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on('SIGINT', () => forward('SIGINT'));
process.on('SIGTERM', () => forward('SIGTERM'));
child.on('error', (error) => {
  process.stderr.write(`Failed to launch Electron: ${error.name}\n`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
