# AI-LOG.md

An account of where an AI assistant did part of the work on AI Travel Planner, and what we kept, changed and rejected. One file covers every milestone (PA#2 to PA#5), and we add entries as we go.

## Tools

| Tool                          | Used for                                                                                                                                                                                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code (Claude Opus 5.5) | Reading the brief and the rubric, the README, the scaffold/CI, A1, B1 review, A2, A3, A4, PA#3 plan and shared data, PA#3 S1, S2, S3 review, A1 (opening hours) and its review, the `missing-ticket` rule (contract), A2 (compute_cost) and its review, A3 (validator) |
| Antigravity                   | B1 API harness (Prisma schema, Supabase auth guard, problem filter), B2 rules, B3 gitleaks CI, B4, PA#3 S0, S1 review, S2 review, S3                                                                                                                                   |

## The LLM feature in our product

- **Model:** GLM 5.3 Flash (`accounts/fireworks/models/glm-5p3-flash`) on Fireworks AI serverless. It is called only from the backend (`apps/api`).
- **Cost of one plan:** _TBD_, to be measured on the dev set (working estimate about $0.01).
- **Spending cap:** a 25 USD usage limit on the Fireworks account. Fireworks cannot cap a single API key, so the account limit is the cap.
- **What data leaves our system:** the checked place data (names, types, hours, menu items and prices), the travel-time matrix, the weather and holidays, and members' interests. No user names, email addresses or account IDs are sent to the model. This is acceptable because all of it is either public place data or interests the user entered for planning, and none of it identifies a person.

## Entries

## 2026-11-20 — README

Tool: Claude Code.
Asked for: a README that covers what the brief and the PA#2 rubric require.
Kept: the structure, the one-command-per-check table, the fixed rules from section 3 of the brief, and the OpenStreetMap / Wikimedia / Open-Meteo credits.
Changed: the setup said `corepack enable`, but corepack is no longer bundled with Node 25+ and was missing on our machine, so it now says `npm install -g pnpm`. The spending cap first said "10 USD on the API key", but Fireworks has no per-key limit, so it now names the 25 USD account limit we actually set.
Rejected: the dev-server ports and the contract-test folder path. Both were guesses about code that does not exist yet, so we removed them before they could go stale. We also removed the link to the class brief, because we keep course documents out of the public repo. (Later reversed: the brief and the rubrics are now in the repo; see the 2026-11-24 entry on course documents.)
By hand: the model and provider choice, the spending limit in the Fireworks dashboard, and the repo URL.

## 2026-11-20 — package manager

Tool: Claude Code.
Asked for: what pnpm is, and whether we should use it over npm.
Kept: pnpm workspaces for `apps/web` and `apps/api`, with one root command per check. Strict dependencies catch an undeclared import locally instead of in CI.
Changed: nothing.
Rejected: nothing.
By hand: the decision, agreed between both team members.

## 2026-11-20 — workspace scaffold and CI (P0)

Tool: Claude Code.
Asked for: the pnpm workspace with `apps/api` (NestJS, Prisma) and `apps/web` (Next.js), one root command per check, and a CI workflow that runs the same commands.
Kept: one CI job per check, so each shows as its own required status; a Vitest unit test and a contract test that boots the real API against PostgreSQL; a web test that fails if `apps/web/src` names any non-`NEXT_PUBLIC_` variable from `.env.example`, which is how "no model key in the browser bundle" is checked from now on.
Changed: npm's `latest` tag pointed at TypeScript 7.0, but typescript-eslint supports only `<6.1`, so TypeScript is pinned to 6.0.3. Prisma's `latest` tag was a release candidate (8.0.0-rc.34), so Prisma is pinned to the stable 7.10.1. A `.swcrc` written for the Nest build made the test transform emit CommonJS, and Vitest refused to load (`Vitest cannot be imported in a CommonJS module`); the file was removed and the test config sets ES module output. `eslint .` passed with a warning, so both apps now lint with `--max-warnings 0`.
Rejected: allowing every dependency's install script. pnpm blocks them by default, and only `prisma`, `@prisma/engines` and `@swc/core` are allowed, in `pnpm-workspace.yaml`.
Checked: each of the five checks was broken on purpose once (an `any`, bad spacing, a wrong return type, a removed database call, a wrong database password) and each went red; the web secret test went red when `page.tsx` read `FIREWORKS_API_KEY`.

## 2026-11-20 — sign-in with Supabase Auth

Tool: Claude Code.
Asked for: whether Supabase Auth (for sign-in only, Prisma for everything else) is a good choice, whether we still need a JWT secret, and what to change.
Kept: Supabase issues the tokens and `apps/api` verifies them against the project's JWKS (signature, issuer, audience `authenticated`, expiry), with the user id taken from `sub`. No `JWT_SECRET`, and no Supabase secret key in the API. `.env.example` gains `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the web app and `SUPABASE_URL` for the API.
Changed: the web secret test matched names with `includes`, so the server-only `SUPABASE_URL` would have flagged a correct read of `NEXT_PUBLIC_SUPABASE_URL`. It now matches whole names; a probe page reading `NEXT_PUBLIC_SUPABASE_URL` passed and one reading `SUPABASE_URL` failed. Next.js reads `.env` only from `apps/web`, so `next.config.ts` now loads the root `.env`, as the API and Prisma already do; a probe build inlined a value from the root file into a client chunk.
Rejected: adding the auth guard and the Supabase client libraries now. Nothing calls them yet, so they come with the first protected endpoint, where contract tests will sign their own tokens with a local key pair instead of calling Supabase.
By hand: the choice of Supabase Auth. Still to watch: Supabase's built-in email only reaches the project's team members, so the public deployment needs our own SMTP or Google sign-in; free projects pause after a week without activity.

## 2026-11-21 — spending-cap contract (A1)

Tool: Claude Code.
Asked for: `docs/contract/spending-cap.md` for `PUT /v1/groups/{groupId}/members/{userId}/spending-cap`, modelled on the course's example contract, covering what our PA#2 plan lists: who may call it, the request and response, every problem type, idempotency, and what happens to a saved plan the new cap no longer fits.
Kept: the sections of the example contract; the ownership table (401, then 404 for a non-member so the group's existence is not revealed, then 403 for another member's cap); the order of checks; `null` removes the cap; saved plans that no longer fit are flagged `needsReview` and listed in `affectedPlans` but never edited; the endpoint never clears the flag; PUT with the same body returns the same body, `updatedAt` included. We also replaced the README's contract TODO with the link.
Changed: the assistant first called "every member within the lowest cap in the group" its own reading of the brief and an open question. The PA#3 rubric says the validator follows `eval.mjs` with exactly that rule, so it is the graded rule, not an interpretation. The draft also said a member with no cap is held only to the group total, which contradicts that rule: they are still held to the lowest cap the others set. We fixed the sentence.
Rejected: nothing in this draft. We weighed whether the lowest-cap rule is realistic (people order different dishes) and kept it, because it is the rule the grader scores.
By hand: reviewing and confirming the seven choices the brief leaves open (UUID ids, `null`, the 0 to `totalVnd` range, which plans count as affected, never clearing the flag, check order, no `If-Match`). Still to check: whether `eval.mjs` ignores members with no cap when it finds the lowest cap, once `travel-eval/README.md` is published.

## 2026-11-22 — API harness, Prisma schema, and Supabase auth guard (B1)

Tool: Antigravity (initial B1 implementation), Claude Code (review and body-reading follow-up).
Asked for: minimal Prisma models (`User`, `Group`, `GroupMember`, `Plan`) with migration, a Supabase JWT auth guard verifiable offline in tests, a global RFC 9457 `application/problem+json` exception filter, and a contract-test harness (`createTestApp`, `resetDatabase`, local ES256 key signing).
Kept: `BigInt` for VND money columns (`totalVnd`, `capVnd`, `highestMemberSpendVnd`) so values up to `Number.MAX_SAFE_INTEGER` do not overflow PostgreSQL `int4`; `GroupMember.updatedAt` without `@updatedAt` so idempotent PUTs keep the timestamp unchanged; `jose` with lazy JWKS lookup (remote via `SUPABASE_URL`, local override via `SUPABASE_JWKS_JSON` in tests) and `requiredClaims: ['exp', 'sub']`; `ProblemException` and `ProblemDetailsFilter` registered via `APP_FILTER` with `WWW-Authenticate: Bearer` on 401; `createTestApp()` and `createLocalAuthEnv()` test helpers.
Changed: the first draft imported `Request` and `Response` directly from `'express'`, which failed `tsc` and ESLint under pnpm's strict `node_modules` because `@types/express` is transitive; we replaced them with minimal structural interfaces instead of adding another dependency. Peer review of PR #3 then caught two real gaps before A2: `SUPABASE_JWKS_JSON` was read in `SupabaseAuthService` but missing from `.env.example` (fixed in commit `dd0de25`, now covered by `no-server-secrets`), and Nest's default Express `bodyParser` ran before guards, returning `400 invalid-json` on a malformed body with no token instead of `401` (fixed in commit `42270d4` by sharing `APP_OPTIONS = { bodyParser: false }` between `main.ts` and `test-app.ts` and reading JSON bodies via `readJsonBody(req)` with a 16 KB cap, paired with contract commit `a77f5a0`).
Rejected: leaving `SUPABASE_JWKS_JSON` out of `.env.example` as a test-only variable — every `process.env` variable must appear in `.env.example` so `no-server-secrets` guards it. Also rejected keeping the `entity.parse.failed` branch in `ProblemDetailsFilter` once global `bodyParser` was turned off.
By hand: local Docker PostgreSQL `.env` setup, reviewing the PR across both teammates, and deciding to disable global `bodyParser` so runtime and test check order match the contract.

## 2026-11-24 — rules file and assistant permissions (B2)

Tool: Antigravity.
Asked for: a rules file and three-tier permissions setup for PA#2 (B2) that works for both Antigravity and Claude Code without duplicating rules across two files.
Kept: `AGENTS.md` as the single source of truth (Stack, Commands, Conventions, Never tied to brief section 3 and traceable repo incidents, plus the 3-tier Permissions table); `CLAUDE.md` containing only `@AGENTS.md` so Claude Code imports it without drift; `.claude/settings.json` enforcing `allow`, `ask`, and `deny` for Claude Code; updated `README.md` to reference all three files.
Changed: instead of putting `Read(.env.*)` in `.claude/settings.json`'s `deny` list, we denied explicit secret patterns (`.env`, `.env.local`, `.env.development*`, `.env.production*`, `.env.test*`, `*.pem`, `*.key`) because Claude Code's `deny` overrides `allow` and `.env.*` would have blocked reading `.env.example`. We also included the repo's real incidents (`.swcrc`, TS 6.0.3 / Prisma 7.10.1 pins, `--max-warnings 0`, `bodyParser: false`, `SUPABASE_JWKS_JSON`) directly in `AGENTS.md` during B2 rather than waiting until B4.
Rejected: duplicating the full rules in both `AGENTS.md` and `CLAUDE.md`, and creating a separate JSON permission file for Antigravity (which reads `AGENTS.md` directly and prompts for approvals in its UI).
By hand: agreeing between both teammates on the single-source-of-truth layout (`AGENTS.md` + `CLAUDE.md` + `.claude/settings.json`), choosing English to match the repository, and reviewing the permission tiers before committing.

## 2026-11-24 — secret scanning in CI (B3)

Tool: Antigravity.
Asked for: a `Gitleaks` job in `.github/workflows/ci.yml` that scans the entire git history for leaked secrets on every PR, push to `main`, and `pa*` tag, ready to be added as a required check on `main`.
Kept: running the pinned official container image (`ghcr.io/gitleaks/gitleaks:v8.29.0`) with `actions/checkout@v7` (`fetch-depth: 0`), read-only mount (`:ro`), `--redact`, and `--verbose`, and documenting the exact same command in `README.md`.
Changed: none in the workflow itself after design review; we made sure the command in `ci.yml` and `README.md` uses `"$PWD:/repo:ro"` identically so local Docker runs and CI stay in sync.
Rejected: using `gitleaks/gitleaks-action@v2` with default settings, because on `pull_request` events it scans only the PR's commits rather than the full git history and adds an external action/license dependency.
By hand: confirming the `.github/workflows/ci.yml` edit (ask-first permission tier in `AGENTS.md`), and enabling `Gitleaks` as a required status check in GitHub branch protection after merge.

## 2026-11-24 — incident rules update in AGENTS.md (B4)

Tool: Antigravity.
Asked for: adding the real incidents encountered during B1–B3 to `AGENTS.md` with traceable commit and `AI-LOG.md` references, plus syncing the new `Gitleaks` command into the Commands table.
Kept: three concise pitfall lines (strict pnpm transitive imports for `'express'`, `Read(.env.*)` blocking `.env.example` in `.claude/settings.json`, and keeping `Gitleaks` on `fetch-depth: 0` full-history scan) and the `Gitleaks` command row, keeping `AGENTS.md` under 70 lines.
Changed: fast-forwarded the branch to `origin/main` first because B3 (`e4a7d24`) had just merged.
Rejected: turning `AGENTS.md` into a long incident dump — kept each rule to one line with its commit/log citation.
By hand: choosing to record B1–B3 incidents now and revisit `AGENTS.md` if A2–A4 surface any new pitfalls.

## 2026-11-22 — spending-cap contract tests (A2)

Tool: Claude Code.
Asked for: contract tests for `PUT /v1/groups/{groupId}/members/{userId}/spending-cap` that follow `docs/contract/spending-cap.md` section by section, with expected values written out from the contract rather than imported from `src/`, committed before the endpoint exists so the PR goes red.
Kept: one test per problem type, each checking the status, `application/problem+json` and every member of the body; 401 for a missing, non-Bearer, expired, wrongly signed, wrong-audience, wrong-issuer and `sub`-less token; the ownership rule both ways (403 for another member, 404 for a non-member, the same 404 as for a missing group); the order of checks; the 16 KB limit; affected plans; repeated PUTs. Commit `6910681`, PR #6. CI went red on Contract tests only (55 failed, 11 passed) and the merge button stayed locked.
Changed: one test was wrong, and we only found it in A3. "stores the cap and answers 200" set `capVnd` to 700,000 and expected no affected plans, but the seed has a saved plan at 750,000, which section 4 says must be listed. The other affected-plans tests already used the contract's rule. We fixed the test in its own commit (`a3ebcb6`), with no code and no contract change, before the implementation commit.
Rejected: none.

## 2026-11-24 — spending-cap implementation (A3)

Tool: Claude Code.
Asked for: the endpoint, as a separate commit on PR #6, without touching the tests in the same commit, including the two fixes left over from the 2026-11-22 review: check in the contract's order and never read the body before the 404 and 403 checks, and turn Prisma `BigInt` amounts into JSON numbers.
Kept: a controller that runs the eight steps of section 5 in order (guard → membership 404 → ownership 403 → `readJsonBody` → `capVnd` rules → 422 against the group total) and a service that stores the cap and flags plans in one interactive transaction. `updatedAt` moves only when the value changes, so a repeated PUT returns the same body. Commit `29305d8`.
Changed: the first run failed one test (65 of 66 passed): the 700,000 test above. The assistant traced it to the test, not the code: making the code pass it would have meant not listing a plan the contract says is affected. So the code stayed as the contract says and the test was fixed in a separate commit first.
Rejected: changing the handler to satisfy the wrong test, and fixing the test in the same commit as the code; both would have hidden a contract question inside the commit that turns the PR green. Also rejected adding unit specs for the cap rules in the A3 commit, so that commit holds no test changes at all; the contract tests already cover every rule.

## 2026-11-24 — course documents in the repo

Tool: none.
The class brief (`docs/topic/`) and the PA#2 rubric and plan (`docs/PAs/PA2/`) were committed with B1 (`35d4c98`) and the plan update (`d1c1116`). That contradicts our 2026-11-20 note that course documents stay out of the public repo. We decided to keep them, because the contract, the tests and our plans cite them, and the README now says that they are copies of course documents kept for reference.

## 2026-11-24 — deliberate contract break (A4)

Tool: Claude Code.
Asked for: one pull request that breaks the spending-cap contract on purpose, to show that the required Contract tests check catches it, then close it unmerged.
Kept: removing the ownership check (contract section 2, step 3 of section 5), so any member could set another member's cap. Only `apps/api/src/groups/spending-cap.controller.ts` changed; the contract and the tests did not. PR #11, commit `0ad6241`. Lint, Format check, Type check, Tests and Gitleaks stayed green, which shows a break like this gets past every check except the contract tests. Contract tests went red on the six ownership-rule tests (run 45420401170), the merge was blocked, and the PR was closed unmerged.
Changed: nothing.
Rejected: returning plain JSON errors instead of problem details as the break. It would also go red, but the ownership rule is the part of this contract a stranger most needs to rely on, so it is the better proof.

## 2026-12-08 — shared place data (PA#3)

Tool: Claude Code.
Asked for: whether to commit the product owners' `data/` folder (150 places, 602 menu items, the travel-time matrix and their README), and how to do it safely.
Kept: committing it unchanged in its own PR, with `data/SHA256SUMS` so a later edit shows up, and a Never rule in `AGENTS.md` against editing, reformatting or regenerating it. Commit `656d8b2`.
Changed: the first plan was to commit the folder as it was. The assistant ran `prettier --check` on it first and found that three of the four files fail it: CI's Format check would have gone red, and `pnpm format` would have rewritten the published data, which scores 0 on the eval criterion of PA#3 and PA#4. So `data/` went into `.prettierignore` in the same commit. The checksum command it gave was bash syntax and failed in our fish shell; we ran the fish form instead.
Rejected: loading the places into PostgreSQL for PA#3. The API, the agent's tools and the agent command will all read the same files in memory, so the eval scores exactly the data the deployment uses, and there is no second copy to drift.
By hand: downloading the data, checking that it is the published version, and the commit and push.

## 2026-11-27 to 2026-12-08 — PA#3 plan

Tool: Claude Code.
Asked for: a PA#3 plan for two people (tracks, dependencies, what can run in parallel), split into what can be done before the course files arrive and what needs them, in English and Vietnamese (`docs/PAs/PA3/`).
Kept: two tracks (A: agent, tools, validator and limits; B: deployment, search, groups, confirmations and screens) that meet only at a few seams agreed on day one (domain types, a test fixture, `PlaceCatalog`, `AgentService`, the plan-run contract), with stubs so B can build the confirmation screens before the agent exists; tests before code for the validator rules and the three limits; the marker's checks from the rubric turned into our own checklist.
Changed: asked where `travel-eval/` comes from, the assistant searched every course document and found that none says; the plan was then split around the two drops (product owners' data, lecturer's eval kit). When `data/` arrived on Dec 8 the plan was updated from its README: a stop costs the sum of the chosen menu items and `ticket_price_vnd` is never added, a candidate needs hours and at least one menu item, `26:00` belongs to the opening day, and the data has no photos, weather or holidays. The first version of D8 forced the start point to be one of the 150 places, because the matrix only has place-to-place times; we asked whether the app might use GPS, and changed it to a place id or coordinates, with the leg to the first stop left unchecked, since the brief's travel rule only covers the gap between two stops.
Rejected: the plan's calendar, which assumed work started on Nov 27; we start the "before" part on Dec 8 and the "after" part when the eval kit arrives.
By hand: choosing the decisions D1–D9, crediting OpenStreetMap, Wikimedia and Open-Meteo even though PA#3 shows no Wikimedia photos yet, and the order of work.

## 2026-12-08 — PA#3 architecture and hosting decisions (S0)

Tool: Claude Code and Antigravity.
Asked for: comparing hosting and architecture trade-offs and locking in decisions D1–D9 before starting S1 and Track B deployment.
Kept: D1 two code-fixed stages with model tool-calling inside each stage (and section 5 fixed-order fallback if `glm-5p3-flash` struggles); D2 Vercel for `apps/web`, Render Free (single service + 10-minute cron ping to `/health`) for `apps/api`, Prisma Postgres (`postgres://` direct TCP URL) for PostgreSQL, and Supabase Auth for sign-in only; D3 in-memory `PlaceCatalog` loaded from `data/`; D4 individual budgets modelled as a group of one; D5 synchronous agent requests capped at 90 seconds of active agent execution; D6 `zod` in `apps/api`; D7 keeping the 25 USD Fireworks account usage cap from PA#2; D8 start point as a place id or coordinates; D9 committed Vietnamese holiday list (Dec 2026–Jan 2027) for `get_weather`.
Changed: moved PostgreSQL hosting in D2 from Supabase Postgres / Neon to Prisma Postgres using a direct `postgres://` URL (required by `@prisma/adapter-pg`, which does not accept `prisma+postgres://`) so no application table ever lives in Supabase (commit `f79507f`). Clarified D5's 90-second limit to sum active stage execution times (`stage1DurationMs + stage2DurationMs`), excluding human think time between Confirm 1 and Confirm 2.
Rejected: hosting app tables on Supabase Postgres (would add PostgREST/RLS attack surface for PA#4 red-teaming), using a `prisma+postgres://` Accelerate URL with `@prisma/adapter-pg`, running Render Free without a `/health` cron ping (15-minute spin-down risks failing marking checks), and building `apps/web` inside Render's 512 MB API build.
By hand: choosing Render Free + cron ping over paid Railway, keeping the 25 USD Fireworks limit, and splitting PA#3 into Track A (Khoa) and Track B (Minh).

## 2026-12-08 — PA#3 seams: domain types, schedule schema, catalog, `AgentService`, fixture (S1)

Tool: Claude Code.
Asked for: the S1 seams of the PA#3 plan, so both tracks can work against them: our own domain types built from `data/README.md`, the schema of the model's schedule output, the `PlaceCatalog` and `AgentService` interfaces with stubs, and a fixture in the published format that hits every validator rule.
Kept: times inside the domain as minutes from midnight of the opening day (`26:00` is 1560); members only as labels `m1`, `m2`, … so no name or email can reach a prompt through these types; a strict zod schedule schema with no money field (a `costVnd` the model adds is rejected, and prices always come from the catalog); one loader as the only code that knows the published format; a fixture of 9 real entries copied from `data/` (midday break, closed Monday, open until `26:00`, outdoor, ticketed, a place 66–73 minutes from the rest, an asymmetric pair p001→p098 11 min / p098→p001 9 min) plus 2 made-up places with no hours and no menu, which the real data does not have; a weather fixture in Open-Meteo's hourly shape with 80% rain on a public-holiday afternoon. Commits `26053af` (zod) and `eb5fd3a` (S1).
Changed: two departures from the plan, both made so there is one implementation of each thing. Search is a function over the catalog instead of a `PlaceCatalog` method, so `GET /v1/places` and the `search_places` tool share it. The loader was written in S1 instead of B6, because the fixture-backed stub needed it; B6 keeps the checksum test, the real-data test, the endpoints and the screens. `AgentService` keeps no state between the two stages: `build` receives the stage-1 proposal and its usage, so the 12 tool calls and 90 seconds cover both stages but not the user's think time (D5). `pnpm add` wrote `zod@^4.6.7`; we pinned it to `4.6.7` like the other dependencies. The assistant's first draft placed the agent command (T2.1) under track B in a code comment; it caught that before the commit and fixed it to track A.
Rejected: writing the fixture as TypeScript objects, which would skip the loader and leave its mapping untested; putting the stub `AgentService` in `src/`, since only tests and the plan-run endpoints before A5 need it (it lives in `test/helpers/`). The assistant found that `.prettierignore`'s `data/` also matches `test/fixtures/data/`; we kept that, because the fixture must stay in the published format.
By hand: approving the `zod` dependency, and the commits and push.

## 2026-12-08 — PA#3 S1 review #1 (Track B perspective)

Tool: Antigravity.
Asked for: reviewing `feat/pa3-s1-domain-seams` (`26053af`, `eb5fd3a`) from Track B's side as the consumer of `PlaceCatalog`, `AgentService`, `schedule.schema.ts`, and `StubAgentService`, and running lint, typecheck, and unit tests locally.
Kept: `types.ts`, strict `scheduleSchema` (rejecting money fields and real names), `loadCatalog`, the 11-place and weather fixture, and `AgentUsage.elapsedMs` excluding human think time; all 37 API and 5 web unit tests passed with zero warnings.
Changed: flagged two concrete gaps and two seam questions before merge: (1) `StubAgentService.build()` filtered `removals` and took `kept.slice(0, 3)` without prioritizing `input.pins`, which would drop a pinned candidate at index 3+ in B7 tests; (2) `place-catalog.ts` exported no NestJS DI token (`PLACE_CATALOG`) matching `AGENT_SERVICE`; (3) confirmed the persistence boundary (`AgentService` stays Prisma-free for the CLI, A8 owns `RunLogService`, and B7 creates the `AgentRun` row and calls `RunLogService` after each stage); (4) asked to align HTTP JSON times on `"HH:MM"` strings rather than raw domain minutes.
Rejected: merging S1 with `StubAgentService` ignoring `pins` or without a shared `PLACE_CATALOG` token, which would have forced Track B workarounds in B6 and B7.
By hand: reviewing the findings with Khoa and agreeing on the A8/B7 logging boundary and `"HH:MM"` HTTP format.

## 2026-12-08 — PA#3 S1 review fixes

Tool: Claude Code.
Asked for: an assessment of Track B's four review points on S1 (see the entry above), and the code changes for the ones we accept.
Kept: all four points. The stub's `build()` now puts every pin first, then fills with the candidates the user kept, and builds `max(3, pins.length)` stops, so a pin at any position in the proposal is in the draft and no removed place is. `place-catalog.ts` exports `PLACE_CATALOG` next to `AGENT_SERVICE`. A new `toScheduleJson(schedule)` next to `parseSchedule` turns minutes back into `"HH:MM"`, so the HTTP API and the agent command share one conversion and a response can be sent back as is in a `PUT`; a round-trip test (including a stop just after midnight) proves it. Commit `54e3cef`.
Changed: on the persistence boundary, the assistant agreed that `AgentService` stays free of Prisma and added the split: A8 owns a `RunLogService` that stores the request, prompts, raw tool calls, repair rounds and duration, with the no-PII test next to it, and B7 creates the `AgentRun` row first (its id is the `runId` in `AgentSession`) and calls `RunLogService` after each stage. It also renamed `ScheduleInput` to `ScheduleJson`, since that type is now the JSON shape both ways, and noted that a place both pinned and removed is a request the B7 endpoint should refuse (the stub lets the pin win).
Rejected: B7 writing tool calls and prompts to the database itself, which would put the log's layout and the no-PII check away from the code that builds the prompts; a unit test on the stub itself, since it is a test helper and B7's pin and removal contract tests exercise it.
By hand: switching back to the S1 branch and merging `main` (#17) before the fixes, and the commit and push.

## 2026-12-08 — PA#3 migration: interests, invite token, plan drafts, agent runs, run log (S2)

Tool: Claude Code.
Asked for: the one PA#3 migration of the plan (S2), so the two tracks never edit `schema.prisma` in parallel: `User.interests`, `Group.inviteToken` and `createdBy`, `Plan.createdBy`, `schedule` and a unique `runId`, and the `AgentRun`, `ToolCall` and `ModelPrompt` tables for the run log.
Kept: the schema and the migration SQL, generated offline by diffing the old schema against the new one (`prisma migrate diff --from-schema … --to-schema …`), so no database was needed to write it. `Plan.runId` is unique, so one run can never produce two plans; the `status` default is now `DRAFT`. `AgentRun.stage` goes `PROPOSING → PROPOSED → BUILDING → BUILT`, so B7 can move a run forward with one conditional update and pressing Confirm twice never builds twice. `AgentRun` stores the request with members as `m1`, `m2`, … and the tool-call count, repair rounds and duration summed over both stages (D5). `ToolCall` keeps the raw `args` exactly as the model sent them, rejected calls included. The contract tests' `TRUNCATE` now names the three new tables. Commit `6ace938`.
Changed: the assistant read the existing contract tests before choosing column types and found they create groups and plans without the new fields, so `createdBy` and `schedule` are nullable (null only for rows from before PA#3) and `inviteToken` gets a random default from the database (`gen_random_uuid()` without dashes) instead of a value the app must always supply. The incident: asked to start the local database, apply the migrations and run the contract tests, the assistant launched the three commands in parallel. `docker compose up` failed because our `.env` had no `POSTGRES_*` values, but `pnpm db:migrate` and `pnpm test:contract` still ran, and our `DATABASE_URL` pointed at the hosted Prisma Postgres, so both migrations were applied there and the contract tests (which truncate every table) ran on it. The database had no migrations before, so no data was lost, and all 66 contract tests passed. The assistant reported it at once instead of carrying on. We fixed the root cause: `.env` now points `DATABASE_URL` at the local Docker database (`localhost:5432`), the hosted URL is no longer in `.env` (it stays in the Prisma Postgres console, and goes only into the API host's environment variables at deployment, B1), and the same run on the local database passed. A schema change found in review now goes into a new migration, since the hosted database has already recorded this one.
Rejected: making `createdBy` and `inviteToken` required with no default, which would have broken the PA#2 contract tests and any existing row; a JSON column of prompts on `AgentRun` instead of a `ModelPrompt` table, since prompts are appended across both stages; running any database command again without first checking that `DATABASE_URL` points at localhost, and launching commands that depend on each other in parallel.
By hand: the local database's credentials in `.env`, running the migrations and contract tests on it, and the branch, commit and push.

## 2026-12-08 — PA#3 S2 migration review (Track B perspective)

Tool: Antigravity.
Asked for: reviewing `feat/pa3-s2-migration` (`6ace938`, `f18e73d`: `schema.prisma`, migration SQL, `test-app.ts` `TRUNCATE`) against S3's contracts and Track B's needs, and verifying `prisma generate`, `lint`, `typecheck`, and unit tests locally.
Kept: backward-compatible nullable `createdBy`/`schedule`/`runId` and random `inviteToken` default so PA#2 contract tests stay green; `Plan.status` defaulting to `DRAFT` with unique `runId`; four-stage `AgentRunStage` (`PROPOSING → PROPOSED → BUILDING → BUILT`) enabling atomic conditional Confirm; separate `ToolCall` and `ModelPrompt` tables and the updated 7-table `TRUNCATE`; all 38 API and 5 web unit tests passed with zero warnings.
Changed: flagged that neither `AgentRun` nor `Plan` stores the fixed `memberMap` (`m1 → userId1`, `m2 → userId2`) assigned when a run starts — recomputing labels by sorting `group_members` by `userId` would shift existing labels if a new member joins later; proposed adding a separate follow-up migration for `member_map` (`JSONB`) rather than editing the already-applied S2 migration. Also noted aligning `Confirm` to reject any `stage !== "PROPOSED"` with `409`.
Rejected: editing the already-applied S2 migration SQL (already recorded on the hosted Prisma Postgres database), and packing `memberMap` (which holds account `userId`s) inside `AgentRun.proposal` where it could accidentally be serialized into an agent prompt.
By hand: agreeing with Khoa to merge S2 as-is and add `member_map` in a small follow-up migration from `main`.

## 2026-12-08 — PA#3 API contracts: groups, profile, places, plan-runs (S3)

Tool: Antigravity.
Asked for: concise `/v1` API contracts for PA#3 (`docs/contract/groups.md`, `profile.md`, `places.md`, `plan-runs.md`) referencing `spending-cap.md` sections 1–3 instead of duplicating shared conventions, and aligned with S1's domain types and `ScheduleJson`.
Kept: `groups.md` (create, list, read with 404 for non-members, creator-only invite rotation, idempotent join); `profile.md` (`GET/PUT /v1/me/profile` over the 17 catalog interest tags); `places.md` (public read-only search with `category`, `district`, `priceLevel`, `openAt` covering midday breaks and overnight `26:00` periods, dynamic `filters` from catalog, and `isCandidate` flag); `plan-runs.md` (two-stage `propose` → `confirm` → `PUT` draft edit → `save`, strict `ScheduleJson` body rejecting money fields, disjoint `pins`/`removals`, `404` draft isolation for other group members, idempotent Save, and `422 plan-validation-failed` listing every violated rule).
Changed: added `memberMap` (`[{ label, userId }]`) to HTTP responses in `plan-runs.md` so the frontend can display per-member costs without ever exposing real names or emails to the agent; explicitly noted the strict-schema exception for `PUT /v1/plans/{planId}` so it agrees with S1's `z.strictObject` in `schedule.schema.ts`; split `profile.md` out for B5 instead of tucking it inside `groups.md`.
Rejected: requiring authentication on `GET /v1/places` (the 150 checked places are public with no PII, and public read keeps browsing frictionless), allowing any member to rotate a group's invite token (restricted to `createdBy`), and copying `spending-cap.md` §1–3 boilerplate into every new contract.
By hand: confirming the `docs/contract/**` ask-first permission, deciding public read for places, creator-only invite rotation, and splitting `profile.md`.

## 2026-12-08 — PA#3 S3 contracts review (Track A perspective)

Tool: Claude Code.
Asked for: a review of `docs/pa3-s3-contracts` (`b19e3db`: `groups.md`, `profile.md`, `places.md`, `plan-runs.md`) against the PA#3 rubric, S1's domain types, S2's schema and `spending-cap.md`.
Kept: most of the contracts as written: `ScheduleJson` with `"HH:MM"` times and the strict schema, rule names identical to S1's `VIOLATION_RULES`, `404` for another member's draft, idempotent Save, disjoint pins and removals, `openAt` matching the same rule as A1 (a period past `24:00` belongs to the day it opens, a midday break does not match), and Save re-validating against the group's current caps, which agrees with `spending-cap.md` ("a flagged plan leaves review only by passing the validator again").
Changed: three fixes asked for before merge. (1) Member labels were defined as `m1`, `m2`, … by sorting `userId`, so they would be recomputed on each request: a member joining between propose and Save would shift every later label and charge one member's items to another. The label→`userId` map must be fixed when the run is created, which also needs a place to store it: a new `agent_runs.member_map` column. We checked the alternatives and rejected them: ordering by join time needs a column too (`group_members.updated_at` changes with every cap update) and still shifts when a member leaves; storing the map inside `AgentRun.request` would put account ids in the agent's input, which the brief forbids. (2) `PUT /v1/plans/{planId}` accepted any `m<number>`, so a hand edit could give items to a member not in the plan and escape every per-member check; the contract should reject labels outside the plan's `memberMap`, and the validator (A3) must flag them too, since the model can invent labels and agent drafts never pass through `PUT`. (3) The candidate rule named hours and menu but not the rubric's "no ticket price"; the loader already refuses a place without `ticket_price_vnd`, so only the wording is missing. Also asked to clarify: Confirm only from stage `PROPOSED` (one conditional update, so two Confirms build once), `pin-missing` / `removed-present` in the Confirm response, and the new meaning of `forbidden` for invite rotation.
Rejected: writing the `member_map` migration before Minh answers the review: the plan says to announce a migration first, Minh may prefer to keep the map on `Plan`, and it must be made from `main` after S2 is merged. Rewriting the pushed S3 commit to add the "why" `AGENTS.md` asks for; the reason goes in the PR description and the follow-up commit instead.
By hand: deciding which fixes are Track B's (all contract wording, the `PUT` check, Confirm stages) and which are mine (the `member_map` migration if Minh agrees, the unknown-label and pin/removal checks in A3), and posting the review on the PR.

## 2026-12-08 — PA#3 S3 contract review fixes

Tool: Antigravity.
Asked for: applying all six findings from Track A's review of the S3 contracts (`plan-runs.md`, `places.md`, `groups.md`).
Kept: all six fixes — (1) fixing `memberMap` when a run starts (`agent_runs.member_map`) so a member joining later cannot shift existing `m1`/`m2` labels while their cap still counts toward the group's lowest cap on Save; (2) rejecting unknown member labels (e.g. `m9`) in `PUT /v1/plans/{planId}` with `400 validation` and pointer `/stops/0/items/m9` so spending cannot escape per-member cap checks; (3) stating in `places.md` §2 that `ticketPriceVnd` is required at load time (`load-catalog.ts`) so no place without a ticket price is ever served or made a candidate; (4) restricting `Confirm` to `stage === "PROPOSED"` with an atomic `PROPOSED → BUILDING` conditional update (`409 run-already-confirmed` otherwise); (5) documenting `pin-missing` and `removed-present` in Confirm's `plan.violations[]` while keeping them out of `PUT` and `Save`; (6) documenting `groups.md`'s creator-only `403 forbidden` case in an additional-problem table.
Changed: kept the earlier S3 commit untouched rather than rewriting pushed history, and recorded the rationale ("why") in the follow-up commit message per `AGENTS.md`.
Rejected: recomputing `memberMap` dynamically from current group members on read/Save, and letting `PUT /v1/plans/{planId}` accept arbitrary `m<n>` labels not in `memberMap`.
By hand: reviewing the six findings together across both tracks and aligning S3 with S2's upcoming `agent_runs.member_map` migration.

## 2026-12-08 — Gitleaks false positive on example `inviteToken` in `groups.md`

Tool: Antigravity.
Asked for: diagnosing why CI's `Gitleaks` job failed on `feat/pa3-s2-migration` and `docs/pa3-s3-contracts`, and fixing it without rewriting git history or disabling secret-scanning rules.
Kept: adding `.gitleaksignore` scoped strictly to the two false-positive fingerprints from commit `b19e3db` (`docs/contract/groups.md` lines 24 and 105, where the 32-hex placeholder `"9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c"` had entropy `3.91` and tripped `generic-api-key`), and replacing the example in `docs/contract/groups.md` with `"00000000000000000000000000000000"` (entropy `0`, same 32-hex shape as S2's Postgres default).
Changed: because `actions/checkout@v7` (`fetch-depth: 0`) fetches all remote refs and `gitleaks git /repo` scans all of them, the unmerged S3 commit blocked S2's CI as well; merging S3 with `.gitleaksignore` first unblocks S2 cleanly once S2 merges `main`.
Rejected: rewriting/force-pushing branch history or turning off Gitleaks's `generic-api-key` rule globally.
By hand: confirming the false positive from the CI log and approving the `.gitleaksignore` and contract example update.

## 2026-12-08 — PA#3 fixed member labels per run (`agent_runs.member_map`)

Tool: Claude Code.
Asked for: after Minh's fixes to our S3 review (`86505cb`, entries above), the schema change those fixes need: a place to store each run's member labels.
Kept: the finding from the S3 review that `plan-runs.md` numbered members `m1`, `m2`, … by sorting `userId`s on every request, so a member who joins between propose and Save, with an id that sorts earlier, shifts every later label and the items stored under `m2` are charged to someone else. Minh changed the contract to fix the map when the run starts (`86505cb`), and this commit adds the column: `AgentRun.memberMap` (`member_map JSONB NOT NULL`, `[{ label, userId }]`), read by every plan through `runId` and never recomputed. A new migration, `20261208170000_agent_run_member_map`, generated offline like S2's. Commit `1342215`.
Changed: the assistant first suggested a separate PR from `main` after S2 merged, following the plan's "any later schema change is its own small PR" and Minh's review note. Asked why not on the S2 branch, it agreed there was no technical reason: S2 had not merged, the change is a new migration file in its own commit (the already-applied S2 migration is not edited), and one merge unblocks B7 sooner. It went into PR #20, and Minh was told to review the new commit. Before running anything against a database, the assistant checked that `DATABASE_URL` points at `localhost` (the lesson from the S2 incident), but it did so by running `grep` on `.env`, printing only the host; `AGENTS.md` forbids reading `.env` at all, so it owned up, and from now on the user runs that check.
Rejected: two ways to avoid a migration. Sorting members by join time needs a join date, which `group_members` lacks (`updated_at` changes with every cap), and a member who leaves would still shift the labels. Putting the map inside `AgentRun.request` would put account ids into the `PlanRequest` the agent works from, which the brief forbids and the no-PII check (A8) would have to watch. Also rejected: a default such as `[]` on the new column, which would silently create runs with no members if B7 forgot to set it; with no default, the migration fails loudly if any row exists (none does).
By hand: choosing to put the change on the S2 branch, applying it and running the contract tests on the local database, and the commit and push.

## 2026-12-08 — PA#3 deployment skeleton: port binding, strict CORS and env vars (B1)

Tool: Antigravity.
Asked for: preparing `apps/api` and `.env.example` for deploying `main` onto Render Free (`apps/api`) and Vercel (`apps/web`) connected to Prisma Postgres and Supabase Auth, with strict CORS allowing only the web origin and `PORT` + `0.0.0.0` binding.
Kept: `resolveApiPort` (prefers host-injected `PORT`, falls back to `API_PORT`, validates `1..65535`), `parseCorsOrigins` / `createCorsOptions` (explicit origins only, rejects `*`, rejects paths/non-http schemes, `credentials: false`, `origin: false` when unset), `configureApp(app)` shared by `main.ts` and `test-app.ts` so contract tests exercise the exact production CORS config, unit tests (`port.spec.ts`, `cors.spec.ts`), a CORS contract test in `harness.contract.test.ts`, and `PORT`, `CORS_ORIGIN`, `NEXT_PUBLIC_API_URL` listed empty in `.env.example` so `no-server-secrets` guards `PORT` and `CORS_ORIGIN`.
Changed: imported `./env` explicitly in `main.ts` after removing `requireEnv('API_PORT')` so local runs still load the root `.env` before `configureApp` and `resolveApiPort` read `process.env`.
Rejected: enabling wildcard CORS (`origin: true` or `*`), adding a third-party `cors` package (NestJS's `@nestjs/platform-express` already includes CORS support), and committing a host-specific `render.yaml` file.
By hand: choosing UI configuration on Render/Vercel over `render.yaml` and coordinating Supabase Auth / Prisma Postgres credentials with Khoa.

## 2026-12-08 — PA#3 A1 opening hours

Tool: Claude Code.
Asked for: A1 of the PA#3 plan, test first: one opening-hours check shared by the validator's "within opening hours" rule (A3) and the `openAt` search filter (B6), from the fixture, with no database and no network.
Kept: `apps/api/src/domain/opening-hours.ts` with one core check, "a single period covers `[from, to)` on this weekday, or on the previous weekday shifted back by 1440". `isOpenDuring(place, date, from, to)` uses it for a visit; `isOpenAt(hours, weekday, minute)` uses it with `to = minute + 1`, which is the contract's `opens <= time < closes` (`places.md` §3). The weekday comes from the calendar date (`Date.UTC` + `getUTCDay`), never the server's zone. Holidays do not change hours (D9). The spec went in first (red: the module did not exist), then the code.
Changed: two tests the task list did not name: a visit with `from >= to` is closed (otherwise a zero-length visit inside a period would count as open), and p001 at `sat-17:29` is open next to `sat-17:30` closed, so the closing-minute test proves a boundary and not just a closed place. The spec was also run by hand under `TZ=Pacific/Kiritimati` (UTC+14) and `TZ=Pacific/Pago_Pago` (UTC−11) to check the weekday never moves with the server's zone; CI runs it in its own zone only.
Rejected: a `vietnamLocalTime(instant)` helper. Nothing calls it yet: B6's `openAt` carries its own weekday and A3 checks calendar dates, so it waits for the code that turns "now" into Vietnam time. A separate implementation for `openAt`, which the plan forbids. A guard against malformed dates: the schedule schema validates `date` before the validator runs, and a bad date fails with an error, not a wrong answer.
By hand: the p016 decision. A visit from 23:00 to 25:00 at a place open `00:00–24:00` every day is **closed**: the day's period ends at 24:00, and the next day's `00:00` period does not combine with it, because only one single period may cover a visit (same as a midday break). The test name gives the reason. Also by hand: the branch, the three commits (spec, code, log), and the push after the red one.

## 2026-12-08 — PA#3 A1 review before the PR

Tool: Claude Code.
Asked for: a read-only review of `feat/pa3-a1-opening-hours` (`621fddc`, `e448a50`, `3c6aa77`) against `places.md` §3, `data/README.md` and the A1, A3 and B6 tasks, with findings only, no file edits, no database and no network.
Kept: the review's findings, the fixes still to be made. (1) A bug: a stop written after midnight on the evening's date is checked against the wrong day. At p016 (`00:00–24:00` every day), Saturday `24:30–25:30` is closed but the same visit written as Sunday `00:30–01:30` is open, and the schedule schema accepts both. The suggested fix also checks the next weekday's periods shifted by +1440, which keeps the p016 `23:00–25:00` decision; the other way is a schema that rejects a start at or after `24:00`. (2) Every fixture place open past 24:00 has the same hours every day, so the spec passed 20/20 against three wrong previous-weekday lookups (the same day, the next day, and Monday looking up Monday instead of Sunday). A test with only Sunday `22:00–26:00` open, checked on Monday, Sunday and Tuesday, fails all three. (3) The spec catches a weekday computed in the server's zone only under a negative-offset zone, never under CI's; setting `process.env.TZ` inside the spec makes it fail under UTC. Smaller points: no test for D9 (p053 on 2027-01-01, a holiday), "A1" twice in the Tools table, and "the two commits" in the A1 entry when there are three.
Changed: the claims about wrong implementations were not taken on trust. The assistant ran the spec against mutated copies of the module in a scratch folder outside the repo, and ran its proposed test against the real code (passes) and each mutant (fails). The four checks (`vitest`, `tsc`, `eslint`, `prettier`) were clean, and the spec passed under `TZ=Pacific/Kiritimati` and `TZ=Pacific/Pago_Pago`.
Rejected: reopening what was decided before the review: the red first commit stays as pushed, p016 `23:00–25:00` stays closed, and there is no `vietnamLocalTime` helper or malformed-date guard.
By hand: the scope of the review and the list of settled points, the git commands, and the choice of fix for (1) and which of the other findings go into this PR.

## 2026-12-08 — PA#3 A1 review fixes

Tool: Claude Code.
Asked for: acting on the review above (findings 1–6), tests first.
Kept: (1) the bug fix. `plan-runs.md` allows `dayEnd` up to `47:59`, so a stop after midnight may keep the evening's date with `start` past `24:00`. The shared check now looks at the previous day, the day itself and the next day, with each day's periods shifted by −1440, 0 or +1440. Saturday `24:30–25:30` at p016 is now open like Sunday `00:30–01:30`, and p016 `23:00–25:00` stays closed. (2) Hours built inline in the spec (closed all week except Sunday `22:00–26:00`) test the Sunday→Monday wrap for both functions. (3) The spec runs in `Pacific/Pago_Pago` (UTC−11) whatever CI's zone is, so a weekday taken from the server's zone fails in CI. (4) A D9 test: p053 keeps its usual hours on Friday 2027-01-01. (5)–(6) The duplicate "A1" in the Tools table and the commit count in the A1 entry.
Changed: the reviewer suggested two ways to fix (1): also check the next day in code, or make the schema reject a `start` past `24:00`. We fixed it in code, because rejecting it would mean a contract change on Track B's side, and the contract's wording allows such a stop. Before the fix, the test commit failed only on the two new assertions, with typecheck and lint clean, unlike the first A1 commit. We also ran the spec against five wrong versions of the module (the same day or the next day in place of the previous one, no Sunday→Monday wrap, no next-day lookup, the weekday from the server's zone): each fails at least two tests.
Rejected: finding 7, giving both functions the same input. `isOpenDuring` takes a `Place` for A3's stops and `isOpenAt` takes `WeeklyHours` for B6's filter; both fit their callers.
By hand: choosing the fix for (1), which findings go into this PR, the commits and the push. For Minh (B6): `parseClock` accepts up to `47:59`, so the `openAt` parser must enforce the contract's `00:00`–`23:59` itself.

## 2026-12-08 — PA#3 `missing-ticket`: a sixth validator rule (contract)

Tool: Claude Code.
Asked for: before writing the A2 (`compute_cost`) spec, the assistant's view on whether the planned cost rules are how the app should work.
Kept: the gap it found. Spending is the sum of the menu items chosen, and `ticket_price_vnd` is never added (`data/README.md`), so a member with no ticket at a ticketed place costs `0` there and the plan looks cheaper than the day really is. Nothing in the brief's five rules catches it. The fix is a sixth rule, `missing-ticket`, written into `plan-runs.md` §1 before any test (contract-first), with the "five rules" wording changed to six in §1, §6 and §7. The A3 task in both versions of the plan gains it as rule 6, and the A9 stage 2 prompt tells the model to choose a ticket for every member at a ticketed place.
Changed: the first idea, "every member needs an item at a ticketed place", was checked against `data/` before it was written down. Of the 32 ticketed places, 28 sell `ticket` items but also extras such as p037's 4,000 VND parking, which would have passed as an entry; p059–p062 sell only `service` items. So the rule asks for a `ticket` item, or any item where the place sells no `ticket` item, and a free ticket (p001's student ticket) counts. The assistant also caught that Save checks the group's current members: had the rule used them, any plan with a ticketed stop would fail Save once someone joined. It checks only the labels in the run's `memberMap`.
Rejected: adding `ticket_price_vnd` in `compute_cost` when no ticket is chosen, which brings back the double count the data warns about and ignores free tickets. A prompt rule alone (A9), which relies on the model. Leaving the gap as a known limit. Folding it into `unknown-item`, which is about items that do not exist.
By hand: choosing the validator rule over a prompt-only fix, since Track B has no plan screens yet and a new rule code costs least now; doing the docs PR before A2 so Minh's review runs in parallel; the branch, the commits and the PR. Minh reviews the contract change.

## 2026-12-08 — PA#3 A2 `compute_cost`

Tool: Claude Code.
Asked for: A2 of the PA#3 plan, test first: one function that turns a schedule, the request's members and the catalog's prices into spending per member and a group total in integer VND, for the `compute_cost` tool, `PUT`, Save and A3 rule 4 to share. No database and no network. Four questions brought to us before the spec: unknown items, items of another place, labels outside the request, and an item chosen twice.
Kept: `apps/api/src/domain/cost.ts` with `computeCost(schedule, members, catalog)` and `stopItem(catalog, stop, itemId)`. A member's spending is the sum of the items chosen for them at every stop, priced from the catalog; `ticketPriceVnd` is never added, and a test proves p001's ticket is charged 60,000 once, not 120,000. Every request member is in `perMemberVnd`, with `0` when they have no items, and `totalVnd` is the sum of `perMemberVnd`. Our answers to the four questions: (1) an unknown item counts as `0` and does not throw, so the model gets an answer mid-run, and `CostSummary` keeps the contract's shape: A3 rule 1 is the one place that reports `unknown-item`; (2) an item of another place is treated as unknown, through `stopItem`, which A3 rule 1 will reuse so both make the same call; (3) items under a label outside the request (`m9`) count in neither `perMemberVnd` nor `totalVnd`: nobody spends that money, A3 reports the label as `schema`, and `PUT`/Save reject it; (4) an item chosen twice counts twice, because the schedule has no quantity field and repeating an item is how two coffees are written. The spec and a stub went in first (red), then the code.
Changed: before the spec, the assistant was asked whether these answers are how the app should work, and it found a gap the formula cannot close: a ticketed place with no item chosen costs `0`, so a forgotten ticket understates the day. That became the `missing-ticket` rule (previous entry) rather than a change to A2. The stub threw `not implemented` and lint rejected its unused parameters, so it carried an `eslint-disable` for that one rule, removed with the code. Before the red commit, the spec was run once against the real code (85/85 and all four checks clean) so the green commit would not need to touch a test. Two tests the task list did not name: an unknown place prices its items at `0`, and an inline catalog with prices like 193,320 checks the sums stay exact integers.
Rejected: reporting skipped items in the result, which would have changed `cost` in `PlanDetail` and so the contract. Throwing on an unknown item, which would crash a run mid-repair. Counting `m9`'s items in the total, which breaks "the total is the sum of the members". Taking `MemberBudget[]`: the cost needs only labels, and `PUT`/Save build them from `memberMap`. The lowest-cap and group-total checks, which are A3 rule 4's.
By hand: the answers to the four questions, the branch, the three commits (spec, code, log) and the push after the red one.

## 2026-12-08 — PA#3 A2 review before the PR

Tool: Claude Code.
Asked for: a read-only review of `feat/pa3-a2-compute-cost` (`a7b23aa`, `51a679c`, `c0dd457`) against the A2, A3 and A6 tasks, `plan-runs.md` §1, §2, §6 and §7, `spending-cap.md` §4 and `data/README.md` ("Lưu ý khi tính tiền"), with findings only, no file edits, no database and no network.
Kept: the review's findings, the fixes still to be made. No bug a caller can reach. (1) A spec gap: the design the A2 entry rejected, adding `ticket_price_vnd` when a member chose items at a ticketed place but no ticket, passes all 16 tests. A member with only p037's 4,000 VND parking is charged 64,000; a test expecting 4,000 fails it. (2) A latent bug: duplicate labels in `members` (`['m1', 'm1']`) give `perMemberVnd.m1 = 60000` but `totalVnd = 120000`. `memberMap` labels are unique, so nothing reaches it today; iterating `new Set(members)` fixes it. (3) The comment in `cost.ts`, the `m9` test's name and the A2 entry say A3 reports a label outside the run as `schema`, but none of A3's six rules does, and the schedule schema checks only the label's pattern. Only `PUT` and Save reject it, so in an agent draft, items under `m9` cost nothing until Save refuses the plan. Either A3's `validate` takes the run's labels, or the comment cites only `PUT`/Save.
Changed: the claims were checked, not taken on trust. The assistant ran the spec against 15 wrong versions of the module in a scratch copy outside the repo (the ticket price added four ways, no place check, `m9` in the total, items de-duplicated, members with no items left out, throwing on an unknown item, prices rounded, only the first stop, shared items counted once in the total): 14 fail at least one test, and the refined ticket version passes. It exported `a7b23aa` with `git archive` and found typecheck, lint and prettier clean there, with exactly the 16 cost tests failing on the stub. The code commit does not touch the spec, and the remote-tracking reflog shows the red commit pushed on its own, three minutes before the rest. On the branch the four checks are clean (85/85), and `.github/`, `docs/contract/` and `data/` are untouched.
Rejected: reopening what was settled before the review: an unknown item, or another place's item, counts as `0`; `m9` is in neither number; an item chosen twice counts twice; a ticketed place with no item costs `0`; the signature takes labels, not `MemberBudget[]`; the stub in the red commit; the cap checks stay in A3 rule 4.
By hand: the scope of the review and the list of settled points, and which findings go into this PR.

## 2026-12-08 — PA#3 A2 review fixes

Tool: Claude Code.
Asked for: acting on the A2 review above (findings 1–3).
Kept: (1) one test: a member with only p037's 4,000 VND parking is charged 4,000, which fails the "add the ticket price when no ticket is chosen" design the A2 entry rejected. It only tightens the spec and passes against the existing code, so it lands in a test-only commit and no code changes. (3) A3's task in both versions of the plan now says `validate`'s `ctx` carries the run's member labels, and items under any other label are a `schema` violation with the stop and the label. That makes true what the comment in `cost.ts`, the `m9` test's name and the A2 entry already say, so none of them change.
Changed: the reviewer offered two fixes for (3): give A3 the labels, or reword the comment to cite only `PUT`/Save. We chose the first, because with the second an agent draft with items under `m9` would cost nothing and show no violation until Save, and the model would never be told to repair it.
Rejected: finding 2, iterating `new Set(members)`. Labels come from `memberMap`, unique by construction (`plan-runs.md` §2), so it guards an input no caller can send.
By hand: which findings go into this PR, the choice of fix for (3), the commits and the push.

## 2026-12-09 — PA#3 A3 validator

Tool: Claude Code.
Asked for: A3 of the PA#3 plan, test first and one rule at a time: `validate(schedule, ctx)` with the six rules and the label check, and the pin/removal check for agent drafts, as plain code with no model, no database and no network. Before the first spec, the assistant was to bring us its answers on the shape of `ctx`, the edge cases of rules 1 and 3–6, and the order of the results.
Kept: `apps/api/src/domain/validate.ts`, with `validate` and `checkPins`, in eight test-then-code pairs, each red commit pushed on its own: rule 1 (`1fca6a8`, `743795e`), the label check (`c6d501c`, `53208ee`), rule 2 (`41a5b42`, `1fdc3a1`), rule 3 (`20d9193`, `8405552`), rule 4 (`fc0441c`, `01c01e4`), rule 5 (`d18e04a`, `d6f7af0`), rule 6 (`ff3b18e`, `877f6a5`) and the pin/removal check (`ce13c6c`, `9606735`). No code commit touches the spec; 154 tests pass at the end. `ctx` is `{ labels, capsVnd, groupTotalVnd, catalog, weather }`: the run's `memberMap` labels, and the caps of everyone in the group now (late joiners included, `null` for no cap). Our answers:

- **Rule 1:** a stop at an unknown place gets `unknown-place` only, not `unknown-item` for its items, and no other rule reads that stop. Every `unknown-item` comes from A2's `stopItem`, so another place's item gets the same code as an id that does not exist.
- **The label check:** every label in a stop's items that is not in the run is one `schema`, with the stop and the label, even with an empty list; no other rule checks its items. It got its own commit pair.
- **Rule 2:** A1's `isOpenDuring`. The detail names the weekday's hours and the visit, or says `p002 is closed on Mon` as in the contract's example; `weekdayOf` is exported from `opening-hours.ts` rather than written twice.
- **Rule 3:** stops sorted by date and start, ties in schedule order, and each checked against the one before, by direction. Stops on different dates are checked too: a night is longer than any trip, but a stop moved to the next date would otherwise escape the check. An overlap, the same place twice overlapping, and a pair missing from the matrix are violations. A leg that touches an unknown place is not checked, and neither is A→B across it. The leg from the start point is not checked (D8).
- **Rule 4:** spending from `computeCost`; the lowest cap is the smallest non-null cap, and a member's own cap is never below it, so one violation per member, in the contract's wording (`m1 spends 750000 VND, above lowest cap 600000 VND`). `over-group-total` once, with no stop and no member. Exactly at a limit passes; with no cap at all, only the total applies.
- **Rule 5:** strictly above 60%. A stop covers the hours that hold its minutes `start` to `end - 1` (14:30–15:10 covers 14 and 15; 14:00–16:00 does not read 16), and a minute past 24:00 reads the next date's row. An hour with no row is not checked. One violation per stop, naming the worst hour.
- **Rule 6:** as `plan-runs.md` §1 says, through `stopItem`, so another place's ticket never counts; late joiners have no label and are not checked. A pottery workshop is built inline, as the fixture has no p059–p062.
- **Order:** one sort at the end: rule (`VIOLATION_RULES` order), then stop (none first), then member number (`m2` before `m10`), then the order found. `checkPins` lists missing pins in pin order, then removed places by stop.
- `missing-ticket` went into `VIOLATION_RULES` in the first red commit, so B7 had the full list of codes early.

Changed: a review of the assistant's proposal changed two answers. (1) The proposal passed `today` and checked only dates within 7 days of it. That adds nothing once an hour with no row is not checked, and it breaks the agent command: its weather file has fixed dates, so a wall-clock `today` would turn rain off in the eval without anyone seeing. The validator now has no clock, and the weather source sets the window (A7 requests `forecast_days=7`, now written in A7 of both plans); a test fakes the clock to March 2027 and the 2027-01-01 row is still checked. (2) The proposal had each member's cap plus a separate list of late joiners' caps, and a member who had left would keep their label with a `null` cap. The assistant's own argument showed only the lowest cap matters, so `ctx` takes one list. The assistant kept the `null`s in that list, against the review's suggestion to filter them in each caller, so that "a member with no cap does not count" (`spending-cap.md` §4) stays next to `Math.min` in the validator. The review also caught that rule 2's detail was undecided, and asked for one final sort, an explicit A→X→B test, and a precise "hours a stop covers". Before the first red commit, the assistant wrote the whole validator and the whole spec and ran one against the other (all four checks clean), then cut each red commit from that spec, so no later rule needed an earlier test changed. It ran the spec against 21 wrong versions of the code (rain at `>= 60`, the end hour read, the matrix the wrong way, other dates skipped, `Math.max`, a `null` cap as 0, another place's ticket counting, no final sort, labels sorted as text, …): each fails at least one test. Three of its first wrong versions were broken themselves (one did not compile, one renumbered the stops), so it rewrote them before trusting the result. The scratch folder holding the full code and spec was wiped between turns; it rebuilt both and checked that the rebuilt spec, cut to rule 1, matched the pushed commit byte for byte.
Rejected: `today` and a 7-day window in the validator. A missing weather row counting as rain, which would block Save during a forecast outage. Parsing Open-Meteo's format in A3 (A7's job). `unknown-item` for the items of an unknown place. Skipping the gap between stops on different dates. Letting a pair missing from the matrix pass. Two violations for a member over both their own cap and the lowest cap. Computing the lowest cap in each caller. Adding `missing-ticket` only in rule 6's commit.
By hand: the answers above and the choice of the review's two changes, the branch, the 17 commits and the pushes, and passing the shared `types.ts` change on to Minh. Still to check: when the kit arrives, whether `eval.mjs` limits the rain rule to 7 days from some date (then the window comes back); A7 must request `forecast_days=7` with no `past_days`; B7 builds `ctx` at Save from the stored `memberMap` labels and the current members' caps.
