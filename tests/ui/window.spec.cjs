const { test, expect } = require('@playwright/test');

async function setup(page, options = {}) {
  await page.addInitScript((options) => {
    const source = {
      id: 'window-source',
      title: '协议测试窗口',
      kind: 'window',
      sha256: 'test',
      blocks: [{ id: 'b1', text: '用户协议入口' }],
      links: [],
      warnings: ['窗口内容不代表完整协议'],
      completeness: 'partial',
    };
    let settings = {
      base_url: options.unconfigured ? '' : 'https://model.example/v1',
      model: options.unconfigured ? '' : 'test-model',
      api_key: '',
      secure_storage: false,
      max_tokens: 4000,
      token_budget: 60000,
    };
    window.calls = [];
    let event;
    const record = (data) =>
      event({ event: 'conversation', data: { id: crypto.randomUUID(), ...data } });
    window.agreement = {
      request: async (id, method, params) => {
        window.calls.push({ method, params });
        if (method === 'review') {
          if (options.reviewError) throw new Error('模型暂时不可用');
          const result = {
            status: 'waiting',
            question: '通过哪个渠道购买？',
            coverage: [],
            tokens: 20,
            estimated: false,
          };
          record({ kind: 'assistant', result });
          return result;
        }
        if (method === 'add_image') return { ...source, kind: 'image' };
        return { version: 'test', platform: 'darwin' };
      },
      getSettings: async () => settings,
      saveSettings: async (value) => {
        settings = value;
        return { persisted: false };
      },
      onEvent: (callback) => {
        event = callback;
        return () => {};
      },
      getWindowPermissions: async () => ({
        platform: 'darwin',
        application: !options.permissionDenied,
        engine: !options.permissionDenied,
        screen_capture: !options.screenDenied,
      }),
      openAccessibilitySettings: async () => {
        window.calls.push({ method: 'settings' });
      },
      openScreenRecordingSettings: async () => {
        window.calls.push({ method: 'screen-settings' });
      },
      listWindows: async () => [
        { id: 'window:7:0', name: '协议测试窗口', thumbnail: options.thumbnail || '' },
      ],
      captureWindow: async () => {
        window.calls.push({ method: 'capture' });
        if (!options.thumbnail) throw new Error('Unexpected screenshot request');
        return { name: '协议测试窗口', data: options.thumbnail };
      },
      bindWindow: async (...args) => {
        window.calls.push({ method: 'bind', args });
        if (options.bindError) throw new Error('需要辅助功能权限，请在系统设置中允许后重试。');
        return {
          ...source,
          window_target: {
            handle: 7,
            allow_scroll: args[1],
            allow_interact: args[2],
            allow_capture: args[3],
          },
        };
      },
    };
  }, options);
  await page.setViewportSize({ width: 500, height: 700 });
  await page.goto('/');
  await page.getByRole('button', { name: '窗口', exact: true }).click();
  await page.getByRole('button', { name: '协议测试窗口', exact: true }).click();
}

test('select then start runs review without separate consent checkboxes or typed instructions', async ({
  page,
}) => {
  await setup(page);
  await expect(page.getByText('test-model · model.example', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.calls.filter((c) => ['bind', 'capture', 'review'].includes(c.method)),
    ),
  ).toEqual([]);
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/window-quick-start.png' });
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('通过哪个渠道购买？', { exact: true })).toBeVisible();
  const calls = await page.evaluate(() => window.calls);
  expect(calls.find((c) => c.method === 'bind').args).toEqual([
    'window:7:0',
    true,
    true,
    true,
    true,
  ]);
  expect(calls.filter((c) => c.method === 'review')).toHaveLength(1);
  expect(calls.find((c) => c.method === 'review').params).toMatchObject({
    consent: true,
    allow_related: false,
  });
  expect(calls.find((c) => c.method === 'review').params.question).toContain('按需打开协议入口');
});

test('read-only option and question reach the review unchanged', async ({ page }) => {
  await setup(page);
  await page.getByText('读取选项', { exact: true }).click();
  await page.getByLabel('只读取，不点击或滚动').check();
  await page.getByLabel('关注点').fill('取消后还能用吗？');
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  const calls = await page.evaluate(() => window.calls);
  expect(calls.find((c) => c.method === 'bind').args).toEqual([
    'window:7:0',
    false,
    false,
    true,
    false,
  ]);
  expect(calls.find((c) => c.method === 'review').params.question).toContain(
    '我的关注点：取消后还能用吗？',
  );
});

test('visual operations and following opened windows use separate choices', async ({ page }) => {
  await setup(page);
  await page.getByText('读取选项', { exact: true }).click();
  await expect(page.getByLabel('允许截图理解与定位操作（需要视觉模型）')).toBeChecked();
  await page.getByLabel('接续读取协议入口打开的新窗口或浏览器页面').uncheck();
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  const calls = await page.evaluate(() => window.calls);
  expect(calls.find((c) => c.method === 'bind').args).toEqual([
    'window:7:0',
    true,
    true,
    true,
    false,
  ]);
});

