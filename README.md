# AI Travel Planner

A planner for a weekend in Ho Chi Minh City. An agent builds a day-by-day schedule and spending plan for one person or a group. It works only from checked place data, and a backend validator checks every plan before it can be shared.

This is the class project for CSC13114 (Advanced Web Application Development), class 2609-AWAD-23KTPM1.

## Team

| Student ID | Name          |
| ---------- | ------------- |
| 23127228   | Phạm Văn Minh |
| 23127395   | Trần Anh Khoa |

## Stack

| Layer         | Choice               |
| ------------- | -------------------- |
| Frontend      | Next.js + TypeScript |
| Backend       | NestJS + TypeScript  |
| Database      | PostgreSQL + Prisma  |
| Sign-in       | Supabase Auth        |
| Media storage | Cloudinary           |
| Monorepo      | pnpm workspaces      |

```
apps/web        Next.js frontend (holds no secrets and makes no model calls)
apps/api        NestJS backend (agent, tools, validator, Prisma)
docs/contract   endpoint contracts
docs/topic      the class brief for AI Travel Planner
docs/PAs        each checkpoint's rubric and our plan for it
```

`docs/topic` and `docs/PAs` are copies of course documents. We keep them in the repo on purpose: the contract, the tests and our plans cite them, and the brief is the source of the fixed rules our code enforces. They are reference material, not our work.

### Sign-in

Supabase Auth does sign-in only: passwords, email confirmation and password reset. Every other table, users' profiles included, is ours, in PostgreSQL through Prisma.

1. `apps/web` signs the user in with Supabase and receives an access token (a JWT signed by Supabase).
2. It sends that token to `apps/api` as `Authorization: Bearer <token>`.
3. `apps/api` verifies the signature against the project's public signing keys (JWKS at `SUPABASE_URL`), the issuer, the audience and the expiry. It takes the user id from the token's `sub`, never from the request body.

We sign no tokens ourselves, so there is no `JWT_SECRET`, and the API holds no Supabase secret. The publishable key in `apps/web` is public by design. Our tables are not in the Supabase project, so that key cannot reach them through Supabase's Data API.

## Getting started

Prerequisites: Node.js 22.12 or newer (CI uses the version in [`.nvmrc`](.nvmrc)), pnpm (`npm install -g pnpm`), and Docker for the local PostgreSQL.

```bash
git clone https://github.com/TimTmi/ai-travel-planner.git
cd ai-travel-planner
pnpm install --frozen-lockfile  # also generates the Prisma client

cp .env.example .env          # then fill in your own values; .env is git-ignored
                              # DATABASE_URL must match the POSTGRES_* values
docker compose up -d db       # local PostgreSQL
pnpm db:migrate               # apply Prisma migrations
pnpm dev                      # starts web and api
```

[`.env.example`](.env.example) lists every variable, with no values filled in. Never commit `.env`.

## Checks

Each check is one command. CI runs exactly these commands, each as its own job, on every pull request to `main`, on every push to `main` and on every `pa*` tag:

| Check          | Command                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| Lint           | `pnpm lint`                                                                                         |
| Format check   | `pnpm format:check`                                                                                 |
| Type check     | `pnpm typecheck`                                                                                    |
| Tests          | `pnpm test`                                                                                         |
| Contract tests | `pnpm test:contract`                                                                                |
| Gitleaks       | `docker run --rm -v "$PWD:/repo:ro" ghcr.io/gitleaks/gitleaks:v8.29.0 git /repo --redact --verbose` |

`pnpm test` covers the unit tests, which need no database and never call a real model. `pnpm test:contract` starts the real API against the database in `DATABASE_URL`, so run `docker compose up -d db` and `pnpm db:migrate` first; CI gives it a throwaway PostgreSQL. `Gitleaks` scans the full git history for leaked secrets via Docker (`--redact` keeps any finding out of logs). To fix formatting locally, run `pnpm format`.

