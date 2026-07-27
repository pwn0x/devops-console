import chalk from 'chalk';
import ora from 'ora';
import { banner, log, section, table, sleep, randomBetween, chance } from '../utils/logger.js';
import { loadState, saveState, addHistory } from '../utils/state.js';
import { pickError } from '../utils/errors.js';

const STAGES = [
  {
    name: 'Checkout',
    description: 'Clone repository & checkout branch',
    duration: [400, 800],
    failRate: 45,
    errorKey: 'checkout',
  },
  {
    name: 'Install Dependencies',
    description: 'npm ci / lockfile install',
    duration: [800, 1400],
    failRate: 50,
    errorKey: 'install',
  },
  {
    name: 'Lint & Static Analysis',
    description: 'ESLint, Prettier, Sonar-style checks',
    duration: [600, 1000],
    failRate: 55,
    errorKey: 'lint',
  },
  {
    name: 'Unit Tests',
    description: 'Jest/Vitest unit suite',
    duration: [1000, 1800],
    failRate: 60,
    errorKey: 'unit',
  },
  {
    name: 'Integration Tests',
    description: 'API & DB integration tests',
    duration: [1200, 2000],
    failRate: 55,
    errorKey: 'integration',
  },
  {
    name: 'Security Scan',
    description: 'SAST + dependency CVE scan',
    duration: [700, 1200],
    failRate: 50,
    errorKey: 'security',
  },
  {
    name: 'Build Artifact',
    description: 'Docker image / bundle build',
    duration: [1000, 1600],
    failRate: 45,
    errorKey: 'build',
  },
  {
    name: 'Push Registry',
    description: 'Push image to container registry',
    duration: [600, 1100],
    failRate: 40,
    errorKey: 'registry',
  },
];

/**
 * Run a full CI/CD pipeline (high chance of varied stage failures).
 * @param {{ branch?: string, failFast?: boolean, skipStages?: string[] }} options
 */
export async function runPipeline(options = {}) {
  const branch = options.branch || 'main';
  // Default: run all stages so multiple different errors surface
  const failFast = options.failFast === true;
  const skipStages = new Set(options.skipStages || []);
  const forceFail = options.forceFail || null;
  const forceSuccess = options.forceSuccess === true;

  banner('CI/CD Pipeline');

  const runId = `run-${Date.now().toString(36)}`;
  const version = `v1.${randomBetween(0, 9)}.${randomBetween(0, 99)}`;

  table([
    ['Run ID', chalk.white(runId)],
    ['Branch', chalk.white(branch)],
    ['Version', chalk.white(version)],
    ['Triggered by', chalk.white('git push')],
    ['Fail-fast', chalk.white(failFast ? 'on' : 'off')],
    ['Started', chalk.white(new Date().toLocaleString())],
  ]);

  const results = [];
  let failed = false;
  const seenErrors = new Set();

  for (const stage of STAGES) {
    if (skipStages.has(stage.name.toLowerCase())) {
      log('dim', `Skipped: ${stage.name}`);
      results.push({ stage: stage.name, status: 'skipped' });
      continue;
    }

    section(`Stage: ${stage.name}`);
    log('dim', stage.description);

    const spinner = ora({ text: `Running ${stage.name}...`, color: 'cyan' }).start();
    const [min, max] = stage.duration;
    await sleep(randomBetween(min, max));

    let status = 'passed';
    let reason = null;

    if (!forceSuccess) {
      if (forceFail && forceFail.toLowerCase() === stage.name.toLowerCase()) {
        status = 'failed';
        reason = pickError(stage.errorKey);
      } else if (chance(stage.failRate)) {
        status = 'failed';
        // Prefer a unique error message when possible
        reason = uniqueError(stage.errorKey, seenErrors);
      }
    }

    // Occasional warning even on pass
    if (status === 'passed' && chance(35)) {
      spinner.succeed(chalk.green(`${stage.name} passed`));
      log('warn', `warning: ${pickError(stage.errorKey)}`);
      const details = pickSuccessDetail(stage.name, version);
      if (details) log('dim', details);
      results.push({ stage: stage.name, status: 'passed', warning: true });
      continue;
    }

    if (status === 'failed') {
      spinner.fail(chalk.red(`${stage.name} failed`));
      log('error', reason);
      // Extra secondary noise errors
      if (chance(40)) {
        log('error', uniqueError(stage.errorKey, seenErrors));
      }
      if (chance(25)) {
        log('warn', `retry ${randomBetween(1, 3)}/3 also failed`);
      }
      results.push({ stage: stage.name, status, reason });
      failed = true;
      if (failFast) {
        log('warn', 'Fail-fast enabled — aborting remaining stages');
        break;
      }
    } else {
      spinner.succeed(chalk.green(`${stage.name} passed`));
      const details = pickSuccessDetail(stage.name, version);
      if (details) log('dim', details);
      results.push({ stage: stage.name, status });
    }
  }

  section('Pipeline Summary');
  const passed = results.filter((r) => r.status === 'passed').length;
  const failedCount = results.filter((r) => r.status === 'failed').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;

  table([
    ['Passed', chalk.green(String(passed))],
    ['Failed', failedCount ? chalk.red(String(failedCount)) : chalk.gray('0')],
    ['Skipped', chalk.gray(String(skipped))],
    ['Outcome', failed ? chalk.red.bold('FAILED') : chalk.green.bold('SUCCESS')],
    ['Artifact', failed ? chalk.gray('n/a') : chalk.white(`app:${version}`)],
  ]);

  if (failedCount > 0) {
    section('Failure details');
    for (const r of results.filter((x) => x.status === 'failed')) {
      log('error', `${r.stage}: ${r.reason}`);
    }
  }

  const state = loadState();
  state.metrics.pipelineRuns += 1;
  addHistory(state, {
    type: 'pipeline',
    runId,
    branch,
    version: failed ? null : version,
    status: failed ? 'failed' : 'success',
    stages: results,
  });
  if (!failed) {
    state.lastArtifact = { version, image: `app:${version}`, branch, runId };
  }
  saveState(state);

  if (!failed) {
    log('success', `Artifact ready for deploy: ${chalk.bold(`app:${version}`)}`);
    log('info', `Next: npm run deploy -- --env staging`);
  } else {
    log('error', `Pipeline failed with ${failedCount} error(s). Fix issues and re-run.`);
  }

  return { success: !failed, version: failed ? null : version, runId, results };
}

function uniqueError(key, seen) {
  let reason = pickError(key);
  let attempts = 0;
  while (seen.has(reason) && attempts < 8) {
    reason = pickError(key);
    attempts += 1;
  }
  seen.add(reason);
  return reason;
}

function pickSuccessDetail(stage, version) {
  const details = {
    Checkout: 'commit abc1234 · 3 files changed',
    'Install Dependencies': '247 packages installed',
    'Lint & Static Analysis': 'lint completed',
    'Unit Tests': `${randomBetween(90, 140)} tests executed`,
    'Integration Tests': `${randomBetween(10, 30)} suites executed`,
    'Security Scan': 'scan completed',
    'Build Artifact': `image app:${version}`,
    'Push Registry': `registry.local/app:${version}`,
  };
  return details[stage] || null;
}