test('permission failure preserves selection and never starts model review', async ({ page }) => {
  await setup(page, { bindError: true });
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('辅助功能权限');
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toBeEnabled();
  expect(await page.evaluate(() => window.calls.some((c) => c.method === 'review'))).toBe(false);
});

test('actual native permission denial is shown before starting, with settings and recheck', async ({
  page,
}) => {
  await setup(page, { permissionDenied: true });
  await expect(page.getByText('当前版本尚未获得辅助功能权限')).toBeVisible();
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toBeDisabled();
  await page.getByRole('button', { name: '打开辅助功能设置' }).click();
  expect(await page.evaluate(() => window.calls.some((c) => c.method === 'settings'))).toBe(true);
  await page.evaluate(() => {
    window.agreement.getWindowPermissions = async () => ({
      platform: 'darwin',
      application: true,
      engine: true,
      screen_capture: true,
    });
  });
  await page.getByRole('button', { name: '重新检测' }).click();
  await expect(page.getByText('当前版本尚未获得辅助功能权限')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toBeEnabled();
  expect(
    await page.evaluate(() => window.calls.some((c) => ['bind', 'review'].includes(c.method))),
  ).toBe(false);
});

test('screen permission guidance keeps text-only review available', async ({ page }) => {
  await setup(page, { screenDenied: true });
  await expect(page.getByText('截图需要屏幕录制权限', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '打开录屏设置' }).click();
  expect(await page.evaluate(() => window.calls.some((c) => c.method === 'screen-settings'))).toBe(
    true,
  );
  await page.getByText('读取选项', { exact: true }).click();
  await page.getByLabel('允许截图理解与定位操作（需要视觉模型）').uncheck();
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  const bind = await page.evaluate(() => window.calls.find((c) => c.method === 'bind'));
  expect(bind.args[3]).toBe(false);
  await expect(page.getByText('通过哪个渠道购买？', { exact: true })).toBeVisible();
});

test('model failure keeps bound material and question for retry', async ({ page }) => {
  await setup(page, { reviewError: true });
  await page.getByLabel('关注点').fill('检查退款');
  await page.getByRole('button', { name: '允许并开始审查' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('模型暂时不可用', { exact: true })).toBeVisible();
  await expect(page.getByLabel('你的用途或关注点')).toHaveValue(/检查退款/);
  await expect(page.locator('.source-item')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '开始审查', exact: true })).toBeEnabled();
});

test('configure model in place and return to selected window', async ({ page }) => {
  await setup(page, { unconfigured: true });
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toHaveCount(0);
  await page.getByRole('button', { name: '配置模型', exact: true }).click();
  const settings = page.getByRole('dialog', { name: '模型连接' });
  await settings.getByLabel('API 基础地址').fill('https://model.example/v1');
  await settings.getByLabel('模型名称').fill('test-model');
  await expect(settings.getByLabel('模型上下文容量（token）')).toHaveValue('128000');
  await settings.getByLabel('模型上下文容量（token）').fill('200000');
  await expect(settings.getByLabel('限制每轮累计用量', { exact: true })).toBeChecked();
  await settings.getByLabel('限制每轮累计用量', { exact: true }).uncheck();
  await expect(settings.getByLabel('累计 token 上限', { exact: true })).toHaveCount(0);
  await settings.getByRole('button', { name: '保存配置' }).click();
  await expect(settings.getByRole('status')).toContainText('配置已生效');
  expect(await page.evaluate(async () => (await window.agreement.getSettings()).token_budget)).toBe(
    0,
  );
  expect(
    await page.evaluate(async () => (await window.agreement.getSettings()).context_window),
  ).toBe(200000);
  await settings.getByRole('button', { name: '关闭' }).click();
  await expect(page.getByRole('dialog').getByText('协议测试窗口', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '允许并开始审查' })).toBeEnabled();
  expect(await page.evaluate(() => window.calls.some((c) => c.method === 'bind'))).toBe(false);
});

test('snapshot path adds only an image and never binds or starts review', async ({ page }) => {
  // Local generated pixel, not a real user window.
  const thumbnail =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
  await setup(page, { thumbnail });
  await page.getByRole('button', { name: '仅截取画面' }).click();
  await page.getByRole('button', { name: '添加截图', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const calls = await page.evaluate(() => window.calls);
  expect(calls.filter((c) => c.method === 'capture')).toHaveLength(1);
  expect(calls.some((c) => ['bind', 'review'].includes(c.method))).toBe(false);
  expect(calls.find((c) => c.method === 'add_image').params.data).toBe(thumbnail.split(',')[1]);
});