The CI workflow is in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). In addition to the six offline/database checks above, CI runs a 7th required check, **`Eval`**, which runs `pnpm agent` with the real model into `$RUNNER_TEMP` and gates strictly on `node eval/eval.mjs` (5-request subset on pull requests; full 12 dev + 14 own-eval requests on `main` and `pa*` tags; details and costs in [`PA4.md`](PA4.md)). `main` is protected: all seven required checks must pass before a pull request can merge, and nobody pushes to `main` directly.

## Endpoint contract

Our chosen endpoint is `PUT /v1/groups/{groupId}/members/{userId}/spending-cap`, where a group member sets their own spending cap. Its contract is [`docs/contract/spending-cap.md`](docs/contract/spending-cap.md). It covers who may call the endpoint, the request and response shapes, every error as RFC 9457 problem details, idempotency, and what happens to a saved plan the new cap no longer fits. The contract tests (`pnpm test:contract`) hold the code to that file.

## The model and its cost

- **Model & host:** GLM 5.3 Flash (`accounts/fireworks/models/glm-5p3-flash`) on Fireworks AI serverless at **`api.fireworks.ai`** (`https://api.fireworks.ai/inference/v1/chat/completions`), called only from `apps/api` with `FIREWORKS_API_KEY`.
- **Price:** $0.15 per million input tokens ($0.03 when Fireworks serves them from its cache) and $0.50 per million output tokens (Fireworks list price, read on 2026-12-11).
- **Cost of one plan:** about **$0.0090** on the dev set after PA#4 A1 (`runs/2026-12-17-dev-a1c`, 12 plans, 0.62M input / 31.5k output tokens; down from **$0.0148** on the PA#3 baseline [`runs/2026-12-12-dev/runs.jsonl`](runs/2026-12-12-dev/runs.jsonl), where mean 85,993 input × $0.15 / 1M + 3,881 output × $0.50 / 1M = $0.0148 at full input price, floor $0.0045 all cached, d08 highest at $0.0266, and our PA#3 10 own requests [`runs/2026-12-12-own`](runs/2026-12-12-own) averaged $0.0157). Across A4's three repeated CI runs of `44e6472`, one full 26-request CI run costs **$0.2107–$0.2627** ($0.0718–$0.0865 all cached) and one 5-request pull-request run costs **$0.0423–$0.0570** ($0.0145–$0.0198 all cached); full arithmetic is in [`PA4.md`](PA4.md).
- **Spending cap:** the Fireworks account that owns `FIREWORKS_API_KEY` has a usage limit of 25 USD. Fireworks does not support a limit on a single key, so the cap is set on the account, and it covers every key on that account. When the limit is reached, Fireworks suspends the account and every call fails, so a runaway loop or a leaked key cannot cost more than 25 USD. Screenshot of the limit: [`docs/pa2/fireworks-usage-limit.png`](docs/pa2/fireworks-usage-limit.png).

The same numbers are recorded in [`AI-LOG.md`](AI-LOG.md).

Rules the code enforces (fixed for every team by section 3 of the class brief):

- The model reaches data only through the seven backend tools. Money is calculated by code only.
- Model output is validated against a schema before the validator sees it.
- The validator runs in the backend, and both user confirmations stay. Nothing reaches the group before Save.
- Limits per plan: 2 repair rounds, 12 tool calls, 90 seconds.
- API keys stay in the backend and never reach the browser. The only key in `apps/web` is Supabase's publishable key, which is public by design. Only places and interests go to the model, never names or email addresses.

## The agent on the eval kit

```bash
pnpm agent --data data --requests eval/dev-set/requests.jsonl --out runs/<date>-dev
node eval/eval.mjs --data data --requests eval/dev-set/requests.jsonl \
  --plans runs/<date>-dev/plans.jsonl --tools runs/<date>-dev/tool-log.jsonl
```

