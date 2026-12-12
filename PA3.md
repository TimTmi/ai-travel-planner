# PA#3 — AI Travel Planner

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
