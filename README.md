# FeaturePulse

AI-powered real-time feature flagging, progressive delivery & canary deployment platform.

**Stack:** React 18 + TypeScript + Tailwind + Framer Motion + Recharts (frontend) · Node.js + Express + TypeScript + Socket.IO (backend) · PostgreSQL + Prisma + Redis · zero-dep TypeScript SDK (`packages/featurepulse-sdk`).

## Features

- **AuthN/Z** — JWT access + rotating refresh tokens, password reset & email verification flows, 6-role capability RBAC (Super Admin / Org Admin / DevOps / Developer / Release Manager / Viewer)
- **Feature flags** — boolean/string/number/JSON types, multivariate variants, per-environment state, kill switches, scheduled activation & expiry, soft-delete/archive
- **Targeting** — attribute rules (eq/neq/in/contains/exists/gt/lt) with priority ordering, sticky SHA-256 percentage rollouts
- **Canary deployments** — staged rollout with pause/resume/cancel, production approval workflows, per-stage observation windows, metric-threshold auto-rollback, deployment metrics ingest API
- **AI risk analysis** — deterministic risk scoring over real metrics (rollback history, incidents, error/latency vs thresholds, exposure) with optional LLM explanation (OpenAI/Anthropic/custom)
- **A/B experiments** — variants, deterministic assignment, exposure/conversion tracking, significance estimates
- **Kubernetes** — register clusters (tokens AES-256-GCM encrypted at rest), health checks, deployments/pods/events via the K8s API
- **CI/CD** — pipeline run tracking via API, HMAC-verified GitHub webhooks, Jenkins shared library + sample workflows
- **Monitoring** — aggregated metrics API, Prometheus `/metrics` endpoint + dashboard, alert rules
- **Notifications & incidents** — in-app notification center with severity, webhook fan-out, incident timeline + AI root-cause assistance
- **Evaluation API** — `/api/v1/eval/*` with Redis caching + invalidation, typed payload values, batch + bootstrap
- **Real-time** — Socket.IO live updates (`flag:changed`, `deployment:changed`, `audit:new`)
- **Analytics & audit** — exposure time series, per-flag serve rates, deployment outcomes, full audit log
- **Enterprise** — hashed API keys, rate limiting, helmet, zod validation, encrypted integration secrets

## Quick start (local dev)

Prereqs: Node 22+, PostgreSQL, Redis.

```bash
# 1. Infra (Postgres + Redis) — or use your own instances
docker compose up -d postgres redis

# 2. Backend
cd backend
cp .env.example .env        # adjust DATABASE_URL / REDIS_URL if needed
npm install
npx prisma migrate dev --name init
npm run seed                # demo org, users, project, flag, API key
npm run dev                 # http://localhost:4000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api + /socket.io to :4000)
```

Demo logins (after `npm run seed`):
- `admin@featurepulse.dev` / `password123` (SUPER_ADMIN — platform admin)
- `platform@featurepulse.dev` / `password123` (PLATFORM_ADMIN — scoped admin console)
- `devops@featurepulse.dev` / `password123` (DEVOPS_ENGINEER)
- `release@featurepulse.dev` / `password123` (RELEASE_MANAGER)
- `dev@featurepulse.dev` / `password123` (DEVELOPER)
- `viewer@featurepulse.dev` / `password123` (VIEWER)

## Full stack via Docker

```bash
docker compose up --build
# frontend (nginx) → http://localhost
# backend API    → http://localhost:4000/health
```

The backend container runs `prisma migrate deploy` on boot. Set `JWT_SECRET` in the environment before deploying.

## Evaluation API (for your apps)

```bash
curl "http://localhost:4000/api/v1/eval/flags/new-checkout?environment=PRODUCTION&userId=u_123" \
  -H "X-API-Key: fp_..."
```

```json
{ "key": "new-checkout", "enabled": true, "reason": "TARGETED", "value": true, "variant": null, "rolloutPercentage": 10, "evalMs": 3 }
```

Typed flags return their payload: `value` is the variant payload or `defaultValue` when ON (`null`/`false` when OFF), and `variant` carries the multivariate key when configured.

Batch bootstrap: `POST /api/v1/eval/batch` with `{ "environment", "userId", "attributes", "flags?" }`.

### Evaluation precedence
1. Kill switch → OFF (`KILL_SWITCH`)
2. Env disabled → OFF (`DISABLED`)
3. Flag expired → OFF (`EXPIRED`)
4. Matching targeting rule → ON (`TARGETED`)
5. `sha256(flag:env:userId) % 100 < rollout%` → ON (`ROLLOUT`, sticky)
6. Variants picked deterministically by weight when configured
7. Otherwise → OFF (`NOT_IN_ROLLOUT`)

## Project layout