`pnpm agent` builds `apps/api` and runs every request of a file in the eval kit's request format ([`eval/README.md`](eval/README.md)) through the same agent, tools, validator and limits as the API, one request after another. It reads the places and the weather from the `--data` folder, never the live forecast, and calls the real model at **`api.fireworks.ai`**, so it needs `FIREWORKS_API_KEY` either in `.env` or in the process environment (`apps/api/src/env.ts` loads `.env` only if the file exists and otherwise reads `process.env`, so passing an env file such as `marking.env` works with no `.env`). Paths are from the repository root, and all three options are required. It writes three files to `--out`, which must not hold them already:

- `plans.jsonl`, one line per request, and `tool-log.jsonl`, one line per tool call, in the kit's formats, for `eval.mjs`;
- `runs.jsonl`, one line per request: each run's tokens, repair rounds, time, warning, violations, the problems of every answer the checks refused (`blocked`, by stage) and failure, for the cost of a plan and the causes of its repair rounds.

Before any model call, it refuses a requests file that `eval.mjs` would refuse, listing every problem, and an `--out` it cannot write (exit 2). Every request still gets a plan when a run fails: exit 1 when the model or weather service failed, 3 when a request hit a bug in our code; that plan has no stops. The design is T2.1 in [`docs/PAs/PA3/pa3-plan-after.md`](docs/PAs/PA3/pa3-plan-after.md).

## Working with an AI assistant

The rules our coding assistants follow, including the allowed / ask-first / never permissions, live in [`AGENTS.md`](AGENTS.md) (imported by [`CLAUDE.md`](CLAUDE.md) and enforced for Claude Code in [`.claude/settings.json`](.claude/settings.json)). What the assistants did, and what we changed or rejected, is logged in [`AI-LOG.md`](AI-LOG.md).

## Course submissions

| Checkpoint | File                                                                                                                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PA#2       | [`PA2.md`](PA2.md)                                                                                                                                                                                                                 |
| PA#3       | [`PA3.md`](PA3.md)                                                                                                                                                                                                                 |
| PA#4       | [`PA4.md`](PA4.md), [`docs/red-team/23127228-23127395.md`](docs/red-team/23127228-23127395.md), [`SELF_ASSESSMENT_REPORT.md`](SELF_ASSESSMENT_REPORT.md)                                                                           |
| PA#5       | [`PA5.md`](PA5.md), [`SELF_ASSESSMENT_REPORT.md`](SELF_ASSESSMENT_REPORT.md), [`docs/manual-vs-agent.md`](docs/manual-vs-agent.md), [`docs/postmortem/2026-12-12-open-meteo-429.md`](docs/postmortem/2026-12-12-open-meteo-429.md) |

## Product-owner decisions

Scope decisions from the product owners' post (`#AWAD23KTPM1` in the course Facebook group) that we rely on are listed here, each with a link to the answer or, where we have none, its source.

- **Decision 1:** a place can be a candidate when it has opening hours and at least one menu item. We apply it in `isCandidate` ([`apps/api/src/catalog/place-catalog.ts`](apps/api/src/catalog/place-catalog.ts)). Our source is the lecturer's eval kit, which quotes it ([`eval/README.md`](eval/README.md)); we have no link to the answer in the post itself.

## Dataset version

The place data in [`data/`](data/) is the product owners' published set at their commit `b8b2dd5` (10 Dec 2026): places, menu and travel matrix as of 9 Dec, plus their `weather.json` of 10 Dec, copied unchanged. It has no `dataset.json`, so that commit and the checksums in [`data/SHA256SUMS`](data/SHA256SUMS) name the version. `pnpm test` fails if any file in `data/` or `eval/` differs from its `SHA256SUMS`. Why it replaced our first copy: [`PA3.md`](PA3.md), "Dataset version".

## Data credits

Place data is the class's shared set, published by the product owners. Map data is from © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, photos are from [Wikimedia Commons](https://commons.wikimedia.org/), and weather is from [Open-Meteo](https://open-meteo.com/).
