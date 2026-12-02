// macOS installed-app check: LaunchServices identity, own fixture and scripted local model.
const { chromium } = require('playwright');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createServer } = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const run = promisify(execFile);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function port() {
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const value = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return value;
}

async function inspector(portNumber) {
  for (let i = 0; i < 40; i++) {
    try {
      const [info] = await (await fetch(`http://127.0.0.1:${portNumber}/json/list`)).json();
      const socket = new WebSocket(info.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        socket.onopen = resolve;
        socket.onerror = reject;
      });
      let seq = 0;
      const pending = new Map();
      socket.onmessage = (event) => {
        const value = JSON.parse(event.data),
          handlers = pending.get(value.id);
        if (handlers) {
          pending.delete(value.id);
          value.error
            ? handlers.reject(new Error(JSON.stringify(value.error)))
            : handlers.resolve(value.result);
        }
      };
      return {
        close: () => socket.close(),
        evaluate: async (expression) => {
          const id = ++seq;
          const result = await new Promise((resolve, reject) => {
            pending.set(id, { resolve, reject });
            socket.send(
              JSON.stringify({
                id,
                method: 'Runtime.evaluate',
                params: { expression, awaitPromise: true, returnByValue: true },
              }),
            );
          });
          if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
          return result.result.value;
        },
      };
    } catch {
      await pause(250);
    }
  }
  throw new Error('Could not connect to normally launched app');
}

