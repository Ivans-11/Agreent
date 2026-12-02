import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { prepareBrowser } from './browser.mjs';
const python =
  process.env.AGREEMENT_PYTHON ||
  path.resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
await prepareBrowser(python, true);
const result = spawnSync(
  python,
  [
    '-m',
    'PyInstaller',
    '--noconfirm',
    '--clean',
    '--onedir',
    '--name',
    'agreement-engine',
    '--distpath',
    'build/packaged',
    '--workpath',
    'build/pyinstaller',
    '--specpath',
    'build',
    '--collect-data',
    'engine',
    '--collect-submodules',
    'engine',
    'scripts/build/engine-entry.py',
  ],
  { stdio: 'inherit' },
);
if (result.status !== 0) process.exit(result.status || 1);
const { cp, rm } = await import('node:fs/promises');
await rm('build/engine', { recursive: true, force: true });
await cp('build/packaged/agreement-engine', 'build/engine', {
  recursive: true,
  verbatimSymlinks: true,
});
