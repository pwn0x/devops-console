import chalk from 'chalk';
import ora from 'ora';
import { banner, log, section, table, sleep, randomBetween, chance } from '../utils/logger.js';
import { loadState, saveState, addHistory } from '../utils/state.js';
import { pickError, pickAlerts } from '../utils/errors.js';

/**
 * Run monitoring dashboards, health checks, and alerts.
 */
export async function runMonitor(options = {}) {
  const mode = (options.mode || 'health').toLowerCase();

  if (mode === 'watch' || mode === 'live') {
    return liveWatch(options);
  }
  if (mode === 'alerts') {
    return showAlerts();
  }
  return healthCheck(options);
}

async function healthCheck() {
  banner('Observability — Health Check');

  const state = loadState();
  const envs = Object.entries(state.environments);
  let anyDegraded = false;

  section('Environment Health');
  for (const [name, env] of envs) {
    if (env.status === 'idle' || !env.version) {
      log('dim', `${name.padEnd(12)} idle — not deployed`);
      if (chance(40)) log('error', pickError('monitor'));
      continue;
    }

    const cpu = randomBetween(55, 99);
    const mem = randomBetween(60, 98);
    const errRate = randomBetween(5, 120) / 10;
    const p99 = randomBetween(200, 2500);
    const healthy = errRate < 0.5 && cpu < 90 && mem < 92 && chance(15);

    if (!healthy) anyDegraded = true;

    const statusColor = healthy ? chalk.green : chalk.red;
    log(
      healthy ? 'success' : 'error',
      `${name.padEnd(12)} ${statusColor(healthy ? 'HEALTHY' : 'DEGRADED')}  v${env.version?.replace(/^v/, '') || env.version}`
    );
    table([
      ['Replicas', chalk.white(String(env.replicas))],
      ['CPU', colorMetric(cpu, 70, 85, '%')],
      ['Memory', colorMetric(mem, 75, 90, '%')],
      ['Error rate', colorMetric(errRate, 0.2, 1, '%', true)],
      ['p99 latency', colorMetric(p99, 200, 400, 'ms')],
    ]);
    if (!healthy) {
      log('error', pickError('monitor'));
      log('error', pickError('deploy'));
    }
    console.log();
  }

  section('Service Checks');
  const services = [
    'API gateway',
    'Auth service',
    'Workers / queue',
    'Postgres primary',
    'Redis cache',
    'Object storage',
    'Message bus',
    'CDN edge',
  ];

  let failures = 0;
  for (const svc of services) {
    const spinner = ora({ text: `Checking ${svc}...`, color: 'cyan' }).start();
    await sleep(randomBetween(200, 500));
    const roll = Math.random();
    if (roll < 0.45) {
      spinner.fail(chalk.red(`${svc}: ${pickError('monitor')}`));
      failures += 1;
      if (chance(50)) log('error', pickError('monitor'));
    } else if (roll < 0.75) {
      spinner.warn(chalk.yellow(`${svc}: elevated latency — ${pickError('monitor')}`));
      failures += 1;
    } else {
      spinner.succeed(chalk.green(`${svc}: ok`));
    }
  }

  section('SLIs / SLOs (last 30d)');
  const avail = (99.0 + Math.random() * 0.5).toFixed(2);
  table([
    ['Availability SLO', chalk.white('99.9%') + chalk.red(`  · current ${avail}%`)],
    ['Latency SLO (p99)', chalk.white('< 300ms') + chalk.red(`  · current ${randomBetween(400, 1200)}ms`)],
    ['Error budget', chalk.red(`${randomBetween(0, 18)}% remaining`)],
  ]);
  log('error', 'Error budget nearly exhausted');
  log('error', pickError('monitor'));

  if (anyDegraded || failures > 0) {
    log('error', `Health check reported ${failures} service issue(s)`);
  }

  return { success: failures === 0 && !anyDegraded };
}

async function liveWatch(options = {}) {
  const rounds = Number(options.rounds) || 5;
  const intervalMs = Number(options.interval) || 1500;

  banner('Live Metrics Stream');
  log('info', `Streaming ${rounds} samples every ~${intervalMs}ms`);
  console.log();

  for (let i = 1; i <= rounds; i++) {
    const ts = new Date().toISOString().slice(11, 19);
    const rps = randomBetween(40, 1200);
    const err = (Math.random() * 8 + 0.2).toFixed(2);
    const cpu = randomBetween(40, 99);
    const p99 = randomBetween(80, 1800);

    const line = [
      chalk.gray(ts),
      chalk.white(`sample ${i}/${rounds}`),
      `rps=${chalk.cyan(rps)}`,
      `err%=${Number(err) > 1 ? chalk.red(err) : chalk.yellow(err)}`,
      `cpu%=${cpu > 85 ? chalk.red(cpu) : chalk.yellow(cpu)}`,
      `p99=${p99 > 400 ? chalk.red(p99 + 'ms') : chalk.magenta(p99 + 'ms')}`,
    ].join('  ');

    console.log(line);

    if (chance(70)) {
      log('error', `Alert: ${pickError('monitor')}`);
    }
    if (chance(50)) {
      log('warn', `Alert: elevated error rate ${err}%`);
    }
    if (chance(40)) {
      log('error', pickError('deploy'));
    }

    if (i < rounds) await sleep(intervalMs);
  }

  log('error', 'Watch finished with active alerts');
  return { success: false };
}

async function showAlerts() {
  banner('Alert Manager');

  const alerts = pickAlerts(randomBetween(5, 10));

  for (const a of alerts) {
    const icon =
      a.severity === 'critical'
        ? chalk.red.bold('CRITICAL')
        : a.severity === 'warning'
          ? chalk.yellow.bold('WARNING ')
          : chalk.blue.bold('INFO    ');
    console.log(`  ${icon}  ${chalk.white(a.name)}`);
    log('dim', `target=${a.target}  age=${a.age}`);
    if (a.severity === 'critical' || chance(60)) {
      log('error', pickError('monitor'));
    }
  }

  log('error', `${alerts.length} firing alert(s)`);
  return { success: false, alerts };
}

