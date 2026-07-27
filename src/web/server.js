#!/usr/bin/env node
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import { onLog, emitLog } from '../utils/logger.js';
import { loadState, resetState } from '../utils/state.js';
import { runPipeline } from '../modules/pipeline.js';
import { runDeploy, runRollback } from '../modules/deploy.js';
import { runInfra } from '../modules/infra.js';
import { runMonitor, runIncident } from '../modules/monitor.js';
import { runDemo } from '../modules/demo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3847;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/** @type {Set<import('http').ServerResponse>} */
const sseClients = new Set();

let busy = false;
let currentJob = null;

// Bridge logger → SSE
onLog((event) => {
  broadcast({ kind: 'log', ...event });
});

// Also capture ora spinner lines written to stdout
const ansiRe = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b[@-Z\\-_]/g;
const origWrite = process.stdout.write.bind(process.stdout);
let lineBuf = '';

process.stdout.write = (chunk, encoding, cb) => {
  const result = origWrite(chunk, encoding, cb);
  try {
    const text = typeof chunk === 'string' ? chunk : chunk.toString(encoding || 'utf8');
    lineBuf += text;
    // ora uses \r and erase sequences; flush on newline
    if (lineBuf.includes('\n')) {
      const parts = lineBuf.split('\n');
      lineBuf = parts.pop() || '';
      for (const part of parts) {
        const clean = part.replace(ansiRe, '').replace(/\r/g, '').trim();
        if (clean && !isNoise(clean)) {
          broadcast({
            kind: 'log',
            type: 'console',
            level: inferLevel(clean),
            message: clean,
            ts: Date.now(),
          });
        }
      }
    }
  } catch {
    // ignore
  }
  return result;
};

function isNoise(s) {
  // skip pure spinner frames / empty
  if (s.length < 2) return true;
  if (/^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏\-\\|/\s]+$/.test(s)) return true;
  return false;
}

function inferLevel(msg) {
  if (/✔|✓|passed|success|ok|resolved|complete/i.test(msg)) return 'success';
  if (/✖|✗|failed|error|unreachable/i.test(msg)) return 'error';
  if (/⚠|warn|rollback|degraded|elevated/i.test(msg)) return 'warn';
  if (/ℹ|info|canary|phase/i.test(msg)) return 'info';
  return 'dim';
}

function broadcast(data) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getPublicState() {
  const state = loadState();
  return {
    busy,
    currentJob,
    environments: state.environments,
    lastArtifact: state.lastArtifact || null,
    metrics: state.metrics,
    infrastructure: {
      clusters: state.infrastructure.clusters,
      databases: state.infrastructure.databases,
      loadBalancers: state.infrastructure.loadBalancers,
    },
    history: (state.history || []).slice(0, 20),
  };
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(`data: ${JSON.stringify({ kind: 'connected', ts: Date.now() })}\n\n`);
  res.write(`data: ${JSON.stringify({ kind: 'state', state: getPublicState() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/api/status', (_req, res) => {
  res.json(getPublicState());
});

app.post('/api/reset', (_req, res) => {
  if (busy) {
    return res.status(409).json({ error: 'A job is already running' });
  }
  resetState();
  broadcast({ kind: 'state', state: getPublicState() });
  broadcast({
    kind: 'log',
    type: 'log',
    level: 'success',
    message: 'Platform state reset',
    prefix: '✓',
    ts: Date.now(),
  });
  res.json({ ok: true, state: getPublicState() });
});

const actions = {
  pipeline: async (opts) =>
    runPipeline({
      branch: opts.branch || 'main',
      forceSuccess: opts.forceSuccess === true,
      forceFail: opts.forceFail || null,
      failFast: opts.failFast === true,
    }),
  deploy: async (opts) =>
    runDeploy({
      env: opts.env || 'staging',
      strategy: opts.strategy,
      version: opts.version,
      yes: true,
      forceApprove: opts.forceApprove === true,
    }),
  rollback: async (opts) =>
    runRollback({
      env: opts.env || 'production',
      version: opts.version,
    }),
  infra: async (opts) =>
    runInfra({
      action: opts.action || 'provision',
      name: opts.name,
      region: opts.region || 'us-east-1',
      nodes: opts.nodes || 3,
    }),
  'infra-status': async () => runInfra({ action: 'status' }),
  'infra-destroy': async (opts) =>
    runInfra({ action: 'destroy', name: opts.name }),
  monitor: async (opts) =>
    runMonitor({
      mode: opts.mode || 'health',
      rounds: opts.rounds || 5,
      interval: opts.interval || 1200,
    }),
  incident: async (opts) => runIncident({ severity: opts.severity }),
  demo: async () => runDemo(),
};

app.post('/api/run/:action', async (req, res) => {
  const action = req.params.action;
  const handler = actions[action];

  if (!handler) {
    return res.status(404).json({ error: `Unknown action: ${action}` });
  }
  if (busy) {
    return res.status(409).json({ error: 'A job is already running', currentJob });
  }

  const opts = req.body || {};
  busy = true;
  currentJob = action;
  broadcast({ kind: 'job', status: 'started', action, ts: Date.now() });
  broadcast({ kind: 'state', state: getPublicState() });

  // Respond immediately; stream progress via SSE
  res.json({ ok: true, action, streaming: true });

  try {
    const result = await handler(opts);
    broadcast({
      kind: 'job',
      status: 'finished',
      action,
      success: result?.success !== false,
      result: summarizeResult(result),
      ts: Date.now(),
    });
  } catch (err) {
    emitLog({
      type: 'log',
      level: 'error',
      message: err.message || String(err),
      prefix: '✗',
      ts: Date.now(),
    });
    broadcast({
      kind: 'job',
      status: 'error',
      action,
      error: err.message || String(err),
      ts: Date.now(),
    });
  } finally {
    busy = false;
    currentJob = null;
    broadcast({ kind: 'state', state: getPublicState() });
  }
});

function summarizeResult(result) {
  if (!result || typeof result !== 'object') return null;
  const { success, version, env, runId, incidentId, severity, rolledBack, cluster } = result;
  return { success, version, env, runId, incidentId, severity, rolledBack, cluster: cluster?.name };
}

// SPA fallback (Express 5-compatible)
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api')) {
    return next();
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log();
  console.log(chalk.bold.cyan('  DevOps Console — Web UI'));
  console.log(chalk.gray('  ─────────────────────────'));
  console.log(`  ${chalk.green('➜')}  Local:   ${chalk.cyan(`http://localhost:${PORT}`)}`);
  console.log(`  ${chalk.gray('    API:')}    ${chalk.gray(`http://localhost:${PORT}/api/status`)}`);
  console.log();
});
