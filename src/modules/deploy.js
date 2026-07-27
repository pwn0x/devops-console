import chalk from 'chalk';
import ora from 'ora';
import { banner, log, section, table, sleep, randomBetween, chance } from '../utils/logger.js';
import { loadState, saveState, addHistory } from '../utils/state.js';
import { pickError } from '../utils/errors.js';

const ENV_CONFIG = {
  dev: { replicas: 1, strategy: 'recreate', approval: false, canary: false },
  staging: { replicas: 2, strategy: 'rolling', approval: false, canary: false },
  production: { replicas: 4, strategy: 'canary', approval: true, canary: true },
};

/**
 * Deploy application to an environment (frequent varied failures).
 */
export async function runDeploy(options = {}) {
  const env = (options.env || 'staging').toLowerCase();
  const strategy = options.strategy || ENV_CONFIG[env]?.strategy || 'rolling';
  const autoApprove = options.yes === true;

  if (!ENV_CONFIG[env]) {
    log('error', `Unknown environment: ${env}. Use dev | staging | production`);
    return { success: false };
  }

  banner(`Deploy → ${env.toUpperCase()}`);

  const state = loadState();
  const artifact = state.lastArtifact;

  if (!artifact && !options.version) {
    log('error', 'No build artifact found. Run the pipeline first: npm run pipeline');
    log('error', pickError('build'));
    return { success: false };
  }

  const version = options.version || artifact.version;
  const image = options.image || artifact?.image || `app:${version}`;
  const cfg = ENV_CONFIG[env];
  const previous = state.environments[env];

  table([
    ['Environment', chalk.white(env)],
    ['Version', chalk.white(version)],
    ['Image', chalk.white(image)],
    ['Strategy', chalk.white(strategy)],
    ['Replicas', chalk.white(String(cfg.replicas))],
    ['Previous', previous.version ? chalk.gray(previous.version) : chalk.gray('none')],
  ]);

  // Approval gate (production)
  if (cfg.approval && !autoApprove) {
    section('Change Approval Gate');
    log('warn', 'Production deploy requires approval.');
    log('info', 'Pass --yes to auto-approve.');
    const spinner = ora('Waiting for approver...').start();
    await sleep(1200);
    if (chance(55) && !options.forceApprove) {
      spinner.fail('Approval denied / timed out');
      log('error', pickError('approval'));
      addHistory(state, { type: 'deploy', env, version, status: 'blocked' });
      saveState(state);
      return { success: false, reason: 'approval_denied' };
    }
    spinner.succeed('Approved by change board');
  } else if (cfg.approval && autoApprove && chance(25) && !options.forceApprove) {
    section('Change Approval Gate');
    log('error', pickError('approval'));
    addHistory(state, { type: 'deploy', env, version, status: 'blocked' });
    saveState(state);
    return { success: false, reason: 'approval_denied' };
  }

  // Pre-deploy checks
  section('Pre-deploy Checks');
  let preOk = true;
  preOk = (await runStep('Validate image exists in registry', 500, 900, 40, 'predeploy')) && preOk;
  preOk = (await runStep('Check cluster capacity', 400, 700, 35, 'predeploy')) && preOk;
  preOk = (await runStep('Verify secrets / config maps', 400, 800, 40, 'predeploy')) && preOk;

  if (env === 'production' && previous.version) {
    preOk =
      (await runStep('Confirm staging green for same version', 500, 900, 45, 'predeploy')) && preOk;
  }

  if (!preOk) {
    log('error', 'Pre-deploy checks failed — aborting deploy');
    addHistory(state, { type: 'deploy', env, version, status: 'failed', strategy });
    saveState(state);
    return { success: false, reason: 'predeploy_failed' };
  }

  // Deployment strategy
  section(`Deploy Strategy: ${strategy}`);
  let deployOk = true;

  if (strategy === 'canary' || (cfg.canary && strategy !== 'rolling' && strategy !== 'recreate')) {
    deployOk = await canaryDeploy(cfg.replicas, version);
  } else if (strategy === 'blue-green') {
    deployOk = await blueGreenDeploy(cfg.replicas, version);
  } else if (strategy === 'recreate') {
    deployOk = await recreateDeploy(cfg.replicas, version);
  } else {
    deployOk = await rollingDeploy(cfg.replicas, version);
  }

  if (!deployOk) {
    section('Automatic Rollback');
    log('warn', 'Health checks failed — initiating rollback');
    log('error', pickError('deploy'));
    const rbOk = await runStep(
      `Restore previous version ${previous.version || 'n/a'}`,
      800,
      1400,
      30,
      'rollback'
    );
    if (!rbOk) {
      log('error', pickError('rollback'));
      log('error', 'Rollback incomplete — manual intervention required');
    }
    state.metrics.rollbacks += 1;
    state.environments[env] = {
      ...previous,
      status: previous.version ? 'running' : 'idle',
    };
    addHistory(state, {
      type: 'deploy',
      env,
      version,
      status: 'rolled_back',
      strategy,
    });
    saveState(state);
    log('error', `Deploy of ${version} to ${env} rolled back`);
    return { success: false, rolledBack: true };
  }

  // Post-deploy
  section('Post-deploy Verification');
  let postOk = true;
  postOk = (await runStep('Smoke tests', 600, 1000, 45, 'postdeploy')) && postOk;
  postOk = (await runStep('Synthetic transaction check', 500, 900, 40, 'postdeploy')) && postOk;
  postOk = (await runStep('Update service discovery / DNS', 400, 700, 30, 'postdeploy')) && postOk;

  if (!postOk) {
    section('Automatic Rollback');
    log('error', 'Post-deploy verification failed');
    log('error', pickError('postdeploy'));
    await runStep(`Restore previous version ${previous.version || 'n/a'}`, 800, 1400, 25, 'rollback');
    state.metrics.rollbacks += 1;
    state.environments[env] = {
      ...previous,
      status: previous.version ? 'running' : 'idle',
    };
    addHistory(state, { type: 'deploy', env, version, status: 'rolled_back', strategy });
    saveState(state);
    log('error', `Deploy of ${version} to ${env} rolled back after post-checks`);
    return { success: false, rolledBack: true };
  }

  state.environments[env] = {
    status: 'running',
    version,
    image,
    lastDeploy: new Date().toISOString(),
    replicas: cfg.replicas,
  };
  state.metrics.deploys += 1;
  addHistory(state, {
    type: 'deploy',
    env,
    version,
    status: 'success',
    strategy,
  });
  saveState(state);

  section('Deploy Complete');
  table([
    ['Status', chalk.green.bold('SUCCESS')],
    ['Environment', chalk.white(env)],
    ['Version', chalk.white(version)],
    ['Replicas', chalk.white(String(cfg.replicas))],
    ['URL', chalk.cyan(envUrl(env))],
  ]);
  log('success', `Deployed ${version} to ${env}`);

  return { success: true, env, version };
}

