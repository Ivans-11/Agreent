// Deterministic local tool-calling service: checks integration, not model intelligence.
const { createServer } = require('node:http');
const assert = require('node:assert/strict');
const { EngineBridge } = require('../../apps/desktop/electron/bridge.cjs');

async function createWindowTestService() {
  let step = 0;
  let reading;
  const service = createServer(async (req, res) => {
    try {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { messages, tools } = JSON.parse(body);
      assert.ok(tools.some((t) => t.function.name === 'interact_window'));
      const material = JSON.parse(messages.find((m) => m.role === 'user').content).materials[0];
      let last = JSON.parse(messages.at(-1).content);
      assert.ok(!last.error, last.error);
      let name, args;
      if (step === 0) {
        name = 'observe_window';
        args = { source_id: material.id, screenshot: false };
      } else if (step <= 3) {
        const action = step === 3 ? 'scroll_down' : 'click';
        const label = step === 1 ? '用户协议' : '展开全文';
        const control = last.controls.find((c) =>
          action === 'click' ? c.label === label : c.actions.includes(action),
        );
        assert.ok(control, `Missing fixture control: ${label}/${action}`);
        name = 'interact_window';
        args = {
          source_id: material.id,
          observation_id: last.observation_id,
          element_id: control.id,
          action,
        };
      } else if (step === 4) {
        name = 'read_source';
        args = { source_id: last.source.id, start: 0, count: 12 };
      } else if (step === 5) {
        reading = last;
        name = 'organize_document';
        args = {
          document_id: 'terms',
          title: '测试用户协议',
          passages: [
            {
              source_id: last.source_id,
              start_block: last.blocks[0].id,
              end_block: last.blocks.at(-1).id,
            },
          ],
        };
      } else {
        last = reading;
        const quote = '取消自动续费后，剩余会员期限继续有效。';
        const block = last.blocks.find((b) => b.text.includes(quote));
        assert.ok(block, 'The actual expanded fixture must be read before citation');
        name = 'submit_review';
        args = {
          summary: '窗口工具链测试：已读取协议正文。',
          findings: [
            {
              category: '付费与退出',
              level: '一般说明',
              title: '取消后的会员期限',
              explanation: '剩余会员期限继续有效。',
              conditions: '已购期限尚未结束。',
              suggestion: '按需关闭续费。',
              citations: [{ source_id: last.source_id, block_id: block.id, quote }],
            },
          ],
          uncertainties: ['这是人工编写的测试条款和固定工具响应，不代表模型评测。'],
        };
      }
      step++;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                tool_calls: [
                  {
                    id: `window-${step}`,
                    type: 'function',
                    function: { name, arguments: JSON.stringify(args) },
                  },
                ],
              },
            },
          ],
          usage: { total_tokens: 100 },
        }),
      );
    } catch (error) {
      res.writeHead(400);
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve));
  return {
    config: {
      base_url: `http://127.0.0.1:${service.address().port}/v1`,
      model: 'window-tool-test-service',
    },
    steps: () => step,
    close: () => new Promise((resolve) => service.close(resolve)),
  };
}

async function runWindowAgent(fixture, python, packagedEngine) {
  const service = await createWindowTestService();
  const engine = new EngineBridge(
    packagedEngine || python,
    packagedEngine ? [] : ['-m', 'engine'],
    { cwd: process.cwd() },
    () => {},
  );
  try {
    const source = await engine.request('add_window', {
      window_id: fixture.id,
      title: fixture.title,
      allow_scroll: true,
      allow_interact: true,
    });
    const result = await engine.request('review', {
      consent: true,
      question: '打开用户协议，展开全文并滚动读取，检查取消续费后的权益。',
      config: service.config,
    });
    assert.equal(service.steps(), 7);
    assert.equal(result.status, 'completed');
    assert.notEqual(result.review.findings[0].citations[0].source_id, source.id);
    return { model_responses: service.steps(), status: result.status, new_evidence_cited: true };
  } finally {
    engine.stop();
    await service.close();
  }
}

module.exports = { runWindowAgent, createWindowTestService };
