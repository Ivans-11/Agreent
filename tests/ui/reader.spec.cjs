const { test, expect } = require('@playwright/test');

async function setup(page) {
  await page.addInitScript(() => {
    // Human-written fixture for navigation, never a claim about model organization quality.
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5h8AAAAASUVORK5CYII=';
    const sources = ['file', 'window', 'window', 'window'].map((kind, i) => ({
      id: `s${i}`,
      title: i === 0 ? '订阅条款.txt' : '示例应用',
      kind,
      acquired_at: `2026-12-02T10:0${i}:00Z`,
      origin: '',
      sha256: `hash-${i}`,
      blocks: [{ id: 'b1', text: `第 ${i + 1} 份材料：取消续费后，已购期限继续有效。` }],
      links: [],
      warnings: ['窗口读取尚未确认完整性。'],
      completeness: 'partial',
      image: i === 2 ? png : null,
    }));
    const paragraph = (source, text) => ({
      layout: 'paragraphs',
      transcribed: false,
      pieces: [
        { text, citation: { source_id: source.id, block_id: 'b1', quote: source.blocks[0].text } },
      ],
    });
    const terms = {
      id: 'terms',
      title: '会员服务协议',
      version: '2026 年版',
      scope_note: '由两份材料整理。',
      parts: [],
    };
    for (let i = 0; i < 12; i++) {
      terms.parts.push({ ...paragraph(sources[0], `第 ${i + 1} 章 服务条款`), layout: 'heading' });
      terms.parts.push(
        paragraph(
          sources[i % 2],
          sources[i % 2].blocks[0].text +
            '已购买的会员期限继续有效。取消续费不会立即终止已经支付的会员权益。请核对实际购买渠道与服务期限。'.repeat(
              3,
            ),
        ),
      );
    }
    const privacy = {
      id: 'privacy',
      title: '隐私政策',
      version: '2025 年版',
      scope_note: '',
      parts: [paragraph(sources[2], '仅在用户选择相应功能后处理必要信息。')],
    };
    let imported = 0;
    let event;
    window.agreement = {
      getSettings: async () => ({
        model: 'test',
        base_url: 'https://example.com/v1',
        api_key: '',
        max_tokens: 4000,
        token_budget: 0,
      }),
      onEvent: (callback) => {
        event = callback;
        return () => {};
      },
      request: async (id, method) => {
        if (method === 'add_text') return sources[imported++];
        if (method === 'review') {
          sources
            .slice(2)
            .forEach((source) => event({ request_id: id, event: 'source', data: source }));
          return {
            status: 'completed',
            review: {
              summary: '已经整理会员协议与隐私政策。',
              findings: [
                {
                  title: '会员期限',
                  category: '收费',
                  level: '一般说明',
                  explanation: '人工界面测试内容。',
                  conditions: '',
                  suggestion: '',
                  citations: [
                    { source_id: 's0', block_id: 'b1', quote: sources[0].blocks[0].text },
                    { source_id: 's2', block_id: 'image', quote: '' },
                  ],
                },
              ],
              uncertainties: [],
            },
            documents: [terms, privacy],
            coverage: [],
            tokens: 100,
            estimated: false,
          };
        }
        return {};
      },
    };
  });
  await page.setViewportSize({ width: 1120, height: 780 });
  await page.goto('/');
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '文本', exact: true }).click();
    await page.getByLabel('协议正文', { exact: true }).fill('人工界面测试材料');
    await page.getByRole('button', { name: '添加文字', exact: true }).click();
  }
  await page.getByLabel('同意将本次材料与问题发送给上述模型服务').check();
  await page.getByRole('button', { name: '开始审查', exact: true }).click();
  await page.getByRole('button', { name: '查看全部', exact: true }).click();
  return page.getByRole('region', { name: '协议阅读区' });
}

