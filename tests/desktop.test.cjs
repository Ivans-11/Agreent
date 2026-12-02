const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EngineBridge } = require('../apps/desktop/electron/bridge.cjs');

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
