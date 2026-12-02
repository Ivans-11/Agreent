const { test, expect } = require('@playwright/test');
const { createServer } = require('node:http');
const path = require('node:path');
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
  const provider = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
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
    const args =
      read && !organized
        ? {
            document_id: 'terms',
            title: '会员服务协议',
            passages: [{ source_id: material.id, start_block: 'b1' }],
          }
        : read
          ? {
              summary: '取消自动续费后，剩余会员仍在有效期内可用。',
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
  const engine = new EngineBridge(python, ['-m', 'engine'], { cwd: path.resolve('.') }, (event) => {
    page
      .evaluate(
        (value) => window.dispatchEvent(new CustomEvent('engine-test-event', { detail: value })),
        event,
      )
      .catch(() => {});
  });
  let exported = '';
  await page.exposeFunction('engineRequest', (id, method, params) =>
    engine.request(method, method === 'review' ? { ...params, config: settings } : params, id),
  );
  await page.exposeFunction('exportRecord', (content) => {
    exported = content;
    return true;
  });
  await page.addInitScript((settings) => {
    window.agreement = {
      request: (...args) => window.engineRequest(...args),
      getSettings: async () => ({ ...settings, api_key: '', secure_storage: false }),
      exportReport: (content) => window.exportRecord(content),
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
    await expect(page.getByRole('button', { name: '查看全部', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '继续审查', exact: true })).toBeInViewport();
    await expect(page.getByRole('button', { name: '发送与读取设置', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.getByRole('button', { name: '发送与读取设置', exact: true }).click();
    await expect(page.getByLabel('同意将本次材料与问题发送给上述模型服务')).toBeChecked();
    await page.getByRole('button', { name: '发送与读取设置', exact: true }).click();
    await page.screenshot({ path: 'test-results/floating-preview.png', animations: 'disabled' });
    await page.getByRole('button', { name: '查看全部', exact: true }).click();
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
    await page.getByLabel('你的用途或关注点').fill('请结合剩余有效期再解释一次。');
    await page.getByRole('button', { name: '继续审查', exact: true }).click();
    await expect(page.getByRole('heading', { name: '取消续费不影响已购期限' })).toBeVisible();
    await page.getByRole('button', { name: '导出记录', exact: true }).click();
    await expect.poll(() => exported).toContain(clauses[0]);
    expect(exported).toContain(clauses[2]);
    await page.getByRole('button', { name: '收起', exact: true }).click();
    await expect(page.getByRole('button', { name: '查看全部', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查看全部', exact: true }).click();
    await page.screenshot({
      path: 'test-results/desktop-review.png',
      fullPage: true,
      animations: 'disabled',
    });
    await page.getByRole('button', { name: '清空会话', exact: true }).click();
    await expect(page.locator('.source-item')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '添加一份协议', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '开始审查', exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    engine.stop();
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  }
});
