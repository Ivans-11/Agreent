// One SVG supplies the floating entry, panel identity and packaged app icons.
import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, 'resources/icons');
await mkdir(output, { recursive: true });
const svg = await readFile(path.join(root, 'apps/desktop/assets/brand.svg'), 'utf8');
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1024, height: 1024 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:1024px;height:1024px}</style>${svg}`,
  );
  await page.screenshot({ path: path.join(output, 'icon.png'), omitBackground: true });
} finally {
  await browser.close();
}
const python =
  process.env.AGREEMENT_PYTHON ||
  path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const converted = spawnSync(
  python,
  [
    '-c',
    `
from PIL import Image
from pathlib import Path
import sys
folder = Path(sys.argv[1])
image = Image.open(folder / 'icon.png')
image.save(folder / 'icon.icns')
image.save(folder / 'icon.ico', sizes=[(s,s) for s in (16,24,32,48,64,128,256)])
`,
    output,
  ],
  { stdio: 'inherit' },
);
if (converted.error) throw converted.error;
if (converted.status !== 0) throw new Error('Icon conversion failed');
console.log('Generated PNG, ICNS and ICO from brand.svg');
