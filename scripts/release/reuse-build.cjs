// Reuse platform jobs from main at this exact commit, never PR artifacts.
const targets = [
  { runner: 'windows-2022', platform: 'win', arch: 'x64' },
  { runner: 'macos-15', platform: 'mac', arch: 'arm64' },
  { runner: 'macos-15-intel', platform: 'mac', arch: 'x64' },
];
const key = (target) => `${target.platform}-${target.arch}`;

async function reusableBuild({
  github,
  owner,
  repo,
  sha,
  signed,
  log = console.log,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  let discoveryRetries = 3;
  for (;;) {
    const runs = await github.paginate(github.rest.actions.listWorkflowRuns, {
      owner,
      repo,
      workflow_id: 'build.yml',
      branch: 'main',
      event: 'push',
      head_sha: sha,
      per_page: 100,
    });
    const matching = runs.filter(
      (run) =>
        run.head_sha === sha &&
        run.head_branch === 'main' &&
        run.event === 'push' &&
        run.head_repository?.full_name === `${owner}/${repo}`,
    );
    const reused = {};
    for (const run of matching) {
      const [jobs, artifacts] = await Promise.all([
        github.paginate(github.rest.actions.listJobsForWorkflowRun, {
          owner,
          repo,
          run_id: run.id,
          filter: 'all',
          per_page: 100,
        }),
        github.paginate(github.rest.actions.listWorkflowRunArtifacts, {
          owner,
          repo,
          run_id: run.id,
          per_page: 100,
        }),
      ]);
      for (const target of targets) {
        const id = key(target);
        if (reused[id] || (signed && target.platform === 'mac')) continue;
        // Tie the upload to a successful job attempt, including selective reruns.
        const artifact = artifacts.find(
          (a) =>
            a.name === `installers-${id}-unsigned` &&
            !a.expired &&
            a.size_in_bytes > 0 &&
            jobs.some(
              (job) =>
                job.name === `desktop-${id}` &&
                job.status === 'completed' &&
                job.conclusion === 'success' &&
                Date.parse(a.created_at) >= Date.parse(job.started_at) &&
                Date.parse(a.created_at) <= Date.parse(job.completed_at),
            ),
        );
        if (artifact) reused[id] = String(run.id);
      }
    }
    const missing = targets.filter((target) => !reused[key(target)]);
    const waiting = missing.some((target) => !(signed && target.platform === 'mac'));
    if (waiting && matching.some((run) => run.status !== 'completed')) {
      log('Waiting for the remaining main platform jobs.');
      await sleep(30_000);
    } else if (waiting && !matching.length && discoveryRetries-- > 0) {
      log('Waiting for a simultaneously pushed main build to appear.');
      await sleep(10_000);
    } else {
      for (const target of targets) {
        const id = key(target);
        log(reused[id] ? `${id}: reuse Actions run ${reused[id]}` : `${id}: build and test`);
      }
      return { reused, missing };
    }
  }
}

module.exports = { reusableBuild, targets };
