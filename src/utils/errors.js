import { randomBetween } from './logger.js';

const CATALOG = {
  checkout: [
    'SSH key rejected by git.company.internal:22',
    'Branch origin/main diverged — non-fast-forward',
    'Submodule payments-sdk: 403 Forbidden',
    'LFS objects missing (git-lfs smudge failed)',
    'Clone timeout after 120s (proxy RST)',
    'GPG signature required but commit is unsigned',
  ],
  install: [
    'ERESOLVE unable to resolve dependency tree (react@18 vs 19)',
    'npm ERR! code ETIMEDOUT — registry.npmjs.org',
    'Integrity check failed for package lodash@4.17.21',
    'ENOSPC: no space left on device, write node_modules',
    'Peer dependency @types/node@20 required, found 18',
    'Yarn lockfile out of sync with package.json',
    'Private package @corp/auth: 401 Unauthorized',
  ],
  lint: [
    'ESLint: no-unused-vars (12 errors) in src/api/orders.js',
    'prettier --check failed on 8 files',
    'SonarQube quality gate: coverage < 80%',
    'TypeScript TS2345: Argument of type string is not assignable',
    'Import cycle detected: services/user → services/billing',
    'max-complexity exceeded in processPayment() (22 > 15)',
    'eslint-plugin-security: detect-object-injection',
  ],
  unit: [
    'FAIL src/users.test.js — Expected 200, received 500',
    'AssertionError: expected undefined to equal "active"',
    'Jest: 3 snapshots outdated — run -u to update',
    'TypeError: Cannot read properties of null (reading "id")',
    'Timeout - Async callback was not invoked within 5000ms',
    'Mock of fetch was not called with expected URL',
    'Coverage threshold not met: statements 71% < 85%',
  ],
  integration: [
    'Postgres container failed healthcheck (exit 1)',
    'ECONNREFUSED 127.0.0.1:5432',
    'Redis: WAIT timeout waiting for replica ACK',
    'Kafka topic orders.created not found',
    'Testcontainers: Docker daemon not reachable',
    'Flaky: race in checkout.integration.test.js',
    'Migration 20240712_add_index failed: lock timeout',
  ],
  security: [
    'CRITICAL CVE-2024-12345 in axios@0.21.1 (RCE)',
    'Hardcoded AWS key AKIA… detected in config/prod.env',
    'SAST: SQL injection risk in src/db/query.js:88',
    'Dependency trivy: HIGH openssl buffer overflow',
    'Secret scanner: JWT signing key committed to repo',
    'License policy: GPL-3.0 package blocked in prod image',
    'Container runs as root — CIS benchmark fail',
  ],
  build: [
    'Dockerfile: COPY ./dist failed — path not found',
    'Out of disk on build agent (ephemeral-ssd full)',
    'OOMKilled during webpack production build',
    'multi-stage build: base image pull rate limited',
    'npm run build exited 1: Module not found: ./App',
    'Image layer exceeds registry max size (2 GiB)',
    'BuildKit: failed to solve: failed to compute cache key',
  ],
  registry: [
    '401 Unauthorized — registry token expired',
    '429 Too Many Requests — docker.io rate limit',
    'manifest invalid: digest mismatch after push',
    'network timeout uploading layer sha256:a1b2…',
    'denied: requested access to the resource is denied',
    'TLS handshake timeout to registry.company.io',
  ],
  predeploy: [
    'Image digest not found in registry',
    'Cluster capacity: insufficient CPU (request 4, free 1.2)',
    'Secret app-db-credentials missing in namespace',
    'ConfigMap feature-flags out of sync with GitOps',
    'NetworkPolicy blocks probe to kube-api',
    'admission webhook denied: PodSecurity restricted',
    'Staging version mismatch — not promoted',
  ],
  deploy: [
    'CrashLoopBackOff: container app exit code 137',
    'Readiness probe failed: HTTP 503 /healthz',
    'ImagePullBackOff: pull access denied',
    'OOMKilled during startup (limit 256Mi)',
    'Pod stuck Pending: 0/3 nodes available',
    'FailedCreate: quota exceeded for pods',
    'liveness probe failed — connection refused :8080',
    'Init container migrate: schema conflict',
    'Service mesh: Envoy CDS rejected config',
    'HPA unable to fetch metrics from metrics-server',
  ],
  canary: [
    'Canary error rate 4.8% > budget 1%',
    'p99 latency 890ms (baseline 120ms)',
    'Canary pod CrashLoopBackOff after 3 restarts',
    'Traffic shift aborted by progressive delivery policy',
    'Flagger: analysis failed metric success-rate',
    'Argo Rollouts: experiment deadline exceeded',
  ],
  postdeploy: [
    'Smoke test GET /api/health → 502 Bad Gateway',
    'Synthetic checkout failed at payment step',
    'DNS still points to previous revision (TTL)',
    'Service discovery: endpoint slice empty',
    'TLS cert verify failed on ingress',
    'WAF blocked synthetic probe (false positive)',
  ],
  rollback: [
    'Rollback target image missing from registry',
    'Helm history secret corrupt',
    'Cannot scale down canary: PDB minAvailable',
    'Previous ReplicaSet not found',
    'Rollback health check still failing',
  ],
  infra: [
    'Error: creating EKS: ServiceQuotaExceeded',
    'API rate limit: Throttling: Rate exceeded',
    'InvalidParameter: subnet has no free IPs',
    'UnauthorizedOperation: iam:CreateRole',
    'ResourceInUse: ENI still attached',
    'Timeout waiting for CloudFormation stack',
    'AZ capacity: InsufficientInstanceCapacity',
    'VPC peering route table conflict',
    'RDS: StorageQuotaExceeded',
    'ELB: CertificateNotFound in ACM',
    'Terraform state lock held by another process',
    'KMS key pending deletion — cannot encrypt',
  ],
  destroy: [
    'DependencyViolation: security group has ENIs',
    'DB instance has deletion protection enabled',
    'Load balancer still has registered targets',
    'Cannot delete subnet: network interface in use',
    'Final snapshot failed: IOPS burst exhausted',
  ],
  monitor: [
    'connection refused',
    'timeout after 3s',
    'TLS handshake error',
    'HTTP 503 Service Unavailable',
    'circuit breaker open',
    'DNS NXDOMAIN',
    'certificate expired',
    'auth token invalid',
    'disk usage 97%',
    'too many open files',
  ],
  alert: [
    { severity: 'critical', name: 'HighErrorRate', target: 'production / api' },
    { severity: 'critical', name: 'PodCrashLooping', target: 'production / checkout' },
    { severity: 'critical', name: 'DiskAlmostFull', target: 'node ip-10-0-3-12' },
    { severity: 'critical', name: 'KafkaConsumerLag', target: 'workers / orders' },
    { severity: 'warning', name: 'HighMemoryUsage', target: 'staging / worker-2' },
    { severity: 'warning', name: 'ElevatedLatency', target: 'production / search' },
    { severity: 'warning', name: 'ReplicaNotReady', target: 'staging / api' },
    { severity: 'warning', name: 'SSLCertExpiring', target: 'ingress-tls' },
    { severity: 'warning', name: 'QueueDepthHigh', target: 'sqs / payments' },
    { severity: 'info', name: 'DeployInProgress', target: 'staging' },
    { severity: 'info', name: 'AutoscalerScaleUp', target: 'production / HPA' },
    { severity: 'critical', name: 'DatabaseConnectionsExhausted', target: 'postgres primary' },
    { severity: 'critical', name: 'NodeNotReady', target: 'cluster.onlantservice.io' },
    { severity: 'warning', name: 'ImagePullBackoff', target: 'dev / job-runner' },
  ],
  approval: [
    'Change ticket CHG-4412 rejected by CAB',
    'Approval timeout — no response from on-call manager',
    'Policy: freeze window (release blackout)',
    'Required approver offline / out of office',
    'Risk score too high for auto-approval',
  ],
};

/**
 * Pick a random error message for a category.
 * @param {keyof typeof CATALOG | string} category
 */
export function pickError(category) {
  const list = CATALOG[category];
  if (!list || !list.length) {
    return `Unexpected error in ${category || 'unknown'}`;
  }
  const item = list[randomBetween(0, list.length - 1)];
  if (typeof item === 'string') return item;
  return item;
}

/** Pick several distinct alerts */
export function pickAlerts(count = 5) {
  const pool = [...CATALOG.alert];
  const out = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = randomBetween(0, pool.length - 1);
    const a = pool.splice(idx, 1)[0];
    out.push({ ...a, age: `${randomBetween(1, 90)}m` });
  }
  return out;
}

export { CATALOG };
