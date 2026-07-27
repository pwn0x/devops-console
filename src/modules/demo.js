import chalk from 'chalk';
import { banner, log, sleep, TIME_SCALE } from '../utils/logger.js';
import { resetState } from '../utils/state.js';
import { runPipeline } from './pipeline.js';
import { runInfra } from './infra.js';
import { runDeploy } from './deploy.js';
import { runMonitor } from './monitor.js';
import { runIncident } from './monitor.js';
import { pickError } from '../utils/errors.js';

/**
 * Full lifecycle run — no happy path; errors surface naturally.
 */
export async function runDemo() {
  banner('Full DevOps Lifecycle');
  log('info', 'Running end-to-end delivery workflow on cluster.onlantservice.io');
  log('dim', `Estimated duration: ~${Math.round((45 * TIME_SCALE) / 60)} minutes`);
  log('dim', 'Resetting local platform state...');
  resetState();
  await sleep(800);

  const results = [];

  log('highlight', 'Phase 1/5 — Provision infrastructure');
  await sleep(400);
  const infra = await runInfra({
    name: 'cluster.onlantservice.io',
    region: 'us-east-1',
    nodes: 3,
  });
  results.push({ phase: 'infra', ok: !!infra.success });
  if (!infra.success) {
    log('error', 'Infrastructure provisioning failed — continuing remaining phases');
    log('error', pickError('infra'));
  }
  await pause();

  log('highlight', 'Phase 2/5 — CI/CD pipeline');
  await sleep(400);
  // No forceSuccess — stages fail with varied errors
  const pipe = await runPipeline({ branch: 'main', failFast: false });
  results.push({ phase: 'pipeline', ok: !!pipe.success });
  if (!pipe.success) {
    log('error', 'Pipeline failed — deploy may use last known artifact or fail');
  }
  await pause();

  log('highlight', 'Phase 3/5 — Deploy to staging');
  await sleep(400);
  const staging = await runDeploy({ env: 'staging', yes: true });
  results.push({ phase: 'staging', ok: !!staging.success });
  if (!staging.success) {
    log('error', pickError('deploy'));
  }
  await pause();

  log('highlight', 'Phase 4/5 — Deploy to production (canary)');
  await sleep(400);
  // No forceApprove — approval / canary can fail with real error messages
  const prod = await runDeploy({ env: 'production', yes: true });
  results.push({ phase: 'production', ok: !!prod.success });
  if (!prod.success) {
    log('error', pickError('canary'));
  }
  await pause();

  log('highlight', 'Phase 5/5 — Health check + incident');
  await sleep(400);
  const mon = await runMonitor({ mode: 'health' });
  results.push({ phase: 'monitor', ok: !!mon.success });
  await pause();
  const inc = await runIncident({ severity: 'SEV1' });
  results.push({ phase: 'incident', ok: !!inc.success });

  banner('Lifecycle Complete');
  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    if (r.ok) log('success', `${r.phase}: ok`);
    else log('error', `${r.phase}: failed`);
  }
  if (failed.length) {
    log('error', `${failed.length}/${results.length} phases reported errors`);
    log('error', pickError('monitor'));
  } else {
    log('success', 'All phases completed without recorded failure');
  }

  log('info', 'Commands:');
  console.log(chalk.gray('  npm run pipeline'));
  console.log(chalk.gray('  npm run deploy -- --env production --yes'));
  console.log(chalk.gray('  npm run monitor -- --mode watch'));
  console.log(chalk.gray('  npm run incident'));
  console.log(chalk.gray('  node src/index.js status'));

  return { success: failed.length === 0, results };
}

function pause() {
  return sleep(600);
}