(async () => {
  assert.equal(process.platform, 'darwin');
  const appPath = process.env.AGREEMENT_APP_PATH || '/Applications/协议审查助手.app';
  const sourceCheck = process.env.AGREEMENT_TEST_SOURCE === '1';
  const noAxHit = process.env.AGREEMENT_TEST_NO_AX_HIT === '1';
  assert.ok(!noAxHit || sourceCheck, 'AX failure injection is only supported for the source test');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'agreement-visual-check-'));
  const debugPort = await port(),
    mainPort = await port();
  let browser,
    main,
    originalPath,
    fixture,
    stage = 0,
    reading,
    polls = 0,
    failure;
  const trace = [];
  const service = createServer(async (req, res) => {
    try {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { messages } = JSON.parse(body);
      const source = JSON.parse(messages.find((m) => m.role === 'user').content).materials[0];
      const last = JSON.parse(
        [...messages].reverse().find((m) => m.role === 'tool')?.content || '{}',
      );
      assert.ok(
        !last.error || (last.acted && last.window_candidates?.length),
        JSON.stringify(last),
      );
      let name, args;
      if (stage === 0) {
        name = 'observe_window';
        args = { source_id: source.id, screenshot: true };
      } else if (stage === 1) {
        assert.ok(last.screenshot_size, JSON.stringify(last));
        assert.ok(
          !last.controls.some((c) => c.label === '服务协议'),
          'Canvas link must have no native link control',
        );
        const [w, h] = last.screenshot_size;
        name = 'visual_window';
        args = {
          source_id: source.id,
          observation_id: last.observation_id,
          action: 'click',
          label: '服务协议',
          x: fixture.point[0] * w,
          y: fixture.point[1] * h,
        };
      } else if (stage === 2) {
        if (!last.window_candidates.length) {
          assert.ok(++polls < 6, 'Fixture destination did not appear');
          await pause(250);
          name = 'observe_window';
          args = { source_id: source.id, screenshot: true };
          stage--;
        } else {
          name = 'follow_window';
          args = {
            source_id: source.id,
            candidate_id: last.window_candidates[0].candidate_id,
            screenshot: true,
          };
        }
      } else if (stage === 3) {
        const [w, h] = last.screenshot_size;
        name = 'visual_window';
        args = {
          source_id: last.source.id,
          observation_id: last.observation_id,
          action: 'scroll_down',
          label: '协议正文区域',
          x: w / 2,
          y: h / 2,
        };
      } else if (stage === 4) {
        name = 'read_source';
        args = { source_id: last.source.id, start: 0, count: 12 };
      } else if (stage === 5) {
        reading = last;
        name = 'organize_document';
        args = {
          document_id: 'terms',
          title: '会员服务协议',
          passages: [
            {
              source_id: last.source_id,
              start_block: last.blocks[0].id,
              end_block: last.blocks.at(-1).id,
            },
          ],
        };
      } else {
        const block = reading.blocks.find((b) => b.text.includes('取消续费'));
        assert.ok(block);
        name = 'submit_review';
        args = {
          summary: '截图操作与窗口接续测试完成。',
          findings: [
            {
              category: '付费与退出',
              level: '一般说明',
              title: '取消后的期限',
              explanation: '已购期限继续有效。',
              conditions: '已购买服务。',
              suggestion: '核对剩余期限。',
              citations: [{ source_id: reading.source_id, block_id: block.id, quote: block.text }],
            },
          ],
          uncertainties: [],
        };
      }
      stage++;
      trace.push(name);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                tool_calls: [
                  {
                    id: String(trace.length),
                    type: 'function',
                    function: { name, arguments: JSON.stringify(args) },
                  },
                ],
              },
            },
          ],
          usage: { total_tokens: 1 },
        }),
      );
    } catch (error) {
      failure = error;
      console.error('Scripted model failed at stage', stage, error.message);
      res.writeHead(400);
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
  try {
    await run('open', [
      '-n',
      appPath,
      '--args',
      `--inspect=127.0.0.1:${mainPort}`,
      `--remote-debugging-port=${debugPort}`,
      '--remote-debugging-address=127.0.0.1',
    ]);
    main = await inspector(mainPort);
    for (let i = 0; i < 40; i++) {
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 1000 });
        break;
      } catch {
        await pause(250);
      }
    }
    assert.ok(browser);
    let panel;
    for (let i = 0; i < 40; i++) {
      panel = browser
        .contexts()
        .flatMap((c) => c.pages())
        .find((p) => p.url().endsWith('/index.html'));
      if (panel) break;
      await pause(250);
    }
    assert.ok(panel, 'App panel not ready; check a local Keychain prompt if shown');
    const permissions = await panel.evaluate(() => window.agreement.getWindowPermissions());
    console.log('LaunchServices permissions', JSON.stringify(permissions));
    console.log(
      'Application screen status',
      await main.evaluate(
        'process.mainModule.require("electron").systemPreferences.getMediaAccessStatus("screen")',
      ),
    );
    assert.ok(
      permissions.engine && permissions.screen_capture,
      'Installed app needs accessibility and screen permissions',
    );
    await main.evaluate(
      'globalThis.__visualElectron = process.mainModule.require("electron"); true',
    );
    const config = {
      base_url: `http://127.0.0.1:${service.address().port}/v1`,
      model: 'scripted-visual-check',
      api_key: '',
      wire_api: 'chat',
      reasoning_effort: '',
      max_tokens: 4000,
      token_budget: 0,
      context_window: 128000,
    };
    if (sourceCheck) {
      if (noAxHit)
        await fs.writeFile(
          path.join(folder, 'sitecustomize.py'),
          'import ApplicationServices as AX\nAX.AXUIElementCopyElementAtPosition = lambda *args: (-25212, None)\n',
        );
      await main.evaluate(`(()=>{
        const {EngineBridge}=process.mainModule.require(${JSON.stringify(path.resolve('apps/desktop/electron/bridge.cjs'))});
        const previous=process.env.PYTHONPATH;
        try {
          process.env.PYTHONPATH=${JSON.stringify(folder)};
          globalThis.__visualBridge=new EngineBridge(${JSON.stringify(path.resolve('.venv/bin/python'))},['-m','engine'],{cwd:${JSON.stringify(process.cwd())}},()=>{});
        } finally {if(previous===undefined)delete process.env.PYTHONPATH;else process.env.PYTHONPATH=previous;}
        return true;
      })()`);
      const native = await main.evaluate('__visualBridge.request("window_permissions")');
      console.log('Source worker permissions', native);
      assert.ok(native.accessibility && native.screen_capture);
    } else {
      originalPath = await main.evaluate('__visualElectron.app.getPath("userData")');
      await main.evaluate(`__visualElectron.app.setPath("userData",${JSON.stringify(folder)})`);
      await panel.evaluate((config) => window.agreement.saveSettings(config), config);
    }
    fixture = await main.evaluate(`(async()=>{
      const {BrowserWindow,app}=__visualElectron;app.setAccessibilitySupportEnabled(true);
      const win=new BrowserWindow({width:650,height:600,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}});
      win.webContents.setWindowOpenHandler(()=>({action:'allow',overrideBrowserWindowOptions:{width:650,height:600,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}}}));
      await win.loadFile(${JSON.stringify(path.resolve('tests/native/fixtures/window-visual.html'))});win.show();win.focus();
      const b=win.getBounds(),c=win.getContentBounds();return {id:win.getMediaSourceId(),title:win.getTitle(),point:[(c.x-b.x+150)/b.width,(c.y-b.y+145)/b.height]};
    })()`);
    if (sourceCheck) {
      const probe = `import ApplicationServices as AX
from engine.window_macos import MacWindow
AX.AXUIElementCopyElementAtPosition = lambda *args: (-25212, None)
w = MacWindow(${JSON.stringify({ handle: Number(fixture.id.split(':')[1]), title: fixture.title })}, bind=True)
x,y,width,height = w.bounds
try:
    print(w.check_point((x+width*${fixture.point[0]}, y+height*${fixture.point[1]})))
except ValueError:
    print('blocked')`;
      const hit = () =>
        main.evaluate(`(async()=>{
        const {stdout}=await process.mainModule.require('node:util').promisify(process.mainModule.require('node:child_process').execFile)(
          ${JSON.stringify(path.resolve('.venv/bin/python'))},['-c',${JSON.stringify(probe)}],{cwd:${JSON.stringify(process.cwd())}});
        return stdout.trim();
      })()`);
      try {
        await main.evaluate(`(async()=>{
          const {BrowserWindow}=__visualElectron;
          const target=BrowserWindow.getAllWindows().find(w=>w.getMediaSourceId()===${JSON.stringify(fixture.id)});
          globalThis.__visualOverlay=new BrowserWindow({...target.getBounds(),frame:false,focusable:false,alwaysOnTop:true,opacity:0.2,webPreferences:{sandbox:true}});
          await __visualOverlay.loadURL('data:text/html,overlay');
          __visualOverlay.setIgnoreMouseEvents(true);__visualOverlay.showInactive();
          return true;
        })()`);
        assert.equal(await hit(), 'window_hit', 'Input-transparent overlay must not block');
        await main.evaluate('__visualOverlay.setIgnoreMouseEvents(false); true');
        assert.equal(await hit(), 'blocked', 'Input-receiving overlay must block');
        console.log('PASS: native hit test distinguishes transparent and blocking overlays');
      } finally {
        await main.evaluate('globalThis.__visualOverlay?.destroy(); true');
      }
    }
    const result = sourceCheck
      ? await main.evaluate(`(async()=>{
      await __visualBridge.request('add_window',${JSON.stringify({ window_id: fixture.id, title: fixture.title, allow_scroll: true, allow_interact: true, allow_capture: true, allow_follow: true })});
      return __visualBridge.request('review',${JSON.stringify({ consent: true, question: '打开协议并继续读取', config })});
    })()`)
      : await panel.evaluate(async (fixture) => {
          await window.agreement.listWindows();
          await window.agreement.bindWindow(fixture.id, true, true, true, true);
          return window.agreement.request(crypto.randomUUID(), 'review', {
            consent: true,
            question: '打开协议并继续读取',
          });
        }, fixture);
    if (failure) throw failure;
    assert.equal(result.status, 'completed');
    const document = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().includes('window-visual.html?document'));
    assert.ok(document);
    assert.ok(await document.evaluate(() => scrollY > 0));
    await document.screenshot({ path: 'test-results/native-visual-document.png' });
    console.log(
      'PASS: normally launched app -> screenshot click -> new window -> scroll -> cited review',
      trace,
      { sourceCheck, noAxHit },
    );
  } finally {
    if (main) await main.evaluate('globalThis.__visualBridge?.stop(); true').catch(() => {});
    if (main && originalPath)
      await main
        .evaluate(`__visualElectron.app.setPath("userData",${JSON.stringify(originalPath)})`)
        .catch(() => {});
    main?.close();
    if (browser) await browser.close();
    await run('osascript', ['-e', `tell application ${JSON.stringify(appPath)} to quit`]);
    service.closeAllConnections();
    await new Promise((resolve) => service.close(resolve));
    await fs.rm(folder, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