/**
 * Explicit rollback of an environment to a previous version.
 */
export async function runRollback(options = {}) {
  const env = (options.env || 'production').toLowerCase();
  banner(`Rollback → ${env.toUpperCase()}`);

  const state = loadState();
  const current = state.environments[env];

  if (!current?.version) {
    log('error', `Nothing deployed on ${env}`);
    log('error', pickError('rollback'));
    return { success: false };
  }

  const target = options.version || findPreviousVersion(state, env, current.version);

  table([
    ['Environment', chalk.white(env)],
    ['Current', chalk.yellow(current.version)],
    ['Rollback to', chalk.white(target || 'unknown')],
  ]);

  if (!target) {
    log('error', 'No previous version found in history');
    log('error', pickError('rollback'));
    return { success: false };
  }

  section('Rollback Steps');
  let ok = true;
  ok = (await runStep('Freeze new traffic / scale canary to 0', 500, 800, 35, 'rollback')) && ok;
  ok = (await runStep(`Redeploy ${target}`, 1000, 1600, 40, 'rollback')) && ok;
  ok = (await runStep('Shift 100% traffic to previous release', 600, 1000, 30, 'rollback')) && ok;
  ok = (await runStep('Health check after rollback', 500, 900, 40, 'rollback')) && ok;

  if (!ok) {
    log('error', 'Rollback failed — cluster may be in mixed state');
    addHistory(state, {
      type: 'rollback',
      env,
      from: current.version,
      to: target,
      status: 'failed',
    });
    saveState(state);
    return { success: false };
  }

  state.environments[env] = {
    ...current,
    version: target,
    image: `app:${target}`,
    lastDeploy: new Date().toISOString(),
    status: 'running',
  };
  state.metrics.rollbacks += 1;
  addHistory(state, {
    type: 'rollback',
    env,
    from: current.version,
    to: target,
    status: 'success',
  });
  saveState(state);

  log('success', `Rolled back ${env}: ${current.version} → ${target}`);
  return { success: true, env, from: current.version, to: target };
}

