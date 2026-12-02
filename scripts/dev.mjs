import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' });
let desktop;
function stop() {
  desktop?.kill();
  vite.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
vite.on('exit', () => desktop?.kill());
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch('http://127.0.0.1:5173')).ok) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 100));
  if (i === 99) {
    stop();
    throw new Error('界面开发服务未能启动');
  }
}
desktop = spawn(require('electron'), ['.'], {
  stdio: 'inherit',
  env: { ...process.env, AGREEMENT_DEV: '1' },
});
desktop.on('exit', (code) => {
  vite.kill();
  process.exitCode = code || 0;
});
