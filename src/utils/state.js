import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(__dirname, '../../.devops-state.json');

const defaultState = {
  environments: {
    dev: { status: 'idle', version: null, lastDeploy: null, replicas: 0 },
    staging: { status: 'idle', version: null, lastDeploy: null, replicas: 0 },
    production: { status: 'idle', version: null, lastDeploy: null, replicas: 0 },
  },
  infrastructure: {
    clusters: [],
    databases: [],
    loadBalancers: [],
  },
  history: [],
  metrics: {
    deploys: 0,
    rollbacks: 0,
    incidents: 0,
    pipelineRuns: 0,
  },
};

export function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return { ...defaultState, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
    }
  } catch {
    // fall through to default
  }
  return structuredClone(defaultState);
}

export function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function resetState() {
  const state = structuredClone(defaultState);
  saveState(state);
  return state;
}

export function addHistory(state, entry) {
  state.history.unshift({
    ...entry,
    timestamp: new Date().toISOString(),
  });
  state.history = state.history.slice(0, 50);
}
