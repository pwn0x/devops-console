const consoleEl = document.getElementById('console');
const connEl = document.getElementById('conn');
const jobBadge = document.getElementById('jobBadge');
const envsEl = document.getElementById('envs');
const artifactEl = document.getElementById('artifact');
const infraEl = document.getElementById('infra');
const historyEl = document.getElementById('history');

let busy = false;
const actionButtons = [...document.querySelectorAll('[data-action]')];

function setBusy(isBusy, action) {
  busy = isBusy;
  actionButtons.forEach((btn) => {
    btn.disabled = isBusy;
  });
  document.getElementById('btnReset').disabled = isBusy;

  if (isBusy) {
    jobBadge.textContent = `running: ${action || 'job'}`;
    jobBadge.className = 'badge badge-busy';
  } else {
    jobBadge.textContent = 'idle';
    jobBadge.className = 'badge badge-idle';
  }
}

function appendLine(className, html) {
  const div = document.createElement('div');
  div.className = `log-line ${className}`;
  div.innerHTML = html;
  consoleEl.appendChild(div);
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function handleLogEvent(ev) {
  if (ev.type === 'banner') {
    appendLine('banner', escapeHtml(ev.title));
    return;
  }
  if (ev.type === 'section') {
    appendLine('section', `── ${escapeHtml(ev.title)}`);
    return;
  }
  if (ev.type === 'table') {
    appendLine(
      'table',
      `<span class="k">${escapeHtml(ev.key)}</span> ${escapeHtml(ev.value)}`
    );
    return;
  }
  // log / console
  const level = ev.level || 'dim';
  const prefix = ev.prefix ? `${escapeHtml(ev.prefix)} ` : '';
  appendLine(`level-${level}`, `${prefix}${escapeHtml(ev.message || '')}`);
}

function renderState(state) {
  if (!state) return;

  // metrics
  const m = state.metrics || {};
  document.querySelectorAll('.metric-val').forEach((el) => {
    const k = el.getAttribute('data-k');
    el.textContent = m[k] ?? 0;
  });

  // environments
  envsEl.innerHTML = '';
  const envs = state.environments || {};
  for (const [name, env] of Object.entries(envs)) {
    const card = document.createElement('div');
    card.className = 'env-card';
    const running = env.status === 'running';
    card.innerHTML = `
      <div class="name">
        <span class="status-dot ${running ? 'running' : 'idle'}"></span>${escapeHtml(name)}
      </div>
      <div class="meta">
        <div>status: ${escapeHtml(env.status || 'idle')}</div>
        <div>version: ${escapeHtml(env.version || '—')}</div>
        <div>replicas: ${escapeHtml(String(env.replicas ?? 0))}</div>
      </div>
    `;
    envsEl.appendChild(card);
  }

  // artifact
  if (state.lastArtifact) {
    const a = state.lastArtifact;
    artifactEl.className = 'kv';
    artifactEl.innerHTML = `
      <div>version: <strong>${escapeHtml(a.version)}</strong></div>
      <div>image: ${escapeHtml(a.image)}</div>
      <div>branch: ${escapeHtml(a.branch)}</div>
      <div>run: ${escapeHtml(a.runId || '')}</div>
    `;
  } else {
    artifactEl.className = 'kv muted';
    artifactEl.textContent = 'No artifact yet';
  }

  // infra
  const infra = state.infrastructure || {};
  const clusters = infra.clusters || [];
  const dbs = infra.databases || [];
  const lbs = infra.loadBalancers || [];
  if (!clusters.length && !dbs.length && !lbs.length) {
    infraEl.className = 'kv muted';
    infraEl.textContent = 'No resources';
  } else {
    infraEl.className = 'kv';
    const lines = [];
    for (const c of clusters) {
      lines.push(`cluster: ${c.name} (${c.region}, ${c.nodes} nodes)`);
    }
    for (const d of dbs) {
      lines.push(`db: ${d.name} · ${d.engine}`);
    }
    for (const lb of lbs) {
      lines.push(`lb: ${lb.dns || lb.name}`);
    }
    infraEl.innerHTML = lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('');
  }

  // history
  historyEl.innerHTML = '';
  const hist = state.history || [];
  if (!hist.length) {
    historyEl.innerHTML = '<div class="kv muted">No events yet</div>';
  } else {
    for (const h of hist.slice(0, 12)) {
      const item = document.createElement('div');
      item.className = 'hist-item';
      const ts = (h.timestamp || '').slice(11, 19);
      const detail = h.version || h.name || h.title || h.id || '';
      const st = h.status || '';
      const stClass = /success|resolved|ready/i.test(st)
        ? 'ok'
        : /fail|error|rolled|blocked/i.test(st)
          ? 'fail'
          : '';
      item.innerHTML = `
        <span class="type">${escapeHtml(h.type || '')}</span>
        ${escapeHtml(detail)}
        <span class="${stClass}">${escapeHtml(st)}</span>
        <div>${escapeHtml(ts)}</div>
      `;
      historyEl.appendChild(item);
    }
  }

  if (typeof state.busy === 'boolean') {
    setBusy(state.busy, state.currentJob);
  }
}

async function runAction(action, opts = {}) {
  if (busy) return;
  setBusy(true, action);
  appendLine('system', `› starting ${escapeHtml(action)}…`);

  try {
    const res = await fetch(`/api/run/${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      appendLine('level-error', `✗ ${escapeHtml(data.error || res.statusText)}`);
      setBusy(false);
    }
    // job finish comes via SSE
  } catch (err) {
    appendLine('level-error', `✗ ${escapeHtml(err.message)}`);
    setBusy(false);
  }
}

// Wire action buttons
actionButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.getAttribute('data-action');
    let opts = {};
    const raw = btn.getAttribute('data-opts');
    if (raw) {
      try {
        opts = JSON.parse(raw);
      } catch {
        /* ignore */
      }
    }
    runAction(action, opts);
  });
});

document.getElementById('btnClear').addEventListener('click', () => {
  consoleEl.innerHTML = '';
});

document.getElementById('btnReset').addEventListener('click', async () => {
  if (busy) return;
  try {
    const res = await fetch('/api/reset', { method: 'POST' });
    const data = await res.json();
    if (data.state) renderState(data.state);
  } catch (err) {
    appendLine('level-error', escapeHtml(err.message));
  }
});

// SSE
function connectSSE() {
  const es = new EventSource('/api/events');

  es.onopen = () => {
    connEl.textContent = 'live';
    connEl.className = 'badge badge-ok';
  };

  es.onerror = () => {
    connEl.textContent = 'reconnecting…';
    connEl.className = 'badge badge-muted';
  };

  es.onmessage = (msg) => {
    let data;
    try {
      data = JSON.parse(msg.data);
    } catch {
      return;
    }

    if (data.kind === 'connected') {
      appendLine('system', 'connected to console');
      return;
    }

    if (data.kind === 'state') {
      renderState(data.state);
      return;
    }

    if (data.kind === 'log') {
      handleLogEvent(data);
      return;
    }

    if (data.kind === 'job') {
      if (data.status === 'started') {
        setBusy(true, data.action);
      } else if (data.status === 'finished') {
        const ok = data.success !== false;
        appendLine(
          ok ? 'level-success' : 'level-warn',
          ok
            ? `✓ job finished: ${escapeHtml(data.action)}`
            : `⚠ job finished with issues: ${escapeHtml(data.action)}`
        );
        setBusy(false);
      } else if (data.status === 'error') {
        appendLine('level-error', `✗ job error: ${escapeHtml(data.error || data.action)}`);
        setBusy(false);
      }
    }
  };
}

// Initial status fetch + SSE
fetch('/api/status')
  .then((r) => r.json())
  .then(renderState)
  .catch(() => {});

connectSSE();
