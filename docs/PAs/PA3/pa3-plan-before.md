# PA#3 plan, part 1: before the course files arrive

Due: **Thursday, December 10, 2026, 22:00**. Rubric: `docs/pa3/pa3-rubric.pdf`. Brief: `docs/brief.md`, sections 3–7.

This file covers the work that does **not** depend on the lecturer's eval kit, which we are still waiting for:

| File                                                                                                   | Who publishes it | Status                                                                                   |
| ------------------------------------------------------------------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------- |
| Place data in `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `README.md`        | product owners   | ✅ In the repo since Dec 8 (commit `656d8b2`, PR #14), unchanged, with `data/SHA256SUMS` |
| `eval.mjs`, the dev set, the request / `plans.jsonl` / `tool-log.jsonl` formats, a weather file if any | lecturer         | ⏳ Not yet                                                                               |

Check Classroom and the Facebook post "AI Travel Planner — questions for the product owners" (`#AWAD23KTPM1`) for the kit.

Everything that depends on the kit is in `pa3-plan-after.md`. The place data is no longer a guess: `data/README.md` defines its format, and the tasks below now use it directly (see **Facts from `data/`** next). The rule stays: **one loader reads `data/`, and the rest of the code works on our own domain types**, so the API, the tools, the validator and the agent command all see the same catalog.

## Facts from `data/` that the tasks rely on

Read `data/README.md` (in Vietnamese) once. What changes our code:

| Topic         | What the data says                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ids           | Places `p001`…`p150` (strings). Menu items `<place_id>-m<n>`, each with a `place_id`                                                                                                                                                                                                                                                                                     |
| Place fields  | `name`, `name_en` (may be `null`), `category` (12 values) + `category_vi`, `district` (20 old district names), `address`, `lat`/`lon`, `description`, `indoor_outdoor`, `ticket_price_vnd` (0 = free), `price_level` 1–4, `typical_duration_min`, `opening_hours`, `opening_hours_note`, `interests`, `sources`. **No photos**                                           |
| Opening hours | Keys `mon`…`sun`, each a list of `["HH:MM","HH:MM"]` in Vietnam time (UTC+7). `[]` = closed that day. A closing time above 24 (`["17:00","26:00"]`) runs past midnight and **belongs to the opening day**. `["00:00","24:00"]` = all day. Periods never overlap. In the data: 13 places with a midday break, 10 closed on some weekday, 7 open past midnight, 45 outdoor |
| Holidays      | Not machine-readable: only free text in `opening_hours_note`. No holiday list in `data/`                                                                                                                                                                                                                                                                                 |
| Spending      | **The cost of a stop is the sum of the menu items chosen. Never add `ticket_price_vnd`**: every ticketed place already has its ticket as a menu item. `ticket_price_vnd` is for display and filtering only. Prices are integer VND                                                                                                                                       |
| Menu          | 602 items, `kind` is `ticket`, `food`, `drink` or `service`. Sights may have one item ("Vào cửa", 0 VND); food, cafe, bar and mall places have 3–8                                                                                                                                                                                                                       |
| Candidates    | Product owners' decision 1: a place can go into a schedule when it has opening hours and at least one menu item. All 150 places pass today, so `isCandidate` is proved with the fixture, not the data                                                                                                                                                                    |
| Travel time   | `minutes[i][j]` with `i`, `j` looked up in `place_ids` (never assume `places.json` order). 3–176 min, A→B may differ from B→A. Four pairs share a building: 0 m, still 3 min. **Only place-to-place**: there is no time from an arbitrary start point                                                                                                                    |
| Interests     | A fixed list of 17 tags (`history`, `culture`, `art`, `architecture`, `religion`, `nature`, `photography`, `food`, `street_food`, `cafe`, `nightlife`, `shopping`, `entertainment`, `local_life`, `family`, `music`, `view`)                                                                                                                                             |
| Weather       | Not in `data/`. Open-Meteo for the deployment; the file format for the agent command comes with the kit                                                                                                                                                                                                                                                                  |
| Credits       | © OpenStreetMap contributors (ODbL), routing by OSRM, weather by Open-Meteo (CC BY 4.0). The rubric also checks a Wikimedia credit                                                                                                                                                                                                                                       |
| Version       | "Product owners' set, checked 24/11/2026", identified by `data/SHA256SUMS`                                                                                                                                                                                                                                                                                               |

## Status

