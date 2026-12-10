import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isWin = process.platform === 'win32';

const children = [
  spawn(isWin ? 'npm.cmd run dev' : 'npm run dev', {
    cwd: path.join(__dirname, 'backend'),
    stdio: 'inherit',
    shell: true
  }),
  spawn(isWin ? 'npm.cmd run dev' : 'npm run dev', {
    cwd: path.join(__dirname, 'frontend'),
    stdio: 'inherit',
    shell: true
  })
];

let exiting = false;
const shutdown = () => {
  if (exiting) return;
  exiting = true;
  for (const child of children) {
    if (child && !child.killed) {
      if (isWin && child.pid) {
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
      }
    }
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

children.forEach((child) => {
  child.on('exit', (code) => {
    if (!exiting && code && code !== 0) {
      shutdown();
    }
  });
});
