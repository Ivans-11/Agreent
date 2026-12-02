const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EngineBridge } = require('../apps/desktop/electron/bridge.cjs');
const { validateSettings } = require('../apps/desktop/electron/model-settings.cjs');
const {
  launcherBounds,
  panelBounds,
  HANDLE,
} = require('../apps/desktop/electron/floating-geometry.cjs');

test('settings validator requires current fields and rejects unsafe or invalid values', () => {
  const settings = {
    base_url: 'https://example.com/v1/',
    model: 'test',
    api_key: '',
    max_tokens: 4000,
    token_budget: 0,
    context_window: 128000,
    wire_api: 'chat',
    reasoning_effort: '',
  };
  for (const field of ['context_window', 'wire_api', 'reasoning_effort']) {
    const incomplete = { ...settings };
    delete incomplete[field];
    assert.throws(() => validateSettings(incomplete));
  }
  assert.equal(validateSettings({ ...settings, context_window: 200000 }).context_window, 200000);
  assert.throws(() => validateSettings({ ...settings, context_window: 4000 }), /上下文/);
  assert.throws(
    () => validateSettings({ ...settings, base_url: 'http://example.com/v1' }),
    /HTTPS/,
  );
  assert.equal(validateSettings(settings).base_url, 'https://example.com/v1');
});

test('long reviews stay pending until explicitly cancelled', async (t) => {
  const fixture = `
    const lines = require('node:readline').createInterface({ input: process.stdin });
    lines.on('line', line => {
      const request = JSON.parse(line);
      if (request.method === 'review') return;
      if (request.method === 'cancel') {
        process.stdout.write(JSON.stringify({ id: request.params.request_id,
          error: { message: '任务已停止' } }) + '\\n');
      }
      process.stdout.write(JSON.stringify({ id: request.id, result: {} }) + '\\n');
    });
  `;
  const bridge = new EngineBridge(process.execPath, ['-e', fixture], {}, () => {});
  try {
    await bridge.request('ping');
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const review = bridge.request('review', {}, 'long-review');
    const stopped = assert.rejects(review, /任务已停止/);
    t.mock.timers.tick(600_000);
    assert.ok(bridge.pending.has('long-review'));
    await bridge.request('cancel', { request_id: 'long-review' });
    await stopped;
    assert.equal(bridge.pending.size, 0);
  } finally {
    t.mock.timers.reset();
    bridge.stop();
  }
});

test('floating menu stays on screen without moving its handle at every screen corner', () => {
  for (const area of [
    { x: 0, y: 25, width: 1440, height: 875 },
    { x: -1280, y: 0, width: 1280, height: 720 },
  ]) {
    for (const x of [area.x, area.x + area.width - HANDLE])
      for (const y of [area.y, area.y + area.height - HANDLE]) {
        const opened = launcherBounds({ x, y }, area, true);
        assert.deepEqual(opened.anchor, { x, y });
        const b = opened.bounds;
        assert.ok(
          b.x >= area.x &&
            b.y >= area.y &&
            b.x + b.width <= area.x + area.width &&
            b.y + b.height <= area.y + area.height,
        );
        for (const expanded of [true, false]) {
          const p = panelBounds({ x, y }, area, expanded);
          assert.ok(
            p.x >= area.x &&
              p.y >= area.y &&
              p.x + p.width <= area.x + area.width &&
              p.y + p.height <= area.y + area.height,
          );
        }
      }
  }
});

test('desktop bridge connects to real Python process, imports and clears materials', async () => {
  const python =
    process.env.AGREEMENT_PYTHON ||
    path.resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const bridge = new EngineBridge(python, ['-m', 'engine'], { cwd: path.resolve('.') }, () => {});
  try {
    const status = await bridge.request('ping');
    assert.equal(status.version, '0.1.0');
    const source = await bridge.request('add_text', {
      title: '接口测试',
      text: '取消续费不会立即终止已经付费的会员期限。',
    });
    assert.equal(source.blocks[0].text, '取消续费不会立即终止已经付费的会员期限。');
    await assert.rejects(bridge.request('review', { consent: false }), /确认/);
    await bridge.request('clear');
    await assert.rejects(bridge.request('review', { consent: true }), /先提交/);
  } finally {
    bridge.stop();
  }
});
