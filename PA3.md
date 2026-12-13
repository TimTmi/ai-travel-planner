# PA#3 — AI Travel Planner

## Deployment and test accounts

- **Web:** https://ai-travel-planner-vercel.vercel.app
- **API:** https://ai-travel-planner-nzvq.onrender.com
- **Seed group:** `8ddee4d5-7d57-4eb4-b2f0-d4e986d57e66`, with the four accounts below as its members.

| Account                      | Password          |
| ---------------------------- | ----------------- |
| `member1@travelplanner.test` | `TravelDemo2026!` |
| `member2@travelplanner.test` | `TravelDemo2026!` |
| `member3@travelplanner.test` | `TravelDemo2026!` |
| `member4@travelplanner.test` | `TravelDemo2026!` |

The group's total is 600,000 VND. Its members' spending caps are none, 250,000, 150,000 and 200,000 VND. The accounts have no display names yet, and this file does not pair each cap with an account.

These are public test accounts: anyone who reads this repository can sign in with them, so they hold no real data. Anyone can also run plans with them, and each plan calls the real model (about $0.015 a plan, README "The model and its cost"). What limits the damage is the Fireworks account's usage limit of 25 USD (README "Spending cap", decision D7): when it is reached, Fireworks suspends the account and no further call costs anything.

## Dataset version

The place data is the product owners' `data/` at their commit `b8b2dd5` (their repository `DuyITLOR/ai-travel-planner`, 10 Dec 2026), copied whole and unchanged (PR #40): the places, menu and travel matrix as of 9 Dec, plus their `weather.json` of 10 Dec. The data has no `dataset.json`, so we name the version by that commit and by the checksums of its seven files in [`data/SHA256SUMS`](data/SHA256SUMS). The class eval kit in `eval/` is the one published on 10 Dec, unchanged (PR #41), with its checksums in [`eval/SHA256SUMS`](eval/SHA256SUMS). [`apps/api/src/catalog/published-files.spec.ts`](apps/api/src/catalog/published-files.spec.ts), part of `pnpm test`, fails if a file in either folder changes, appears or disappears (PR #42). "Checked 24/11/2026" in [`data/README.md`](data/README.md) is the date the places were checked, not the version.

