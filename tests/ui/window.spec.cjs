const { test, expect } = require('@playwright/test');

test('bind window without screenshot permission and pass explicit action permissions', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.bindingCalls = [];
    window.agreement = {
      request: async () => ({ version: 'test', platform: 'darwin' }),
      getSettings: async () => ({ base_url: '', model: '', api_key: '', secure_storage: false }),
      onEvent: () => () => {},
      listWindows: async () => [{ id: 'window:7:0', name: '协议测试窗口', thumbnail: '' }],
      captureWindow: async () => {
        throw new Error('Unexpected screenshot request');
      },
      bindWindow: async (...args) => {
        window.bindingCalls.push(args);
        return {
          id: 'window-source',
          title: '协议测试窗口',
          kind: 'window',
          sha256: 'test',
          blocks: [{ id: 'b1', text: '用户协议入口' }],
          links: [],
          warnings: ['窗口内容不代表完整协议'],
          completeness: 'partial',
          window_target: {
            handle: 7,
            allow_scroll: args[1],
            allow_interact: args[2],
            allow_capture: args[3],
          },
        };
      },
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: '窗口', exact: true }).click();
  await page.getByRole('button', { name: /协议测试窗口/ }).click();
  await expect(page.getByRole('button', { name: '添加这份截图' })).toBeDisabled();
  await page.getByLabel('允许滚动协议区域').check();
  await page.getByLabel('允许点击协议入口、展开条款和翻页').check();
  await expect(page.getByLabel('允许重新截图并发送给模型（需要视觉能力）')).not.toBeChecked();
  await page.getByRole('button', { name: '添加窗口文字并允许继续读取' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.source-item')).toHaveCount(1);
  expect(await page.evaluate(() => window.bindingCalls)).toEqual([
    ['window:7:0', true, true, false],
  ]);
});