| Task                                          | Track | Status         |
| --------------------------------------------- | ----- | -------------- |
| S0 · Decisions                                | both  | ✅ PR #17      |
| S1 · Seams: types, fixture, interfaces        | both  | ✅ PR #18      |
| S2 · PA3 Prisma migration                     | both  | ✅ PR #20      |
| S3 · Contracts: groups, places, plan runs     | both  | ✅ PR #21      |
| A1 · Opening hours                            | A     | ✅ PR #22      |
| A2 · `compute_cost`                           | A     | ✅ PR #25      |
| A3 · Validator (8 rules)                      | A     | ✅ PR #26      |
| A4 · Model client + fake model                | A     | ✅ PR #27      |
| A5 · Agent loop + limits                      | A     | ✅ PR #28      |
| A6 · The seven tools                          | A     | ✅ PR #30      |
| A7 · Weather source                           | A     | ✅ PR #31      |
| A8 · Run log + no-PII check                   | A     | ✅ PR #33, #34 |
| A9 · Prompts + real-model smoke run           | A     | ✅ PR #38      |
| B1 · Deployment skeleton                      | B     | ✅ PR #23      |
| B2 · Web sign-in, layout, credits             | B     | ✅ PR #35      |
| B3 · Groups: API                              | B     | ✅ PR #36      |
| B4 · Groups: screens                          | B     | ✅ PR #37      |
| B5 · Profile of interests                     | B     | ✅ PR #39      |
| B6 · Loader, catalog + search on `data/`      | B     | ✅ PR #43      |
| B7 · Plan-run endpoints (confirmations, Save) | B     | ✅ PR #44      |
| B8 · Plan-run screens                         | B     | ✅ PR #52      |

## Roles: two tracks

As in PA#2, A and B are tracks, not people. Pick by who will explain which code in the PA#6 oral, and commit from your own account so the history matches `OWNERS.md` later.

| Track A: agent and rules (backend core)                                                                                                                                          | Track B: product and platform                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening hours, `compute_cost`, the validator, the model client, the agent loop and its limits, the seven tools, weather, the run log, prompts, and later the agent command (CLI) | Deployment, sign-in in the web app, groups and invites, profile, place catalog and search, the plan-run endpoints (both confirmations, Save), every screen |
| Rubric weight carried: criterion 2 (25), 4 (20), 5 (10)                                                                                                                          | Rubric weight carried: criterion 1 (20), 3 (15), and the deployment every criterion is marked on                                                           |

Track A is heavier in logic, Track B in surface area. If one track runs ahead, the natural things to move are **A7 weather** (to B) or **B5 profile** (to A).

### The seams between the tracks

The tracks only meet at these points. Agree on them together on day 1 (S1), then each side can work against a stub of the other.

| Seam                         | Owner | Consumer | What it is                                                                                                                                                                                                      |
| ---------------------------- | ----- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/domain/`       | A     | B        | Our own types: `Place`, `OpeningPeriod`, `MenuItem`, `HourlyWeather`, `PlanRequest`, `Schedule`, `Stop`, `Violation`, built from the fields in `data/README.md`. Plus the schema of the model's schedule output |
| Test fixture                 | both  | both     | ~10 places **in the published format** (a small `places.json`, `menu_items.json` and matrix), chosen to hit every rule (see S1), read by the same loader                                                        |
| `PlaceCatalog`               | B     | A        | `search(filters)`, `get(id)`, `menu(id)`, `travelMinutes(fromId, toId)`, `isCandidate(place)`. Read only, loaded from `data/`                                                                                   |
| `AgentService`               | A     | B        | `propose(session, request) → { runId, candidates, frame, warning? }` and `build(session, runId, pins, removals) → { schedule, cost, violations, warning? }`                                                     |
| `docs/contract/plan-runs.md` | B     | A        | The HTTP side of the two confirmations and Save                                                                                                                                                                 |

## Dependency graph

```
S0 decisions ──► S1 seams (types, fixture, interfaces) ──┬─► S2 migration ──┬─► B3 groups API ──► B4 groups screens
                                                         │                  ├─► B5 profile
                                                         │                  └─► A8 run log
                                                         ├─► S3 contracts ──────► B7 plan-run endpoints ──► B8 plan-run screens
                                                         │                            ▲   (uses a stub AgentService until A5)
                                                         ├─► A1 hours ──┬─► A3 validator ─┐
                                                         │              └─► B6 catalog + search
                                                         ├─► A2 cost ─────────────────────┤
                                                         ├─► A4 model client ──► A5 agent loop + limits ──► A6 tools ──► A9 prompts + smoke run
                                                         │                                                   ▲   ▲
                                                         │                       B6 catalog ─────────────────┘   │
                                                         │                       A7 weather ─────────────────────┘
