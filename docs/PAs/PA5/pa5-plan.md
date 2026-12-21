# PA#5 plan — Final build, running and observed

Due: **Thursday, December 24, 2026, 22:00** (3% of the course, 100 points). Marking window: **Fri Dec 25 → Thu Dec 31, 22:00**: the deployment must stay up **and keep running the commit tagged `pa5`** until then. Rubric: [`pa5-rubric.md`](pa5-rubric.md). Task: [`pa5-task.md`](pa5-task.md). Brief: [`docs/topic/AI-Travel-Planner-final-project-brief.md`](../../topic/AI-Travel-Planner-final-project-brief.md), sections 3–4.

Baseline: `pa4` / `main` (`bdd5689`). Every earlier convention still holds: one part per PR, merge commits only, contract commit before tests, tests no later than code, never edit `data/` or `eval/`, never relax a validator rule, limit or test to turn a gate green, never commit secrets, `marking.env` or `ACCESS.md`.

Team: **Khoa** (Track A: platform, observability, plan flow) and **Minh** (Track B: social and personal features, post-mortem). The split keeps the two tracks in different modules and pages, so they rarely touch the same file.

## Are we ready? Yes, with five things to settle first (S0)

What already holds and only has to keep working: live deployment (Vercel `apps/web`, Render `apps/api`, Prisma Postgres, Supabase Auth, `HEAD /health` keep-awake cron), search and place detail (description, Wikimedia photos, OSM map, menu with prices), profile of interests, groups with invite link, group total and per-member caps, the agent with both confirmations, the backend validator, weather and holidays (`get_weather`, `apps/api/src/domain/holidays.ts`), the run log in the database (`agent_runs`, `tool_calls`, `model_prompts`, with durations, `ok`, repair rounds, tokens and violations blocked), the `Eval` CI gate.

What is missing, by rubric criterion:

| Criterion (points)           | State today                                                                                                                                                                                        | Work for PA#5                                                                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Public deployment (10)   | Up over HTTPS. No version endpoint or footer hash, no roles (business, admin), rollback not documented, Render redeploys every merge to `main`.                                                    | `GET /version` + footer hash, `role` on users, marking accounts, deploy/rollback/config docs, freeze `main` after the tag.                                                             |
| 2 · Rest of the scope (25)   | Parts 1, 2, 4, 5 work. Part 6: hand edits of an agent draft exist, but no manual builder. Parts 3, 7, 8, 9, 10: nothing. Red-team `A07` (stale `memberMap`) and `A08` (0-stop Save) still `broke`. | Your places, manual mode, editing together, report a problem, posts, travel companions; fix `A07`/`A08`.                                                                               |
| 3 · Logs/metrics/traces (20) | Run log in the DB only; Nest `Logger` console lines; no trace, dashboard, SLO or alert.                                                                                                            | Structured logs with one id per run, a trace per run (tool calls, model calls, repair rounds, validator), a dashboard with the 8 metrics, an SLO in `PA5.md`, an alert that has fired. |
| 4 · Agent vs manual (15)     | Nothing: no event marks "request opened" or "saved", no manual mode.                                                                                                                               | Plan-session events in both modes (server time), 10 requests × 2 modes by a named person, `docs/manual-vs-agent.md`.                                                                   |
| 5 · Post-mortem (20)         | Real incidents with evidence exist (see `B4`).                                                                                                                                                     | `docs/postmortem/2026-12-12-open-meteo-429.md` with all seven sections and a done follow-up that changes detection.                                                                    |
| 6 · `AI-LOG.md` (10)         | Clean through PA#4.                                                                                                                                                                                | One entry per PA#5 task, real Changed/Rejected, one assistant mistake and the check that caught it, the measured cost of one plan from the dashboard.                                  |

The scope is large for 3½ days. That is the main risk, so the plan orders the work by points and by the brief's own cut order (section 4: promotional posts first, then the AI companion score, then editing together).

## S0 · Decisions and set-up (both, Mon Dec 21, ~2 h)

