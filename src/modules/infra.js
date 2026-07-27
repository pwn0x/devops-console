import chalk from 'chalk';
import ora from 'ora';
import { banner, log, section, table, sleep, randomBetween, chance } from '../utils/logger.js';
import { loadState, saveState, addHistory } from '../utils/state.js';
import { pickError } from '../utils/errors.js';

const REGIONS = ['us-east-1', 'eu-west-1', 'ap-southeast-1'];
const NODE_TYPES = ['t3.medium', 't3.large', 'm5.xlarge'];

/**
 * Provision, inspect, or destroy infrastructure (IaC).
 */
export async function runInfra(options = {}) {
  const action = (options.action || 'provision').toLowerCase();

  if (action === 'status' || action === 'show') {
    return showInfra();
  }
  if (action === 'destroy' || action === 'teardown') {
    return destroyInfra(options);
  }
  return provisionInfra(options);
}

async function provisionInfra(options = {}) {
  banner('Infrastructure as Code — Provision');

  const region = options.region || REGIONS[randomBetween(0, REGIONS.length - 1)];
  const nodes = Number(options.nodes) || 3;
  const nodeType = options.nodeType || NODE_TYPES[1];
  const withDb = options.db !== false;
  const withLb = options.lb !== false;
  const name = options.name || `cluster-${Date.now().toString(36).slice(-5)}`;

  table([
    ['Provider', chalk.white('aws')],
    ['Region', chalk.white(region)],
    ['Cluster', chalk.white(name)],
    ['Node type', chalk.white(nodeType)],
    ['Node count', chalk.white(String(nodes))],
    ['Database', chalk.white(withDb ? 'yes (postgres)' : 'no')],
    ['Load balancer', chalk.white(withLb ? 'yes' : 'no')],
  ]);

  section('Terraform / IaC Plan');
  log('dim', 'terraform plan → + resources will be created');
  await sleep(600);

  if (chance(20)) {
    log('error', pickError('infra'));
    log('warn', 'Plan incomplete — continuing with partial plan');
  }

  const plan = [
    { resource: 'vpc.main', action: 'create' },
    { resource: 'subnet.private[0..2]', action: 'create' },
    { resource: 'eks_cluster.main', action: 'create' },
    { resource: `eks_node_group.workers (${nodes}x ${nodeType})`, action: 'create' },
  ];
  if (withDb) plan.push({ resource: 'rds.postgres', action: 'create' });
  if (withLb) plan.push({ resource: 'lb.application', action: 'create' });
  plan.push({ resource: 'iam.roles', action: 'create' });
  plan.push({ resource: 'security_group.app', action: 'create' });

  for (const p of plan) {
    log('step', chalk.green('+ create') + `  ${p.resource}`);
  }

  section('Apply');
  let failures = 0;
  for (const p of plan) {
    const spinner = ora({ text: `Creating ${p.resource}...`, color: 'cyan' }).start();
    await sleep(randomBetween(500, 1200));
    if (chance(35)) {
      spinner.fail(`Failed: ${p.resource}`);
      log('error', pickError('infra'));
      failures += 1;
      if (chance(50)) {
        log('error', pickError('infra'));
      }
      // Often abort on first hard failure; sometimes continue to show more errors
      if (chance(60) || failures >= 2) {
        log('warn', 'Partial apply — run destroy or retry');
        const st = loadState();
        addHistory(st, {
          type: 'infra',
          action: 'provision',
          name,
          region,
          status: 'failed',
        });
        saveState(st);
        return { success: false };
      }
      continue;
    }
    if (chance(25)) {
      spinner.succeed(chalk.green(`Created ${p.resource}`));
      log('warn', pickError('infra'));
    } else {
      spinner.succeed(chalk.green(`Created ${p.resource}`));
    }
  }

  if (failures > 0 && chance(70)) {
    log('error', `${failures} resource(s) failed during apply`);
    return { success: false };
  }

  const state = loadState();
  const cluster = {
    name,
    region,
    nodes,
    nodeType,
    status: 'ready',
    createdAt: new Date().toISOString(),
  };
  state.infrastructure.clusters.push(cluster);

  const isFqdn = name.includes('.');
  const apiHost = isFqdn ? name : `${name}.k8s.example.com`;
  const dbHost = isFqdn ? `db.${name}` : `${name}-db.rds.example.com`;
  const lbHost = isFqdn ? `lb.${name}` : `${name}.elb.example.com`;
  const kubeName = isFqdn ? name.replace(/\./g, '-') : name;

  if (withDb) {
    state.infrastructure.databases.push({
      name: isFqdn ? `db.${name}` : `${name}-db`,
      engine: 'postgres',
      version: '16',
      region,
      status: 'available',
    });
  }

  if (withLb) {
    state.infrastructure.loadBalancers.push({
      name: `${kubeName}-alb`,
      type: 'application',
      region,
      dns: lbHost,
      status: 'active',
    });
  }

  addHistory(state, {
    type: 'infra',
    action: 'provision',
    name,
    region,
    status: 'success',
  });
  saveState(state);

  section('Outputs');
  table([
    ['Cluster endpoint', chalk.cyan(`https://${apiHost}`)],
    ['Kubeconfig', chalk.gray(`~/.kube/${kubeName}.yaml`)],
    ['DB endpoint', withDb ? chalk.cyan(`${dbHost}:5432`) : chalk.gray('n/a')],
    ['LB DNS', withLb ? chalk.cyan(lbHost) : chalk.gray('n/a')],
  ]);

  log('success', `Infrastructure provisioned: ${name}`);
  return { success: true, cluster };
}

