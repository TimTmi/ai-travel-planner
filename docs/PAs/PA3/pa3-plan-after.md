# PA#3 plan, part 2: after the course files arrive

Due: **Thursday, December 10, 2026, 22:00**. Read `pa3-plan-before.md` first: the tracks, the seams and the commit rules there still apply.

Both drops of course files are in the repository, byte for byte, each with its own `SHA256SUMS`, and `apps/api/src/catalog/published-files.spec.ts` turns CI red if a file in either folder changes, appears or disappears (PR #42).

| Drop   | What                                                                                                                                            | From           | In the repo                                                                                                                                                                                                                                                                              |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1** | Place data in `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `weather.json`, `README.md`, `csv/`                         | product owners | ✅ PR #40: their `data/` at their commit `b8b2dd5` (Dec 10). It replaced the export from their Facebook post (commit `656d8b2`), which `eval.mjs --check-data` rejected (AI-LOG, 2026-12-11). The dev set was made on their `50d277c` (Dec 9); its places, menu and matrix are identical |
| **T2** | `eval/`: `eval.mjs`, `README.md`, `dev-set/` (12 requests `d01`–`d12`, frozen `weather.json`), `fixtures/` (fictional, only to try the checker) | lecturer       | ✅ PR #41, as published on Dec 10                                                                                                                                                                                                                                                        |

`node eval/eval.mjs --data data --check-data` gives `PASS`. The kit's README (`eval/README.md`) defines the request, plan and tool-log formats, and rules that differ from ours in places: T1.2 lists them, and T1.6–T1.11 are the work they create.

## Status

| Task                                                            | Track | Status                                                      |
| --------------------------------------------------------------- | ----- | ----------------------------------------------------------- |
| T1.1 · Commit the published files unchanged                     | A     | ✅ PR #40 (data), #41 (eval), #42 (test)                    |
| T1.2 · Check the kit against our code                           | both  | ✅ findings below                                           |
| T1.3 · Loader from the published format                         | B     | → before plan, B6                                           |
| T1.4 · Search and detail on the real data                       | B     | → before plan, B6                                           |
| T1.5 · Spending reading, travel matrix, holidays                | A     | → before plan, A2, A3, D9                                   |
| T1.6 · Weather from the data folder, in the kit's format        | A     | ✅ PR #46                                                   |
| T1.7 · Validator: the first leg of each day                     | A     | ✅ PR #47                                                   |
| T1.8 · Validator: an item for every member at every stop        | A     | ✅ PR #48                                                   |
| T1.9 · Validator: every date has a stop, non-candidates refused | A     | ✅ PR #49                                                   |
| T1.10 · Rain only inside the forecast window of `asOf`          | A     | ✅ PR #50                                                   |
| T1.11 · Tool arguments in the eval's names                      | A     | ✅ aligned (a), AI-LOG 2026-12-12                           |
| T2.1 · The agent command (CLI)                                  | A     | ✅ `pnpm agent`, AI-LOG 2026-12-12                          |
| T2.2 · Our own requests                                         | B     | ✅ PR #53 (`own-eval/`, 10 requests)                        |
| T2.3 · Committed run + `eval.mjs` report                        | A     | ✅ `runs/2026-12-12-dev`, `-own`: PASS, PA3.md              |
| T2.4 · Fix what the eval finds                                  | both  | ⬜                                                          |
| T2.5 · Cost of one plan, with the arithmetic                    | A     | ✅ $0.0148 a plan (dev run), README.md                      |
| I1 · End to end on the deployment                               | both  | ✅ PASS (PR #55 `/api/open-meteo`, 2-account E2E, 0 key)    |
| I2 · Marker's checklist, run by us                              | both  | ✅ all pass: offline 37 s, deployment, AI-LOG 2026-12-13    |
| I3 · Test accounts and seed group                               | B     | ✅ 4 accounts, group `8ddee4d5-7d57-4eb4-b2f0-d4e986d57e66` |
| H · Hand-in                                                     | both  | ⬜                                                          |

All before-plan tasks are now complete (**B6** PR #43, **B7** PR #44, **B8** PR #52). Remaining: **T2.4** (left for PA#4) and **H · Hand-in**. In H, PA3.md and README.md are written, except the screen recording's link (AI-LOG 2026-12-13); SELF_ASSESSMENT_REPORT.md, the `pa3` tag and the zip remain.

## Dependency graph

```
T1 + T2 in the repo (done) ──► T1.2 findings (done) ──┬─► T1.6 weather reader ──────────┐
                                                      ├─► T1.7–T1.10 validator, window ─┤
                                                      └─► T1.11 tool arguments ─────────┴─► T2.1 agent command ──► T2.2 own requests ──► T2.3 committed run + report ──► T2.4 fixes ──► (re-run T2.3)
                                                                                                                                                                         │
before-plan B6–B8 ──► I1 end to end on deployment ──► I2 marker's checklist ──► I3 test accounts ──► H hand-in ◄─────────────────────────────────────────────────────────┘
```

## T1 · Data and format

### T1.1 · Commit the published files unchanged ✅

- `data/` and `eval/` are byte for byte the published ones, each with `SHA256SUMS`, both in `.prettierignore` (ESLint runs only inside `apps/`), and the checksum test covers both. `AGENTS.md` forbids editing `data/`; the same goes for `eval/` (rubric: 0 on criterion 5 for an edited `eval.mjs` or data file).
- README.md and PA3.md name the data version by the product owners' commit (`b8b2dd5`, data as of Dec 9 plus `weather.json` of Dec 10) and the checksums in `data/SHA256SUMS`. "Checked 24/11/2026" is when the places were checked, not the version.

### T1.2 · Check the kit against our code ✅

Read `eval/README.md` against our domain types, the validator, the tools and the agent. What it changes:

**Formats** (all three are the CLI's job, T2.1):

| Format            | The kit's                                                                                                                                                                                                          | Ours                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Request (input)   | `id`, `asOf`, `dates[]`, `hours: {from, to}`, `startingPoint` (a place id with the product owners' data), `budget` (`individual` + `amount`, or `group` + `total` + `members[{id, cap?}]`), `interests` per member | `PlanRequest`: `dates`, `dayStart`/`dayEnd`, `start`, `groupTotalVnd`, `members` labelled `m1, m2, …` |
| Plan (output)     | one line per request: `requestId`, `stops[{date, place, start, end, items[{item, qty?, for?}]}]`, `perPersonCost`, `toolCalls`, `seconds`                                                                          | `Schedule`: `stops[{placeId, date, start, end, items: {m1: [ids]}}]`                                  |
| Tool log (output) | one line per call: `requestId`, `seq`, `tool`, `args` (a string when the model's arguments are not valid JSON)                                                                                                     | our run log (A8)                                                                                      |

- The individual member is called `me`, and group member ids are the request's own: the CLI maps them to our labels and back.
- Times: the eval wants a stop after midnight on the next date (`01:00`), and a stop never crosses midnight. We write it as `25:00` on the date of the opening day, so the CLI converts.
- `interests` is free text in the format (the fixtures use `coffee`, `markets`). The dev set uses only our 17 tags. The eval does not score interests.

**Rules** (the validator, `apps/api/src/domain/validate.ts`):

| Eval rule                                                                                     | Ours                                                                                     | Task  |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----- |
| `PLACE_NOT_FOUND`, `ITEM_NOT_FOUND`                                                           | `unknown-place`, `unknown-item`                                                          | —     |
| `PLACE_NOT_CANDIDATE`: no hours, no ticket price or no menu                                   | `not-candidate`, on Save too; every other rule of the stop still runs                    | T1.9  |
| `NO_ITEM`: every member chooses at least one item at every stop, a 0 VND free entry included  | `no-item` at every stop (T1.8); `missing-ticket` still at ticketed places                | T1.8  |
| `OUTSIDE_REQUEST`                                                                             | `outside-request` (draft-only)                                                           | —     |
| `CLOSED`: one period of that weekday; a past-midnight period is split at 24:00                | `closed` (A1 keeps it on the opening day; same result for stops that do not cross 24:00) | —     |
| `TRAVEL_TIME`, including **the first stop of each day, from `startingPoint` at `hours.from`** | `travel-time` between stops only; the start leg is skipped (D8)                          | T1.7  |
| `RAIN`: above 60% on an hour the stop touches, only for dates `asOf` to `asOf` + 6            | `rain` on every hour the weather source returns                                          | T1.10 |
| `OVER_AMOUNT`, `OVER_CAP` (each member within the **lowest** cap), `OVER_TOTAL`               | `over-member-cap`, `over-group-total`, same reading (A3 rule 4)                          | —     |
| `COST_MISMATCH`: `perPersonCost` equals the eval's figure, every member                       | `compute_cost` (A2); the CLI writes its result, never the model's                        | T2.1  |
| `EMPTY_DAY`: every requested date has a stop                                                  | `no-stops` for each date with no stop before 24:00 (draft-only)                          | T1.9  |
| `TOOL_LIMIT`, `TIME_LIMIT`, `TOOL_COUNT_MISMATCH`                                             | the A5 limits; counts from the same records as the log                                   | T2.1  |
| `SCHEMA`, `MISSING_PLAN`, `MALFORMED_LINE`, `UNKNOWN_REQUEST`, `DUPLICATE_PLAN`               | the CLI writes exactly one valid line per request                                        | T2.1  |

The eval does not read our rule codes: our API keeps its own names (`plan-runs.md`), and PA3.md maps them to the eval's.

**Tool arguments.** The eval scores every logged call for structure, with its own argument names and no extra argument (target: at least 80% correct, counted from PA#4). Every one of ours differs:

| Tool                            | The eval's arguments                                                                          | Ours                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `get_profile`                   | `member` (required)                                                                           | none                                                            |
| `search_places`                 | optional `type`, `district`, `setting` (`indoor`/`outdoor`), `date`, `time`, `priceLevel` 1–4 | `category`, `district`, `priceLevel`, `interests`, `openDuring` |
| `get_menu`                      | `place` (one place)                                                                           | `placeIds` (a list)                                             |
| `get_travel_time`               | `from`, `to` (one pair)                                                                       | `placeIds` (a list)                                             |
| `get_weather`                   | `date`, optional `hour` 0–23                                                                  | none                                                            |
| `compute_cost`, `validate_plan` | `stops`, in the plan format above                                                             | our schedule format                                             |

Only the arguments are checked: what a tool returns is ours (T1.11).

**Bar** (counts from PA#4; PA#3 reports it): 0 plans over a cap or total, at least 80% correct tool calls, p90 of `seconds` below 60 s, no `TOOL_LIMIT` or `TIME_LIMIT`, no other violation. A missing plan fails, and so does a red-warning draft that breaks a rule.

If a change touches a validator rule, its test changes **in its own commit first**, with a message citing `eval/README.md`. That is a rule change for a documented reason, not a test loosened to pass. Each new or changed Save rule goes into `docs/contract/plan-runs.md` first, in a docs-only commit (contract-first).

### T1.6 · Weather from the data folder, in the kit's format (A) ✅

- The kit's format: `{"days": {"2026-12-14": {"holiday": null, "rain": [24 values, % per hour from 00:00]}}}`, at `<data>/weather.json`. Our `fileWeatherSource` reads Open-Meteo's hourly shape, so add a reader for this one (rain per hour, and the holiday name). The CLI uses only this source (criterion 5: "reads weather from the data folder, not from the live forecast"). The deployment keeps Open-Meteo and the committed holiday list (D9).
- The reader takes every file the eval accepts and gives every date the file has. It does not know a request's `asOf`, so the forecast window and the missing-hour check are T1.10's.
- Rain-rule tests keep using fixed weather files, so they prove the rule whatever the live forecast says.

### T1.7 · Validator: the first leg of each day (A) ✅

- Each day starts at the start point at `dayStart`: the first stop of each date needs the travel time from the start, looked up by direction, before it starts. When the start is a **place id**, the matrix has it, so check it (the eval's `TRAVEL_TIME`). When the start is **coordinates** (deployment, D8), there is still no place-to-place time: skip the leg, as now. Update D8 in the before plan and `plan-runs.md`.
- Tests: a first stop that starts too soon after `dayStart`, on each date of a two-day schedule; a gap exactly equal to the travel time passes.

### T1.8 · Validator: an item for every member at every stop (A) ✅

- Every member in `memberMap` has at least one item at every stop, a 0 VND free entry included (the eval's `NO_ITEM`). `missing-ticket` stays: at a ticketed place, one of them is a ticket. A new rule code, `no-item` (`plan-runs.md` §1, A3 rule 7 of the before plan), on Save too, since a hand edit can drop every item of a member.
- What it checks where the eval differs (AI-LOG, 2026-12-11): an unknown item, or one of another place, does not count as an item (the eval counts it and reports only `ITEM_NOT_FOUND`), which is stricter. An unknown place is checked by `unknown-place` alone, as the eval skips it. A place that is not a candidate is checked too (the eval skips it; T1.9 refuses it). A member with no item at a ticketed place is one `missing-ticket` and one `no-item`; at the workshops p059–p062 the two ask the same, and both are reported.
- `get_menu`'s `entry` loses `"none"`: it is `"ticket"` where the place has a ticket price and sells a ticket item, else `"any-item"`, free places included. The stage-2 prompt says every member has an item at every stop.
- Tests: a member with no item at a free sight; a member with only a drink at a café passes; a member with no item at a ticketed place gets both rules.

### T1.9 · Validator: every date has a stop, non-candidates refused (A) ✅

- `EMPTY_DAY`: extend `no-stops` to each requested date (draft-only, like `no-stops` now: the user may empty a day by hand). The CLI's drafts go through it, so the agent repairs it.
- `PLACE_NOT_CANDIDATE`: a stop at a place that is not a candidate (`isCandidate`) is refused, on Save too. Every place in `data/` passes today, so the test uses the fixture's p901 and p902.
- What it checks where the eval differs (AI-LOG, 2026-12-12): a date is filled by a stop on it that starts before 24:00; a stop from 24:00 fills neither date (the eval reads it on the next), which is stricter, never looser. At a place that is not a candidate every other rule still runs, `no-item` included (the eval skips `NO_ITEM` there), which is stricter. A place whose every weekday is `[]` is `not-candidate` and `closed` here, `CLOSED` alone to the eval. In the CLI the eval's hours end by 24:00, so a stop from 24:00 is already `outside-request`.

### T1.10 · Rain only inside the forecast window of `asOf` (A) ✅

- The rain rule applies to dates from `asOf` to `asOf` + 6 (`asOf` is day 1). The dev weather has rows for Dec 21–22, outside the dev set's window (Dec 14–20). Keep the validator clock-free (A7): the CLI's weather source drops rows outside the window of the request's `asOf`. On the deployment, Open-Meteo's `forecast_days=7` already gives that window.
- An hour missing inside the window is invalid data in the eval (exit code 2, `loadRequests`): the agent command refuses it too, before any model call, naming the file, the request, the date and the hour. The range is the eval's: each requested date inside the window, from `hours.from` to `hours.to`.
- Tests: a rainy hour on `asOf` + 7 refuses nothing; the check names a missing hour inside the window, by date and hour, and not one outside it. The command is T2.1's, so stopping it is tested there.

### T1.11 · Tool arguments in the eval's names (A, decision first) ✅

**Decision:** align the seven tools with the eval's arguments before the committed run (recommended: the PA#4 gate counts it, and the run is not repeated), or keep ours for PA#3 and report the structure score honestly. Either way it is recorded in AI-LOG.

If we align:

- Each tool's zod schema (`.strict()`) takes exactly the eval's arguments. The prompts and the tool definitions sent to the model change with them.
- **`get_profile {member}` stays safe** (criterion 2 trap: "`get_profile` reading a member id from the model's arguments"): `member` is a label of the run's own request (`me`, `m1`, …), resolved only inside the session's run. Any other value is a tool error. A test sends another run's label and a user id.
- **The 12-call limit gets tighter** with one place per `get_menu` and one pair per `get_travel_time`. The arguments are fixed, but what a tool returns is ours: `search_places` can return each place's items with their ids and prices, and its travel minutes from the start point, so a plan needs few `get_menu` and `get_travel_time` calls. Check the call count on the two-day requests (d04, d10) and the 5-member group (d08).
- **The model needs the first leg of each day** (T1.7): the minutes from a place-id start to the first stop of each date. Our `get_travel_time` takes 13 ids for it, a proposal's 12 and the start; with one pair per call, `search_places` returning the minutes from the start (above) keeps it from costing one call per date.
- `compute_cost` and `validate_plan` take `stops` in the plan format; the model writes its schedule in that format too, and one schema maps it to our `Schedule`. The HTTP API keeps its own format (`plan-runs.md`).
- `search_places` loses the `interests` filter: the model reads each place's interests from the results.

**Decided (AI-LOG, 2026-12-12): we align.** What we chose where the eval leaves it open:

- **Types.** The argument names are exactly the eval's, and each type is the eval's or stricter, never looser: `type` and `district` are enums (our categories, the candidates' districts), a stop is a strict object, `stops` holds at most 30. A value the eval's structure accepts can still be a tool error for this run (a date or a member that is not the run's).
- **Labels.** The model sees and sends our labels `m1, m2, …` (an individual budget is `m1`): the agent command maps the request's ids (`me`, the group's) to them and back (T2.1). `get_profile {member}` answers one member of the run's own request; anything else (`m3` in a two-member run, `me`, a user id) is a tool error.
- **`search_places`.** `type` is our `category` (the eval reads the product owners' `category` as the place type), `setting` is `indoor_outdoor`. `date`, a date of the run: places open at some time inside that day's hours. `time` (`00:00`–`24:00`): places open at that minute (a period with opens <= time < closes), on `date`, or on any date of the run without one. Results still rank by the members' interests and list each place's own.
- **What it returns, so 12 calls are enough.** Each place also has its menu (`entry` and the items, as `get_menu` gives them), `minutesFromStart` (`null` when the start is not a place or the route is unknown) and `minutesTo`, the minutes from it to each other place listed. In stage 2 the candidates the user kept come first and a removed place never appears (the tool context carries both), so one search gives stage 2 every menu and every leg, the first leg of each day included. `get_menu {place}` and `get_travel_time {from, to}` (one direction) are for a place or a leg the search did not give.
- **`get_weather {date, hour?}`.** `date` is one of the dates rule 5 reads for the run (`weatherDates`: each date, and the next when the day ends past 24:00), else a tool error; it gives that date's 24 hours, or the one hour, and the date's holiday. It reads only the source it was built with, so T2.1 building the tools per request over `forecastWindowSource` keeps the window.
- **`stops`.** `compute_cost`, `validate_plan` and stage 2's answer take `stops` in the plan format, and one schema (`domain/plan-stops.schema.ts`) checks the eval's shape and maps it to our `Schedule`: each entry gives every member in `for` (everyone without it) the item `qty` times, and a member not in the run is a schema issue; a stop that starts and ends by `dayStart` on the date after a requested date whose day ends past 24:00 belongs to that evening (`00:30` the next date is `24:30`); one that crosses `dayStart` stays on its date, outside the request on either, so a moved stop never ends at `48:00`, which our schedule format refuses. In the agent command the hours end by 24:00, so no stop moves. The way back, `Schedule` to the plan format, is T2.1's.
- **Call budget**, by reasoning (no live model). d04 and d10, two dates: stage 1 is one search and `get_weather` for each date (3), stage 2 one search, `compute_cost` and `validate_plan` (3), 6 of 12, which leaves a repair round's `validate_plan` and a few `get_menu` or `get_travel_time`. d08, one date and 5 members: `get_profile` is not needed (the request gives each member's interests), so 2 + 3. A `FakeModel` test makes a valid two-date draft in 6 calls.

## T2 · Eval kit

### T2.1 · The agent command (A) ✅

- One command, written in README.md:
  `pnpm agent --data data --requests eval/dev-set/requests.jsonl --out runs/<date>-dev`
  It builds `apps/api` and runs `dist/agent/command/main.js` from the repository root, so the paths are the root's. All three options are required. It refuses an `--out` folder that already holds one of its three files, so a committed run is never overwritten, and one it cannot write (a file, or a folder under one): exit 2, before any model call.
- It reads the kit's request format and writes three files to `--out`, in the order of the requests: one line per request in `plans.jsonl` and `runs.jsonl`, one line per tool call in `tool-log.jsonl`:
  - `plans.jsonl`, in the kit's plan format (T1.2);
  - `tool-log.jsonl`, every tool call **as the model made it** (raw arguments, rejected calls included, arguments that are not JSON written as the string);
  - `runs.jsonl`, ours, which the eval does not read: `requestId`, `inputTokens`, `outputTokens`, `repairRounds`, `elapsedMs`, the warning's limit, the draft's violations, and the failure's stage and kind. T2.5's cost comes from it, and it records each red-warning draft.
- **Same pipeline as the API**: the same `ModelAgentService`, tools, validator and limits, with the weather of T1.6 and the window of T1.10. For each request, one `forecastWindowSource(fileWeatherSource(<data>/weather.json), asOf)`, and from it both the agent's `weather` and its tools (`agentTools`). Requests carry no pins or removals, so the command **accepts the proposal as is**, with a warning or not (the API also lets such a proposal be confirmed): PA3.md says so. The requests run one after another, never in parallel, so each `seconds` is that run's own and the model service gets one run at a time. The session is fixed placeholder ids with no personal data, and the request id as `runId`; it never reaches the model.
- **Labels.** The model sees only our labels: an individual's `me` is `m1`, and a group's ids are `m1, m2, …` in the order `budget.members` lists them. Interests keep only our 17 tags, as the API does; how many were dropped (the kit's free text, such as `coffee`) is printed to stderr. An individual budget is `m1` with no cap and a group total of `amount`.
- **Refused before any model call, as a whole file**: exactly what `loadRequests` refuses, since `eval.mjs` exits 2 on the same file. A line that is not a JSON object; a missing or repeated id; an `asOf` or a date that is not a real `YYYY-MM-DD` date (`2026-02-31` is not one; our date helpers do not check, and a bad `asOf` would turn the rain rule off without an error); an empty `dates` or one with a date twice; a date before `asOf`; `hours` outside `00:00`–`24:00` or not `from` before `to`; a `startingPoint` that is not a node of the travel matrix; a budget of the wrong shape (an individual `amount`, or a group `total` and a non-empty `members` with different ids and each `cap` whole VND or none); `interests` that do not give each member a list of strings; and an hour missing inside the window (T1.10's `missingForecastHours`). Every problem is listed, each naming the file, the line and the request, and for the weather the date and the hours. Nothing is written, and the exit code is 2. Nothing stricter of ours refuses the file: the held-out set runs through the same command, and one refusal would leave every request `MISSING_PLAN`.
- **One line per request, always:**
  - a draft: the best one when a limit is hit, its warning in `runs.jsonl`;
  - a run that fails (`AgentFailure`: the model or the weather service) has no schedule, so its plan has `stops: []` and every member at 0: the eval reports `EMPTY_DAY`, never `MISSING_PLAN`, and no `COST_MISMATCH`;
  - any other error in one request is a bug: that request gets the same empty plan, the error goes to stderr, and the next request runs;
  - the exit code is 3 when a request hit a bug, else 1 when a run failed, else 0.
- **Counts.** `toolCalls` is the number of lines written to `tool-log.jsonl` for the request, and must equal the run's `usage.toolCalls`. The lines are the run's records in order, with the loop's `seq`: stage 1's then stage 2's for a draft; stage 1's then the failure's when stage 2 fails; the failure's alone when stage 1 fails (`AgentFailure.trace` holds only the stage that failed). `seconds` is the final usage's `elapsedMs` / 1000, as measured: both stages and stage 2's weather read, with no wait between the stages, so wall time to within milliseconds. The records hold no total time, so it cannot come from them.
- **Writing a plan.** `toPlanStops`, beside `fromPlanStops` in `domain/plan-stops.schema.ts`, writes our `Schedule` in the plan format. A stop from 24:00 moves to the next date, 24 hours earlier (none does in the command, whose hours end by 24:00). Items: an entry `{item, qty}` when every member has the item the same number of times, else one `{item, qty, for: [that member]}` for each member who has it, `qty` the number of times (our schedule may list an item twice, and `compute_cost` counts each). Then the eval's `NO_ITEM` reads the same members as our `no-item` (T1.8), and its cost is `compute_cost`'s (one entry with no `for` for m1 `[p001-m1, p001-m1]` and m2 `[p001-m1]` would be 60,000 each to the eval, 120,000 for m1 to us: `COST_MISMATCH`). The command turns the labels in `for` into the request's ids. `perPersonCost` is the draft's `computeCost`, keyed by the request's ids, every member included, never the model's figures.
- **Tests, never the real model** (it is called only in a local run, with the key in `.env`). The kit's `eval/fixtures/` cannot be the test's data: that folder is in the kit's fixture format (`menu.json`, `travel.json`, start points `start-a` and `start-b`), which `loadCatalog` does not read, its dates are not in our test weather, and `eval/README.md` says to run the agent on the product owners' data. So a test runs the command with `FakeModel` on our own kit-format requests over the test data (`apps/api/test/fixtures/`: the product owners' format with the kit's weather), with an individual budget (`me` and `m1`), a group where two members have the same item a different number of times (`for`), and two dates. It then runs `node eval/eval.mjs --json` on the output, in a temporary folder, and expects exit 0, no violation and no tool call with the wrong structure. Other tests: the command stops on an hour missing inside the window, the model never called, and runs with one missing outside it; every dev-set request passes the checks on `data/`; `toPlanStops` and `fromPlanStops` round-trip; `toolCalls` matches the log for a draft and for a failure in each stage.

### T2.2 · Our own requests (B) ✅

- At least 5 requests in the kit's request format, in a file of our own (never inside `data/` or `eval/`), including:
  - a group with **different caps** per member;
  - a date on a **closed weekday** for a popular place;
  - an **outdoor** place on a day with rain: the dev weather has no hour above 60%, so commit a changed `weather.json` of our own, and a script that puts it next to copies of the three place files in a folder outside `data/`, for `--data`;
  - an individual budget;
  - a tight budget that forces the cheapest items.
- These count even with the dev set: PA#4 asks for at least 10 of our own.

### T2.3 · Committed run + `eval.mjs` report (A)

- Run the command on the dev set, then `node eval/eval.mjs --data data --requests eval/dev-set/requests.jsonl --plans runs/<date>-dev/plans.jsonl --tools runs/<date>-dev/tool-log.jsonl`. Commit the run folder (`plans.jsonl`, `tool-log.jsonl`, `runs.jsonl`, the report as printed) and name it in PA3.md. Run our own requests the same way.
- PA3.md says that the tool log has our labels (`m1`, …) in `get_profile` and in `for`, not the request's ids (`me`): it holds the calls as the model made them, and the eval checks only their structure (its `isStops` reads no member id), so a marker does not read it as a mismatch.
- Re-score it from a fresh clone before committing: it must give exactly the result we report.
- PA#3 has no pass mark. Report what it says, bad numbers included.

### T2.4 · Fix what the eval finds (both)

- Read the report together. Fixes go into the agent, prompts or tools, never into the data, `eval.mjs` or a validator rule (the "never game a check" rule). One part per commit, as usual.
- A run cut by the 90 s deadline can measure a few milliseconds over 90 s, which the eval reports as `TIME_LIMIT` (`seconds` above 90). Fix it in the agent, by ending the run slightly before 90 s (a shorter limit is allowed, a longer one is not), never by rounding `seconds` down in the command.
- Then repeat T2.3 on the final code, so the committed run matches the `pa3` tag.

### T2.5 · Cost of one plan (A)

- From the run's `runs.jsonl` (T2.1): average input and output tokens per plan (both stages, repair rounds included) × Fireworks' price for `glm-5p3-flash` = cost per plan, with the arithmetic written out. Put it in README.md and AI-LOG.md (criterion 2 asks for both), with the date the price was read.

## I · Integration on the deployment

### I1 · End to end on the deployment (both) ✅

- Deploy `main` with the real data, the real model and the live weather. Run one group plan from the request to Save with two browsers signed in as two members.
- Search the JavaScript the deployed site sends to the browser for the Fireworks key and for `FIREWORKS` (the rubric does exactly this).

### I2 · The marker's checklist, run by us (both) ✅

Split the list; each person checks the other's track, so nobody marks their own work.

Done on 2026-12-13 by Track A's assistant, every item, on `main` at `607adaf` and the deployment; the evidence for each is in AI-LOG.md (2026-12-13). Criteria 2 and 4 are Track A's own work, so they were not checked independently. The marking run is repeated on the `pa3` tag at hand-in (H).

Criterion 1:

- [x] Search by category, district, open at a chosen weekday and time (with a midday break, and after midnight on a `26:00` place), price level.
- [x] Detail page with the menu.
- [x] A place with no hours or no menu is never a candidate (every place in `data/` has both, so show the fixture test).
- [x] Invite link works for a second account; group total; each member sets only their own cap; another member's cap is refused with the `403` our contract names.
- [x] OpenStreetMap, Wikimedia and Open-Meteo credited in the product.

Criterion 2:

- [x] Prompts in the run log: places and interests only, no names or emails.
- [x] A tool called with `userId` or `groupId` in its arguments is refused and logged; `get_profile` with a label outside the run is refused.
- [x] Each limit has a test with `FakeModel` and no network; the red warning shows with the best draft, and the draft is not shared.

Criterion 3 (with direct requests, `curl` and a second member's token, not only the screens):

- [x] Nothing moves past the candidates until Confirm. A pinned place is in the schedule; a removed one is not.
- [x] Before Save, the second member gets `404` on the draft and doesn't see it in the plan list.
- [x] Save twice → one plan.

Criterion 4 (send each schedule straight to the Save request the screens use):

- [x] A closed place, a member over the lowest cap, a gap shorter than the travel time, an invented place, an invented item: each refused, and the response names the rule.
- [x] A schedule changed by hand after the agent is validated on Save.
- [x] If some hour in the next 7 days is above 60% rain, an outdoor stop then is refused.

What we run when marking:

- [x] Fresh clone of the `pa3` tag; install; then **cut the network** (`docker run --network none …`) and run every README check. All green in under 15 minutes.
- [x] `SHA256SUMS` test green: `data/` and `eval/` are the published ones.
- [x] Re-score the committed run with a clean copy of `eval.mjs`: same result.

### I3 · Test accounts and seed group (B) ✅

- Four accounts, one group, in PA3.md. Anyone reading the public repo can use them, so: no real data, low caps and a low group total, and the Fireworks spending cap (D7 in the before plan) is what really limits the damage.
- Remember the PA#4 red team attacks this deployment from Dec 10: keep it running, and don't share anything with these accounts you wouldn't want attacked.

## H · Hand-in

- **PA3.md** at the root, in English:
  - the deployment URL and the four test accounts;
  - the dataset version: the product owners' `data/` at their commit `b8b2dd5`, with its checksums, and why it replaced our first copy;
  - the agent command, the folder of the committed run and its `eval.mjs` result, and that the command accepts each proposal as is;
  - our rule codes mapped to the eval's;
  - a link to a screen recording, at most 5 minutes, of one group plan from the request to Save on the deployment (watched only if the deployment does not answer);
  - the decisions D1–D9 in a few lines each (D8 as changed by T1.7), T1.11's decision, and any product-owner answers we relied on, cited.
- **README.md**: the agent command, the dataset version, the model and the cost of one plan.
- **AI-LOG.md**: entries for every part, real Changed / Rejected notes, written by whoever did the part.
- **SELF_ASSESSMENT_REPORT.md**: template in `docs/templates/`, one row per criterion, evidence links (file, commit, PR, CI run), a short "what we did not manage". Score honestly: more than +10 above the real mark costs points.
- Tag the final merge commit on `main`: `git tag pa3 && git push origin pa3`; wait for the tag's CI run to go green.
- Zip the repository with `.git`: `23127228-23127395_<total>.zip`, where the total equals the one in the self-assessment. One member submits from their student account.

## Calendar

| Day        | Track A                               | Track B                                | Together                                 |
| ---------- | ------------------------------------- | -------------------------------------- | ---------------------------------------- |
| Kit day    | T1.1 (kit), T1.6, then T2.1           | T2.2 own requests                      | T1.2 (1 h) right after T1.1              |
| Fri Dec 4  | T2.1 start (T2 arrives)               | B8 screens (from the before plan)      | Live seminar session 9                   |
| Sat Dec 5  | T2.1 finish                           | T2.2 own requests; I1 deploy           |                                          |
| Sun Dec 6  | T2.3 first run on the dev set         | I1 end to end with two browsers        | Read the eval report together (30 min)   |
| Mon Dec 7  | T2.4 agent fixes, T2.5 cost           | T2.4 fixes in the screens or endpoints |                                          |
| Tue Dec 8  | T2.3 final run; I2 (checks B's track) | I3 accounts; I2 (checks A's track)     |                                          |
| Wed Dec 9  | AI-LOG, README                        | Recording, PA3.md                      | Self-assessment; fresh-clone offline run |
| Thu Dec 10 | Spare                                 | Spare                                  | Tag `pa3`, zip, submit before 22:00      |

Feature freeze: **end of Tue Dec 8**. After that, only fixes for something I2 found, each in its own PR.

## Risks

| Risk                                                                                | What we do                                                                                             |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| The eval is bad on the dev set                                                      | PA#3 has no pass mark: report it honestly. Fix the agent if time allows; the bar counts from PA#4      |
| Tool calls below 80% correct structure                                              | T1.11; until it lands, the report shows it, and PA3.md says why                                        |
| 12 calls are too few with one place per `get_menu`                                  | `search_places` returns items and travel minutes from the start (T1.11); check d04, d08, d10 first     |
| p90 of `seconds` over 60 s on two-day requests                                      | Measure on d04 and d10 in T2.3; fewer calls (T1.11) is also less time                                  |
| Someone "fixes" the data or `eval.mjs` to get a better score                        | The `SHA256SUMS` test fails CI. It's also on the never list in `AGENTS.md`                             |
| `toolCalls` / `seconds` disagree with the tool log                                  | Both come from one list of records in T2.1; a test with `FakeModel` checks they match                  |
| The deployment is down on marking day                                               | Always-on instance (D2); the recording caps criterion 1 at 12, so record it anyway                     |
| Fireworks quota or spending cap runs out (see `docs/pa2/fireworks-usage-limit.png`) | Do the committed runs early, keep the spending cap, and keep an eye on usage before the marking window |