B1 deployment skeleton (independent, start first) ──► B2 web sign-in
```

The longest chain is **S1 → A4 → A5 → A6 → A9**: it must be done by Thursday Dec 3, so the agent command can be finished the day `eval.mjs` arrives.

## S · Together, day 1 (Fri Nov 27), about half a day

### S0 · Decisions (30 min)

Recommendations first; change them only with a reason.

| #   | Decision                   | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | How much the model decides | **Code fixes the stages, the model calls tools inside each stage.** The two confirmations already split a run into two model sessions: (1) collect candidates, score them, propose 8–12 places and a frame; (2) after the user confirms, build the schedule, call `compute_cost` and `validate_plan`, repair. Within a stage the model picks tools itself. If the dev set shows the model calling tools badly, fall back to the brief's section 5 mode (code calls tools in a fixed order) inside the same stages. Both modes can reach full marks                                                                                                                                                                                                                                                  |
| D2  | Hosting                    | API on Render or Railway (one long-lived Node process, no 10 s function limit, since an agent request can last 90 s). Web on Vercel. PostgreSQL on Prisma Postgres, accessed through Prisma ORM with the direct `postgres://` URL (the `pg` adapter can't use `prisma+postgres://`). Supabase is for sign-in only, never the app's tables. **Free tiers that sleep** (Render free) can fail "the deployment does not answer when we mark": budget a few dollars for an always-on instance, or a cron ping                                                                                                                                                                                                                                                                                           |
| D3  | Where places live          | **In memory**, loaded once at start-up from `data/`, which is committed unchanged. 150 places fit easily. The API, the tools, the validator and the CLI then read the **same** data through one `PlaceCatalog`, so the eval measures exactly the code the deployment runs. No place tables in PostgreSQL in PA3. Revisit in PA5 only if a feature needs to write place data                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D4  | An individual budget       | **A group of one** whose total is that amount. No nullable `groupId`, no second code path in the validator or the Save rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D5  | Agent request style        | **Synchronous**: the request waits for the stage to end (90 s at most, enforced by the agent). No queue, no polling. Revisit only if the host cuts long requests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D6  | Schema library             | Add **`zod`** to `apps/api` (dependency: ask first, per `AGENTS.md`). One schema per tool's arguments (`.strict()`, so an unknown key such as `userId` is rejected), one for the model's schedule output, one per request body. It also gives us the JSON Schema we send to the model as the tool definitions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D7  | Fireworks spending cap     | Set it on the account now (the rubric says anyone with the public test accounts can run plans). Note the amount for README and AI-LOG                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D8  | The starting point         | **Either a place id or `lat`/`lon`** (typed, picked on the map, or one tap of the browser's location). Each date starts at the start at `dayStart`. With a **place id**, the leg from the start to the first stop of each date is **validated** like any other: the gap from `dayStart` must fit the matrix's motorbike time from the start, by direction (the eval's `TRAVEL_TIME`, `eval/README.md`; T1.7 of the after plan). The matrix only has place-to-place times, so with **`lat`/`lon`** that leg is **not validated** and gets no invented travel time. The start is also used to choose and order the stops (begin near it). No distance formula shown to the user as a travel time: the brief puts travel estimates out of scope. Follow the kit's request format for the agent command |
| D9  | Public holidays            | `data/` has none in a form code can read. Keep a small committed list of Vietnamese public holidays for December 2026 – January 2027 with its source, used by `get_weather`. A holiday does **not** change opening hours in code (the data's holiday notes are free text); the agent may only mention it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

Record the decisions in AI-LOG.md (date, decision, why) so the PA#6 oral has the reasoning.

### S1 · Seams (2–3 h, pair on it)

- `apps/api/src/domain/types.ts` with the types listed above, built from the fields in **Facts from `data/`**. Keep our own names (camelCase, `priceVnd`), and map the published ones (`ticket_price_vnd`, `item_id`, …) only in the loader. Times inside the domain are minutes from midnight of the opening day, so `26:00` is simply 1560. Only the request and output formats of the agent command stay `// provisional` until the kit arrives.
- Money is integer VND everywhere (`number` in domain code, `BigInt` in Prisma), as in PA#2.
- **Members are never named in the domain.** A request lists members as `m1, m2, …` with their interests and caps; names and emails stay in the database. This is what lets A8 prove no PII reaches the model.
- `apps/api/test/fixtures/data/`, about 10 places **in the published format** (copy real entries where they fit, for example p001), covering:
  - a place with a midday break (two periods on the same day);
  - a place closed on one weekday (`[]`);
  - a place open past midnight (`["17:00","26:00"]`);
  - an outdoor place;
  - a place with no opening hours and one with no menu item (must never be candidates; the real data has none, so only the fixture proves this);
  - a ticketed place whose ticket is a menu item, to prove `ticket_price_vnd` is never added;
  - two places whose travel time is longer than a short gap, and an asymmetric pair (A→B ≠ B→A).
  - A fixture weather table with one afternoon above 60% rain, and one public holiday.
- The `PlaceCatalog` and `AgentService` interfaces, with stub implementations (catalog backed by the fixture; agent returning a canned proposal and schedule) so B can start B6–B8 before A5 exists.

### S2 · PA3 Prisma migration (1 h, one person, the other reviews)

One migration for everything PA3 stores, done once so the two tracks don't fight over `schema.prisma`:

- `User.interests` (text array).
- `Group.inviteToken` (unique, random, rotatable) and `Group.createdBy`.
- `Plan`: add `createdBy`, `schedule` (JSON), `runId` (unique, nullable: a plan built by the agent points at its run; **unique** means pressing Save twice can never create two plans). Keep the existing `status` (`DRAFT` / `SAVED`), `highestMemberSpendVnd` and `needsReview` that the spending-cap endpoint already uses. Change the `status` default to `DRAFT`.
- `AgentRun`: `id`, `groupId`, `createdBy`, `stage`, `request` (JSON), `candidates` (JSON), `pins`, `removals`, `warning`, `toolCalls`, `repairRounds`, `startedAt`, `durationMs`.
- `ToolCall`: `runId`, `seq`, `tool`, `args` (JSON, exactly as the model sent them), `ok`, `error`, `durationMs`.
- `ModelPrompt` (or a JSON column on `ToolCall`/`AgentRun`): the prompts sent, so the rubric can check them for names and emails.

After this, **any later schema change is its own small PR**, merged before the code that needs it. Say so in the chat before creating a migration, so the two of you never make migrations in parallel.

### S3 · Contracts (2 h, split: B writes, A reviews)

Contract-first stays our rule (`AGENTS.md`). Keep these short: point to `docs/contract/spending-cap.md` sections 1–3 for conventions, sign-in and errors instead of copying them (that reference is a doc change in its own commit). Each contract lands in a docs-only PR before its tests.

- `groups.md`: create a group (`totalVnd`), read a group and its members with their caps, create/rotate the invite link, join by invite token. Rules: only members read a group (`404` otherwise); joining twice is not an error.
- `places.md`: `GET /v1/places?category&district&openAt&priceLevel` and `GET /v1/places/{id}` with the menu. `category` is one of the 12 values, `district` one of the 20 names in the data, `priceLevel` 1–4. `openAt` names a weekday and a time (for example `sat-14:30`), so the marker can choose any time, not just "now"; `sat-01:00` also matches a Friday period that runs to `26:00`. Responses use our field names; ids are the data's string ids (`p001`), not UUIDs.
- `plan-runs.md`, the heart of criterion 3:
  1. `POST /v1/groups/{groupId}/plan-runs`: request (dates, hours, start point) → runs stage 1 → `{ runId, candidates[8–12] with score and reason, frame, warning? }`.
  2. `POST /v1/plan-runs/{runId}/confirm`: `{ pins[], removals[] }` → runs stage 2 → a **draft** plan: `{ planId, schedule, costPerMember, violations, warning? }`. Calling build without this step is impossible: there is no other endpoint that builds.
  3. `PUT /v1/plans/{planId}`: the user's hand edits to a draft → recomputed cost and violations (preview only, nothing shared).
  4. `POST /v1/plans/{planId}/save`: schema check, then the validator, **in the backend**. Pass → `SAVED`, visible to the group. Fail → `422` with `errors[]`, one entry per violation, each naming its rule. Saving an already saved plan returns the same plan (`200`, no second plan).
  5. `GET /v1/groups/{groupId}/plans` and `GET /v1/plans/{planId}`: other members see only `SAVED` plans; a draft is `404` to anyone but its creator (not `403`: don't reveal it exists).
  6. Violation codes, one per rule: `unknown-place`, `not-candidate`, `unknown-item`, `closed`, `travel-time`, `over-member-cap`, `over-group-total`, `rain`, `missing-ticket`, `no-item` (provisional names; align with `eval.mjs` wording later if it has its own).

## Track A · agent and rules

Rule for every A task that is a validator rule or a limit (criterion 6): **the test lands in a commit before the code, or in the same commit, never after.** Push the test commit to the PR first so CI shows it red, then the code commit. Never loosen a test in the commit that turns it green.

### A1 · Opening hours (Fri–Sat)

- `isOpenDuring(place, date, from, to)`: true only when one single period covers the whole visit. A visit across a midday break is closed. A period with a closing time above 24 belongs to the day it opens: a visit at 01:00 on Sunday is checked against Saturday's periods too. `[]` is closed all day; `["00:00","24:00"]` is open all day. Times are Vietnam time (UTC+7), so compute the weekday in UTC+7, never in the server's zone. Holidays do not change hours (D9).
- Pure function, unit tests from the fixture. B6 uses it for `openAt`, A3 for the "within opening hours" rule: one implementation for both.

### A2 · `compute_cost` (Sat)

- Input: the schedule and the members. Output: spending per member and the group total, in integer VND. Per member: **the sum of the menu items chosen for them at each stop. `ticket_price_vnd` is never added** (`data/README.md`, "Lưu ý khi tính tiền"): the ticket is already one of the items. A test with a ticketed fixture place proves it isn't counted twice.
- Plain code, no model. The model never gets to supply a number we use: its schedule names places, times and **item ids**; prices always come from the catalog.
- The rubric gives the limits: each member within the lowest cap in the group, and the group within its total. Whether `eval.mjs` reads "spending" any differently is the one thing left to check when the kit arrives. Keep the formula in one place.

### A3 · Validator, eight rules (Sun–Tue)

One PR, one commit per rule (test first or with it):

1. Every place and every item exists (and the item's `place_id` is that stop's place).
2. Every stop is within opening hours (A1).
3. The motorbike time from the previous stop fits the gap between two stops, looked up by direction (A→B, not B→A). Each date starts at the start point at `dayStart`: with a place-id start, the first stop of each date also needs the time from the start after `dayStart`; with a `lat`/`lon` start that leg is not checked (D8).
4. Each member within their amount or the lowest cap in the group; the group within its total (A2). Same reading as `spending-cap.md` section 4: a member with no cap is still held to the lowest cap others set.
5. No outdoor stop when the rain chance for that hour is above 60%, for dates within the 7-day forecast. Beyond 7 days: no check.
6. Our own rule, beyond the brief's five (`missing-ticket`, `plan-runs.md` §1): at a stop whose place has `ticketPriceVnd > 0`, every member in the run's `memberMap` has a `ticket` item from that place, or any item when the place sells no `ticket` item (p059–p062). Spending is the sum of the items chosen, so without this a forgotten ticket makes a plan look cheaper than the day costs. Members who joined after the run started are not checked.
7. Our own rule, added by T1.8 of the after plan (`no-item`, `plan-runs.md` §1; the eval's `NO_ITEM`): at every stop whose place is known, ticketed or not, every member in the run's `memberMap` has at least one item from that place, a 0 VND free entry included; an unknown item does not count. Rule 6 still asks that one of them be a ticket at a ticketed place, so a member with no item there breaks both rules, one violation each. Spending is the sum of the items chosen, so without this a member who chooses nothing makes a plan look cheaper than the day costs. On Save too: a hand edit can drop every item of a member. Members who joined after the run started are not checked.
8. Our own rule, added by T1.9 of the after plan (`not-candidate`, `plan-runs.md` §1; the eval's `PLACE_NOT_CANDIDATE`): every stop whose place is known is at a candidate (`isCandidate`: an opening period in the week and a menu item). The stop's other rules still run, each its own violation (the eval still checks `CLOSED` and `RAIN` there). The tools never offer such a place, but a hand edit or an id the model writes can put one in a schedule: with no opening period it cannot be visited, and with no menu item nobody can choose one. On Save too.

- Input is the output of the zod schema, never raw model text. `validate(schedule, ctx) → Violation[]`, each with its rule code, the stop it is about and a one-line detail.
- `ctx` carries the run's member labels (`memberMap`). Items under any other label are a `schema` violation, with the stop and the label: the schedule schema checks only the label's pattern, and `compute_cost` leaves such items out of every number (A2), so without this an agent draft with items under `m9` looks cheaper with no violation until Save refuses it.
- Also export the **pin/removal check** used only on agent drafts: every pinned place is in the schedule, no removed place is. A violation here sends the agent into a repair round. It is _not_ a Save rule: the user may remove a place they pinned, by hand.
- Also export the **request check**, on agent drafts only, like the pin/removal check: every stop on a date of the request, within `dayStart`–`dayEnd` (`outside-request`), and every date of the request has a stop that starts on it before 24:00 (`no-stops`, the eval's `EMPTY_DAY`, T1.9 of the after plan): one violation per empty date, a draft with no stop at all included, so an empty draft never counts as fewer violations than a draft that fills some dates. A stop from 24:00 keeps the evening's date here but is the next date's to the eval, so it fills neither date. Not a Save rule: the user may empty a day by hand.

### A4 · Model client + fake model (Sat–Sun)

- `ModelClient` with two implementations: Fireworks (`accounts/fireworks/models/glm-5p3-flash`, OpenAI-compatible chat completions with tools, key from `FIREWORKS_API_KEY`, only in `apps/api`) and `FakeModel` (a script of replies for tests). Two real implementations, so the interface earns its place.
- The caller's abort signal (A5's run deadline) passed through, so the 90 s limit can cut a call in flight; no separate per-call timeout, which could cut a slow but valid reply before A5's limit.
- No test reaches Fireworks: unit tests build the Fireworks client only with a fake `fetch`, and the unit and contract test setups replace the global `fetch` with one that fails.

### A5 · Agent loop and its limits (Mon–Wed)

Tests first, with `FakeModel` and a fake clock, no network:

- **12 tool calls**: the 13th call is never executed.
- **2 repair rounds**: after the second failed repair, it stops.
- **90 seconds**: measured over the whole run (both stages), with an injected clock.
- When any limit is hit: the result is the **best draft so far** (fewest violations) with `warning: { limit, message }`. The draft is still only a draft: it goes to the review screen, never to the group (the "red warning but shared anyway" trap in the rubric).
- The model's schedule goes through the zod schema first; a schema failure counts as a violation to repair, not a crash.
- The loop records every tool call (A8) as the model made it, including rejected ones.

### A6 · The seven tools (Tue–Thu), one commit per tool

- Each tool = a zod argument schema (`.strict()`) + a handler that receives `(args, session)`. `session` holds `userId`, `groupId`, `runId`, and comes from the authenticated request, **never from the model's arguments**. No argument schema even has a user or group field, and a test sends `{ userId: "…" }` to each tool and expects a rejection.
- Every argument is checked before the handler runs; a bad argument returns a tool error to the model and is logged.
- `get_profile`: the members' interests as `m1, m2, …` and places already visited (empty until check-ins exist in PA5). `search_places`: filters `category`, `district`, `priceLevel`, `interests` and open-during, candidates only, returning short records (id, name, category, district, indoor/outdoor, price level, typical duration, interests, the day's hours) so 150 places never land in one prompt. `get_menu`: a place's items with `item_id`, `kind` and price. `get_travel_time`: minutes between place ids. `get_weather`: A7. `compute_cost`: A2. `validate_plan`: A3. The arguments changed to the eval's in T1.11 of the after plan.

### A7 · Weather source (Wed)

- `WeatherSource` with two implementations: Open-Meteo live (hourly precipitation probability for Ho Chi Minh City, 7 days, cached ~1 h) for the deployment, and a file source for tests and the CLI (the CLI must read weather from the data folder, not the live forecast). `data/` has no weather file, so the file format is our own fixture format for now and becomes the kit's when it arrives (after plan, T1.6). Public holidays: the committed list of D9.
- Request `forecast_days=7` and no `past_days`. The validator checks every hour that has a row and has no clock of its own (A3), so this request is what keeps rule 5 to the 7-day forecast.

### A8 · Run log and the no-PII check (Wed)

- Store each run: the request (with member labels, no names), every prompt, every tool call with its raw arguments, repair rounds, violations blocked, duration, warning.
- A test builds a run for members with real-looking names and emails and asserts that no prompt contains them.

### A9 · Prompts and a real-model smoke run (Thu Dec 3)

- Stage 1 prompt: score each candidate 0–10 per member, one sentence of reasoning based only on tool data, propose 8–12 places and the frame of the day. Stage 2 prompt: build the schedule as JSON, choosing at least one item for every member at every stop (A3 rule 7) and a ticket item among them at a ticketed place (rule 6), then call `compute_cost` and `validate_plan`.
- A local script (not a test, not in CI) that runs one group request against the real model on `data/`, to find out early how well `glm-5p3-flash` uses tools. If it is bad, switch to the D1 fallback **now**, before building more on top of it.
- Note the tokens used per stage: that is the start of the "what one plan costs" arithmetic.

## Track B · product and platform

Every API endpoint follows the PA#2 order: contract PR → contract tests (red) → implementation (green), on the same PR, one part per PR.

### B1 · Deployment skeleton (Fri–Sat, first thing)

- Database, API host and web host from D2, with environment variables set in each host's dashboard (never committed). `pnpm db:migrate` runs on each API deploy. CORS allows only the web origin.
- Deploy the current `main` (health check + spending cap) end to end now, so deployment problems show up this week, not on Dec 9.
- Auto-deploy from `main` only.

### B2 · Web sign-in, layout, credits (Sat–Sun)

- Supabase sign-in and sign-up in `apps/web`; an API client that sends the access token as `Authorization: Bearer`. For test accounts, turn email confirmation off or confirm them by hand.
- A footer crediting **OpenStreetMap (© contributors, ODbL), OSRM, Wikimedia and Open-Meteo (CC BY 4.0)** on every page, with links (criterion 1 checks it; the wording is in `data/README.md`, "Ghi nguồn trong sản phẩm").
- The existing `no-server-secrets` test stays green; nothing but `NEXT_PUBLIC_SUPABASE_*` reaches the browser.

### B3 · Groups: API (Mon–Tue)

- The `groups.md` endpoints, contract tests first. The cap endpoint already exists and already refuses another member's cap with `403`.
- An invite link works for a **second account** (a contract test with two signed tokens).

### B4 · Groups: screens (Tue–Wed)

- Create a group with a total, copy the invite link, join page, member list with caps, edit **only your own** cap.

### B5 · Profile of interests (Wed)

- `GET/PUT /v1/me/profile` with `interests`, and a small screen. Used by `get_profile`. Interests are chosen from the data's 17 tags (no free text), so they match the places' `interests` and the request body is easy to validate.

### B6 · Loader, catalog and search on `data/` (Mon–Wed)

This task now also covers T1.3 and T1.4 of the after plan, which no longer wait for anything.

- **Checksum test first:** a unit test that hashes the four files in `data/` and compares them with `data/SHA256SUMS`, so CI goes red if anyone edits the data.
- `loadCatalog(dataDir) → PlaceCatalog`: read the three JSON files, check them with zod, map them onto our types, and build an index of `place_ids` for the matrix. The API reads the folder from an environment variable (listed in `.env.example`, default `data/`); tests read `test/fixtures/data/`; the CLI takes `--data`. A test on the real folder: 150 places, 602 items, a 150×150 matrix, every item's `place_id` exists.
- `isCandidate(place)`: false when the place has no opening periods at all or no menu item (product owners' decision 1). `ticket_price_vnd` is always present in the data, so it is checked by the zod schema, not here. Test it with the fixture: such a place appears in search results for users, but `search_places` never returns it to the agent.
- `GET /v1/places` with category, district, `openAt` (A1, every period, including periods past midnight) and price level; `GET /v1/places/{id}` with the menu. Filter options come from the data, not hard-coded. Contract tests first.
- Search page and detail page: name (and `name_en` when present), description, address, hours per weekday with every period, the `opening_hours_note`, a map (OpenStreetMap tiles at `lat`/`lon`) and the menu with prices. The data has **no photos**: the PA3 rubric only asks for the menu, and photos (Wikimedia) wait for PA5. Show the `sources` links too, so a wrong hour or price can be checked.

### B7 · Plan-run endpoints (Wed–Thu), the two confirmations and Save

- The `plan-runs.md` endpoints, calling `AgentService` (the stub until A5/A6 land, then the real one; the endpoints don't change).
- Contract tests for the rubric's own checks, written first:
  - `build` is reachable only through `confirm`; a pinned place ends up in the draft, a removed one does not (with a stub agent that tries to ignore both, the pin/removal check sends it to repair or the draft is flagged).
  - A second member's token: `GET` the draft → `404`; the group's plan list does not include it; `save` on it → `404`.
  - Save runs the validator on the plan **as stored now**, including after a hand edit (`PUT`). Each of the rubric's bad schedules is refused with its rule named: closed place, member over the lowest cap, gap shorter than travel time, invented place, invented item.
  - Save twice → one plan, same response.
  - Run as an individual (group of one) works through the same path.
  - A request with `dayEnd` more than 24 hours after `dayStart` → `400 validation` (`plan-runs.md` §4), so each date has one first stop.
- PUT and Save build the validator's context with the run's `start` and `dayStart`, read from `AgentRun.request`: the leg from a place-id start to the first stop of each date is checked there too (T1.7 of the after plan).
- PUT and Save run `no-item` (A3 rule 7, T1.8 of the after plan): a hand edit that leaves a member with no item at a stop is refused, with the stop and the member.
- PUT and Save run `not-candidate` (A3 rule 8, T1.9 of the after plan): a hand edit that puts p901 or p902 in a schedule is refused, with the stop. They never run `no-stops`, so a day emptied by hand still saves.

### B8 · Plan-run screens (Thu Dec 3 – Fri Dec 4)

- Request form: dates, hours, start point (a place, or a point on the map or the browser's location, D8), budget (individual amount, or the group's total and caps already set).
- Candidates screen: 8–12 cards with score and reason per member; pin / remove; **Confirm** is the only way forward.
- Review screen: the schedule by time of day, spending per member and the group total (from the API, never computed in the browser), violations by rule, a **red warning** when a limit was hit, hand edits (remove a stop, change a time, change items), **Save**. Disable the Save button while saving; the backend's idempotency is what really guarantees one plan.

## Commits and PRs (criterion 6)

- One PR per part: search, groups, each tool, the agent loop, each confirmation, the validator. Do not mix parts in a PR or a commit.
- Tests for the validator rules and the three limits: in a commit **before** the code or in the same commit. Push the test commit first so the red CI run is on record.
- Never rebase, squash or rebuild history after the fact: the rubric checks commit times against AI-LOG.md.
- Merge `main` into your branch often; S1 types and S2 schema are shared, so small, frequent merges keep conflicts small.
- Each of you writes AI-LOG entries for your own parts **as you go**, with real Changed / Rejected notes (example in the rubric: an assistant that let the model add up the bill, or a tool that read the member id from the arguments).

## Calendar

The seminar study is due **Sun Nov 29** and is done by the same two people: assume half capacity on Sat–Sun.

| Day        | Track A                               | Track B                                   | Together                                 |
| ---------- | ------------------------------------- | ----------------------------------------- | ---------------------------------------- |
| Fri Nov 27 | A1 start                              | B1 deployment skeleton                    | S0, S1 (half a day); check for the data  |
| Sat Nov 28 | A1, A2                                | B1 finish, B2                             | S2 migration; seminar                    |
| Sun Nov 29 | A4 (light)                            | B2 (light), S3 contracts                  | Seminar due                              |
| Mon Nov 30 | A3 rules 1–3, A4                      | B3 groups API, B6 catalog                 |                                          |
| Tue Dec 1  | A3 rules 4–5, A5 limits tests         | B3 finish, B4, B6 search endpoint         |                                          |
| Wed Dec 2  | A5, A6 tools, A7 weather, A8          | B4, B5, B6 screens, B7 contract tests     |                                          |
| Thu Dec 3  | A6 finish, A9 smoke run on real model | B7 endpoints with the real `AgentService` | 30 min: run one plan end to end locally  |
| Fri Dec 4  | → `pa3-plan-after.md`                 | B8 screens                                | Dev set expected; live seminar session 9 |

The product owners' data is in `data/` (Dec 8). Its tasks (loader, search on the real data, spending and the matrix) are now part of B6, A1–A3 and A6 above; only the weather file and the eval kit wait in `pa3-plan-after.md`.

## Risks

| Risk                                                               | What we do                                                                                                 |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Someone (or an assistant) edits or reformats `data/`               | The checksum test in B6 fails CI; `data/` is in `.prettierignore`, and `AGENTS.md` forbids it              |
| Off-by-a-day hours (server in UTC, data in UTC+7; `26:00` periods) | A1 computes weekdays in UTC+7 and has tests for a Saturday-night period checked at 01:00 Sunday            |
| `glm-5p3-flash` calls tools badly                                  | Find out on Dec 3 (A9), not later. The D1 fallback keeps stages, confirmations and the validator unchanged |
| The host sleeps or cuts 90 s requests                              | B1 deploys this week; test a 90 s request on the real host before Dec 3                                    |
| Both of you edit `schema.prisma` or `domain/types.ts` at once      | Announce in the chat first; one migration PR at a time                                                     |
| Seminar weekend eats the time                                      | S0–S2 on Friday so both tracks can work independently over the weekend                                     |
| The model or tests need the network in CI                          | Only `FakeModel` in tests; the marker runs `pnpm test` with the network cut                                |

## Hand-over to the "after" plan

The place data is settled. When the eval kit arrives, these are the only things to revisit (all listed in `pa3-plan-after.md`, task T1.2):

- the agent command's request and output types (still `// provisional`);
- whether `eval.mjs` reads spending or caps differently from A2 and rule 4 of A3;
- the weather file format (A7) and whether the kit brings holidays (D9);
- whether the kit's requests give the start as a place id, coordinates or something else (D8 accepts the first two);
- the violation code names (if `eval.mjs` names rules, use its words in messages; never edit `eval.mjs`).