```
backend/
  prisma/schema.prisma      # full data model
  prisma/seed.ts            # demo data
  src/
    app.ts                  # express wiring
    index.ts                # http + socket.io + workers
    socket.ts               # realtime events
    workers.ts              # scheduled activation + auto-rollback
    config/env.ts
    lib/                    # prisma, redis, jwt
    middleware/auth.ts      # JWT, RBAC, API-key auth, errors
    routes/                 # auth(+refresh/reset/verify), projects, flags, targeting,
                            # deployments(+stages/approvals/metrics), eval, analytics,
                            # audit, apiKeys, ai(risk), experiments, kubernetes,
                            # cicd(+webhooks), monitoring, notifications, incidents,
                            # integrations
    services/               # evaluate engine, flag cache, risk engine, audit, notify
packages/featurepulse-sdk/ # zero-dep TS client (cache, fallback, batch bootstrap)
infrastructure/
  kubernetes/              # api + frontend manifests, probes, ingress
  helm/featurepulse/       # helm chart (deployment/service/ingress/secret/configmap)
  prometheus/prometheus.yml
  grafana/dashboard.json
  jenkins/Jenkinsfile
docs/ci-cd/                # GitHub Actions workflow + Jenkins shared library samples
frontend/
  src/pages/                # Landing, Auth, ResetPassword, Dashboard, Projects, Flags,
                            # FlagDetail (+ flag/{Env,Targeting,Deployments}Panel),
                            # Experiments, RiskAnalysis, Kubernetes, Pipelines,
                            # Monitoring, Incidents, Notifications, Analytics,
                            # AuditLogs, Team, ApiKeys, Settings, About, Docs
  src/components/           # Layout (+ notification bell), ui primitives
  src/context/              # Auth, Project
docker-compose.yml          # postgres + redis + backend + frontend(nginx)
frontend/nginx.conf         # SPA + /api & /socket.io proxy
.github/workflows/ci.yml    # lint, tests, builds, docker build
```

## Testing

```bash
cd backend && npm test     # jest — evaluation engine unit tests (15)
cd frontend && npm test    # vitest — component tests
cd packages/featurepulse-sdk && npm test  # SDK unit tests (4)
cd backend && npm run lint # tsc --noEmit
cd frontend && npx tsc --noEmit
```

## Kubernetes / Helm / Observability

```bash
kubectl apply -f infrastructure/kubernetes/featurepulse.yaml   # raw manifests
helm install fp ./infrastructure/helm/featurepulse \
  --set secrets.databaseUrl=... --set secrets.jwtSecret=... --set secrets.integrationSecret=...
prometheus --config.file=infrastructure/prometheus/prometheus.yml  # scrapes /metrics
```

Import `infrastructure/grafana/dashboard.json` into Grafana. Alert rules can also be managed in-app under **Monitoring**.

## AWS deployment notes

- Run Postgres (RDS) and Redis (ElastiCache); set `DATABASE_URL`/`REDIS_URL`.
- Deploy backend as ECS Fargate / App Runner container (Dockerfile included); put it behind an ALB.
- Serve frontend via S3 + CloudFront, or the included Nginx container behind CloudFront.
- Socket.IO works through ALB with stickiness or use `REDIS_URL` adapter for multi-instance (`@socket.io/redis-adapter` — swap-in ready).
- Set a strong `JWT_SECRET`; terminate TLS at the ALB/CloudFront.

## Environment variables

See `backend/.env.example`. Key ones: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTEGRATION_SECRET` (encrypts k8s tokens/webhook secrets), `AI_PROVIDER`/`AI_API_KEY`/`AI_MODEL` (optional LLM explanations — `heuristic` works with no key), `GITHUB_WEBHOOK_SECRET`, `PUBLIC_URL` (reset/verify links), `CORS_ORIGIN`, `FLAG_CACHE_TTL`, `REFRESH_TOKEN_TTL_DAYS`.

## Admin Console (`/admin`)

Platform administrators (`SUPER_ADMIN` role or `adminRole` set) get a dedicated console at `/admin` with:

- **Overview** — users/orgs/projects/flags/deployments KPIs, user growth, infra health (Postgres/Redis/AI), activity feed
- **Users** — search/filter/paginate, role + admin-role assignment, suspend/activate, session revocation, delete, login history
- **Organizations / Projects** — cross-tenant views, suspend/archive, member & usage stats
- **Feature Flags** — global view, emergency disable, multi-scope kill switches (flag/project/environment/org) with audit + security events
- **Deployments** — platform-wide list, detail with stages/metrics/risk, pause/resume/cancel/rollback
- **AI Intelligence** — risk report stats, provider config (keys write-only)
- **Kubernetes / CI-CD** — all clusters & pipeline runs, integration disable
- **Security Center** — security events, active sessions, login history (suspicious-IP detection on login)
- **Audit Logs** — platform-wide, append-only, CSV export
- **Platform Settings** — categorized key-value config (security, flags, deployments, AI, notifications)

Admin APIs live under `/api/v1/admin/*`, guarded by `requireAdmin`/`requireAdminFresh` (JWT + `AdminRole` capability check). Normal tenant users receive 403 — verified. Admin roles: `PLATFORM_ADMIN`, `SECURITY_ADMIN`, `DEVOPS_ADMIN`, `SUPPORT_ADMIN`, `READONLY_ADMIN` (SUPER_ADMIN bypasses all checks).

## SDK

```bash
npm install ./packages/featurepulse-sdk   # or pack & publish as @featurepulse/sdk
```

```ts
import { FeaturePulseClient } from '@featurepulse/sdk';
const fp = new FeaturePulseClient({ apiKey: process.env.FEATUREPULSE_API_KEY!, environment: 'PRODUCTION' });
if (await fp.isEnabled('new-checkout', { userId: 'u_1', attributes: { country: 'US' } })) { /* ... */ }
```
