# PA#5 — AI Travel Planner

> **DRAFT STATUS (2026-12-24):** All 10 Criterion-2 parts (`F1`, `A1`, `A2`–`A4`, `B1`–`B4`, `agent-speed`), `C1`, and the walkthrough Drive folder link are filled from merged `main` (`2f32a3a`). Remaining `TODO:` slots wait only for `A1b` (Grafana dashboard JSON + alert firing evidence + measured cost/plan), `A5` (rollback rehearsal), and `I1` verification — replace all of them **before** merging into `main` and tagging `pa5`.

## 1. Public deployment, version, configuration and rollback

- **Public web URL (HTTPS, Vercel):** https://ai-travel-planner-vercel.vercel.app
  - Footer displays the deployed web commit hash (first 7 characters via `NEXT_PUBLIC_APP_COMMIT`, copied at build time from `VERCEL_GIT_COMMIT_SHA` in [`apps/web/next.config.ts`](apps/web/next.config.ts); PR #87 `8409a78`).
- **Public API URL (HTTPS, Render):** https://ai-travel-planner-nzvq.onrender.com
  - **Version endpoint:** `GET https://ai-travel-planner-nzvq.onrender.com/version` → returns `{ "commit": "<RENDER_GIT_COMMIT>", "startedAt": "<ISO-8601-UTC>" }` ([`apps/api/src/version.controller.ts`](apps/api/src/version.controller.ts), PR #87 `8409a78`).
  - **Keep-awake monitor:** UptimeRobot sends `HEAD https://ai-travel-planner-nzvq.onrender.com/health` every 10 minutes so the Render Free instance stays warm during the Dec 25–31 marking window.
- **Submitted tag:** `pa5` (verified via `GET /version` and the web footer immediately after tagging `pa5` and switching Auto-Deploy **Off** per `D20`).
- **Marking accounts (`ACCESS.md`):** Provided in `ACCESS.md` inside the submission zip (never committed; ignored in [`.gitignore`](.gitignore) via PR #85 `476a366`), covering:
  - Regular members (`member1`–`member4` `@travelplanner.test`, `MEMBER` role) for groups, invite links, editing together, and companions.
  - Business account (`business1@travelplanner.test`, `BUSINESS` role set via `pnpm set-role`).
  - Admin account (`admin1@travelplanner.test`, `ADMIN` role set via `pnpm set-role`).
  - Grafana Cloud read-only Viewer account with Explore enabled.

### How a deployment is made

1. Every change merges to `main` via pull request (merge commits only) after all 7 required CI checks pass (`Lint`, `Format check`, `Type check`, `Tests`, `Contract tests`, `Gitleaks`, `Eval`).
2. **Backend (`apps/api` on Render):** Builds the merged `main` commit and applies pending additive Prisma migrations automatically with:
   ```bash
   npx --yes pnpm@12.21.0 install --frozen-lockfile --filter api... \
     && npx --yes pnpm@12.21.0 --filter api build \
     && npx --yes pnpm@12.21.0 --filter api db:migrate
   ```
   Start command: `node apps/api/dist/main.js` (binds `0.0.0.0:$PORT`).
3. **Frontend (`apps/web` on Vercel):** Builds the same `main` commit (`pnpm --filter web build`) and injects `VERCEL_GIT_COMMIT_SHA` into `NEXT_PUBLIC_APP_COMMIT`.
4. **Post-tag freeze (`D20`):** Once `pa5` is tagged, deployed, and verified on both `/version` and the web footer, Auto-Deploy is switched **Off** on both Render and Vercel, and nothing merges to `main` until January 1, 2027.

### Where each environment's configuration lives

All variable names are listed empty in [`.env.example`](.env.example); [`apps/web/test/no-server-secrets.test.ts`](apps/web/test/no-server-secrets.test.ts) guards every non-`NEXT_PUBLIC_` name from reaching `apps/web/src`.

| Environment            | Storage location                           | Variables stored                                                                                                                                                                                                    |
| ---------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local development      | Root `.env` (git-ignored)                  | `POSTGRES_*`, `DATABASE_URL`, `API_PORT`, `CORS_ORIGIN`, `NEXT_PUBLIC_API_URL`, `FIREWORKS_API_KEY`, `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_URL`, optional `OPEN_METEO_URL`                                            |
| Production API         | Render → Service → **Environment**         | `DATABASE_URL` (Prisma Postgres), `CORS_ORIGIN`, `FIREWORKS_API_KEY`, `SUPABASE_URL`, `OPEN_METEO_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` (`secret`)                                      |
| Production Web         | Vercel → Project → **Settings → Env Vars** | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, optional `NEXT_PUBLIC_GRAFANA_TRACE_URL` (public only; zero backend secrets; `VERCEL_GIT_COMMIT_SHA` injected by Vercel) |
| Continuous Integration | GitHub → **Settings → Secrets → Actions**  | `FIREWORKS_API_KEY` (for the `Eval` job only; contract tests use ephemeral PostgreSQL and local ES256 JWKS with zero live external calls)                                                                           |

### How to roll back to the previous release

Because all PA#5 Prisma migrations are strictly additive (new tables and nullable or defaulted columns only; no column drops or destructive renames), older application builds continue to run cleanly against the migrated schema:

1. **Backend (Render):** Open Render Dashboard → `ai-travel-planner` → **Deploys** → select the last known-good deploy → click **Rollback to this deploy** → confirm `GET /version` reports the previous commit hash and `HEAD /health` returns `200`.
2. **Frontend (Vercel):** Open Vercel Dashboard → `ai-travel-planner-vercel` → **Deployments** → open the previous production deployment → click **Instant Rollback** → confirm the footer hash matches.
3. **Rollback rehearsal (`A5`):** `TODO: record the timestamp, rolled-back commit hash, /version check, and roll-forward confirmation from Khoa's A5 rollback rehearsal.`

## 2. Scope status and product-owner decisions (Criterion 2)

**Product-owner cuts:** **None.** The product owners cut no part of section 4 of the brief; therefore all 10 parts are implemented and running on the public deployment.

| Part (brief section 4)                                                    | Status | Key PRs / commits & routes                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Places (search, detail, photos, OSM map, menu)                         | Done   | PA#3 catalog & detail + PA#5 `B1` Wikimedia Commons open-licence photos (`toUsableImages`, 197 photos across 84/150 places, 0 unknown licences; PR #86 `2ed929d`, [`docs/contract/places.md`](docs/contract/places.md)), `/places`, `/places/[id]`                                                                                                                              |
| 2. Accounts (sign-in, interests, display name, roles)                     | Done   | PA#3 Supabase Auth + `/profile` + PA#5 `F1` `users.role` (`MEMBER`/`BUSINESS`/`ADMIN`), `users.display_name`, `pnpm set-role` (PR #87 `8409a78`, [`docs/contract/profile.md`](docs/contract/profile.md))                                                                                                                                                                        |
| 3. Your places (want-to-go, check-in, visits map, check-in-gated reviews) | Done   | PA#5 `B1` (`want_to_go`, `check_ins`, `reviews`, rule `P2` `409 check-in-required`, Leaflet OSM visits map on `/my-places`; PR #86 `2ed929d`) + `displayName` on review cards (PR #92 `d913100`, [`docs/contract/your-places.md`](docs/contract/your-places.md))                                                                                                                |
| 4. Groups (invite link, group total, per-member caps)                     | Done   | PA#3 `/groups`, `/groups/[id]`, `/join/[token]` ([`docs/contract/groups.md`](docs/contract/groups.md), [`docs/contract/spending-cap.md`](docs/contract/spending-cap.md))                                                                                                                                                                                                        |
| 5. Weather and public holidays                                            | Done   | PA#3 `get_weather` (Open-Meteo via Vercel relay `OPEN_METEO_URL`) and Vietnamese public holidays (`apps/api/src/domain/holidays.ts`)                                                                                                                                                                                                                                            |
| 6. Both modes (agent + manual mode with same data & validator)            | Done   | PA#5 `A2` (`D19` server-timed `plan_sessions`, `POST /v1/groups/{groupId}/plans` empty manual `DRAFT` sharing the same catalog, `PUT`, validator & `Save`, `/groups/[id]/plan/manual`, and `A07` `plans.member_map` reconciliation fix; PR #94 `f8f9b96`, [`docs/contract/plan-sessions.md`](docs/contract/plan-sessions.md))                                                   |
| 7. Editing together (optimistic concurrency without silent overwrite)     | Done   | PA#5 `A3` (`D17` `plans.version`, `ETag` + `If-Match`, `412 version-mismatch` / `428 precondition-required`, CORS `If-Match` fix `87f24dd`, full validator on every saved-plan edit, conflict banner with reload & re-apply UI, plus `A08` 0-stop Save fix closing `A07`/`A08` in [`docs/red-team/23127228-23127395.md`](docs/red-team/23127228-23127395.md); PR #96 `114d340`) |
| 8. Report a problem on any stop & run-log trace link                      | Done   | PA#5 `A4` (`POST /v1/plans/{planId}/stops/{stopIndex}/reports` requiring `If-Match`, `GET /v1/reports`, `GET /v1/plan-runs/{runId}/log`, `stop.reported` log line & Tempo span event on the run trace, `/reports` & `/runs/[runId]` with Grafana trace link via `NEXT_PUBLIC_GRAFANA_TRACE_URL`; PR #97 `2f32a3a`, [`docs/contract/reports.md`](docs/contract/reports.md))      |
| 9. Posts (moments, business promo + admin approval, likes, comments)      | Done   | PA#5 `B2` (`posts`, `post_likes`, `post_comments`, `BUSINESS`-only `PROMO` → `PENDING` → `ADMIN` approval, rule `P3` agent isolation verified by `posts-agent-isolation.spec.ts`; PR #89 `bd225a9`, [`docs/contract/posts.md`](docs/contract/posts.md)), `/posts`, `/admin/posts`                                                                                               |
| 10. Travel companions (opt-in, batched AI match score, block, report)     | Done   | PA#5 `B3` (`users.companion_opt_in`, `blocks`, `companion_reports`, symmetric `companion_match_cache`, zero-PII batched `CompanionMatcherService`, honest `unavailable` fallback; PR #90 `f6e7d1a`, [`docs/contract/companions.md`](docs/contract/companions.md)), `/companions`                                                                                                |

- **Agent reliability update:** PR #98 (`a3649a5`) switched Fireworks replies to streaming with a 10 s silence cut (replacing the 30 s total-call stall cut) and recorded per-call timings in `runs.jsonl` without relaxing any limit or validator rule.
- **Note on Cloudinary:** Photo uploads for posts are not required by the brief or PA#5 rubric and are not enabled; `CLOUDINARY_*` variables remain empty in [`.env.example`](.env.example).

## 3. Logs, metrics, traces, SLO and alerts (Criterion 3)

### Observability stack and instrumentation (`F1` PR #87 + `A1` PR #91 + `A1b` PR #93 + `A2` PR #94)

- **Pipeline:** OpenTelemetry over OTLP/HTTP from `apps/api` ([`apps/api/src/observability/telemetry.ts`](apps/api/src/observability/telemetry.ts), PR #91 `93b58f4`) → **Grafana Cloud** (Tempo for traces, Prometheus for metrics, Loki for logs). Exporters stay off when `OTEL_EXPORTER_OTLP_ENDPOINT` is empty, so `pnpm test` and `pnpm test:contract` make zero network calls.
- **Structured logs & one ID per run (`D15`):** [`apps/api/src/observability/logger.ts`](apps/api/src/observability/logger.ts) emits JSON lines (`level`, `time`, `service`, `event`, `requestId`/`runId`, `groupId`, `traceId`) to both stdout and Loki. `RunTraceIdGenerator` derives every plan run's 32-hex `traceId` from `agent_runs.id`, linking all three HTTP stages (start/propose, confirm/build, Save) under one trace without holding a span open across user wait time.
- **Span hierarchy:** `stage` (`propose` / `build` / `save` / `report`) → `model_call` (`model`, tokens, `cost_usd`, `outcome`), `tool_call` (`tool`, duration, `structure_ok`, `error.code`), `repair_round`, `validate_plan` (violation counts by rule), and `stop.reported` span events (PR #97 `2f32a3a`). Verified offline with an in-memory exporter and mutation check (`apps/api/src/observability/run-trace.spec.ts`, `agent-spans.spec.ts`).
- **Metrics ([`apps/api/src/observability/metrics.ts`](apps/api/src/observability/metrics.ts)):** `plan_runs_started`, `plans_saved`, `plan_runs_ended{outcome}` (for the `D16` SLO, zero-initialized at startup via `startAtZero()`, PR #93 `e5752e3`), `plan_run_duration` (explicit 60 s bucket boundary), `agent_tool_calls{tool,structure_ok}`, `agent_repair_rounds{stage}`, `validator_violations_blocked{stage,rule}`, `agent_runs_stopped_by_limit{limit}`, `model_calls{outcome}`, `model_tokens{direction}`, `model_spend` (USD), `weather_unavailable{stage}`, and `plan_sessions{mode,event}` (PR #94 `f8f9b96`).
- **Zero-PII and zero-secret guarantee:** [`apps/api/src/observability/logger.spec.ts`](apps/api/src/observability/logger.spec.ts) and [`apps/api/src/observability/no-pii.spec.ts`](apps/api/src/observability/no-pii.spec.ts) assert that no email, display name, user ID, prompt, `FIREWORKS_API_KEY`, or `OTEL_EXPORTER_OTLP_HEADERS` value ever enters a log line, span attribute, or metric label (unknown tool names emitted by a model are coerced to `unknown`).

### Grafana links, dashboard, SLO and alert (`A1b`)

- **Grafana Cloud URL:** https://tmimailsender.grafana.net (read-only Viewer credentials with Explore enabled are in `ACCESS.md`).
- **Dashboard JSON in repo:** `TODO: link docs/observability/dashboard.json after Khoa merges A1b` (covers all 8 required panels: plans/hour, plan time p50/p90, share of tool calls with correct structure, repair rounds, violations blocked, runs stopped by 12-call or 90-s limit, model errors & timeouts, and model spend against the 25 USD cap).
- **SLO (`D16`):** **90% of plan runs return a draft within 60 s of agent time (`agent_runs.duration_ms` across both stages, excluding human wait before Confirmation 1), over a rolling 1-hour window (minimum 5 runs).**
- **Alerts:**
  1. **SLO burn alert:** Fires when `good_runs / all_runs < 0.9` over the rolling 1 h window (fast failures count as bad runs too).
  2. **Model error/timeout alert:** Fires when `model_calls{outcome=~"error|timeout"} > 0` in 10 minutes.
- **Alert firing evidence:** `TODO: record the exact UTC / UTC+7 firing timestamp, state whether it was a real breach or a declared drill (per D16), link the alert history/notification evidence, and paste the matching Loki log line(s).`
- **Measured cost of one plan (from Grafana spend panel):** `TODO: record measured USD/plan from A1b spend panel (also mirrored in AI-LOG.md).`

## 4. Agent vs. manual mode (Criterion 4)

- **Full report and raw server event logs:** [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md) (setup PR #95 `1b6baed`, live results PR #99 `2d09fef`).
- **Protocol:** 10 requests (`mv01`–`mv10`, dated Fri Dec 25 to Wed Dec 30, 2026) run in both modes (20 saved runs total) on the public deployment (`114d340`) on **Thu Dec 24, 2026 (`14:27–15:57` Vietnam time)** by **Phạm Văn Minh** (unseen prior to each request's first run; written by Trần Anh Khoa; alternating order — odd IDs manual first, even IDs agent first). All times come strictly from server-stamped Loki events (`plan_session.opened` → `plan_session.saved`; all 40 raw lines plus 3 abandoned manual opens are pasted verbatim in [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md)).
- **Summary result:**
  - **Median (`agent ÷ manual`):** **`0.88`** (`0.8764`, midpoint of `mv03` `0.8364` and `mv07` `0.9163`).
  - **Meets `≤ 0.5` target?** **No** (`0.88 > 0.5`), reported honestly as measured without rerunning any request. Only `mv01` (`0.34`) finished below `0.5`; six of ten requests were faster with the agent (5/5 odd requests where manual went first, median `0.63`), while 4/5 even requests where the agent went first were slower (median `1.23`). All 10/10 agent runs saved with **`editsBeforeSave = 0`**.
  - **Rain in `mv09`:** Exercised live — at run time, the Open-Meteo forecast for Fri Dec 25 still showed `>60%` rain from 15:00 to 18:00; both modes scheduled indoor stops with `0` violations (agent `90.3 s` vs. manual `144.2 s`).
  - **Where the agent lost (`mv02`, ratio `1.15`):** On the 2-day, 4-member trip (`runId: f85aaf8e-037b-4c91-ae61-b9bb4da57542`, `traceId: f85aaf8e037b4c91ae61b9bb4da57542`), the agent spent `76.8 s` of model/tool compute (1 Stage-1 repair round, `11/12` tool calls, `20` internal violations blocked on a 9-stop draft) plus `82.6 s` in form entry and two confirmations (`159.4 s` total), whereas manual mode ran second after the request was known and picked fewer stops under a generous 2,400,000 VND total with no caps (`138.0 s`, `0` violations).

## 5. Incident post-mortem (Criterion 5)

- **Post-mortem report:** [`docs/postmortem/2026-12-12-open-meteo-429.md`](docs/postmortem/2026-12-12-open-meteo-429.md) (PR #88 `ef7a142`).
- **Incident:** Production Open-Meteo HTTP 429 rate-limiting on Render's shared egress IP on 2026-12-12, causing Stage 2 `confirm` to fail cleanly with `503 weather-unavailable` (no group ever received an invalid schedule).
- **Evidence & completed detection follow-ups:** All 7 rubric sections with 11 git-verified commit timestamps, code-level root-cause trace, Vercel weather relay fix (`ef8e8f1`, `e54c05b`, PR #55), and completed detection improvements — server warning (`30fbfcf`), startup validation (`ef8e8f1`), relay tests (`e54c05b`), structured JSON `weather.fetch_failed` event (`fb97557`, PR #87), and the Prometheus `weather_unavailable` counter (`1ce6894`, PR #91 `A1`). `TODO: also note A1b alert coverage once live.`

## 6. Walkthrough recording

- **Google Drive folder (anyone with the link can view):** https://drive.google.com/drive/folders/1BLJUwVx6rpSlwMFEBYjQEZwjF3JZ_8Am?usp=sharing
- **Contents:** One continuous screen recording (≤ 12 minutes), recorded on the public deployment **after** tagging `pa5`, walking through all 10 parts of Criterion 2 plus one live group agent run and opening its trace in Grafana Tempo.

## 7. Pre-tag deployment & offline verification (`I1`)

`TODO: complete all checks below on the final pre-tag commit of main before tagging pa5 and switching off auto-deploy:`

| Check                                                                                                 | Result | Evidence                                               |
| ----------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------ |
| All 10 Criterion-2 parts walked through on public URL with `ACCESS.md` accounts                       | `TODO` | `TODO: timestamp & notes`                              |
| Live group run found in Loki by `runId`, trace opened in Tempo, visible on dashboard                  | `TODO` | `TODO: runId / traceId & Grafana Viewer Explore check` |
| Offline fresh clone (`lint`, `format:check`, `typecheck`, `test`, `db:migrate`, `test:contract`)      | `TODO` | `TODO: exit 0 & counts`                                |
| `data/` and `eval/` match `SHA256SUMS`; Gitleaks full-history scan = 0 leaks; 0 secrets in browser JS | `TODO` | `TODO: commit count & chunk check`                     |
| CI green on tag `pa5` (all 7 jobs including full 26-request `Eval`)                                   | `TODO` | `TODO: Actions run URL`                                |
| `GET /version` and web footer both show `pa5` hash; Auto-Deploy switched Off (`D20`)                  | `TODO` | `TODO: verified hash`                                  |