1. **Product-owner cuts (Minh).** Read the `#AWAD23KTPM1` post for any cut decision on parts 1–10 and save each link. If there is none, **post a question today** asking whether promotional posts and the AI companion score may be cut. Answers come within two working days, so by Wed Dec 23. A part we leave out without such a link counts as missing.
2. **Approve dependencies (Khoa, "ask first").** OpenTelemetry for traces, metrics and logs in `apps/api`; `leaflet` + `react-leaflet` in `apps/web` for the map of visits. Cloudinary signatures use `node:crypto` (no SDK). Drag and drop in manual mode uses native HTML5 events (no library).
3. **Accounts (Khoa).** Grafana Cloud free stack (Loki, Tempo, Prometheus, alerting) with an email or Discord contact point and a Viewer user for marking. Cloudinary (the env names are already in `.env.example`). Supabase marking accounts: `member1`–`member4`, `business1`, `admin1` `@travelplanner.test`.
4. **Agree on `D14`–`D20`** below and merge this plan.
5. **`ACCESS.md` in `.gitignore`** (first commit of `F1`).

| #   | Decision                    | Choice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D14 | Observability stack         | Grafana Cloud free tier, fed by OpenTelemetry over OTLP/HTTP from `apps/api` (traces → Tempo, metrics → Prometheus, logs → Loki). Logs also go to stdout as JSON, so Render's log stays a fallback. Exporters are off when `OTEL_EXPORTER_OTLP_ENDPOINT` is empty, so `pnpm test` and `pnpm test:contract` make no network call. Both env names go empty in `.env.example`.                                                                                                            |
| D15 | One id per run              | The trace id of a plan run **is** derived from `agent_runs.id`, and every log line of the run carries `runId`, `groupId` (never a user id, name or email), `traceId`, `level`, `time`, `service`. Lines outside a run carry `requestId`. Prompts are never logged (they stay in `model_prompts`). A test asserts no email, display name or `FIREWORKS_API_KEY` value ever reaches a log line or span attribute (criterion 3 scores at most 4 otherwise).                               |
| D16 | SLO and alert               | SLO: **90% of plan runs return a draft within 60 s, over a rolling 1 h window** (needs ≥ 5 runs). Alert: fires when the share drops below 90%, and a second alert on model errors/timeouts > 0 in 10 min. The SLO alert must have **fired**: if no real breach happens by Wed, run a **declared drill** (the Fireworks key swapped for a revoked one on Render for ~10 min while plans run), logged as a drill in `PA5.md` and `AI-LOG.md`. Never lower the threshold to make it fire. |
| D17 | Editing together            | Group members may edit a **SAVED** plan. `PUT /v1/plans/{planId}` takes `If-Match: "<version>"` (new `plans.version` column). A stale version answers `412` problem details with the current version; the UI shows who changed it and lets the user reload and re-apply. Each edit runs the full validator before it becomes visible, so the group never sees an invalid schedule. `DRAFT` rules are unchanged.                                                                        |
| D18 | Roles                       | `users.role` enum `MEMBER` (default), `BUSINESS`, `ADMIN`. Set only by a seed script run by us, never by an endpoint. Only `BUSINESS` may create a promotional post; only `ADMIN` may approve one and see all problem reports.                                                                                                                                                                                                                                                         |
| D19 | Plan sessions (criterion 4) | `POST /v1/groups/{groupId}/plan-sessions {mode: "agent"\|"manual"}` when the request page opens; the server stamps `openedAt`. `Save` closes it with `savedAt`, `durationMs`, `editsBeforeSave`, `violationsBlocked`. Both events are structured log lines (`plan_session.opened`, `plan_session.saved`) and metrics. Times come only from the server.                                                                                                                                 |
| D20 | Freeze after the tag        | After `pa5` is tagged and deployed, **nothing merges to `main` until Jan 1**, and auto-deploy is switched off on Render and Vercel. Rollback is documented but not used unless the deployment breaks.                                                                                                                                                                                                                                                                                  |

## Dependency graph

