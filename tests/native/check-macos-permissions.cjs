// LaunchServices launch: unlike electron.launch(), this checks the app's own TCC identity.
// Opens only this app's loopback debugging port; reads booleans, never window titles/content.
const { chromium } = require('playwright');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const net = require('node:net');
const path = require('node:path');
const run = promisify(execFile);

(async () => {
  if (process.platform !== 'darwin') throw new Error('This check requires macOS');
  const appPath = process.env.AGREEMENT_APP_PATH || '/Applications/协议审查助手.app';
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  await run('/usr/bin/open', [
    '-n',
    appPath,
    '--args',
    `--remote-debugging-port=${port}`,
    '--remote-debugging-address=127.0.0.1',
  ]);
  let browser;
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 });
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    if (!browser) throw new Error('Could not connect to normally launched app');
    let panel;
    for (let attempt = 0; attempt < 40; attempt++) {
      panel = browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((page) => page.url().endsWith('/index.html'));
      if (panel) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!panel) throw new Error('Review panel not opened');
    await panel.waitForFunction(() => !!window.agreement?.getWindowPermissions);
    const report = await panel.evaluate(() => window.agreement.getWindowPermissions());
    console.log(JSON.stringify({ launch: 'LaunchServices', ...report }));
    if (!report.application || !report.engine) process.exitCode = 2;
  } finally {
    if (browser) await browser.close();
    // Stop our normal launch, so the debugging port is never left running.
    await run('/usr/bin/osascript', [
      '-e',
      `tell application ${JSON.stringify(path.resolve(appPath))} to quit`,
    ]);
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
