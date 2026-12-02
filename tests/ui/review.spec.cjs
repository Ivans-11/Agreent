const { test, expect } = require('@playwright/test');
const { createServer } = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { EngineBridge } = require('../../apps/desktop/electron/bridge.cjs');

test('real UI and Python engine: submit, tool loop, citation, follow-up, export, clear', async ({
  page,
}) => {
  // Scripted model endpoint tests orchestration, never real model accuracy.
  const clauses = [
    '取消自动续费后，已经支付的会员权益在剩余有效期内仍然有效。',
    '系统将在到期前24小时尝试扣款，请至少提前24小时关闭自动续费。',
    '除法律另有规定或服务方原因外，已经生效的会员费用不予退还。',
  ];
  let failedOnce = false;
  let reviewCount = 0;
  let holdNextReview = false;
  let releaseReview;
  const continuations = [];
  const provider = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    const latest = payload.messages.findLast((m) => m.role === 'user');
    if (typeof latest?.content === 'string') {
      const value = JSON.parse(latest.content);
      if (value.resume) continuations.push(value);
    }
    const material = JSON.parse(payload.messages.find((m) => m.role === 'user').content)
      .materials[0];
    const read = payload.messages.find((m) => m.role === 'tool');
    const organized = payload.messages.some((m) =>
      m.tool_calls?.some((c) => c.function.name === 'organize_document'),
    );
    const name = !read ? 'read_source' : !organized ? 'organize_document' : 'submit_review';
    if (organized && !failedOnce) {
      failedOnce = true;
      res.writeHead(500);
      res.end('scripted failure');
      return;
    }
    if (
      organized &&
      payload.messages.some((m) => m.role === 'user' && m.content.includes('"resume"'))
    ) {
      expect(
        payload.messages.filter((m) =>
          m.tool_calls?.some((c) => c.function.name === 'read_source'),
        ),
      ).toHaveLength(1);
    }
    if (name === 'submit_review') {
      reviewCount++;
      if (holdNextReview) {
        holdNextReview = false;
        await new Promise((resolve) => {
          releaseReview = resolve;
        });
      }
    }
    const args =
      read && !organized
        ? {
            document_id: 'terms',
            title: '会员服务协议',
            passages: [{ source_id: material.id, start_block: 'b1' }],
          }
        : read
          ? {
              summary: `第 ${reviewCount} 轮：取消自动续费后，剩余会员仍在有效期内可用。`,
              findings: [
                {
                  category: '收费与退款',
                  level: '一般说明',
                  title: '取消续费不影响已购期限',
                  explanation: '协议允许继续使用已付费的会员权益。',
                  conditions: '已购买的有效期尚未结束。',
                  suggestion: '如不想下期扣费，可取消自动续费。',
                  citations: [
                    {
                      source_id: material.id,
                      block_id: 'b1',
                      quote: clauses[0],
                    },
                  ],
                },
                {
                  category: '收费与退款',
                  level: '需重点关注',
                  title: '关闭续费需要预留时间',
                  explanation: '扣款可能在到期前发生，等到到期当天再取消可能来不及。',
                  conditions: '已开启自动续费。',
                  suggestion: '至少提前24小时关闭，并检查取消状态。',
                  citations: [{ source_id: material.id, block_id: 'b1', quote: clauses[1] }],
                },
                {
                  category: '收费与退款',
                  level: '需要确认',
                  title: '退款存在条件限制',
                  explanation:
                    '条款约定生效后的费用原则上不退，同时保留法律规定和服务方原因的例外。',
                  conditions: '会员已生效。',
                  suggestion: '如涉及误扣费或服务问题，先向平台确认适用例外。',
                  citations: [{ source_id: material.id, block_id: 'b1', quote: clauses[2] }],
                },
              ],
              uncertainties: [],
            }
          : { source_id: material.id, start: 0, count: 12 };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call-1',
                  type: 'function',
                  function: { name, arguments: JSON.stringify(args) },
                },
              ],
            },
          },
        ],
        usage: { total_tokens: 200 },
      }),
    );
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  const settings = {
    base_url: `http://127.0.0.1:${provider.address().port}/v1`,
    model: 'protocol-test-double',
    max_tokens: 4000,
    token_budget: 60000,
  };
  const python =
    process.env.AGREEMENT_PYTHON ||
    path.resolve('.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'agreement-archive-ui-'));
  const archivePath = path.join(folder, 'session.ars');
  const startEngine = () =>
    new EngineBridge(python, ['-m', 'engine'], { cwd: path.resolve('.') }, (event) => {
      page
        .evaluate(
          (value) => window.dispatchEvent(new CustomEvent('engine-test-event', { detail: value })),
          event,
        )
        .catch(() => {});
    });
  let engine = startEngine();
  let exported = '';
  await page.exposeFunction('engineRequest', (id, method, params) =>
    engine.request(method, method === 'review' ? { ...params, config: settings } : params, id),
  );
  await page.exposeFunction('exportRecord', (content) => {
    exported = content;
    return true;
  });
  await page.exposeFunction('saveArchive', async (view, behavior) => {
    if (behavior === 'cancel') return false;
    if (behavior === 'fail') throw new Error('模拟归档写入失败');
    await engine.request('save_session', { path: archivePath, view });
    return true;
  });
  await page.exposeFunction('loadArchive', () =>
    engine.request('load_session', { path: archivePath }),
  );
  await page.exposeFunction('bindTestWindow', () =>
    engine.request('add_text', { text: '新窗口中的退款约定。', title: '补充协议窗口' }),
  );
  await page.addInitScript((settings) => {
    window.agreement = {
      request: (...args) => window.engineRequest(...args),
      getSettings: async () => ({ ...settings, api_key: '', secure_storage: false }),
      exportReport: (content) => window.exportRecord(content),
      saveSession: (view) => window.saveArchive(view, window.saveBehavior),
      loadSession: () => window.loadArchive(),
      listWindows: async () => [{ id: 'window:7', name: '补充协议窗口' }],
      getWindowPermissions: async () => ({
        platform: 'darwin',
        application: true,
        engine: true,
        screen_capture: true,
      }),
      bindWindow: () => window.bindTestWindow(),
      onEvent: (callback) => {
        const listener = (e) => callback(e.detail);
        window.addEventListener('engine-test-event', listener);
        return () => window.removeEventListener('engine-test-event', listener);
      },
    };
  }, settings);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.setViewportSize({ width: 500, height: 700 });
    await page.goto('/');
    await page.screenshot({ path: 'test-results/desktop-empty.png', fullPage: true });
    const text = clauses.join('');
    await page.getByRole('button', { name: '文本', exact: true }).click();
    await expect(page.getByRole('button', { name: '材料 0', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByLabel('协议正文').fill(text);
    await page.getByRole('button', { name: '审查', exact: true }).click();
    await page.getByRole('button', { name: '材料 0', exact: true }).click();
    await expect(page.getByLabel('协议正文')).toHaveValue(text);
    await page.screenshot({ path: 'test-results/panel-materials.png', animations: 'disabled' });
    await page.getByRole('button', { name: '添加文字', exact: true }).click();
    await expect(page.locator('.source-item')).toHaveCount(1);
    await page.getByLabel('同意将本次材料与问题发送给上述模型服务').check();
    await page.getByLabel('你的用途或关注点').fill('取消续费之后还能使用吗？');
    await page.getByRole('button', { name: '开始审查', exact: true }).click();
    await expect(page.getByRole('button', { name: '恢复任务', exact: true })).toBeVisible();
    await expect(page.locator('.recovery-note')).toContainText('进度和正文已保留');
    await page.getByRole('button', { name: '恢复任务', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(1);
    await expect(page.getByRole('button', { name: '继续审查', exact: true })).toBeInViewport();
    await expect(page.getByRole('button', { name: '发送与读取设置', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.getByRole('button', { name: '发送与读取设置', exact: true }).click();
    await expect(page.getByLabel('同意将本次材料与问题发送给上述模型服务')).toBeChecked();
    await page.getByRole('button', { name: '发送与读取设置', exact: true }).click();
    await page.screenshot({ path: 'test-results/floating-preview.png', animations: 'disabled' });
    await page.getByRole('button', { name: '展开', exact: true }).click();
    await page.setViewportSize({ width: 1120, height: 780 });
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    await expect(page.getByRole('button', { name: '整理正文', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('heading', { name: '取消续费不影响已购期限' })).toBeVisible();
    const composerBefore = await page.locator('.review-composer').boundingBox();
    await page.screenshot({ path: 'test-results/organized-body.png', animations: 'disabled' });
    await page
      .getByRole('heading', { name: '退款存在条件限制', exact: true })
      .scrollIntoViewIfNeeded();
    const composerAfter = await page.locator('.review-composer').boundingBox();
    expect(composerAfter.y).toBeCloseTo(composerBefore.y, 0);
    await expect(page.getByRole('button', { name: '继续审查', exact: true })).toBeInViewport();
    await page.getByRole('button', { name: '原文依据 1 ↗' }).first().click();
    await expect(page.locator('mark')).toHaveText(clauses[0]);
    await expect(page.getByRole('button', { name: '整理正文', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '查看原始材料', exact: true }).click();
    await expect(page.locator('mark')).toHaveText(clauses[0]);
    await expect(page.getByRole('button', { name: '原始材料', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '整理正文', exact: true }).click();
    await page.locator('.document-provenance summary').click();
    await page.locator('.document-provenance button').click();
    await expect(page.locator('mark')).toHaveText(text);
    holdNextReview = true;
    await page.getByLabel('你的用途或关注点').fill('请结合剩余有效期再解释一次。');
    await page.getByRole('button', { name: '继续审查', exact: true }).click();
    await expect(page.locator('.review-progress')).toBeVisible();
    await expect(page.locator('.conversation-assistant')).toHaveCount(1);
    await expect.poll(() => typeof releaseReview).toBe('function');
    await expect(page.locator('.conversation-user').last()).toContainText(
      '请结合剩余有效期再解释一次。',
    );
    // Reading earlier messages must not be interrupted when the next answer arrives.
    await page.locator('.workspace').evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect.poll(() => page.locator('.workspace').evaluate((el) => el.scrollTop)).toBe(0);
    releaseReview();
    await expect(page.locator('.conversation-assistant')).toHaveCount(2);
    await expect(page.getByRole('heading', { name: '取消续费不影响已购期限' })).toHaveCount(2);
    await expect(page.getByRole('button', { name: '最新消息 ↓' })).toBeVisible();
    expect(await page.locator('.workspace').evaluate((el) => el.scrollTop)).toBe(0);
    await expect(page.locator('.conversation-user').first()).toContainText(
      '取消续费之后还能使用吗？',
    );
    await expect(page.locator('.conversation-user').last()).toContainText(
      '请结合剩余有效期再解释一次。',
    );
    await page.getByRole('button', { name: '导出记录', exact: true }).first().click();
    await expect.poll(() => exported).toContain(clauses[0]);
    expect(exported).toContain(clauses[2]);
    expect(exported).toContain('第 1 轮：');
    expect(exported).not.toContain('第 2 轮：');
    await page.getByRole('button', { name: '收起', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(2);
    await expect(page.locator('.review-preview')).toHaveCount(2);
    await page.setViewportSize({ width: 500, height: 700 });
    await expect(page.locator('.conversation-assistant .results')).toHaveCount(0);
    await expect(page.locator('.review-preview').first().locator('.preview-finding')).toHaveCount(
      3,
    );
    await expect(page.locator('.review-preview').last()).toContainText('第 2 轮：');
    // Opening an older preview must expand that round, rather than jump to the latest.
    await page.getByRole('button', { name: '查看全部', exact: true }).first().click();
    // Native Electron bounds change after the renderer switches to expanded content.
    await page.setViewportSize({ width: 1120, height: 780 });
    await expect(page.locator('.review-preview')).toHaveCount(0);
    await expect(page.locator('.conversation-assistant .results')).toHaveCount(2);
    await expect(
      page.locator('.conversation-assistant').first().locator('.message-author'),
    ).toBeInViewport();
    await expect(page.locator('.conversation-assistant').first().locator('.summary')).toContainText(
      '第 1 轮：',
    );
    await page.getByRole('button', { name: '收起', exact: true }).click();
    await page.locator('.review-preview').last().locator('.preview-finding').first().click();
    await expect(
      page.locator('.conversation-assistant').last().locator('.message-author'),
    ).toBeInViewport();
    await page.screenshot({
      path: 'test-results/desktop-review.png',
      fullPage: true,
      animations: 'disabled',
    });
    await page.getByLabel('你的用途或关注点').fill('归档后的追问');
    await page.getByRole('button', { name: '会话归档', exact: true }).click();
    const archiveDialog = page.getByRole('dialog', { name: '会话归档' });
    await expect(archiveDialog.getByRole('button', { name: '导入会话归档' })).toBeDisabled();
    await archiveDialog.getByRole('button', { name: '保存会话归档' }).click();
    await expect(archiveDialog.getByRole('status')).toContainText('会话已保存');
    await archiveDialog.getByRole('button', { name: '关闭归档' }).click();
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    await page.getByRole('button', { name: '取消新建', exact: true }).click();
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    await page.getByRole('button', { name: '不保存，直接新建', exact: true }).click();
    await expect(page.locator('.source-item')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '添加一份协议', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '开始审查', exact: true })).toHaveCount(0);
    engine.stop();
    engine = startEngine(); // No in-memory state survives this process replacement.
    await page.reload();
    await page.getByRole('button', { name: '会话归档', exact: true }).click();
    await page.getByRole('button', { name: '导入会话归档', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '会话归档' })).toHaveCount(0);
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    await expect(page.getByLabel('你的用途或关注点')).toHaveValue('归档后的追问');
    await expect(page.getByRole('button', { name: '恢复任务', exact: true })).toBeDisabled();
    await expect(page.locator('.conversation-assistant')).toHaveCount(2);
    await expect(page.locator('.conversation-materials')).toHaveCount(1);
    await expect(page.locator('.conversation-notice')).toHaveCount(1);
    await page.getByRole('button', { name: '原文依据 1 ↗' }).first().click();
    await expect(page.locator('mark')).toHaveText(clauses[0]);
    await page.getByLabel('同意将本次材料与问题发送给上述模型服务').check();
    await page.getByRole('button', { name: '恢复任务', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(3);
    await page.getByRole('button', { name: '文本', exact: true }).click();
    await page.getByLabel('协议正文').fill('额外补充的使用条件。');
    await page.getByRole('button', { name: '添加文字', exact: true }).click();
    await expect(page.getByText('已添加新材料，继续审查后更新结论。')).toBeVisible();
    await expect(page.locator('.conversation-assistant')).toHaveCount(3);
    await expect(page.locator('.conversation-materials')).toHaveCount(2);
    await page.getByRole('button', { name: '原文依据 1 ↗' }).first().click();
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    await expect(page.getByRole('button', { name: '继续审查', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: '窗口', exact: true }).click();
    await page.getByRole('button', { name: '补充协议窗口', exact: true }).click();
    await page.getByRole('button', { name: '允许并开始审查', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(4);
    await expect(page.locator('.conversation-materials')).toHaveCount(3);
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    expect(continuations.at(-1).state.materials).toHaveLength(3);
    expect(continuations.at(-1).state.documents).toHaveLength(1);
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    const newDialog = page.getByRole('dialog', { name: '新建会话' });
    await page.evaluate(() => {
      window.saveBehavior = 'cancel';
    });
    await newDialog.getByRole('button', { name: '保存并新建' }).click();
    await expect(newDialog).toBeVisible();
    await expect(page.locator('.conversation-assistant')).toHaveCount(4);
    await page.evaluate(() => {
      window.saveBehavior = 'fail';
    });
    await newDialog.getByRole('button', { name: '保存并新建' }).click();
    await expect(newDialog.getByRole('alert')).toContainText('模拟归档写入失败');
    await page.evaluate(() => {
      window.saveBehavior = '';
    });
    await newDialog.getByRole('button', { name: '保存并新建' }).click();
    await expect(newDialog).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '添加一份协议' })).toBeVisible();
    await expect(page.locator('.document-content')).not.toContainText(clauses[0]);
    await page.getByRole('button', { name: '会话归档', exact: true }).click();
    await page.getByRole('button', { name: '导入会话归档', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(4);
    await expect(page.getByRole('button', { name: '材料 3', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '窗口', exact: true }).click();
    await page.getByRole('button', { name: '补充协议窗口', exact: true }).click();
    await page.getByRole('button', { name: '允许并开始审查', exact: true }).click();
    await expect(page.locator('.conversation-assistant')).toHaveCount(5);
    await expect(page.locator('.document-content')).toContainText(clauses[0]);
    expect(continuations.at(-1).state.materials).toHaveLength(4);
    await page.getByRole('button', { name: '新建会话', exact: true }).click();
    await page.screenshot({ path: 'test-results/new-session.png', fullPage: true });
    await page.getByRole('button', { name: '取消新建', exact: true }).click();
    expect(errors).toEqual([]);
  } finally {
    engine.stop();
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
    await fs.rm(folder, { recursive: true, force: true });
  }
});