async function rollingDeploy(replicas, version) {
  for (let i = 1; i <= replicas; i++) {
    const ok = await runStep(
      `Rolling update pod ${i}/${replicas} → ${version}`,
      600,
      1100,
      45,
      'deploy'
    );
    if (!ok) return false;
  }
  return true;
}

async function canaryDeploy(replicas, version) {
  log('info', 'Canary: 10% traffic → new version');
  let ok = await runStep(`Spin up canary pod (${version})`, 700, 1200, 45, 'canary');
  if (!ok) return false;
  ok = await runStep('Monitor canary metrics (error rate, latency)', 1000, 1500, 55, 'canary');
  if (!ok) return false;
  log('info', 'Canary progressive rollout');
  for (const pct of [25, 50, 100]) {
    ok = await runStep(`Shift traffic to ${pct}%`, 600, 1000, 40, 'canary');
    if (!ok) return false;
  }
  ok = await runStep(`Scale stable set to ${replicas} replicas`, 500, 900, 35, 'deploy');
  return ok;
}

async function blueGreenDeploy(replicas, version) {
  log('info', 'Blue/Green: provision green stack alongside blue');
  let ok = await runStep(
    `Provision green stack (${replicas} pods, ${version})`,
    1000,
    1600,
    40,
    'deploy'
  );
  if (!ok) return false;
  ok = await runStep('Run green smoke tests', 700, 1100, 50, 'postdeploy');
  if (!ok) return false;
  ok = await runStep('Switch load balancer to green', 500, 900, 35, 'deploy');
  if (!ok) return false;
  ok = await runStep('Drain & decommission blue stack', 600, 1000, 30, 'deploy');
  return ok;
}

async function recreateDeploy(replicas, version) {
  let ok = await runStep('Stop old pods', 400, 700, 30, 'deploy');
  if (!ok) return false;
  ok = await runStep(`Start ${replicas} new pod(s) with ${version}`, 800, 1300, 45, 'deploy');
  return ok;
}

async function runStep(label, minMs, maxMs, failPercent = 0, errorKey = 'deploy') {
  const spinner = ora({ text: label, color: 'cyan' }).start();
  await sleep(randomBetween(minMs, maxMs));
  if (failPercent > 0 && chance(failPercent)) {
    spinner.fail(chalk.red(label));
    log('error', pickError(errorKey));
    if (chance(40)) {
      log('error', pickError(errorKey));
    }
    return false;
  }
  if (chance(20)) {
    spinner.succeed(chalk.green(label));
    log('warn', pickError(errorKey));
    return true;
  }
  spinner.succeed(chalk.green(label));
  return true;
}

function envUrl(env) {
  if (env === 'production') return 'https://app.example.com';
  if (env === 'staging') return 'https://staging.app.example.com';
  return 'https://dev.app.example.com';
}

function findPreviousVersion(state, env, current) {
  for (const h of state.history) {
    if (
      h.type === 'deploy' &&
      h.env === env &&
      h.status === 'success' &&
      h.version &&
      h.version !== current
    ) {
      return h.version;
    }
  }
  const m = current?.match(/^v(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const patch = Math.max(0, Number(m[3]) - 1);
    return `v${m[1]}.${m[2]}.${patch}`;
  }
  return null;
}
