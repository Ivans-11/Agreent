// Reuse only a successful main push for this exact commit, never PR artifacts.
const installers = ['win-x64', 'mac-arm64', 'mac-x64'].map(
  (target) => `installers-${target}-unsigned`,
);

async function reusableBuild({
  github,
  owner,
  repo,
  sha,
  signed,
  log = console.log,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  // Main builds do not receive signing secrets. A signed release needs its own build.
  if (signed) {
    log('Signed release requested; main packages are unsigned. Building release packages.');
    return '';
  }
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
    for (const run of matching) {
      if (run.status !== 'completed' || run.conclusion !== 'success') continue;
      const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts, {
        owner,
        repo,
        run_id: run.id,
        per_page: 100,
      });
      if (
        installers.every((name) =>
          artifacts.some((a) => a.name === name && !a.expired && a.size_in_bytes > 0),
        )
      ) {
        log(`Reusing tested installers: ${run.html_url}`);
        return String(run.id);
      }
    }
    if (matching.some((run) => run.status !== 'completed')) {
      log('The main build for this commit is still running; waiting for its result.');
      await sleep(30_000);
    } else if (!matching.length && discoveryRetries-- > 0) {
      // Main and tag can be pushed together before Actions registers the main run.
      log('Waiting for a simultaneously pushed main build to appear.');
      await sleep(10_000);
    } else {
      log('No successful main build with all unexpired installers; building release packages.');
      return '';
    }
  }
}

module.exports = { reusableBuild };
