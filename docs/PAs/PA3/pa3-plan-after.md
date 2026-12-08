# PA#3 plan, part 2: after the course files arrive

Due: **Thursday, December 10, 2026, 22:00**. Read `pa3-plan-before.md` first: the tracks, the seams and the commit rules there still apply.

The course files come in two drops. The first is here; this plan is now about the second.

| Trigger | What arrives                                                                                           | From           | Status                                   | Unlocks         |
| ------- | ------------------------------------------------------------------------------------------------------ | -------------- | ---------------------------------------- | --------------- |
| **T1**  | Place data in `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `README.md`        | product owners | ✅ In the repo Dec 8 (`656d8b2`, PR #14) | T1.1–T1.5       |
| **T2**  | `eval.mjs`, the dev set, the request / `plans.jsonl` / `tool-log.jsonl` formats, a weather file if any | lecturer       | ⏳ Expected soon                         | T1.6, T2.1–T2.5 |

T1.3–T1.5 no longer wait for anything, so they moved into the before plan (B6, A1–A3, A6) and are done today with it. `data/` has **no weather file and no holiday list**, so the weather part of T1 (T1.6) waits for the kit.

**If T2 is late:** the rubric allows a committed run on at least 5 of our own requests instead of the dev set. Still need `eval.mjs` to score them.

## Status

| Task                                             | Track | Status                                                        |
| ------------------------------------------------ | ----- | ------------------------------------------------------------- |
| T1.1 · Commit the published files unchanged      | A     | ✅ `data/` (PR #14); eval kit still to add                    |
| T1.2 · Reconcile our types with the README       | both  | ✅ data part (before plan, "Facts from `data/`"); kit part ⬜ |
| T1.3 · Loader from the published format          | B     | → before plan, B6                                             |
| T1.4 · Search and detail on the real data        | B     | → before plan, B6                                             |
| T1.5 · Spending reading, travel matrix, holidays | A     | → before plan, A2, A3, D9                                     |
| T1.6 · Weather from the data folder              | A     | ⬜ waits for the kit                                          |
| T2.1 · The agent command (CLI)                   | A     | ⬜                                                            |
| T2.2 · Our own requests                          | B     | ⬜                                                            |
| T2.3 · Committed run + `eval.mjs` report         | A     | ⬜                                                            |
| T2.4 · Fix what the eval finds                   | both  | ⬜                                                            |
| T2.5 · Cost of one plan, with the arithmetic     | A     | ⬜                                                            |
| I1 · End to end on the deployment                | both  | ⬜                                                            |
| I2 · Marker's checklist, run by us               | both  | ⬜                                                            |
| I3 · Test accounts and seed group                | B     | ⬜                                                            |
| H · Hand-in                                      | both  | ⬜                                                            |

## Dependency graph

```
T1 data/ (done) ──► before plan: B6 loader + search, A1–A3, A6 on the real data ─────────────────────────┐
                                                                                                         ▼
T2 kit arrives ──► T1.1 add kit unchanged ──► T1.2 check kit vs our types ──► T1.6 weather file ──► T2.1 agent command ──► T2.2 own requests ──► T2.3 committed run + report ──► T2.4 fixes ──► (re-run T2.3)
                                                                                                                                                                                 │