test('choose documents, jump chapters, inspect source and restore reading position', async ({
  page,
}) => {
  const reader = await setup(page);
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await reader.getByLabel('筛选阅读内容').fill('2025');
  await reader.locator('.document-catalog button').click();
  await expect(reader.locator('.document-heading')).toContainText('隐私政策');
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await reader.locator('.document-catalog button', { hasText: '会员服务协议' }).click();
  await reader.getByLabel('跳转章节').selectOption('12');
  const scroll = reader.locator('.document-content');
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBeGreaterThan(500);
  const part = reader.locator('#document-part-12');
  await part.locator('summary').click();
  const position = await scroll.evaluate((e) => e.scrollTop);
  await part.locator('.document-provenance button').click();
  await expect(reader.locator('mark')).toContainText('第 1 份材料');
  await expect(reader.locator('.original-meta details')).not.toHaveAttribute('open', '');
  await reader.getByRole('button', { name: '返回正文阅读位置' }).click();
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBeCloseTo(position, 0);
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await reader.locator('.document-catalog button', { hasText: '隐私政策' }).click();
  await expect(scroll).toContainText('仅在用户选择');
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await reader.locator('.document-catalog button', { hasText: '会员服务协议' }).click();
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBeCloseTo(position, 0);
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await page.screenshot({ path: 'test-results/reader-document-picker.png' });
  await reader.getByRole('button', { name: '选择整理正文' }).click();
  await page.screenshot({ path: 'test-results/reader-body.png' });
});

test('source search distinguishes snapshots, filters related materials and switches text/image', async ({
  page,
}) => {
  const reader = await setup(page);
  await reader.getByRole('button', { name: '原始材料', exact: true }).click();
  await reader.getByRole('button', { name: '选择原始材料' }).click();
  const catalog = reader.locator('.reader-catalog');
  await expect(catalog.locator('.source-item')).toHaveCount(4);
  const windows = catalog.locator('.source-catalog section').filter({ hasText: '窗口读取记录' });
  await expect(windows.locator('.source-item').first()).toContainText('材料 4');
  await catalog.getByLabel('仅显示当前正文的来源').check();
  await expect(catalog.locator('.source-item')).toHaveCount(2);
  await catalog.getByLabel('仅显示当前正文的来源').uncheck();
  await catalog.getByLabel('筛选阅读内容').fill('材料 3');
  await expect(catalog.locator('.source-item')).toHaveCount(1);
  await catalog.locator('.source-item button').click();
  await expect(reader.locator('.original-content')).toContainText('第 3 份材料');
  await expect(reader.locator('.source-image')).toHaveCount(0);
  await reader.getByRole('button', { name: '原始截图' }).click();
  await expect(reader.locator('.source-image')).toBeVisible();
  await expect(reader.locator('.original-block')).toHaveCount(0);
  await reader.getByRole('button', { name: '提取文字' }).click();
  await reader.getByRole('button', { name: '选择原始材料' }).click();
  await catalog.getByLabel('筛选阅读内容').fill('不存在的材料');
  await expect(catalog).toContainText('没有匹配的材料');
  await catalog.getByLabel('筛选阅读内容').fill('');
  await page.screenshot({ path: 'test-results/reader-source-picker.png' });
  await reader.getByRole('button', { name: '选择原始材料' }).click();
  await page.setViewportSize({ width: 500, height: 700 });
  await reader.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(500);
  await expect(reader.getByRole('button', { name: '选择原始材料' })).toBeVisible();
});

test('ambiguous body matches and image citations open raw evidence', async ({ page }) => {
  const reader = await setup(page);
  await page.getByRole('button', { name: '原文依据 1 ↗' }).click();
  await expect(reader.getByRole('button', { name: '原始材料', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(reader.locator('mark')).toContainText('第 1 份材料');
  await page.getByRole('button', { name: '原文依据 2 ↗' }).click();
  await expect(reader.locator('.source-image')).toBeVisible();
  await expect(reader.locator('mark')).toHaveCount(0);
});
