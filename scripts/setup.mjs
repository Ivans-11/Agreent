import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareBrowser } from './build/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    console.error(result.error?.message || `命令失败：${command}，退出码 ${result.status}`);
    process.exit(1);
  }
}
const candidates = process.env.AGREEMENT_PYTHON
  ? [[process.env.AGREEMENT_PYTHON, []]]
  : process.platform === 'win32'
    ? [
        ['py', ['-3.12']],
        ['python', []],
      ]
    : [
        ['python3.12', []],
        ['python3', []],
      ];
const compatible = candidates.find(([command, prefix]) => {
  const result = spawnSync(command, [
    ...prefix,
    '-c',
    'import sys; sys.exit(0 if (3,12) <= sys.version_info[:2] < (3,15) else 1)',
  ]);
  return !result.error && result.status === 0;
});
if (!compatible) {
  console.error('请先安装 Python 3.12–3.14（推荐 3.12），或用 AGREEMENT_PYTHON 指定解释器路径。');
  process.exit(1);
}
const venvPython = path.join(
  root,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);
if (!existsSync(venvPython)) run(compatible[0], [...compatible[1], '-m', 'venv', '.venv']);
// All subsequent Node scripts must use the environment we just prepared.
process.env.AGREEMENT_PYTHON = venvPython;
run(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
run(venvPython, ['-m', 'pip', 'install', '-r', 'requirements.lock']);
run(venvPython, ['-m', 'pip', 'install', '--no-deps', '--no-build-isolation', '-e', '.']);
await prepareBrowser(venvPython);
const npmRun = (args) =>
  process.platform === 'win32'
    ? run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd', ...args])
    : run('npm', args);
npmRun(['ci']);
run(venvPython, ['-m', 'pytest', '-q']);
npmRun(['test']);
npmRun(['run', process.argv.includes('--package') ? 'dist' : 'build']);
console.log(
  process.argv.includes('--package')
    ? '安装包已输出到 release/。'
    : '环境准备完成。运行 npm run dev 启动；npm run dist 生成当前系统安装包。',
);
