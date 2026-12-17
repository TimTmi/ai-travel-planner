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

The CI workflow is in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). `main` is protected: every check above must pass before a pull request can merge, and nobody pushes to `main` directly.

## Endpoint contract

Our chosen endpoint is `PUT /v1/groups/{groupId}/members/{userId}/spending-cap`, where a group member sets their own spending cap. Its contract is [`docs/contract/spending-cap.md`](docs/contract/spending-cap.md). It covers who may call the endpoint, the request and response shapes, every error as RFC 9457 problem details, idempotency, and what happens to a saved plan the new cap no longer fits. The contract tests (`pnpm test:contract`) hold the code to that file.

## The model and its cost

- **Model:** GLM 5.3 Flash (`accounts/fireworks/models/glm-5p3-flash`) on Fireworks AI serverless, called only from `apps/api` with `FIREWORKS_API_KEY`.
- **Price:** $0.15 per million input tokens ($0.03 when Fireworks serves them from its cache) and $0.50 per million output tokens (Fireworks list price, read on 2026-12-11).
- **Cost of one plan:** about **$0.015**, measured on the committed dev-set run ([`runs/2026-12-12-dev/runs.jsonl`](runs/2026-12-12-dev/runs.jsonl), 12 plans, both stages and repair rounds included). The mean plan used 1,031,917 / 12 = 85,993 input and 46,570 / 12 = 3,881 output tokens, so it costs 85,993 × $0.15 / 1M + 3,881 × $0.50 / 1M = $0.0129 + $0.0019 = **$0.0148** (about 67 plans per dollar, about 1,680 under the spending cap). That counts every input token at the full price. `apps/api` reads only `prompt_tokens`, not how many Fireworks served from its cache, and with all input cached ($0.03 / 1M) the same plan would cost $0.0045, so the real figure lies between the two. The most expensive plan, d08 (five members, two repair rounds), cost 144,041 × $0.15 / 1M + 10,066 × $0.50 / 1M = $0.0266. Our own 10 requests ([`runs/2026-12-12-own`](runs/2026-12-12-own)) give $0.0157 per plan.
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

`pnpm agent` builds `apps/api` and runs every request of a file in the eval kit's request format ([`eval/README.md`](eval/README.md)) through the same agent, tools, validator and limits as the API, one request after another. It reads the places and the weather from the `--data` folder, never the live forecast, and it calls the real model, so it needs `FIREWORKS_API_KEY` in `.env`. Paths are from the repository root, and all three options are required. It writes three files to `--out`, which must not hold them already:

- `plans.jsonl`, one line per request, and `tool-log.jsonl`, one line per tool call, in the kit's formats, for `eval.mjs`;
- `runs.jsonl`, one line per request: each run's tokens, repair rounds, time, warning, violations, the problems of every answer the checks refused (`blocked`, by stage) and failure, for the cost of a plan and the causes of its repair rounds.

Before any model call, it refuses a requests file that `eval.mjs` would refuse, listing every problem, and an `--out` it cannot write (exit 2). Every request still gets a plan when a run fails: exit 1 when the model or weather service failed, 3 when a request hit a bug in our code; that plan has no stops. The design is T2.1 in [`docs/PAs/PA3/pa3-plan-after.md`](docs/PAs/PA3/pa3-plan-after.md).

## Working with an AI assistant

The rules our coding assistants follow, including the allowed / ask-first / never permissions, live in [`AGENTS.md`](AGENTS.md) (imported by [`CLAUDE.md`](CLAUDE.md) and enforced for Claude Code in [`.claude/settings.json`](.claude/settings.json)). What the assistants did, and what we changed or rejected, is logged in [`AI-LOG.md`](AI-LOG.md).

## Course submissions

| Checkpoint | File                                                                         |
| ---------- | ---------------------------------------------------------------------------- |
| PA#2       | [`PA2.md`](PA2.md)                                                           |
| PA#3       | [`PA3.md`](PA3.md), [`SELF_ASSESSMENT_REPORT.md`](SELF_ASSESSMENT_REPORT.md) |

## Product-owner decisions

Scope decisions from the product owners' post (`#AWAD23KTPM1` in the course Facebook group) that we rely on are listed here, each with a link to the answer or, where we have none, its source.

- **Decision 1:** a place can be a candidate when it has opening hours and at least one menu item. We apply it in `isCandidate` ([`apps/api/src/catalog/place-catalog.ts`](apps/api/src/catalog/place-catalog.ts)). Our source is the lecturer's eval kit, which quotes it ([`eval/README.md`](eval/README.md)); we have no link to the answer in the post itself.

## Dataset version

The place data in [`data/`](data/) is the product owners' published set at their commit `b8b2dd5` (10 Dec 2026): places, menu and travel matrix as of 9 Dec, plus their `weather.json` of 10 Dec, copied unchanged. It has no `dataset.json`, so that commit and the checksums in [`data/SHA256SUMS`](data/SHA256SUMS) name the version. `pnpm test` fails if any file in `data/` or `eval/` differs from its `SHA256SUMS`. Why it replaced our first copy: [`PA3.md`](PA3.md), "Dataset version".

## Data credits

Place data is the class's shared set, published by the product owners. Map data is from © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, photos are from [Wikimedia Commons](https://commons.wikimedia.org/), and weather is from [Open-Meteo](https://open-meteo.com/).