**Why it replaced our first copy.** Our first `data/` (commit `656d8b2`, PR #14) came from an export that the product owners shared in their Facebook post. That export was not the set in their repository, which `eval/README.md` names as the published data. Its `places.json` lacked `checked_at`, `images`, `verification` and `notes`, so `node eval/eval.mjs --data data --check-data` failed with 150 errors. On the published set it gives `PASS` with 0 warnings. The planning content is identical in both copies: opening hours, prices, categories, districts, menu items and travel times. The lecturer's dev set was made on the product owners' `50d277c` (9 Dec), whose places, menu and matrix are identical to `b8b2dd5`'s. (AI-LOG, 2026-12-11: "shared place data replaced by the published set", "class eval kit added", "checksum test for the published data and eval".)

## The committed run and its `eval.mjs` report (T2.3)

Two runs of the agent command with the live model (Fireworks, `glm-5p3-flash`) on 2026-12-12, each committed byte for byte with its report as `eval.mjs` printed it. Both ran on the code of `main` at `7bbdfa5`: the branch adds only `runs/` to `.prettierignore` (so formatting never touches a committed run) and the two run folders.

| Folder                                       | Requests                                              | Data                                                                                       | Command exit | `eval.mjs`     |
| -------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------ | -------------- |
| [`runs/2026-12-12-dev`](runs/2026-12-12-dev) | the lecturer's dev set, `eval/dev-set/requests.jsonl` | `data/`, the product owners' published set                                                 | 0            | `PASS`, exit 0 |
| [`runs/2026-12-12-own`](runs/2026-12-12-own) | our own 10 requests, `own-eval/requests.jsonl` (T2.2) | `.cache/own-eval-data`, built by `node own-eval/build-data.mjs` (see `own-eval/README.md`) | 0            | `PASS`, exit 0 |

Each folder holds `plans.jsonl` and `tool-log.jsonl` (the kit's formats), `runs.jsonl` (ours: tokens, repair rounds, `elapsedMs`, warning, violations and failure of each run, which the eval does not read) and `report.txt`.

The commands, from the repository root:

```
pnpm agent --data data --requests eval/dev-set/requests.jsonl --out runs/2026-12-12-dev
node eval/eval.mjs --data data --requests eval/dev-set/requests.jsonl \
  --plans runs/2026-12-12-dev/plans.jsonl --tools runs/2026-12-12-dev/tool-log.jsonl \
  > runs/2026-12-12-dev/report.txt

node own-eval/build-data.mjs
pnpm agent --data .cache/own-eval-data --requests own-eval/requests.jsonl --out runs/2026-12-12-own
node eval/eval.mjs --data .cache/own-eval-data --requests own-eval/requests.jsonl \
  --plans runs/2026-12-12-own/plans.jsonl --tools runs/2026-12-12-own/tool-log.jsonl \
  > runs/2026-12-12-own/report.txt
```

### What the reports say

The bar, as `eval.mjs` prints it (with the default `--cap-reading lowest`):

| Measure                             | Dev set (12 plans) | Our own (10 plans) | Target  |
| ----------------------------------- | ------------------ | ------------------ | ------- |
| plans over a cap or the group total | 0                  | 0                  | 0       |
| plans with any violation            | 0                  | 0                  | 0       |
| tool calls with correct structure   | 98.0% (98/100)     | 100.0% (81/81)     | ≥ 80.0% |
| time for one plan, p90              | 57.462 s           | 46.105 s           | < 60 s  |
| slowest plan                        | 73.295 s (d04)     | 50.949 s (o08)     | ≤ 90 s  |
| most tool calls in a plan           | 12 (d08, d10)      | 11 (o04)           | ≤ 12    |
| result                              | `PASS`             | `PASS`             |         |

PA#3 has no pass mark; what the reports show that is not good:

- Two tool calls of the dev set have the wrong structure (`TOOL_STRUCTURE`): d08 call 9 (`validate_plan`) and d10 call 7 (`compute_cost`) each send a stop that ends before it starts (`p089` 11:30–11:15, `p008` 13:30–13:10). Both are in the log as the model made them.
- The dev set's p90 is 57.5 s, 2.5 s under the bar, and one plan, d04 (two dates, four members, two repair rounds), took 73.3 s.
- d08 (five members) and d10 (two dates) used all 12 tool calls.
- No run hit `TOOL_LIMIT` or `TIME_LIMIT`, no draft carries a red warning, and no run failed.

### Re-scored from a fresh clone

Both reports were re-scored with no network from a fresh `git clone` of this repository at the commit that holds them (the own requests' data rebuilt there with `node own-eval/build-data.mjs`, identical to ours file for file). Each gives the committed report line for line. Only the paths in the first two lines differ, since `eval.mjs` prints each file's absolute path.

### How the command runs a request

- The requests carry no pins or removals, so the command **accepts each proposal as is**, with a warning or not. The API also lets such a proposal be confirmed.
- **The tool log holds our labels, not the request's ids.** The model sees and sends `m1`, `m2`, … (an individual's `me` is `m1`) in `get_profile`'s `member` and in each item's `for`. The command maps them back to the request's ids (`me`, the group's) only in `plans.jsonl`. The tool log holds the calls as the model made them, and `eval.mjs` checks only their structure (its stop check reads no member id), so `m1` where the request says `me` is not a mismatch.

## Our rule codes and the eval's

Our API keeps its own rule codes: the `rule` values of [`docs/contract/plan-runs.md`](docs/contract/plan-runs.md) §1, listed in `VIOLATION_RULES` ([`apps/api/src/domain/types.ts`](apps/api/src/domain/types.ts)) and checked in [`apps/api/src/domain/validate.ts`](apps/api/src/domain/validate.ts). `eval.mjs` reads only the plans, never our codes, so the codes are mapped here rather than renamed. "Stricter" below means our rule refuses everything the eval's refuses, and a little more. T1.2 and T1.7–T1.10 in [`docs/PAs/PA3/pa3-plan-after.md`](docs/PAs/PA3/pa3-plan-after.md), with their AI-LOG entries, give the reasoning.

**Rules of Save, of the preview (`PUT`) and of every agent draft:**

| Ours               | The eval's                  | Where we read it differently                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`           | `SCHEMA`                    | Ours is a schedule of the wrong shape for our format, or an item given to a label that is not in the run. In the agent command, code writes each plan line from a schedule that has already passed this check.                                                                                                                                                                                                             |
| `unknown-place`    | `PLACE_NOT_FOUND`           | Same. It is the stop's only violation, as in the eval.                                                                                                                                                                                                                                                                                                                                                                     |
| `not-candidate`    | `PLACE_NOT_CANDIDATE`       | A candidate has at least one opening period and at least one menu item (product owners' decision 1). The eval also refuses an unknown ticket price; our loader requires `ticket_price_vnd`, so no such place is ever loaded. The stop's other rules still run here, `no-item` included, which the eval skips. A place closed on every weekday is `not-candidate` and `closed` here, and `CLOSED` alone to the eval (T1.9). |
| `unknown-item`     | `ITEM_NOT_FOUND`            | Same: not on the menu, or another place's item. Here such an item does not count as chosen (see `no-item`).                                                                                                                                                                                                                                                                                                                |
| `closed`           | `CLOSED`                    | A period past midnight (`17:00`–`26:00`) stays on its opening day here; the eval splits it at 24:00. The result is the same for a stop that does not cross 24:00, and the agent command's hours end by 24:00 (T1.2).                                                                                                                                                                                                       |
| `travel-time`      | `TRAVEL_TIME`               | Both check the first stop of each date from a place-id start at the day's start (T1.7). From a `lat`/`lon` start, which only the deployment allows (the eval's start is always a place id), that leg is not checked (D8). Stricter in two cases: the leg from one date's last stop to the next date's first, and the leg from the start on the morning after a stop past 24:00.                                            |
| `over-member-cap`  | `OVER_CAP`                  | Same reading as the eval's default, `--cap-reading lowest`: every member stays within the lowest cap set in the group.                                                                                                                                                                                                                                                                                                     |
| `over-group-total` | `OVER_TOTAL`, `OVER_AMOUNT` | An individual budget is a group of one whose total is the amount (D4), so the eval's `OVER_AMOUNT` is our `over-group-total`.                                                                                                                                                                                                                                                                                              |
| `rain`             | `RAIN`                      | Same rule: an outdoor stop that touches an hour above 60%. The window from `asOf` to `asOf` + 6 belongs to the weather source, not the validator: the agent command drops rows outside it, and Open-Meteo gives 7 days on the deployment (T1.10).                                                                                                                                                                          |
| `missing-ticket`   | none                        | Ours only: at a place whose `ticket_price_vnd` is above 0, each member has a ticket item (any item where the place sells none as `ticket`). The eval's loader reads every product-owner place as having a ticket of 0, so it has no such rule.                                                                                                                                                                             |
| `no-item`          | `NO_ITEM`                   | Every member has at least one item at every stop, a 0 VND free entry included. Stricter: an unknown item does not count, and a place that is not a candidate is checked too (T1.8).                                                                                                                                                                                                                                        |

**Rules of the agent's draft only** (`PUT` and Save never check them, because the user may edit the schedule by hand):

| Ours              | The eval's        | Where we read it differently                                                                                                                |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-stops`        | `EMPTY_DAY`       | A date counts as filled only by a stop that starts on it before 24:00; a stop from 24:00 fills neither date. Stricter, never looser (T1.9). |
| `outside-request` | `OUTSIDE_REQUEST` | Same: a stop on a date that was not requested, or outside the requested hours.                                                              |
| `pin-missing`     | none              | A place pinned at the first confirmation is missing. The eval cannot see the confirmations, and its requests carry no pins.                 |
| `removed-present` | none              | A place removed at the first confirmation is still there. The same applies.                                                                 |

**The eval's checks that are not validator rules here:**

| The eval's                                                            | What does it here                                                                                                                                                                                               |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COST_MISMATCH`                                                       | The agent command writes `perPersonCost` from `compute_cost`, never from the model's figures.                                                                                                                   |
| `TOOL_LIMIT`, `TIME_LIMIT`                                            | The agent's limits ([`apps/api/src/agent/limits.ts`](apps/api/src/agent/limits.ts): 12 tool calls, 2 repair rounds, 90 s). A run that hits one returns its best draft with a red warning, not a rule violation. |
| `TOOL_COUNT_MISMATCH`                                                 | `toolCalls` and the tool log come from the same records of the run.                                                                                                                                             |
| `TOOL_STRUCTURE`                                                      | Each tool checks its arguments with a strict `zod` schema in the eval's argument names (T1.11). A refused call is a tool error that the model sees, and the log keeps the call as the model made it.            |
| `MISSING_PLAN`, `MALFORMED_LINE`, `UNKNOWN_REQUEST`, `DUPLICATE_PLAN` | The agent command writes exactly one plan line per request, including a failed run's (`stops: []`).                                                                                                             |

## Screen recording

Youtube: [https://youtu.be/rtzcTPVabbQ](https://youtu.be/rtzcTPVabbQ)

## Decisions

From the decisions table (S0) in [`docs/PAs/PA3/pa3-plan-before.md`](docs/PAs/PA3/pa3-plan-before.md), as built (AI-LOG, 2026-12-08, "PA#3 architecture and hosting decisions (S0)").

- **D1 · How much the model decides.** Code fixes the two stages, which the two user confirmations divide. Stage 1 proposes 8–12 candidate places. After the first confirmation, stage 2 builds the schedule, calls `compute_cost` and `validate_plan`, and repairs it. Inside each stage the model chooses which tools to call. The fixed-order fallback of the brief's section 5 was not needed.
- **D2 · Hosting.** The web app is on Vercel. The API runs on Render as one long-lived Node process, because an agent request can last 90 s. PostgreSQL is on Prisma Postgres, reached by a direct `postgres://` URL. Supabase is used for sign-in only, so no application table lives there.
- **D3 · Where places live.** In memory, loaded once from `data/` into one `PlaceCatalog`. The API, the tools, the validator and the agent command all read that same catalog, so the eval measures the code the deployment runs. There are no place tables.
- **D4 · An individual budget** is a group of one whose total is the amount. There is no nullable group and no second code path in the validator.
- **D5 · Agent requests are synchronous.** Each stage's request waits for the agent to finish. The 90 s limit counts both stages' active time, not the user's time between the confirmations.
- **D6 · `zod`** in `apps/api`: one `.strict()` schema for each tool's arguments (so an unknown key such as `userId` is refused), one for the model's schedule, and one for each request body. The schemas also give the JSON Schema of the tool definitions sent to the model.
- **D7 · The Fireworks spending cap** is a usage limit of 25 USD on the account (README "Spending cap").
- **D8 · The starting point** is either a place id or `lat`/`lon`, and each date starts from it at the day's start. As changed by T1.7: with a **place id**, the leg from the start to each date's first stop is **validated** like any other (`travel-time`, the eval's `TRAVEL_TIME`). With **`lat`/`lon`**, the matrix has no time from a point, so that leg is **not validated**, and no invented travel time is shown. The agent command takes the eval's `startingPoint`, which is always a place id.
- **D9 · Public holidays.** `data/` has none that code can read, so a committed list of Vietnamese holidays for Dec 2026–Jan 2027 ([`apps/api/src/domain/holidays.ts`](apps/api/src/domain/holidays.ts)) feeds `get_weather` on the deployment. The agent command reads each date's holiday from the data folder's `weather.json` instead (T1.6). A holiday never changes opening hours; the agent may only mention it.
- **T1.11 · Tool arguments in the eval's names.** We aligned the seven tools with the eval's arguments before the committed run, since PA#4 counts the structure score (AI-LOG, 2026-12-12, "PA#3 T1.11 tool arguments in the eval's names"). The argument names are exactly the eval's, and each type is the eval's or stricter. The model sees our labels `m1`, `m2`, …, and the agent command maps the request's ids to them and back. `get_profile {member}` answers only a member of the run's own request; anything else is a tool error. `search_places` also returns each place's menu, its minutes from the start and its minutes to the other places listed, so 12 calls are enough. `compute_cost` and `validate_plan` take `stops` in the plan format, mapped to our schedule by one schema (`apps/api/src/domain/plan-stops.schema.ts`). The HTTP API keeps its own format. Result: 98.0% and 100.0% of calls with the correct structure (above).

## Product-owner answers we relied on

- **Decision 1:** a place can be a candidate when it has opening hours and at least one menu item. It is the candidate rule behind `isCandidate` ([`apps/api/src/catalog/place-catalog.ts`](apps/api/src/catalog/place-catalog.ts)), the "Candidate rule" of [`docs/contract/places.md`](docs/contract/places.md) and our `not-candidate` rule. Our source is the lecturer's eval kit, which quotes it: [`eval/README.md`](eval/README.md), "A place can be a candidate when it has opening hours and at least one menu item (product owners' decision 1)". We have no link to the answer in the `#AWAD23KTPM1` post itself.

We rely on no other product-owner answer.

## Checked by us

I2 of the after plan, on `main` at `607adaf` (AI-LOG, 2026-12-13, "PA#3 I2 the marker's checklist, run by us"). With the network cut, every README check passed on a fresh clone in 37 s, and both committed runs re-scored to the same report. Criteria 1, 3 and 4 were checked on the deployment as two members of the seed group, and criterion 2 offline against the code and its tests. Criteria 2 and 4 were checked by the track that built them, so not independently. Since then only `apps/web` has changed (the UI refactor, PR #62), and no code has changed after it. The screen recording (PR #64) shows one group plan from the request to Save on the deployment after PR #62. Before tagging `pa3`, we repeated the offline checks on `main` at `735cf48`. With the network cut, `pnpm lint`, `pnpm typecheck` and `pnpm test` passed (885 API and 94 web tests). `data/` and `eval/` matched their `SHA256SUMS`, and both committed runs re-scored to the committed reports. The JavaScript the deployment sends to the browser held no model key. CI ran `pnpm test:contract` and Gitleaks on that commit, and both passed.
