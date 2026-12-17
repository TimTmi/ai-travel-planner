# PA#4 — AI Travel Planner

## The blocked pull request, its red `Eval` run and the fixing commit

- **Pull request:** [#72](https://github.com/TimTmi/ai-travel-planner/pull/72), A1 (agent speed and reliability) on branch `feat/pa4-a1-agent-speed`.
- **Red `Eval` run:** [49874639532](https://github.com/TimTmi/ai-travel-planner/actions/runs/49874639532), job [153693832590](https://github.com/TimTmi/ai-travel-planner/actions/runs/49874639532/job/153693832590), at `7eba3c2` (agent code as of `35442e0`). `Eval` is a required check on `main`, so GitHub refused the merge. The other six checks passed. We took no screenshot of the blocked merge; the run, the job and the PR's checks history are the evidence.
- **Why it went red:** the PR runs `o11` and `o12` from `own-eval/`, so its own-eval p90 is the slower of the two. `o12` took 87.387 s with no repair round, 4 tool calls and 2,062 output tokens, while `o11` in the same job took 19.728 s for 2,119. `eval.mjs` failed on `P90_TIME` (87.387 s is not below 60 s). Our tools answer `o12`'s calls in 1–4 ms, and three local runs of `o12` with every model call timed (29.7, 36.7 and 47.9 s) showed each call taking the time its tokens explain, at most 16.5 s. So the time was spent waiting on single Fireworks calls. The same request had run 69.2 s on `main` at `06870ef` and 72.2 s on another PR, also past what its tokens explain. The defect was ours: nothing in the agent limited one model call, so a stalled call could spend the whole run.
- **Fixing commit:** [`263805a`](https://github.com/TimTmi/ai-travel-planner/commit/263805a) `fix(agent): cut a model call unanswered after 30 s and send it again`. It changes the agent only (`apps/api/src/agent/agent-loop.ts`, `limits.ts`, with its tests), not `data/`, `eval/`, a validator rule or a limit. The run's 12 tool calls, 2 repair rounds and 90 s are unchanged, and the time lost to a cut call still counts in `seconds`.
- **Green `Eval` run:** [49886144690](https://github.com/TimTmi/ai-travel-planner/actions/runs/49886144690) at `263805a`: dev subset (`d04`, `d08`, `d10`) p90 39.455 s, own-eval subset (`o11`, `o12`) p90 35.088 s, 100% tool-call structure, 0 violations.
- **What that green run does not show:** `runs.jsonl` does not record a retried call, and in that run `o12` (35.088 s, one repair round, 3,945 output tokens) took the time its tokens explain. So one green run does not prove a stall is now handled; the three repeated runs of one commit are the test of that.
- **Not staged:** we did not re-run the red job to get a green, and we did not introduce a defect on purpose.

## Agent speed and reliability (A1, `T2.4`)

A1 went on its own pull request, not on A2's (#70) as our plan first said: A2's `Eval` run passed on the pre-A1 agent, so #70 merged alone.

Full dev set (12 requests), measured with `pnpm agent` and `node eval/eval.mjs` before A1 (`ff86fb5`) and after (`35442e0`), runs committed in `runs/2026-12-16-dev-base` and `runs/2026-12-17-dev-a1c`:

|                                | Before (`ff86fb5`) | After (`35442e0`) |
| ------------------------------ | ------------------ | ----------------- |
| `eval.mjs`                     | FAIL (`P90_TIME`)  | PASS              |
| p90                            | 60.442 s           | 31.868 s          |
| Median                         | 27.0 s             | 23.1 s            |
| Slowest plan                   | 65.463 s           | 63.196 s (`d04`)  |
| Tool calls (correct structure) | 103 (99.0%)        | 87 (100%)         |
| Repair rounds                  | 5                  | 2                 |
| Input / output tokens          | 1.02M / 40.4k      | 0.62M / 31.5k     |
| Cost of one plan               | $0.0144            | $0.0090           |
| Violations                     | 0                  | 0                 |

Full own-eval (14 requests) at `35442e0` (`runs/2026-12-17-own-a1c`): PASS, p90 49.576 s, median 23.9 s, 86 tool calls (100%), 7 repair rounds, 0 violations. One run of 12 or 14 plans moves by several seconds between runs of the same commit, because one stage-1 repair round adds 5–11 s; the three repeated runs measure that. The changes, and what we rejected, are in `AI-LOG.md` (2026-12-17, PA#4 A1).

## Three repeated runs of one commit (A4)

All three runs are of `44e6472`, the merge of #74, in CI run [49968431442](https://github.com/TimTmi/ai-travel-planner/actions/runs/49968431442). Attempt 1 is the push to `main`. Attempts 2 and 3 re-ran only its `Eval` job (`gh run rerun --job`), so each ran the same checkout, workflow, data and 26 requests: all 12 dev requests and all 14 own-eval requests. We recorded every attempt and re-ran none for its result. Nothing under `apps/api/src/agent/` or `apps/api/src/model/` has changed since `44e6472`. The numbers are from each attempt's `eval-runs` artifact (`summary.json` from `eval.mjs`, `runs.jsonl` from `pnpm agent`).

|                                       | Attempt 1                                                                                             | Attempt 2                                                                                             | Attempt 3                                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `Eval` job                            | [154020506210](https://github.com/TimTmi/ai-travel-planner/actions/runs/49968431442/job/154020506210) | [154035134200](https://github.com/TimTmi/ai-travel-planner/actions/runs/49968431442/job/154035134200) | [154039620418](https://github.com/TimTmi/ai-travel-planner/actions/runs/49968431442/job/154039620418) |
| Dev set                               | PASS                                                                                                  | PASS                                                                                                  | PASS                                                                                                  |
| Dev p90                               | 35.915 s                                                                                              | 22.118 s                                                                                              | 25.456 s                                                                                              |
| Dev slowest plan                      | 63.675 s (`d04`)                                                                                      | 23.041 s (`d04`)                                                                                      | 30.969 s (`d03`)                                                                                      |
| Dev tool calls with correct structure | 87 of 87 (100%)                                                                                       | 77 of 77 (100%)                                                                                       | 83 of 83 (100%)                                                                                       |
| Dev repair rounds                     | 2                                                                                                     | 4                                                                                                     | 3                                                                                                     |
| Own-eval                              | PASS                                                                                                  | PASS                                                                                                  | PASS                                                                                                  |
| Own-eval p90                          | 44.837 s                                                                                              | 38.776 s                                                                                              | 32.140 s                                                                                              |
| Own-eval slowest plan                 | 51.814 s (`o12`)                                                                                      | 62.914 s (`o01`)                                                                                      | 41.528 s (`o12`)                                                                                      |
| Own-eval tool calls, correct          | 112 of 112 (100%)                                                                                     | 97 of 97 (100%)                                                                                       | 89 of 89 (100%)                                                                                       |
| Own-eval repair rounds                | 13                                                                                                    | 8                                                                                                     | 10                                                                                                    |
| Violations (both sets)                | 0                                                                                                     | 0                                                                                                     | 0                                                                                                     |
| Most tool calls in one plan           | 12                                                                                                    | 11                                                                                                    | 12                                                                                                    |
| Limit warnings                        | none                                                                                                  | none                                                                                                  | none                                                                                                  |

- **Flips between PASS and FAIL:** none. Both sets passed in all three attempts, and no request had a violation in any attempt (0 of 26 requests flipped; 78 plans, all valid).
- **Tool-structure rate:** lowest 100%, highest 100%, on both sets.
- **p90:** dev set lowest 22.118 s, highest 35.915 s; own-eval lowest 32.140 s, highest 44.837 s.
- **What moved:** time and repair rounds. The same request took 63.675, 23.041 and 25.448 s (`d04`), or 44.837, 62.914 and 32.140 s (`o01`), and one request's repair rounds varied between 0 and 2 across attempts. Two plans took over 60 s (`d04` in attempt 1, `o01` in attempt 2), under the 90 s bar for one plan; p90 never went above 44.837 s.
- **What the three runs suggest, and what they do not:** on this commit the gate's result held in 3 of 3 runs, with p90 at least 15.163 s under the 60 s bar. They do not show that the two rare paths fixed in #74 (`d01` `ITEM_NOT_FOUND`, `d04` `OVER_TOTAL`) are gone: each appeared once in a full run on earlier code. If one plan in 26 still broke a rule, three clean runs of 26 plans would happen about 5% of the time ((25/26)^78 = 0.047), so a failure that frequent is unlikely, but a rarer one is not ruled out. `runs.jsonl` does not record a model call cut at 30 s and sent again, so the runs do not show whether that retry fired.

## Cost of one CI run (A4)

Prices from `README.md`: $0.15 per million input tokens ($0.03 when Fireworks serves them from its cache) and $0.50 per million output tokens. `runs.jsonl` records each plan's input and output tokens, both stages and repair rounds included, but not how many input tokens were cached. So each figure is given at the full input price, with the all-cached cost as its floor; the real cost lies between the two. This is the Fireworks cost only.

**Full run** (push to `main` or a `pa*` tag; all 12 dev and 14 own-eval requests), summed over the 26 plans of each attempt:

| Run       | Input tokens | Output tokens | At the full input price                                                                        | All input cached                                |
| --------- | ------------ | ------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Attempt 1 | 1,468,371    | 84,886        | 1,468,371 × $0.15/1M + 84,886 × $0.50/1M = $0.22025565 + $0.042443 = $0.26269865 ≈ **$0.2627** | $0.04405113 + $0.042443 = $0.08649413 ≈ $0.0865 |
| Attempt 2 | 1,169,729    | 79,824        | 1,169,729 × $0.15/1M + 79,824 × $0.50/1M = $0.17545935 + $0.039912 = $0.21537135 ≈ **$0.2154** | $0.03509187 + $0.039912 = $0.07500387 ≈ $0.0750 |
| Attempt 3 | 1,157,673    | 74,150        | 1,157,673 × $0.15/1M + 74,150 × $0.50/1M = $0.17365095 + $0.037075 = $0.21072595 ≈ **$0.2107** | $0.03473019 + $0.037075 = $0.07180519 ≈ $0.0718 |

One full run costs **$0.2107 to $0.2627** at the full input price (mean of the three $0.2296), and at least $0.0718 to $0.0865. The three attempts together used 3,795,773 input and 238,860 output tokens: $0.6888, or $0.2333 all cached.

**Pull-request run** (`d04`, `d08`, `d10`, `o11`, `o12`, `.github/workflows/ci.yml`), summed over those five plans of each attempt, and checked against the real PR run of #74 ([49967269941](https://github.com/TimTmi/ai-travel-planner/actions/runs/49967269941) at `83d422c`, whose agent code is the same as `44e6472`'s):

| Run              | Input tokens | Output tokens | At the full input price                                                                       | All input cached                                 |
| ---------------- | ------------ | ------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Attempt 1        | 309,573      | 21,123        | 309,573 × $0.15/1M + 21,123 × $0.50/1M = $0.04643595 + $0.0105615 = $0.05699745 ≈ **$0.0570** | $0.00928719 + $0.0105615 = $0.01984869 ≈ $0.0198 |
| Attempt 2        | 231,614      | 15,134        | 231,614 × $0.15/1M + 15,134 × $0.50/1M = $0.0347421 + $0.007567 = $0.0423091 ≈ **$0.0423**    | $0.00694842 + $0.007567 = $0.01451542 ≈ $0.0145  |
| Attempt 3        | 232,417      | 16,574        | 232,417 × $0.15/1M + 16,574 × $0.50/1M = $0.03486255 + $0.008287 = $0.04314955 ≈ **$0.0431**  | $0.00697251 + $0.008287 = $0.01525951 ≈ $0.0153  |
| PR #74's own run | 282,039      | 17,306        | 282,039 × $0.15/1M + 17,306 × $0.50/1M = $0.04230585 + $0.008653 = $0.05095885 ≈ **$0.0510**  | $0.00846117 + $0.008653 = $0.01711417 ≈ $0.0171  |

One pull-request run costs **$0.0423 to $0.0570** at the full input price, and at least $0.0145 to $0.0198. Both are below our plan's estimates (`D10`: about $0.08 a pull request and $0.38 a full run), which were made before A1 cut the tokens of a plan.
