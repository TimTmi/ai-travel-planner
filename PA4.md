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