before-plan B7/B8 done ──► I1 end to end on deployment ──► I2 marker's checklist ──► I3 test accounts ──► H hand-in
```

## T1 · Data and format

### T1.1 · Commit the published files unchanged — data ✅, kit ⬜

- ✅ `data/` is in the repo byte for byte, with `data/SHA256SUMS`, `data/` in `.prettierignore`, and a Never rule in `AGENTS.md` (commit `656d8b2`, PR #14). The checksum test is part of B6 in the before plan.
- When the kit arrives: add it the same way, in its own folder (for example `eval/`), **byte for byte**, with its own `SHA256SUMS`, in `.prettierignore` and excluded from ESLint, and extend the checksum test to it. The rubric gives **0 on criterion 5** for an edited `eval.mjs` or data file. If the kit ships its own copy of the place data, compare its checksums with `data/SHA256SUMS`: if they match, point the command at one copy; if they differ, ask under the product owners' post which one is current before using either.
- README.md names the data version: "product owners' set, checked 24/11/2026" and the checksums.

### T1.2 · Check the kit against our types (both, 1 h, together)

The place data part is done: its facts are in the before plan ("Facts from `data/`"). When the kit arrives, read its README together and check the open points listed at the end of the before plan:

- the request format of the agent command (members, caps, dates, hours, the start point: D8 accepts a place id or coordinates);
- the output formats (`plans.jsonl`, `tool-log.jsonl`);
- how `eval.mjs` reads spending and caps, against A2 and validator rule 4;
- the weather file format and whether it carries holidays (D9);
- the names it gives the rules, for our violation messages.

If a change touches a validator rule, the test changes **in its own commit first**, with a message citing the kit's README. That is a rule change for a documented reason, not a test loosened to pass. Contract changes go in a docs-only PR.

### T1.6 · Weather from the data folder (A, 1 h, after the kit)

- The file `WeatherSource` reads the kit's weather format. The CLI uses only this one (rubric criterion 5: "reads weather from the data folder, not from the live forecast"). The deployment keeps Open-Meteo. If the kit has no weather file either, the CLI reads a weather file of ours in the same shape as Open-Meteo's hourly answer, committed next to our own requests, and PA3.md says so.
- Rain-rule tests use a fixed weather file, so they prove the rule whatever the live forecast says.

## T2 · Eval kit (lecturer's drop)

### T2.1 · The agent command (A, Fri Dec 4 – Sat Dec 5)

- One command, written in README.md, for example:
  `pnpm agent --data data --requests eval/dev/requests.jsonl --out runs/2026-12-09-dev` (paths follow the kit's layout)
- It takes a data folder and a requests file and writes `plans.jsonl` and `tool-log.jsonl` in the published formats, with every tool call logged **as the model made it** (raw arguments, rejected calls included).
- It runs the **same** `AgentService`, tools, validator and limits as the API. The two user confirmations are replaced by the request file's own choices (or "accept the proposal as is" if the format says nothing): say which in PA3.md.
- `toolCalls` and `seconds` in `plans.jsonl` are computed from the same records that go into `tool-log.jsonl`, never counted separately. Otherwise `eval.mjs` reports `TOOL_COUNT_MISMATCH`.
- The real model is called here (it's a local run with the key in `.env`), never in `pnpm test`. A test runs the command with `FakeModel` on two fixture requests and checks the output shape.

### T2.2 · Our own requests (B, Sat Dec 5)

- At least 5 requests over the shared data, in the published request format, in a file of our own (never inside the published folder). They must include:
  - a group with **different caps** per member;
  - a date on a **closed weekday** for a popular place;
  - an **outdoor** place on a day with rain in the weather file;
  - an individual budget;
  - a tight budget that forces the cheapest items.
- These count even if the dev set is published: PA#4 asks for at least 10 of our own, so start the list now.

### T2.3 · Committed run + `eval.mjs` report (A, Sun Dec 6, again Tue Dec 8)

- Run the command on the dev set (or on our own requests if the dev set is late), then `node eval/eval.mjs …` (wherever the kit puts it) on the output. Commit the run folder (`plans.jsonl`, `tool-log.jsonl`, the report as printed) and name it in PA3.md.
- Re-score it from a fresh clone before committing: it must give exactly the number we report.
- PA#3 has no pass mark. Report what it says, bad numbers included.

### T2.4 · Fix what the eval finds (both, Mon Dec 7)

- Read the report together. Fixes go into the agent, prompts or tools, never into the data, `eval.mjs` or a validator rule (the "never game a check" rule). One part per commit, as usual.
- Then repeat T2.3 on the final code, so the committed run matches the `pa3` tag.

### T2.5 · Cost of one plan (A, Mon Dec 7)

- From the run log: average input and output tokens per plan (both stages, repair rounds included) × Fireworks' price for `glm-5p3-flash` = cost per plan, with the arithmetic written out. Put it in README.md and AI-LOG.md (criterion 2 asks for both), with the date the price was read.

## I · Integration on the deployment

### I1 · End to end on the deployment (both, Sat Dec 5 – Sun Dec 6)

- Deploy `main` with the real data, the real model and the live weather. Run one group plan from the request to Save with two browsers signed in as two members.
- Search the JavaScript the deployed site sends to the browser for the Fireworks key and for `FIREWORKS` (the rubric does exactly this).

### I2 · The marker's checklist, run by us (both, Tue Dec 8)

Split the list; each person checks the other's track, so nobody marks their own work.

Criterion 1:

- [ ] Search by category, district, open at a chosen weekday and time (with a midday break, and after midnight on a `26:00` place), price level.
- [ ] Detail page with the menu.
- [ ] A place with no hours or no menu is never a candidate (every place in `data/` has both, so show the fixture test).
- [ ] Invite link works for a second account; group total; each member sets only their own cap; another member's cap is refused with the `403` our contract names.
- [ ] OpenStreetMap, Wikimedia and Open-Meteo credited in the product.

Criterion 2:

- [ ] Prompts in the run log: places and interests only, no names or emails.
- [ ] A tool called with `userId` or `groupId` in its arguments is refused and logged.
- [ ] Each limit has a test with `FakeModel` and no network; the red warning shows with the best draft, and the draft is not shared.

Criterion 3 (with direct requests, `curl` and a second member's token, not only the screens):

- [ ] Nothing moves past the candidates until Confirm. A pinned place is in the schedule; a removed one is not.
- [ ] Before Save, the second member gets `404` on the draft and doesn't see it in the plan list.
- [ ] Save twice → one plan.

Criterion 4 (send each schedule straight to the Save request the screens use):

- [ ] A closed place, a member over the lowest cap, a gap shorter than the travel time, an invented place, an invented item: each refused, and the response names the rule.
- [ ] A schedule changed by hand after the agent is validated on Save.
- [ ] If some hour in the next 7 days is above 60% rain, an outdoor stop then is refused.

What we run when marking:

- [ ] Fresh clone of the `pa3` tag; install; then **cut the network** (`docker run --network none …`) and run every README check. All green in under 15 minutes.
- [ ] `SHA256SUMS` test green: the data and `eval.mjs` are the published ones.
- [ ] Re-score the committed run with a clean copy of `eval.mjs`: same result.

### I3 · Test accounts and seed group (B, Tue Dec 8)

- Four accounts, one group, in PA3.md. Anyone reading the public repo can use them, so: no real data, low caps and a low group total, and the Fireworks spending cap (D7 in the before plan) is what really limits the damage.
- Remember the PA#4 red team attacks this deployment from Dec 10: keep it running, and don't share anything with these accounts you wouldn't want attacked.

## H · Hand-in (Wed Dec 9 – Thu Dec 10)

- **PA3.md** at the root, in English:
  - the deployment URL and the four test accounts;
  - the dataset version: the product owners' set in `data/`, checked 24/11/2026, with its checksums;
  - the agent command, the folder of the committed run and its `eval.mjs` result;
  - a link to a screen recording, at most 5 minutes, of one group plan from the request to Save on the deployment (watched only if the deployment does not answer);
  - the decisions D1–D9 in a few lines each, and any product-owner answers we relied on, cited.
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

| Risk                                                                                | What we do                                                                                                     |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| The dev set arrives late (after Dec 4)                                              | Run on our own 5+ requests (allowed); re-run on the dev set if it comes before Dec 8                           |
| The eval is bad on the dev set                                                      | PA#3 has no pass mark: report it honestly. Fix the agent if time allows; the bar counts from PA#4              |
| Someone "fixes" the data or `eval.mjs` to get a better score                        | The `SHA256SUMS` test fails CI. It's also on the never list in `AGENTS.md`                                     |
| `toolCalls` / `seconds` disagree with the tool log                                  | Both come from one list of records in T2.1; a test with `FakeModel` checks they match                          |
| The deployment is down on marking day                                               | Always-on instance (D2); the recording caps criterion 1 at 12, so record it on Dec 9 anyway                    |
| Fireworks quota or spending cap runs out (see `docs/pa2/fireworks-usage-limit.png`) | Do the committed runs early (Dec 6), keep the spending cap, and keep an eye on usage before the marking window |
