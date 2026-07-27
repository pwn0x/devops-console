import chalk from 'chalk';

const levels = {
  info: chalk.blue,
  success: chalk.green,
  warn: chalk.yellow,
  error: chalk.red,
  step: chalk.cyan,
  dim: chalk.gray,
  highlight: chalk.magenta,
};

const prefixes = {
  info: 'ℹ',
  success: '✓',
  warn: '⚠',
  error: '✗',
  step: '→',
  dim: '·',
  highlight: '★',
};

/** @type {Set<(event: object) => void>} */
const listeners = new Set();

export function onLog(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitLog(event) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // ignore listener errors
    }
  }
}

function plain(text) {
  if (typeof text !== 'string') return String(text ?? '');
  // strip ANSI escape codes for web clients
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

export function log(level, message) {
  const color = levels[level] || ((s) => s);
  const prefix = prefixes[level] || '·';
  const msg = plain(message);
  console.log(`${color(prefix)} ${message}`);
  emitLog({ type: 'log', level, message: msg, prefix, ts: Date.now() });
}

export function banner(title) {
  const line = '═'.repeat(Math.max(title.length + 4, 40));
  console.log();
  console.log(chalk.bold.cyan(line));
  console.log(chalk.bold.cyan(`  ${title}`));
  console.log(chalk.bold.cyan(line));
  console.log();
  emitLog({ type: 'banner', title: plain(title), ts: Date.now() });
}

export function section(title) {
  console.log();
  console.log(chalk.bold.white(`── ${title} ${'─'.repeat(Math.max(0, 36 - title.length))}`));
  emitLog({ type: 'section', title: plain(title), ts: Date.now() });
}

export function table(rows) {
  for (const [key, value] of rows) {
    console.log(`  ${chalk.gray(key.padEnd(18))} ${value}`);
    emitLog({
      type: 'table',
      key: plain(key),
      value: plain(String(value)),
      ts: Date.now(),
    });
  }
}

/**
 * Time scale so a full lifecycle run lasts ~15 minutes.
 * Override with DEVOPS_TIME_SCALE (e.g. 1 for fast local checks).
 * Base timings sum to ~45s; 20× ≈ 15 minutes.
 */
export const TIME_SCALE = Number(process.env.DEVOPS_TIME_SCALE) || 20;

export function sleep(ms) {
  const scaled = Math.max(0, Math.round(Number(ms) * TIME_SCALE));
  return new Promise((resolve) => setTimeout(resolve, scaled));
}

export function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function chance(percent) {
  return Math.random() * 100 < percent;
}