```text
S0 cuts check + D14–D20 + accounts + deps approval
 └─► F1 foundation (Khoa): ACCESS.md ignored, users.role + seed, GET /version + footer, JSON logger with runId/requestId
       ├─► A1 traces + metrics + logs to Grafana ─► A1b dashboard + SLO + alerts (+ drill if needed) ─┐
       ├─► A2 plan sessions + manual mode (part 6) ─► A3 editing together (part 7) + A07/A08 fixes ─┤
       │         └────────────────────────────────────────────────► C1 10 requests × 2 modes ────────┤
       ├─► A4 report a problem (part 8) + run-log page (needs A1's trace link) ───────────────────────┤
       ├─► B1 your places: want-to-go, check-in, visits map, reviews (part 3) ────────────────────────┤
       ├─► B2 posts: moments, promo + admin approval, likes, comments (part 9; needs F1 roles) ────────┤
       ├─► B3 travel companions: opt-in, AI match score, block, report (part 10) ─────────────────────┤
       └─► B4 post-mortem (independent; its detection follow-up links A1b's alert) ───────────────────┤
                                                                                                    ▼
                         I1 deployment check ─► tag pa5 + freeze ─► recording ─► H PA5.md, docs, zip
```

`F1` is small and lands first because every later PR logs through its logger and two of them need `role`. Migrations are additive only (new tables and nullable or defaulted columns, no drops), so a rollback of code never meets a schema it cannot read. Each track writes its own migration; merge them in timestamp order and rerun `pnpm test:contract` after each merge.

Each feature PR follows the same commit order: (1) `docs(contract): …` for its endpoints, separate commit, **ask first**; (2) contract tests; (3) API code; (4) web page; (5) `AI-LOG.md` entry.

## Track A · Platform, observability and plan flow (Khoa)

### F1 · Foundation (Mon Dec 21 evening)

- Add `ACCESS.md` to `.gitignore`.
- Migration: `users.role` (`D18`), and a seed script that sets `business1` and `admin1` by their Supabase user ids, passed as arguments (we store no emails).
- `GET /version` → `{ "commit": RENDER_GIT_COMMIT, "startedAt": … }`; the web footer shows `VERCEL_GIT_COMMIT_SHA` (first 7 chars) through `next.config.ts`. List any new name empty in `.env.example`. Both hashes must equal `pa5` during marking.
- One logger (`apps/api/src/observability/logger.ts`): JSON lines with `level`, `time`, `service`, `requestId`/`runId`, `traceId`; replace the existing Nest `Logger` calls (`open-meteo.ts` warning included). Test: a line never contains an email, a display name, or the key.

### A1 · Traces, metrics and logs (Tue Dec 22)

- Spans: `plan_run` (root, id from `agent_runs.id`) → `stage` (propose, build) → `model_call` (attributes: model id, input/output tokens, cost in USD, outcome `ok|error|timeout|retry`) and `tool_call` (name, duration, `structure_ok`, error code) → `repair_round` → `validate_plan` (backend final run, violations by rule). The agent loop already measures each of these for `tool_calls`; add spans at the same points, do not measure twice.
- Metrics: plans started/saved (→ plans per hour), plan time histogram (→ p50/p90), tool calls by `structure_ok`, repair rounds, violations blocked by rule, runs stopped by limit (`tool_calls`, `time`, `repair_rounds`), model errors/timeouts, model spend USD (tokens × the README price), plan sessions by mode.
- Tests (no network): an in-memory span exporter asserts the tree of a `FakeModel` run with one rejected tool call and one repair round; a mutation check that removing a span makes it red.

### A1b · Dashboard, SLO and alerts (Wed Dec 23)

- Grafana dashboard with exactly the rubric's panels: plans/hour, plan time p50 and p90, share of tool calls with correct structure, repair rounds, violations blocked, runs stopped by 12-call or 90-s limit, model errors and timeouts, model spend against the 25 USD cap. Export its JSON to `docs/observability/dashboard.json`.
- Alerts per `D16`, contact point tested. Keep the alert history screenshot and the matching log lines for `PA5.md` (time must match the logs).
- Read the **measured cost of one plan** off the spend panel for `AI-LOG.md` (criterion 6).

### A2 · Plan sessions and manual mode, part 6 (Tue Dec 22 → Wed morning)