function colorMetric(value, warnAt, critAt, unit, isFloat = false) {
  const display = isFloat ? value.toFixed(2) : String(value);
  const text = `${display}${unit}`;
  if (value >= critAt) return chalk.red(text);
  if (value >= warnAt) return chalk.yellow(text);
  return chalk.green(text);
}

/**
 * Incident lifecycle: detect → triage → mitigate → resolve (often messy).
 */
export async function runIncident(options = {}) {
  banner('Incident Response');

  const severity = (options.severity || pickSeverity()).toUpperCase();
  const incidentId = `INC-${randomBetween(1000, 9999)}`;

  const scenarios = [
    {
      title: 'Elevated 5xx on checkout API',
      cause: 'Null pointer in payment adapter after last deploy',
      mitigation: 'Rollback production to previous version',
    },
    {
      title: 'Database connection pool exhaustion',
      cause: 'Missing connection close in batch job',
      mitigation: 'Kill runaway queries + hotfix pool settings',
    },
    {
      title: 'CDN cache stampeded origin',
      cause: 'TTL misconfiguration after config push',
      mitigation: 'Restore previous CDN config + rate limit origin',
    },
    {
      title: 'Auth service latency spike',
      cause: 'Hot key in Redis after traffic surge',
      mitigation: 'Scale auth replicas + cache key sharding',
    },
    {
      title: 'Kafka consumer lag explosion',
      cause: 'Poison message blocking partition 7',
      mitigation: 'Skip offset + redeploy consumers',
    },
    {
      title: 'Node disk pressure / eviction storm',
      cause: 'Log volume filled ephemeral storage',
      mitigation: 'Drain node + increase log rotation',
    },
    {
      title: 'TLS cert expired on edge',
      cause: 'Cert-manager renewal webhook down',
      mitigation: 'Manual cert reissue + restart ingress',
    },
  ];

  const scenario = scenarios[randomBetween(0, scenarios.length - 1)];

  table([
    ['Incident', chalk.white(incidentId)],
    ['Severity', severityColor(severity)],
    ['Title', chalk.white(scenario.title)],
    ['Detected', chalk.white(new Date().toLocaleString())],
  ]);

  log('error', pickError('monitor'));
  log('error', pickError('deploy'));

  const phases = [
    {
      name: 'Detect',
      steps: [
        'PagerDuty / alert fires',
        'On-call acknowledges',
        'Open incident channel #inc-' + incidentId.toLowerCase(),
      ],
    },
    {
      name: 'Triage',
      steps: [
        'Check dashboards (RED/USE metrics)',
        'Identify blast radius (envs / users)',
        `Hypothesis: ${scenario.cause}`,
      ],
    },
    {
      name: 'Mitigate',
      steps: [
        scenario.mitigation,
        'Verify error rate trending down',
        'Communicate status to stakeholders',
      ],
    },
    {
      name: 'Resolve',
      steps: [
        'Confirm SLOs recovering',
        'Write timeline notes',
        'Schedule postmortem',
      ],
    },
  ];

  let failedSteps = 0;
  for (const phase of phases) {
    section(phase.name);
    for (const step of phase.steps) {
      const spinner = ora({ text: step, color: 'cyan' }).start();
      await sleep(randomBetween(500, 1100));
      if (chance(40)) {
        spinner.fail(chalk.red(`${step} — failed`));
        log('error', pickError(phase.name === 'Mitigate' ? 'rollback' : 'monitor'));
        failedSteps += 1;
        if (chance(50)) log('error', pickError('deploy'));
      } else if (chance(30)) {
        spinner.warn(chalk.yellow(`${step} — partial`));
        log('warn', pickError('monitor'));
      } else {
        spinner.succeed(chalk.green(step));
      }
    }
  }

  const durationMin = randomBetween(8, 120);
  const resolved = failedSteps < 3 && chance(45);
  const state = loadState();
  state.metrics.incidents += 1;
  addHistory(state, {
    type: 'incident',
    id: incidentId,
    severity,
    title: scenario.title,
    durationMin,
    status: resolved ? 'resolved' : 'open',
  });
  saveState(state);

  section(resolved ? 'Incident Closed' : 'Incident Still Open');
  table([
    [
      'Status',
      resolved ? chalk.green.bold('RESOLVED') : chalk.red.bold('UNRESOLVED'),
    ],
    ['Duration', chalk.white(`${durationMin} minutes`)],
    ['Root cause', chalk.white(scenario.cause)],
    [
      'Follow-up',
      resolved
        ? chalk.gray('Postmortem ticket created')
        : chalk.red('Escalated to secondary on-call'),
    ],
  ]);

  if (resolved) {
    log('success', `${incidentId} resolved`);
  } else {
    log('error', `${incidentId} remains open — ${failedSteps} failed step(s)`);
    log('error', pickError('monitor'));
  }

  return { success: resolved, incidentId, severity };
}

function pickSeverity() {
  const roll = Math.random();
  if (roll < 0.35) return 'SEV1';
  if (roll < 0.65) return 'SEV2';
  if (roll < 0.9) return 'SEV3';
  return 'SEV4';
}

function severityColor(sev) {
  if (sev === 'SEV1') return chalk.bgRed.white.bold(` ${sev} `);
  if (sev === 'SEV2') return chalk.red.bold(sev);
  if (sev === 'SEV3') return chalk.yellow.bold(sev);
  return chalk.blue(sev);
}
