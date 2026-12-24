# PA#5 — AI Travel Planner

## Public deployment and version

- **Web:** https://ai-travel-planner-vercel.vercel.app (Vercel, `apps/web`)
- **API:** https://ai-travel-planner-nzvq.onrender.com (Render Free, `apps/api`)
- **Version endpoint:** [`GET /version`](https://ai-travel-planner-nzvq.onrender.com/version) answers `{ "commit": "<RENDER_GIT_COMMIT>", "startedAt": "<ISO 8601>" }` ([`version.controller.ts`](apps/api/src/version.controller.ts)). The web footer shows the first 7 characters of the web build's commit (`NEXT_PUBLIC_APP_COMMIT`, copied from Vercel's `VERCEL_GIT_COMMIT_SHA` in [`next.config.ts`](apps/web/next.config.ts)). During marking, both show the commit tagged `pa5`.
- **Database and sign-in:** Prisma Postgres (every application table, through Prisma) and Supabase Auth (sign-in only; the API checks tokens against the project's JWKS).
- **Keep-awake:** an UptimeRobot monitor pings the API's `/health` every 10 minutes. Render Free sleeps after 15 minutes without traffic: if the first request is slow, wait up to 60 s.
- **Accounts:** the marking accounts for every role (member, second member, business, admin) and the Grafana Viewer are in `ACCESS.md`, which is in the zip and never committed.

## Deploy, configuration and rollback

### How a deploy is made

1. Every change reaches `main` through a pull request with all 7 required checks green (`Lint`, `Format check`, `Type check`, `Tests`, `Contract tests`, `Gitleaks`, `Eval`). Merge commits only.
2. **API (Render).** Auto-deploy is **off** (since 2026-12-24, so C1's runs were not cut by a deploy). A deploy is made by hand: Render → service → _Manual Deploy_ → _Deploy latest commit_ (or a chosen commit). Render Free does not include a separate pre-deploy step (the _Pre-Deploy Command_ field is locked), so migrations run via:
   - **Build Command:** `npx --yes pnpm@12.21.0 install --frozen-lockfile --filter api... && npx --yes pnpm@12.21.0 --filter api build && npx --yes pnpm@12.21.0 --filter api db:migrate`
   - **Start Command:** `pnpm db:migrate && node apps/api/dist/main.js` (`prisma migrate deploy` is idempotent and ensures pending migrations are applied before starting; if a migration fails, startup aborts and the previous deploy keeps serving).
3. **Web (Vercel).** Auto-deploy is **on** until the freeze: every merge to `main` makes Vercel build that commit for production; preview deploys of pull requests do not touch production.
4. Check `GET /version` and the footer show the new commit.

**Freeze (`D20`):** after `pa5` is tagged and deployed, nothing merges to `main` until Jan 1, and auto-deploy is off on both Render and Vercel, so the deployment keeps running `pa5` through the marking window.

### Where each environment's configuration lives

The names are listed, empty, in [`.env.example`](.env.example); no value is committed.

| Environment     | Where                                                                                       | What                                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local           | one root `.env` (git-ignored), read by `apps/api`, Prisma and `apps/web` (`next.config.ts`) | all names in `.env.example`; local PostgreSQL from `docker compose up -d db`; `OTEL_EXPORTER_OTLP_ENDPOINT` empty turns telemetry off                                                                                                                                                                                 |
| API, production | Render → service → _Environment_                                                            | `DATABASE_URL`, `SUPABASE_URL`, `FIREWORKS_API_KEY`, `CORS_ORIGIN` (the Vercel origin only), `OPEN_METEO_URL` (the Vercel relay, see the [post-mortem](docs/postmortem/2026-12-12-open-meteo-429.md)), `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`; Render sets `PORT` and `RENDER_GIT_COMMIT` itself |
| Web, production | Vercel → project → _Settings_ → _Environment Variables_ (Production)                        | only `NEXT_PUBLIC_*`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_GRAFANA_TRACE_URL`; Vercel sets `VERCEL_GIT_COMMIT_SHA` itself. `apps/web` holds no secret ([`no-server-secrets.test.ts`](apps/web/test/no-server-secrets.test.ts))                     |
| CI              | GitHub → repository → _Settings_ → _Secrets and variables_ → _Actions_                      | `FIREWORKS_API_KEY` for the `Eval` job; contract tests sign their own local ES256 tokens and never call live Supabase or Fireworks                                                                                                                                                                                    |

### How to roll back

- **API:** Render → service → _Deploys_ → the last good deploy → _Rollback_. Render serves that build again; the commit in `GET /version` changes back.
- **Web:** Vercel → project → _Deployments_ → the last good production deployment → _Instant Rollback_. The footer hash changes back.
- **Database:** no down migration is run. Every PA#5 migration is additive (new tables, nullable or defaulted columns, no drops or renames), so the code of an earlier deploy still reads the newer schema.
- **Rehearsal:** not tried. The plan was to roll back once and roll forward to prove these steps; we did not get to it, so they are untested on our services.

## Parts the product owners cut

None. The product owners cut no part of the scope, so all ten parts are built and deployed.

## Observability

`apps/api` sends traces, metrics and logs to Grafana Cloud over OpenTelemetry (OTLP/HTTP; [`telemetry.ts`](apps/api/src/observability/telemetry.ts)). Logs also go to stdout as JSON lines, so Render's log is a fallback.

- **Grafana stack:** https://tmimailsender.grafana.net/. The Viewer account in `ACCESS.md` can open Explore.
- **One id per run.** A plan run's trace id is its `agent_runs.id` without dashes (32 hex digits). Every log line of the run carries `runId`, `groupId`, `traceId`, `level`, `time` and `service`; lines outside a run carry `requestId`, and lines of a plan session carry `sessionId`. No line or span attribute holds an email, a display name, a user id or the model key ([`no-pii.spec.ts`](apps/api/src/observability/no-pii.spec.ts)); prompts are never logged.
- **Find one run:** Loki `{service_name="api"} | json | runId="<run id>"`; Tempo: open trace `<run id without dashes>`. The run-log page `runs/<runId>` in the web app lists its tool calls, repair rounds, violations blocked and reports, and links to the trace.
- **Trace of a run:** one `stage` span per request (propose, build, save), with `model_call` (model, tokens, cost, outcome), `tool_call` (name, duration, `structure_ok`, error), `repair_round` and `validate_plan` (violations by rule) below it; a reported stop adds a `stop.reported` event ([`run-trace.ts`](apps/api/src/observability/run-trace.ts)).
- **Dashboard "AI Travel Planner - production":** https://tmimailsender.grafana.net/goto/s9mvbr. Exported as [`docs/observability/dashboard.json`](docs/observability/dashboard.json). Its panels: plans per hour, plan time p50 and p90, share of tool calls with correct structure, repair rounds, violations blocked by rule, runs stopped by the 12-call or 90-s limit, model errors and timeouts, model spend against the 25 USD cap.

## SLO and alerts

- **SLO:** 90% of plan runs return a draft within 60 s of agent time, over a rolling 1-hour window (needs at least 5 runs). A run that fails (model error, timeout, a limit with no draft) or takes longer than 60 s is bad, so a fast failure burns the SLO too. Measured from `plan_runs_ended_total` and `plan_run_duration_seconds`.
- **Alert 1, SLO:** rule "D16 SLO: drafts within 60 s" in folder "AI Travel Planner", evaluated every 1 min, pending period 1 min. It fires when good ÷ all < 0.9 with at least 5 runs in the window:
  `sum(increase(plan_runs_ended_total{job="api",outcome="draft",within_slo="true"}[1h])) / sum(increase(plan_runs_ended_total{job="api"}[1h]))`.
- **Alert 2, model errors:** fires when model errors or timeouts > 0 in 10 minutes, pending period 0 s. Did not fire.
- **Alert 3, weather unavailable:** fires on any `weather_unavailable` error (the [2026-12-12 incident](docs/postmortem/2026-12-12-open-meteo-429.md)), pending period 0 s. Did not fire.
- **Contact point:** `team` (email). The real firing and resolved emails below show it delivers.

### The SLO alert fired: a real breach, not a drill

It fired on 2026-12-24 during C1's 20 live runs on the deployment. No threshold was changed and no drill was run. Times are Vietnam time (UTC+7), as Grafana shows them.

Two runs in the window took more than 60 s of agent time (`plan_run.built` lines in Loki):

| `plan_run.built`     | `durationMs` | Run                                                                                                                                              |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 15:01:53 (08:01:53Z) | 76757        | `mv02`'s agent run `f85aaf8e` (lines in [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md))                                                    |
| 15:12:47 (08:12:47Z) | 76725        | `mv03`'s agent run `9e9f548d`, matched by time: its `plan_session.saved` is at 08:13:03Z in [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md) |

| Time (UTC+7)      | What happened                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| ~15:01            | ratio drops below 0.9 and stays there until 16:12 (low of 0.33); fewer than 5 runs in the window |
| 15:30             | Normal → Pending (A = 0.6), the first evaluation with 5 runs in the window                       |
| 15:31 (08:31:00Z) | Pending → Alerting; firing email                                                                 |
| 16:12             | Alerting → Normal (A = 1), both bad runs have left the 1 h window                                |
| 16:16             | resolved email                                                                                   |

The 30 minutes between the first bad run and Pending are the 5-run minimum at work, not a fault.

Screenshots: [ratio](docs/observability/slo-ratio.png), [bad runs](docs/observability/slo-bad-runs.png), [alert history](docs/observability/alert-history.png), [firing email](docs/observability/alert-firing-email.png), [resolved email](docs/observability/alert-resolved-email.png).

## Agent against manual mode

[`docs/manual-vs-agent.md`](docs/manual-vs-agent.md): ten requests (`mv01`–`mv10`), each planned once in each mode by Minh on the deployment, timed from `plan_session.opened` to `plan_session.saved` in Loki. Median agent ÷ manual = **0.88**, so the agent did **not** reach 0.5; the doc explains the requests where the agent lost.

## Post-mortem

[`docs/postmortem/2026-12-12-open-meteo-429.md`](docs/postmortem/2026-12-12-open-meteo-429.md): Open-Meteo answered HTTP 429 to Render, so every `confirm` failed with `503 weather-unavailable` on 2026-12-12.

## Walkthrough recording

https://drive.google.com/drive/folders/1Rca8a-i5rHGliQ3m5RRsup40rOoMzdfc?usp=sharing
