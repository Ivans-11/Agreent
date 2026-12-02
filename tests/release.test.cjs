const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reusableBuild } = require('../scripts/reuse-build.cjs');

const run = {
  id: 42,
  head_sha: 'release-commit',
  head_branch: 'main',
  event: 'push',
  head_repository: { full_name: 'example/agreent' },
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://example.com/run/42',
};
const packages = ['win-x64', 'mac-arm64', 'mac-x64'].map((target) => ({
  name: `installers-${target}-unsigned`,
  expired: false,
  size_in_bytes: 100,
}));

function fixture(states, artifacts = packages) {
  const calls = [],
    sleeps = [];
  const api = { listWorkflowRuns: 'runs', listWorkflowRunArtifacts: 'artifacts' };
  let poll = 0;
  return {
    calls,
    sleeps,
    options: {
      owner: 'example',
      repo: 'agreent',
      sha: 'release-commit',
      signed: false,
      log: () => {},
      sleep: async (ms) => sleeps.push(ms),
      github: {
        rest: { actions: api },
        paginate: async (method, params) => {
          calls.push({ method, params });
          return method === 'runs' ? states[Math.min(poll++, states.length - 1)] : artifacts;
        },
      },
    },
  };
}

test('release waits for a simultaneous main build and reuses its completed packages', async () => {
  const f = fixture([[], [{ ...run, status: 'queued', conclusion: null }], [run]]);
  assert.equal(await reusableBuild(f.options), '42');
  assert.deepEqual(f.sleeps, [10_000, 30_000]);
  assert.equal(f.calls.at(-1).params.run_id, 42);
  assert.equal(f.calls[0].params.head_sha, 'release-commit');
});

test('release falls back for missing, expired or unsuccessful packages and rejects other sources', async () => {
  for (const [runs, artifacts] of [
    [[], packages],
    [[{ ...run, conclusion: 'failure' }], packages],
    [[run], packages.slice(1)],
    [[run], packages.map((p) => ({ ...p, expired: true }))],
    [[run], packages.map((p) => ({ ...p, name: p.name.replace('unsigned', 'signed') }))],
    [[{ ...run, head_sha: 'another-commit' }], packages],
    [[{ ...run, event: 'pull_request' }], packages],
    [[{ ...run, head_repository: { full_name: 'another/agreent' } }], packages],
  ]) {
    const f = fixture([runs], artifacts);
    assert.equal(await reusableBuild(f.options), '');
    assert.ok(f.sleeps.length <= 3);
  }
});

test('signed release builds separately and API failure cannot silently select other packages', async () => {
  const f = fixture([[run]]);
  assert.equal(await reusableBuild({ ...f.options, signed: true }), '');
  assert.deepEqual(f.calls, []);
  f.options.github.paginate = async () => {
    throw new Error('API unavailable');
  };
  await assert.rejects(reusableBuild(f.options), /API unavailable/);
});
