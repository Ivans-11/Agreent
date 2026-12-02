import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function prepareBrowser(python, bundle = false) {
  const executable = process.env.AGREEMENT_BROWSER_PATH;
  if (executable) {
    if (!(await stat(executable)).isFile())
      throw new Error('AGREEMENT_BROWSER_PATH 必须指向浏览器可执行文件');
    if (!bundle) return;
    let directory = path.dirname(executable);
    const marker = executable.indexOf('.app' + path.sep);
    if (marker !== -1) directory = executable.slice(0, marker + 4);
    await rm('build/browser', { recursive: true, force: true });
    await mkdir('build/browser', { recursive: true });
    await cp(directory, 'build/browser/custom', { recursive: true, verbatimSymlinks: true });
    await writeFile(
      'build/browser/custom-browser.json',
      JSON.stringify({ executable: path.join('custom', path.relative(directory, executable)) }),
    );
    return;
  }
  const result = spawnSync(python, ['-m', 'playwright', 'install', 'chromium', '--only-shell'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(bundle ? { PLAYWRIGHT_BROWSERS_PATH: path.resolve('build/browser') } : {}),
    },
  });
  if (result.status !== 0)
    throw new Error(
      '浏览器下载失败。请检查网络或设置 AGREEMENT_BROWSER_PATH 使用本机可信 Chrome/Chromium 的完整安装。',
    );
}
