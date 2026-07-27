#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';
import { runPipeline } from './modules/pipeline.js';
import { runDeploy, runRollback } from './modules/deploy.js';
import { runInfra } from './modules/infra.js';
import { runMonitor, runIncident } from './modules/monitor.js';
import { runDemo } from './modules/demo.js';
import { loadState, resetState } from './utils/state.js';
import { banner, log, section, table } from './utils/logger.js';

const program = new Command();

program
  .name('devops')
  .description(
    'DevOps console: CI/CD pipelines, infrastructure, deployments, monitoring, and incidents'
  )
  .version('1.0.0');

program
  .command('pipeline')
  .description('Run a CI/CD pipeline')
  .option('-b, --branch <name>', 'Git branch', 'main')
  .option('--no-fail-fast', 'Continue after a failed stage')
  .option('--force-fail <stage>', 'Force a named stage to fail')
  .option('--force-success', 'Force all stages to pass')
  .action(async (opts) => {
    await runPipeline({
      branch: opts.branch,
      failFast: opts.failFast,
      forceFail: opts.forceFail,
      forceSuccess: opts.forceSuccess,
    });
  });

program
  .command('deploy')
  .description('Deploy the last build artifact to an environment')
  .option('-e, --env <name>', 'Target environment: dev | staging | production', 'staging')
  .option('-s, --strategy <name>', 'recreate | rolling | canary | blue-green')
  .option('-v, --version <ver>', 'Explicit version (default: last pipeline artifact)')
  .option('-y, --yes', 'Auto-approve change gates')
  .option('--force-approve', 'Always pass approval gate')
  .action(async (opts) => {
    await runDeploy({
      env: opts.env,
      strategy: opts.strategy,
      version: opts.version,
      yes: opts.yes,
      forceApprove: opts.forceApprove,
    });
  });

program
  .command('rollback')
  .description('Rollback an environment to a previous version')
  .option('-e, --env <name>', 'Environment', 'production')
  .option('-v, --version <ver>', 'Target version to roll back to')
  .action(async (opts) => {
    await runRollback({ env: opts.env, version: opts.version });
  });

program
  .command('infra')
  .description('Provision, show, or destroy cloud infrastructure')
  .argument('[action]', 'provision | status | destroy', 'provision')
  .option('-n, --name <name>', 'Cluster name')
  .option('-r, --region <region>', 'Cloud region')
  .option('--nodes <count>', 'Worker node count', '3')
  .option('--node-type <type>', 'Instance type')
  .option('--no-db', 'Skip database')
  .option('--no-lb', 'Skip load balancer')
  .action(async (action, opts) => {
    await runInfra({
      action,
      name: opts.name,
      region: opts.region,
      nodes: opts.nodes,
      nodeType: opts.nodeType,
      db: opts.db,
      lb: opts.lb,
    });
  });

program
  .command('monitor')
  .description('Health checks, live metrics, or alerts')
  .option('-m, --mode <mode>', 'health | watch | alerts', 'health')
  .option('--rounds <n>', 'Watch samples', '5')
  .option('--interval <ms>', 'Watch interval ms', '1500')
  .action(async (opts) => {
    await runMonitor({
      mode: opts.mode,
      rounds: opts.rounds,
      interval: opts.interval,
    });
  });

program
  .command('incident')
  .description('Run an incident response workflow')
  .option('-s, --severity <sev>', 'SEV1 | SEV2 | SEV3 | SEV4')
  .action(async (opts) => {
    await runIncident({ severity: opts.severity });
  });

program
  .command('demo')
  .description('Full lifecycle walkthrough: infra → pipeline → deploy → monitor → incident')
  .action(async () => {
    await runDemo();
  });

program
  .command('status')
  .description('Show platform state: environments, metrics, recent history')
  .action(() => {
    const state = loadState();
    banner('DevOps Console Status');

    section('Environments');
    for (const [name, env] of Object.entries(state.environments)) {
      const status =
        env.status === 'running'
          ? chalk.green(env.status)
          : chalk.gray(env.status);
      table([
        ['Env', chalk.white(name)],
        ['Status', status],
        ['Version', env.version ? chalk.white(env.version) : chalk.gray('—')],
        ['Replicas', chalk.white(String(env.replicas || 0))],
        ['Last deploy', env.lastDeploy ? chalk.gray(env.lastDeploy) : chalk.gray('—')],
      ]);
      console.log();
    }

    section('Last artifact');
    if (state.lastArtifact) {
      table([
        ['Version', chalk.white(state.lastArtifact.version)],
        ['Image', chalk.white(state.lastArtifact.image)],
        ['Branch', chalk.white(state.lastArtifact.branch)],
        ['Run', chalk.gray(state.lastArtifact.runId)],
      ]);
    } else {
      log('dim', 'No artifact yet — run: npm run pipeline');
    }

    section('Metrics');
    table([
      ['Pipeline runs', chalk.white(String(state.metrics.pipelineRuns))],
      ['Deploys', chalk.white(String(state.metrics.deploys))],
      ['Rollbacks', chalk.white(String(state.metrics.rollbacks))],
      ['Incidents', chalk.white(String(state.metrics.incidents))],
    ]);

    section('Infrastructure');
    const { clusters, databases, loadBalancers } = state.infrastructure;
    log(
      'info',
      `Clusters: ${clusters.length} · DBs: ${databases.length} · LBs: ${loadBalancers.length}`
    );

    section('Recent history (max 8)');
    const recent = (state.history || []).slice(0, 8);
    if (!recent.length) {
      log('dim', 'No events yet');
    } else {
      for (const h of recent) {
        const ts = (h.timestamp || '').slice(0, 19).replace('T', ' ');
        const label = h.type.padEnd(10);
        const detail =
          h.version || h.name || h.title || h.id || h.status || '';
        console.log(
          `  ${chalk.gray(ts)}  ${chalk.cyan(label)} ${detail} ${chalk.gray(h.status || '')}`
        );
      }
    }
  });

program
  .command('reset')
  .description('Clear local platform state')
  .action(() => {
    resetState();
    log('success', 'Platform state reset');
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(chalk.red(err.message || err));
  process.exit(1);
});