- `D19` sessions in both modes, wired into the existing agent page and the new manual page.
- Manual mode: `POST /v1/groups/{groupId}/plans` creates an empty manual `DRAFT` (no run), then the existing `PUT` and `Save`, so it uses **the same data and the same validator**. Page `groups/[id]/plan/manual`: search places (existing catalog API), drag stops into an order, set times, choose items per member, "Check" shows the validator's violations, `Save` = Confirmation 2. Count each refused check as a blocked violation of the session.
- Tests: manual Save refused on each validator rule the agent path is tested for (reuse fixtures), sessions stamped by the server, `editsBeforeSave` counted only on the agent's draft.

### A3 · Editing together, part 7, and red-team fixes (Wed Dec 23)

- `D17`: `plans.version`, `If-Match`, `412`, validator on every edit, UI conflict banner with "reload and re-apply".
- Contract test: two members `GET` version 3, both `PUT`; the first gets `200` (version 4), the second `412` and its change is not written. This is the exact failure the rubric names ("keeps the last save and drops the other one").
- Fix `A08` (Save refuses a schedule with 0 stops) and `A07` (Save re-reads the group's members and checks against current caps, not the run's `memberMap` alone), each with its test first. Close both findings in `docs/red-team/23127228-23127395.md`'s follow-up.

### A4 · Report a problem, part 8 (Wed Dec 23)