async function destroyInfra(options = {}) {
  banner('Infrastructure as Code — Destroy');

  const state = loadState();
  const clusters = state.infrastructure.clusters;

  if (!clusters.length) {
    log('warn', 'No clusters in state. Nothing to destroy.');
    log('error', pickError('destroy'));
    return { success: true };
  }

  const name = options.name || clusters[clusters.length - 1].name;
  const cluster = clusters.find((c) => c.name === name);

  if (!cluster) {
    log('error', `Cluster not found: ${name}`);
    log('error', pickError('destroy'));
    return { success: false };
  }

  log('warn', `Destroying cluster ${chalk.bold(name)} and related resources...`);

  const resources = [
    'load balancers',
    'node groups',
    'control plane',
    'databases (final snapshot)',
    'security groups',
    'VPC / subnets',
  ];

  for (const r of resources) {
    const spinner = ora({ text: `Destroying ${r}...`, color: 'yellow' }).start();
    await sleep(randomBetween(400, 900));
    if (chance(40)) {
      spinner.fail(chalk.red(`Failed destroying ${r}`));
      log('error', pickError('destroy'));
      if (chance(50)) log('error', pickError('infra'));
      addHistory(state, { type: 'infra', action: 'destroy', name, status: 'failed' });
      saveState(state);
      return { success: false };
    }
    spinner.succeed(chalk.yellow(`Destroyed ${r}`));
  }

  state.infrastructure.clusters = clusters.filter((c) => c.name !== name);
  state.infrastructure.databases = state.infrastructure.databases.filter(
    (d) => !d.name.includes(name) && !d.name.startsWith(name)
  );
  state.infrastructure.loadBalancers = state.infrastructure.loadBalancers.filter(
    (l) => !l.name.includes(name.replace(/\./g, '-')) && !l.name.startsWith(name)
  );
  addHistory(state, { type: 'infra', action: 'destroy', name, status: 'success' });
  saveState(state);

  log('success', `Destroyed ${name}`);
  return { success: true };
}

function showInfra() {
  banner('Infrastructure Status');
  const state = loadState();
  const { clusters, databases, loadBalancers } = state.infrastructure;

  section('Kubernetes Clusters');
  if (!clusters.length) {
    log('dim', 'No clusters provisioned');
    log('warn', pickError('infra'));
  } else {
    for (const c of clusters) {
      const degraded = chance(40);
      table([
        ['Name', chalk.white(c.name)],
        ['Region', chalk.white(c.region)],
        ['Nodes', chalk.white(`${c.nodes} × ${c.nodeType}`)],
        [
          'Status',
          degraded ? chalk.red('degraded') : chalk.green(c.status),
        ],
      ]);
      if (degraded) {
        log('error', pickError('infra'));
        log('error', pickError('monitor'));
      }
      console.log();
    }
  }

  section('Databases');
  if (!databases.length) {
    log('dim', 'No databases');
  } else {
    for (const d of databases) {
      const bad = chance(35);
      log(
        bad ? 'error' : 'info',
        `${d.name} · ${d.engine} ${d.version} · ${d.region} · ${
          bad ? chalk.red('unavailable') : chalk.green(d.status)
        }`
      );
      if (bad) log('error', pickError('infra'));
    }
  }

  section('Load Balancers');
  if (!loadBalancers.length) {
    log('dim', 'No load balancers');
  } else {
    for (const lb of loadBalancers) {
      const bad = chance(30);
      log(
        bad ? 'error' : 'info',
        `${lb.name} · ${lb.dns} · ${bad ? chalk.red('unhealthy') : chalk.green(lb.status)}`
      );
      if (bad) log('error', pickError('monitor'));
    }
  }

  return { success: true };
}
