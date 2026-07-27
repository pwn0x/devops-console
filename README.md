# DevOps Console

Node.js CLI and web dashboard for DevOps workflows: CI/CD pipelines, infrastructure, deployments, monitoring, and incident response.

## Features

| Area | Commands | Capabilities |
|------|----------|--------------|
| **CI/CD** | `pipeline` | Checkout, install, lint, unit/integration tests, security scan, build, push to registry |
| **Infrastructure** | `infra` | IaC plan/apply, VPC, K8s cluster, nodes, RDS, load balancer, destroy |
| **Deployment** | `deploy`, `rollback` | Dev / staging / production, rolling / canary / blue-green / recreate, approval gates, auto-rollback |
| **Observability** | `monitor` | Health checks, SLIs/SLOs, live metrics stream, alerts |
| **Incidents** | `incident` | Detect → triage → mitigate → resolve, severities, postmortem |
| **Lifecycle** | `demo` | Full end-to-end delivery walkthrough |

Local state is stored in `.devops-state.json` (environments, artifacts, history, metrics).

## Requirements

- Node.js **18+**

## Setup

```bash
npm install
```

## Web UI

```bash
npm run web
```

Open **http://localhost:3847** for a live dashboard: action buttons, SSE console stream, environments, metrics, infrastructure, and history.

## Quick start (CLI)

```bash
# Full lifecycle walkthrough
npm run demo

# Or step by step
npm run pipeline
npm run deploy -- --env staging
npm run deploy -- --env production --yes
npm run monitor
npm run incident
node src/index.js status
```

## Commands

### Pipeline (CI/CD)

```bash
npm run pipeline
node src/index.js pipeline --branch feature/auth
node src/index.js pipeline --force-success
node src/index.js pipeline --force-fail "Unit Tests"
node src/index.js pipeline --no-fail-fast
```

### Deploy & rollback

```bash
node src/index.js deploy --env dev
node src/index.js deploy --env staging
node src/index.js deploy --env production --yes
node src/index.js deploy --env production --strategy blue-green --yes
node src/index.js rollback --env production
node src/index.js rollback --env staging --version v1.2.3
```

### Infrastructure

```bash
node src/index.js infra provision --name my-cluster --region us-east-1 --nodes 3
node src/index.js infra status
node src/index.js infra destroy --name my-cluster
```

### Monitor & incidents

```bash
node src/index.js monitor --mode health
node src/index.js monitor --mode watch --rounds 8
node src/index.js monitor --mode alerts
node src/index.js incident --severity SEV2
```

### State

```bash
node src/index.js status
node src/index.js reset
```

## Suggested workflow

1. Run `npm run demo` end-to-end  
2. Re-run pipeline after a failure  
3. Deploy to staging, then production with canary  
4. Use `rollback` if production is unhealthy  
5. Check metrics and handle incidents  

## Project layout

```
├── package.json
├── README.md
├── src/
│   ├── index.js              # CLI entry (commander)
│   ├── modules/
│   │   ├── pipeline.js       # CI/CD stages
│   │   ├── deploy.js         # Deploy strategies & rollback
│   │   ├── infra.js          # IaC provision / destroy
│   │   ├── monitor.js        # Health, watch, alerts, incidents
│   │   └── demo.js           # Full lifecycle orchestration
│   ├── web/                  # Web dashboard
│   └── utils/
│       ├── logger.js         # Colored console helpers
│       └── state.js          # Persistent platform state
└── .gitignore
```

## License

MIT