- `POST /v1/plans/{planId}/stops/{stopIndex}/reports {reason: closed|wrong_price|too_far|bad_fit, note?}` by a group member; `GET /v1/reports` (admin: all; member: their groups). Each report keeps `runId`.
- Run-log page `runs/[runId]`: tool calls, repair rounds, violations blocked (from the DB, as in PA#3), **the reports on that run**, and a link to its Grafana trace. The report also adds a `stop.reported` log line and span event on that run id, so "a reported stop shows up in the run's log" holds in both places.

### A5 · Deploy, rollback and configuration docs (Thu Dec 24 morning)

For `PA5.md`: how a deploy is made (merge to `main` → Render and Vercel build that commit; `pnpm db:migrate` runs in Render's pre-deploy command), where each environment's config lives (local `.env`; Render environment; Vercel project env per environment; GitHub Actions secrets), and how to go back (Render → Deploys → _Rollback_ on the previous deploy; Vercel → Deployments → _Instant Rollback_; migrations are additive so the old code still runs). Try a rollback once on Wed to prove the steps, then roll forward.

## Track B · Your places, posts, companions, post-mortem (Minh)

### B1 · Your places, part 3 (Tue Dec 22)

- Tables: `want_to_go(user, place)`, `check_ins(user, place, at)`, `reviews(user, place, stars 1–5, text, at)`.
- `POST /v1/places/{id}/review` **without** a check-in → `409` problem details (`check-in-required`); with one → `201`. One review per user per place (update in place).
- Pages: buttons on the place detail page; "My places" page with the want-to-go list and a Leaflet map of visits (OSM tiles, credit kept).
- Tests: review refused without check-in, accepted after, stars outside 1–5 refused, another user's list unreadable.

### B2 · Posts, part 9 (Tue Dec 22 → Wed Dec 23)

- `posts(kind MOMENT|PROMO, status PUBLISHED|PENDING|APPROVED|REJECTED, text, imageUrl, placeId?)`, `post_likes`, `post_comments`.
- Moments are published at once. Promotional posts only from `BUSINESS`, created `PENDING`, visible only after an `ADMIN` approves. Admin page lists pending posts.
- Photos: `POST /v1/uploads/signature` signs a Cloudinary upload in the backend (`node:crypto`); the browser uploads directly and the API accepts only URLs of our Cloudinary cloud.
- Fixed rule: promotional posts never influence the agent. The PA#4 test that pins the 7 tools still holds; add a test that the agent module imports nothing from `posts`.
- Tests: member cannot create PROMO (`403`), PENDING invisible to others, admin approves, like is idempotent, comment needs sign-in.

### B3 · Travel companions, part 10 (Wed Dec 23)

- `users.companion_opt_in`, `blocks(user, blocked)`, `companion_reports`.
- `GET /v1/companions`: only opted-in users, minus anyone either side has blocked, each with an **AI match score** (0–100 and a one-line reason). The backend sends the model **only the two interest-tag lists**, never ids, names or emails, and caches the score per pair of tag sets. The call is traced and counted in model spend. If the model fails, the score shows as unavailable, never invented.
- Tests: non-opted-in user never listed, block hides both ways, the prompt holds no id/name/email (same check as `run-log-no-pii`).

### B4 · Post-mortem (Wed Dec 23)

Recommended incident: **Open-Meteo answered HTTP 429 to Render, so every `confirm` on the deployment failed with `503 weather-unavailable` (2026-12-12)**. It is real and in production, and its evidence is still checkable: the teammate's test times (15:49 and 16:27; confirm the time zone), `tool_calls` rows (`get_weather`, `duration_ms` 83) in the production DB, commits `30fbfcf` (warning that revealed the 429), `ef8e8f1` (`OPEN_METEO_URL`), `e54c05b` (Vercel relay), PR #55, and `AI-LOG.md` 2026-12-12. Write `docs/postmortem/2026-12-12-open-meteo-429.md` with the seven sections; impact: no group saw a wrong schedule (the run stopped before a draft). Detection: found by a manual test, not an alert; **follow-up done and linked**: `A1b`'s model/tool error alert and a `weather-unavailable` metric, which would catch it today. Check every time against `git log --format='%h %ci'` and the DB rows; Render's own log from Dec 12 is likely past retention, so say so instead of citing it.
Backup if evidence turns out too thin: the PA#4 `Eval` reds on `main` (CI runs `49890052727`, fix PR #74), or `A08` itself.

## C1 · Agent against manual mode, 10 requests (Thu Dec 24, 07:30–11:30)

- **Requests:** our own ten (`mv01`–`mv10`), modelled on the dev set but dated **Dec 26 2026 – Jan 3 2027** so the live forecast covers them; at least one on a rainy afternoon and one on **Jan 1** (public holiday). Each lists dates, hours, start point, budget and group (caps of `member1`–`member4`). Write them in `docs/manual-vs-agent.md` on Wed evening.
- **Person:** Minh plans all 20 runs on the deployment. Khoa writes the requests and Minh does not read them before his first run of each, which the doc states. Odd ids: manual first; even ids: agent first.
- **Times:** from `plan_session.opened` to `plan_session.saved`, read from Loki. Paste the raw event lines per run. Per request: both times, violations blocked, edits before Save in the agent's draft. Result: median of agent ÷ manual and whether it is ≤ 0.5. Explain at least one request where the agent lost. A miss reported honestly scores the same.
- Khoa extracts the event lines and fills the table while Minh runs the next request.

## I1 · Deployment check and tag (Thu Dec 24, 12:00–15:30)

1. Every rubric part of criterion 2 on the public URL with the `ACCESS.md` accounts, as the marker will: member, second member (invite + editing together), business, admin.
2. Start one group plan, then find its log lines by one id, open its trace, see it on the dashboard. Log in as the Grafana Viewer and confirm Explore works for that user (Viewers cannot use Explore by default: enable it or give the marking user the right role).
3. `pnpm lint`, `format:check`, `typecheck`, `test`, `test:contract`, Gitleaks; bundle has no secret.
4. `git tag pa5 && git push origin pa5`; CI (full `Eval` included) green on the tag; `GET /version` and the footer show the `pa5` hash; switch off auto-deploy (`D20`).

## H · Hand-in (Thu Dec 24, 15:30–21:30)

- **Recording (Khoa, after the tag, ≤ 12 min, one take):** each part of criterion 2 on the public URL plus one agent run for a group, then its trace. Unlisted link in `PA5.md`.
- **`PA5.md` (Minh drafts from Wed, Khoa reviews):** public URL and version endpoint; deploy, config, rollback (`A5`); cut parts with their links (S0); observability links; the SLO and its alert with the firing time; links to `docs/manual-vs-agent.md`, the post-mortem and the recording.
- **`AI-LOG.md`:** one entry per task, real Changed/Rejected, at least one assistant mistake with the check or log line that caught it, the production model and the measured cost of one plan.
- **`SELF_ASSESSMENT_REPORT.md`:** six criteria, evidence per row, an honest "what we did not manage", total = file name.
- **`ACCESS.md`** (never committed): all role accounts, second member, Grafana Viewer. Marking-only passwords.
- **Zip** from a clean clone at `pa5` including `.git`, plus `ACCESS.md`: `23127228-23127395_<total>.zip`. Check with `unzip -l` that no `.env` is inside.
- During Dec 25–31: keep the cron ping and check the deployment once a day; do not merge anything.

## Schedule

| Window                      | Track A (Khoa)                                                        | Track B (Minh)                                                     | Together                                               |
| --------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------ |
| **Mon Dec 21, evening**     | `S0` accounts + deps; `F1` foundation PR                              | `S0` cuts check / question to product owners; `B1` contract commit | Agree `D14`–`D20`, merge this plan                     |
| **Tue Dec 22**              | `A1` spans, metrics, logs; `A2` contract + sessions + manual mode API | `B1` your places (API + pages); `B2` contract + posts API          | Evening: merge `F1`-based PRs in migration order       |
| **Wed Dec 23, morning**     | `A2` manual page; `A1b` dashboard + alerts                            | `B2` posts pages, Cloudinary, admin approval                       | Read product owners' answer on cuts                    |
| **Wed Dec 23, afternoon**   | `A3` editing together + `A07`/`A08`; `A4` reports + run-log page      | `B3` companions; `B4` post-mortem draft                            | Rollback rehearsal; drill if the SLO alert never fired |
| **Wed Dec 23, evening**     | Deploy everything; fix what the deployment breaks                     | `PA5.md` draft (Khoa writes `mv01`–`mv10` alone)                   | Feature freeze at 23:00                                |
| **Thu Dec 24, 07:30–11:30** | Extract event lines, fill the table; `A5` docs                        | `C1` 20 runs on the deployment                                     |                                                        |
| **Thu Dec 24, 12:00–15:30** | `I1` checks, tag `pa5`, CI green, auto-deploy off                     | Finish `docs/manual-vs-agent.md`, post-mortem review               | Walk the marker's path once with `ACCESS.md`           |
| **Thu Dec 24, 15:30–21:30** | Recording; `AI-LOG.md` entries                                        | `PA5.md`, `SELF_ASSESSMENT_REPORT.md`, `ACCESS.md`, zip            | Calibrate the total; submit before 21:45               |

## If we fall behind (decide Wed Dec 23, 13:00)

Points per part are equal inside criterion 2, while criteria 3, 4 and 5 are 55 points that depend on `A1`, `A2` and `B4`. So protect those first. Order of priority: `F1` → `A1`/`A1b` → `A2` → `B4` → `C1` → `B1` → `A4` → `A3` → `B2` moments/likes/comments → `B3` → `B2` promo + admin. Drop from the end. A part dropped **with** a product-owner link costs nothing; without one it is "missing" (1–2 missing: 15–21 band). Never fake a part in the recording.

## Risks and mitigations

| Risk                                                                    | Mitigation                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Scope too large for 3½ days                                             | Priority order above; ask product owners about cuts on Mon so the answer arrives by Wed.                          |
| A merge after the tag redeploys a commit that is not `pa5`              | `D20`: freeze `main`, switch auto-deploy off, check `/version` on Dec 25.                                         |
| Render Free cold start or sleep during marking                          | Keep the 10-min `HEAD /health` cron; the marker waits 60 s.                                                       |
| A log line holds an email, a name or the key (criterion 3 capped at 4)  | `D15` test on the logger and span attributes; prompts never logged; review one real Loki query before the tag.    |
| The SLO alert never fires                                               | Declared drill (`D16`), recorded honestly; never lower the bar.                                                   |
| Marker cannot open Grafana Explore                                      | Test the Viewer account in `I1` step 2.                                                                           |
| Migration conflicts between tracks                                      | Additive migrations, merge in timestamp order, `pnpm test:contract` after each merge.                             |
| Live forecast does not cover the C1 dates or Open-Meteo throttles again | Dates within the next 7 days; the Vercel relay (`OPEN_METEO_URL`) is already in place.                            |
| Fireworks spend during C1, the recording and the marking window         | Dashboard spend panel against the 25 USD cap; companion scores cached per tag-set pair.                           |
| Post-mortem evidence past Render's log retention                        | Use commits, PR #55, DB `tool_calls` rows and `AI-LOG.md`; state that the Render log is gone rather than cite it. |
