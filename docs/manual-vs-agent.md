# Agent against manual mode, on 10 requests

PA#5 criterion 4. The fourth target in section 3 of the brief: the agent reaches a saved schedule with no violations in **at most half** the time a person takes in manual mode. This file lists the ten requests, the method, and the results, measured on the public deployment from the server's own events.

## 1. The requests

The ten requests `mv01`–`mv10` are **our own**, not taken from the dev set. They follow the dev set's format and sizes (`eval/dev-set/requests.jsonl`) but are dated **Thu Dec 24 to Wed Dec 30, 2026**, because the live weather source asks Open-Meteo for 7 days from today (`forecast_days=7` in `apps/api/src/weather/open-meteo.ts`), so on Dec 24 it covers no later day. None is set on Dec 24 itself, the day of the runs, so no request's hours have already passed when it is run.

### Group and members

Each request uses its own group with the marking accounts `member1`–`member4` (`m1`–`m4` below), because a group's total is fixed when the group is created. The first member listed for a request is the group's creator; a cap of "no cap" is left unset.

The groups and profiles are written by a seed script, [`apps/api/src/seed/mv-groups.ts`](../apps/api/src/seed/mv-groups.ts), with the same table as below and fixed group ids. It only creates or updates these rows, so if the deployment's database loses them it can be run again before the next run. Its tests check that every cap is at most its group's total and that every interest is an allowed tag.

Interests come from each member's profile, not from the request. The four profiles are set once and never changed, and the requests vary their interests by choosing which members are in the group:

| Account   | Interests on the profile |
| --------- | ------------------------ |
| `member1` | history, culture         |
| `member2` | food, street_food        |
| `member3` | shopping, entertainment  |
| `member4` | nature, photography      |

### The ten requests

The start point is a place id from `data/places.json`. Amounts are in VND. Hours are the trip form's day start and day end, the same on each day of a trip.

| Id     | Date(s)                | Hours       | Start                                         | Group total | Members and caps                                | Why it is here                                                            |
| ------ | ---------------------- | ----------- | --------------------------------------------- | ----------: | ----------------------------------------------- | ------------------------------------------------------------------------- |
| `mv01` | Fri Dec 25             | 08:00–18:00 | `p014` Central Post Office (District 1)       |     800,000 | m1 300,000 · m2 no cap                          | A day in the centre, history and food, one cap                            |
| `mv02` | Sat Dec 26, Sun Dec 27 | 08:30–21:00 | `p013` Independence Palace (District 1)       |   2,400,000 | m1, m2, m3, m4, no caps                         | Two days, the group total only                                            |
| `mv03` | Mon Dec 28             | 09:00–19:00 | `p001` War Remnants Museum (District 3)       |     900,000 | m1 150,000 · m2 300,000 · m3 no cap             | Monday closures; the lowest cap binds everyone                            |
| `mv04` | Tue Dec 29             | 13:00–22:00 | `p099` Vĩnh Khánh food street (District 4)    |     600,000 | m2 250,000 · m3 250,000                         | The start place opens only at 14:00; evening street food                  |
| `mv05` | Sun Dec 27             | 07:00–12:00 | `p030` Thiên Hậu Temple (District 5)          |     300,000 | m1 120,000 · m3 no cap                          | A short morning on a tight budget, in Chợ Lớn                             |
| `mv06` | Wed Dec 30             | 17:00–23:30 | `p017` Nguyễn Huệ walking street (District 1) |   1,500,000 | m2, m3, m4, no caps                             | Night places, some open past midnight                                     |
| `mv07` | Sat Dec 26             | 10:00–20:00 | `p071` SC VivoCity (District 7)               |   1,000,000 | m1 100,000 · m2 150,000 · m3 no cap · m4 no cap | Four members with very low caps, starting outside the centre              |
| `mv08` | Tue Dec 29, Wed Dec 30 | 08:00–17:00 | `p021` Landmark 81 SkyView (Bình Thạnh)       |   1,800,000 | m1 no cap · m4 700,000                          | Two days, views and nature                                                |
| `mv09` | Fri Dec 25             | 12:00–20:00 | `p037` Saigon Zoo and Botanical Garden (D1)   |   1,200,000 | m1 no cap · m3 400,000 · m4 no cap              | The rainiest afternoon in the forecast, from an outdoor start (see below) |
| `mv10` | Fri Dec 25             | 07:30–11:30 | `p081` Bình Tây Market (District 6)           |     200,000 | m2 80,000 · m3 no cap                           | Four hours on a very tight budget                                         |

Groups of 2, 3 and 4 members; 1- and 2-day trips; budgets from 100,000 to 900,000 VND a head; starts in Districts 1, 3, 4, 5, 6 and 7 and in Bình Thạnh; every day from Friday to Wednesday.

### Rain (`mv09`)

The forecast was read once from Open-Meteo, with the query the API makes (`OPEN_METEO_URL`), at **2026-12-24 11:06 Vietnam time** (04:06 UTC). Late December is the dry season, but this forecast shows rain on two afternoons. Chance of rain by hour, Vietnam time:

| Date       | 12:00 | 13:00 | 14:00 | 15:00 | 16:00 | 17:00 | 18:00 | 19:00 | 20:00 | 21:00 |
| ---------- | ----: | ----: | ----: | ----: | ----: | ----: | ----: | ----: | ----: | ----: |
| Fri Dec 25 |    2% |   12% |   40% |   76% |   98% |   94% |   75% |   57% |   44% |   31% |
| Sat Dec 26 |   29% |   41% |   46% |   48% |   53% |   68% |   87% |   94% |   80% |   55% |

Every other hour from Dec 24 to Dec 30 is at most 33% (Dec 26, 22:00). The rainiest afternoon is **Fri Dec 25**, above 60% from 15:00 to 18:00, so `mv09` takes it. The rain rule should keep outdoor places out of those hours in both modes. `mv01` (Dec 25, until 18:00), `mv02` and `mv07` (Dec 26, from 17:00) also cross rainy hours.

A forecast changes. The schedule is checked against the forecast the deployment reads **at run time**, not against this table. If the rain is gone by then, the results section says so and does not claim the rain rule was exercised; the fixed-weather tests already cover rain.

### Holidays

No Vietnamese public holiday falls on Dec 24–30, so none of the ten requests exercises the holiday part of part 5. That is left to the marker: **Jan 1** is in the forecast window from Dec 26.

### Repeating a request (for the marker)

The marker repeats one request, in both modes, during Dec 25–31. If its date has passed by then, move it to a day that has not passed yet, still inside the 7-day forecast window, and **keep its hours**, start, group total and caps.

## 2. Method

- **Person.** Minh (Track B) planned all 20 runs, 10 requests in each mode, on the public deployment, signed in as the member who created the request's group. Khoa (Track A) wrote the requests and set up the groups. **Minh had not read a request before his first run of it**; his second run of each request was in the other mode, after the first.
- **Order.** Odd ids (`mv01`, `mv03`, …) ran **manual first**; even ids (`mv02`, `mv04`, …) ran **agent first**, so the second run does not always gain from the first.
- **Agent mode:** `/groups/[id]/plan`. Fill the trip form, start the agent, Confirmation 1, review the draft, edit it if needed, Save (Confirmation 2).
- **Manual mode:** `/groups/[id]/plan/manual`. Fill the same trip form, which creates an empty draft; search places, order the stops, set the times, choose items per member, press "Kiểm tra" (Check) to see the validator's violations, fix them, and Save.
- **Same data, same validator.** Both modes read the same catalog and save through the same `PUT` and Save, checked by the same backend validator.
- **Times come only from the server** ([`docs/contract/plan-sessions.md`](contract/plan-sessions.md)). Opening either page opens a plan session, stamped `openedAt` by the server. The Save that turns one of its plans to `SAVED` closes it and logs `plan_session.saved` with `openedAt`, `savedAt`, `durationMs = savedAt − openedAt`, `editsBeforeSave` (agent mode: each `PUT` that changed the agent's draft) and `violationsBlocked` (each refused check: a manual "Kiểm tra", a refused Save, and the problems the agent's own checks refused). No stopwatch and no self-report.
- **Reading the times.** Both lines are read in Grafana Loki (Explore), then filtered by the run's `sessionId`:

  ```logql
  {service_name="api"} |= "plan_session." | json | sessionId = "<sessionId>"
  ```

  The run's time is `durationMs` from its `plan_session.saved` line. The `plan_session.opened` line with the same `sessionId` shows when it began. The raw lines of each run are pasted in section 4.

- **A reload opens a new session** and leaves the old one open and never saved. A run is the session that reached Save; any abandoned session of the same request is listed in section 4 with the reason.

## 3. Results

Measured on the public deployment (`https://ai-travel-planner-vercel.vercel.app` and `https://ai-travel-planner-nzvq.onrender.com`, running commit `114d340`) on **Thu Dec 24, 2026**, from **14:27 to 15:57 Vietnam time** (`07:27–08:57 UTC`). All 20 runs reached `SAVED` with zero validator violations on the saved plans; every agent run was saved without manual edits (`editsBeforeSave = 0` on 10/10 runs).

Times in seconds, rounded to one decimal place from `durationMs`. "Edits" is `editsBeforeSave` of the agent's draft (manual plans are not counted). "Blocked" is `violationsBlocked`.

| Id     | First  | Agent time (s) | Manual time (s) | Blocked, agent | Blocked, manual | Edits before Save (agent) | Agent ÷ manual |
| ------ | ------ | -------------: | --------------: | -------------: | --------------: | ------------------------: | -------------: |
| `mv01` | manual |          172.0 |           510.1 |              2 |               2 |                         0 |           0.34 |
| `mv02` | agent  |          159.4 |           138.0 |             20 |               0 |                         0 |           1.15 |
| `mv03` | manual |          129.9 |           155.3 |              1 |               2 |                         0 |           0.84 |
| `mv04` | agent  |           87.3 |            65.4 |              0 |               0 |                         0 |           1.33 |
| `mv05` | manual |           83.0 |           132.1 |              1 |               1 |                         0 |           0.63 |
| `mv06` | agent  |           80.4 |           102.1 |              0 |               0 |                         0 |           0.79 |
| `mv07` | manual |           81.8 |            89.3 |              7 |               0 |                         0 |           0.92 |
| `mv08` | agent  |           93.9 |            70.4 |              1 |               0 |                         0 |           1.33 |
| `mv09` | manual |           90.3 |           144.2 |              0 |               0 |                         0 |           0.63 |
| `mv10` | agent  |          103.6 |            84.4 |              3 |               0 |                         0 |           1.23 |

- **Median of agent ÷ manual:** **0.88** (midpoint of the two middle exact ratios `0.8364` on `mv03` and `0.9163` on `mv07`: `0.8764`, rounded to `0.88`).
- **At most 0.5?** **No** (`0.88 > 0.5`). Only `mv01` (`0.34`) finished below `0.5`; six of ten requests were faster with the agent (including all five odd requests where manual ran first, median `0.63`), while four even requests where the agent ran first were slower (median across even requests `1.23`). Reported as measured; no request was rerun to improve its ratio.
- **Rain in `mv09`:** **Yes — the rain rule was exercised.** At run time (`2026-12-24 15:47–15:52` Vietnam time), the live Open-Meteo forecast for Fri Dec 25 still showed rain probability above 60% from 15:00 to 18:00. Both modes scheduled indoor stops during those hours and saved cleanly (`violationsBlocked: 0` in both; agent `90.3 s` vs manual `144.2 s`, `editsBeforeSave: 0`).

### Where the agent lost

The clearest loss is **`mv02`** (Sat Dec 26–Sun Dec 27, 2 days, 4 members, 2,400,000 VND total, no per-member caps): the agent took **159.4 s** (`durationMs: 159366`, `violationsBlocked: 20`, `editsBeforeSave: 0`) against **138.0 s** (`durationMs: 138018`, `violationsBlocked: 0`) in manual mode (`ratio 1.15`).

From the run's Loki log lines (`runId: f85aaf8e-037b-4c91-ae61-b9bb4da57542`, `traceId: f85aaf8e037b4c91ae61b9bb4da57542`, `sessionId: 157f09d2-bff7-4d4f-8d20-b7866afc9f23`):

```text
{"level":"info","time":"2026-12-24T08:00:21.870Z","service":"api","event":"plan_run.started","requestId":"cf9d63e1-0ce0-4281-ac34-9b9e5ba8ac8e","runId":"f85aaf8e-037b-4c91-ae61-b9bb4da57542","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","traceId":"f85aaf8e037b4c91ae61b9bb4da57542","dates":2,"members":4}
{"level":"info","time":"2026-12-24T08:01:04.264Z","service":"api","event":"plan_run.proposed","requestId":"cf9d63e1-0ce0-4281-ac34-9b9e5ba8ac8e","runId":"f85aaf8e-037b-4c91-ae61-b9bb4da57542","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","traceId":"f85aaf8e037b4c91ae61b9bb4da57542","toolCalls":4,"repairRounds":1,"durationMs":39121,"inputTokens":42822,"outputTokens":3751,"candidates":12}
{"level":"info","time":"2026-12-24T08:01:53.802Z","service":"api","event":"plan_run.built","requestId":"26f4b6c9-7f3a-490f-a9a3-efb19fb0625d","runId":"f85aaf8e-037b-4c91-ae61-b9bb4da57542","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","traceId":"f85aaf8e037b4c91ae61b9bb4da57542","toolCalls":11,"repairRounds":1,"durationMs":76757,"inputTokens":74376,"outputTokens":7364,"planId":"6e6be4f5-b2da-40ab-abde-26b5d3a74b90","stops":9,"violations":0}
{"level":"info","time":"2026-12-24T08:02:17.004Z","service":"api","event":"plan.saved","requestId":"47bee4bb-3849-4301-b5a1-3f0eb74d973c","runId":"f85aaf8e-037b-4c91-ae61-b9bb4da57542","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","traceId":"f85aaf8e037b4c91ae61b9bb4da57542","planId":"6e6be4f5-b2da-40ab-abde-26b5d3a74b90","stops":9}
```

Three factors explain why `mv02` (and the broader `0.88` median) missed the `≤ 0.5` target:

1. **Two-stage LLM and repair latency (`76.8 s` of model/tool time on `mv02`).** Stage 1 (`plan_run.proposed`) needed 1 repair round and **39.1 s** (`durationMs: 39121`, `toolCalls: 4`, `42,822` input / `3,751` output tokens) to produce 12 candidates. Stage 2 (`plan_run.built`) took another **37.6 s** (`durationMs: 76757` cumulative, `toolCalls: 11` of the 12-call cap, `74,376` input / `7,364` output tokens) while internal `validate_plan` checks blocked **20 violations** across the 2-day, 4-member, 9-stop draft before converging to `violations: 0`. (These runs ran on `114d340`, before PR #98 `a3649a5` switched Fireworks calls to streaming with a 10 s silence cut.)
2. **Form entry plus two mandatory confirmations (`82.6 s` of human time on `mv02`).** Because `mv02` ran agent-first on an unseen request, filling the trip form took `44.6 s` (`07:59:37.246Z → 08:00:21.870Z`), reviewing the 12 candidates at Confirmation 1 took `~12 s`, and checking the 9-stop draft before Confirmation 2 took `22.8 s` (`08:01:53.802Z → 08:02:16.612Z`). Across all ten runs, the two LLM stages plus both confirmations imposed an `80–172 s` floor even when `editsBeforeSave` was `0`.
3. **Order and schedule-size asymmetry when manual ran second.** On all four requests where the agent lost (`mv02` `1.15`, `mv04` `1.33`, `mv08` `1.33`, `mv10` `1.23`), the agent ran **first** and built fuller multi-stop schedules (e.g., 9 stops on `mv02`), whereas the user ran manual mode immediately afterward with the request already understood and selected fewer, simpler stops that satisfied the validator on the first check (`violationsBlocked: 0` in all four manual runs, taking `65–138 s`). By contrast, on all five odd requests where manual ran first (`mv01`, `mv03`, `mv05`, `mv07`, `mv09`), the agent was faster every time (median `0.63`).

## 4. Raw event lines

The `plan_session.opened` and `plan_session.saved` lines of each run, pasted verbatim from Grafana Cloud Loki (`grafanacloud-tmimailsender-logs`). Sessions are listed in the order they were run; any abandoned session (from reloading or reopening a page before starting) is listed with its reason.

### `mv01`

Abandoned manual sessions (initial orientation and page reloads on the first manual screen before starting the timed run):

```text
{"level":"info","time":"2026-12-24T07:27:03.386Z","service":"api","event":"plan_session.opened","requestId":"71ae8b26-371d-4dba-8bc6-cf8f8c5f646e","sessionId":"b13d37b3-4c21-49f8-90d3-34b5e42e1b6d","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","mode":"manual","openedAt":"2026-12-24T07:27:03.087Z"}
{"level":"info","time":"2026-12-24T07:27:36.488Z","service":"api","event":"plan_session.opened","requestId":"e2368379-c3c8-4502-a9bc-ad9de09a2106","sessionId":"a287b2d0-b7dc-460d-8195-cd31cbd6e57b","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","mode":"manual","openedAt":"2026-12-24T07:27:36.019Z"}
```

Manual:

```text
{"level":"info","time":"2026-12-24T07:29:52.803Z","service":"api","event":"plan_session.opened","requestId":"872f32f3-89fb-4dd9-b7df-98854c105406","sessionId":"b5aac094-76cf-46b8-946d-82a7e78079cb","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","mode":"manual","openedAt":"2026-12-24T07:29:52.603Z"}
{"level":"info","time":"2026-12-24T07:38:23.120Z","service":"api","event":"plan_session.saved","requestId":"467ae1b5-c9df-4b63-8d32-c0d1f83632bb","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","sessionId":"b5aac094-76cf-46b8-946d-82a7e78079cb","mode":"manual","planId":"77df2209-ec6b-4ebd-98f8-2ef9497feb30","openedAt":"2026-12-24T07:29:52.603Z","savedAt":"2026-12-24T07:38:22.726Z","durationMs":510123,"editsBeforeSave":0,"violationsBlocked":2}
```

Agent:

```text
{"level":"info","time":"2026-12-24T07:38:39.053Z","service":"api","event":"plan_session.opened","requestId":"1215984d-4d5f-499d-82f8-ea1797a58078","sessionId":"c3edfd9a-70d5-49d2-81a9-705e4a363b3a","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","mode":"agent","openedAt":"2026-12-24T07:38:38.377Z"}
{"level":"info","time":"2026-12-24T07:41:30.728Z","service":"api","event":"plan_session.saved","requestId":"c7cdbde7-0fc1-4747-a390-7ad1b834f652","runId":"5a8662d3-cd8d-4216-bf62-7eff520e32f4","groupId":"4dfde57d-cb41-43cf-9b75-11c647e7bf52","traceId":"5a8662d3cd8d4216bf627eff520e32f4","sessionId":"c3edfd9a-70d5-49d2-81a9-705e4a363b3a","mode":"agent","planId":"ed166b34-3de2-4bd3-aed1-93e418f7da2e","openedAt":"2026-12-24T07:38:38.377Z","savedAt":"2026-12-24T07:41:30.331Z","durationMs":171954,"editsBeforeSave":0,"violationsBlocked":2}
```

### `mv02`

Agent:

```text
{"level":"info","time":"2026-12-24T07:59:37.445Z","service":"api","event":"plan_session.opened","requestId":"ae53fc8e-f597-49c4-9d4c-937ff71ad8bb","sessionId":"157f09d2-bff7-4d4f-8d20-b7866afc9f23","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","mode":"agent","openedAt":"2026-12-24T07:59:37.246Z"}
{"level":"info","time":"2026-12-24T08:02:17.004Z","service":"api","event":"plan_session.saved","requestId":"47bee4bb-3849-4301-b5a1-3f0eb74d973c","runId":"f85aaf8e-037b-4c91-ae61-b9bb4da57542","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","traceId":"f85aaf8e037b4c91ae61b9bb4da57542","sessionId":"157f09d2-bff7-4d4f-8d20-b7866afc9f23","mode":"agent","planId":"6e6be4f5-b2da-40ab-abde-26b5d3a74b90","openedAt":"2026-12-24T07:59:37.246Z","savedAt":"2026-12-24T08:02:16.612Z","durationMs":159366,"editsBeforeSave":0,"violationsBlocked":20}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:02:22.027Z","service":"api","event":"plan_session.opened","requestId":"e3c8f95f-f632-4b2b-8e5c-981d7140dd61","sessionId":"48e78f4c-a95b-4e03-9f6c-e4f130f4016f","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","mode":"manual","openedAt":"2026-12-24T08:02:21.828Z"}
{"level":"info","time":"2026-12-24T08:04:40.239Z","service":"api","event":"plan_session.saved","requestId":"3a6e0643-d312-4985-88d9-2538729b3182","groupId":"69da2a54-ad71-4183-9574-f333c8d19528","sessionId":"48e78f4c-a95b-4e03-9f6c-e4f130f4016f","mode":"manual","planId":"452c3d0e-45f7-4bd3-860d-e37ef1d6485d","openedAt":"2026-12-24T08:02:21.828Z","savedAt":"2026-12-24T08:04:39.846Z","durationMs":138018,"editsBeforeSave":0,"violationsBlocked":0}
```

### `mv03`

Manual:

```text
{"level":"info","time":"2026-12-24T08:08:02.317Z","service":"api","event":"plan_session.opened","requestId":"5313df08-6ff6-4d5d-9b3d-dd9ed28c3e46","sessionId":"089f6dca-96b7-4eb4-9901-4f86363dd7ab","groupId":"bc255b18-8553-4c92-8250-ef15a8cbb8c8","mode":"manual","openedAt":"2026-12-24T08:08:02.116Z"}
{"level":"info","time":"2026-12-24T08:10:37.780Z","service":"api","event":"plan_session.saved","requestId":"c8dddd1e-21ae-4c56-861b-5e13869322ef","groupId":"bc255b18-8553-4c92-8250-ef15a8cbb8c8","sessionId":"089f6dca-96b7-4eb4-9901-4f86363dd7ab","mode":"manual","planId":"ab4b4bff-c564-4227-b036-0a0ba778ce19","openedAt":"2026-12-24T08:08:02.116Z","savedAt":"2026-12-24T08:10:37.389Z","durationMs":155273,"editsBeforeSave":0,"violationsBlocked":2}
```

Agent:

```text
{"level":"info","time":"2026-12-24T08:10:53.225Z","service":"api","event":"plan_session.opened","requestId":"4362974d-d3df-43fd-9d31-153fa205e326","sessionId":"38f2a3ca-e4bc-443f-8dfd-6d21e69aded5","groupId":"bc255b18-8553-4c92-8250-ef15a8cbb8c8","mode":"agent","openedAt":"2026-12-24T08:10:53.026Z"}
{"level":"info","time":"2026-12-24T08:13:03.297Z","service":"api","event":"plan_session.saved","requestId":"23b8ac67-f06c-4df1-a38f-291e823522b6","runId":"9e9f548d-a3ed-419d-a43c-35823955c977","groupId":"bc255b18-8553-4c92-8250-ef15a8cbb8c8","traceId":"9e9f548da3ed419da43c35823955c977","sessionId":"38f2a3ca-e4bc-443f-8dfd-6d21e69aded5","mode":"agent","planId":"33c8ff36-7c4f-4042-b8a1-427370804e80","openedAt":"2026-12-24T08:10:53.026Z","savedAt":"2026-12-24T08:13:02.903Z","durationMs":129877,"editsBeforeSave":0,"violationsBlocked":1}
```

### `mv04`

Agent:

```text
{"level":"info","time":"2026-12-24T08:17:45.993Z","service":"api","event":"plan_session.opened","requestId":"69c37794-338f-4a06-9a59-7811a4724430","sessionId":"b9d54e9e-d5a0-4ef4-86f2-7f184c11a6ef","groupId":"84cd3e2f-d60b-45df-bfb6-65c707751cfe","mode":"agent","openedAt":"2026-12-24T08:17:45.795Z"}
{"level":"info","time":"2026-12-24T08:19:13.576Z","service":"api","event":"plan_session.saved","requestId":"0fdec237-98a7-4a8d-9e5b-ab1e640912a2","runId":"2ec9f271-7342-4303-a6bb-e6448b1071dc","groupId":"84cd3e2f-d60b-45df-bfb6-65c707751cfe","traceId":"2ec9f27173424303a6bbe6448b1071dc","sessionId":"b9d54e9e-d5a0-4ef4-86f2-7f184c11a6ef","mode":"agent","planId":"713aff65-d5a5-43c5-a37e-354505fafa02","openedAt":"2026-12-24T08:17:45.795Z","savedAt":"2026-12-24T08:19:13.053Z","durationMs":87258,"editsBeforeSave":0,"violationsBlocked":0}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:19:20.148Z","service":"api","event":"plan_session.opened","requestId":"0c432f2e-b974-4ae1-afeb-2d3ba7bd8b3d","sessionId":"ae54376c-ad27-4e91-81d0-ae7228e4b6a8","groupId":"84cd3e2f-d60b-45df-bfb6-65c707751cfe","mode":"manual","openedAt":"2026-12-24T08:19:19.950Z"}
{"level":"info","time":"2026-12-24T08:20:25.787Z","service":"api","event":"plan_session.saved","requestId":"dd13c8a5-455b-4929-a4c4-ee91da05a70f","groupId":"84cd3e2f-d60b-45df-bfb6-65c707751cfe","sessionId":"ae54376c-ad27-4e91-81d0-ae7228e4b6a8","mode":"manual","planId":"ac4765a3-5fe7-4b14-a77f-861a9a072ace","openedAt":"2026-12-24T08:19:19.950Z","savedAt":"2026-12-24T08:20:25.393Z","durationMs":65443,"editsBeforeSave":0,"violationsBlocked":0}
```

### `mv05`

Manual:

```text
{"level":"info","time":"2026-12-24T08:25:56.536Z","service":"api","event":"plan_session.opened","requestId":"bb26442b-0c53-4f16-9bbb-9aa73d79dd61","sessionId":"87a0cbab-62f2-4901-b93f-0ddba13220a6","groupId":"b7d615c8-b7aa-47e8-aa14-2bfad2f143b9","mode":"manual","openedAt":"2026-12-24T08:25:56.155Z"}
{"level":"info","time":"2026-12-24T08:28:08.634Z","service":"api","event":"plan_session.saved","requestId":"0e669d95-38cf-40e5-80ef-b1be50c357fd","groupId":"b7d615c8-b7aa-47e8-aa14-2bfad2f143b9","sessionId":"87a0cbab-62f2-4901-b93f-0ddba13220a6","mode":"manual","planId":"cf484837-d72d-4247-856e-74d73d8531bf","openedAt":"2026-12-24T08:25:56.155Z","savedAt":"2026-12-24T08:28:08.242Z","durationMs":132087,"editsBeforeSave":0,"violationsBlocked":1}
```

Agent:

```text
{"level":"info","time":"2026-12-24T08:28:18.859Z","service":"api","event":"plan_session.opened","requestId":"1e9672fb-68f3-4a84-8789-474c315f4dee","sessionId":"25df5d92-9d4d-444e-afd0-a219ba7c3126","groupId":"b7d615c8-b7aa-47e8-aa14-2bfad2f143b9","mode":"agent","openedAt":"2026-12-24T08:28:18.660Z"}
{"level":"info","time":"2026-12-24T08:29:42.072Z","service":"api","event":"plan_session.saved","requestId":"b50b1e05-f29d-4c7c-a9e8-45934e7241b2","runId":"7a08dc45-a37a-45b5-8d37-17ac2b7a7dd0","groupId":"b7d615c8-b7aa-47e8-aa14-2bfad2f143b9","traceId":"7a08dc45a37a45b58d3717ac2b7a7dd0","sessionId":"25df5d92-9d4d-444e-afd0-a219ba7c3126","mode":"agent","planId":"c03a53e5-4a47-428e-b6df-7a6f664c4d12","openedAt":"2026-12-24T08:28:18.660Z","savedAt":"2026-12-24T08:29:41.682Z","durationMs":83022,"editsBeforeSave":0,"violationsBlocked":1}
```

### `mv06`

Agent:

```text
{"level":"info","time":"2026-12-24T08:32:03.639Z","service":"api","event":"plan_session.opened","requestId":"37fbc86d-d683-476c-9e8b-e0371e32bdbc","sessionId":"3831ff0f-1f28-4514-b46d-b495d8dc8062","groupId":"ae31eacd-10b6-4aab-bfe7-e966e4cbb940","mode":"agent","openedAt":"2026-12-24T08:32:03.440Z"}
{"level":"info","time":"2026-12-24T08:33:24.229Z","service":"api","event":"plan_session.saved","requestId":"347243a2-a3bd-45f0-bb34-cf74f7553e8d","runId":"2fb314f9-4d7a-4ce1-9e5b-55d506f26a42","groupId":"ae31eacd-10b6-4aab-bfe7-e966e4cbb940","traceId":"2fb314f94d7a4ce19e5b55d506f26a42","sessionId":"3831ff0f-1f28-4514-b46d-b495d8dc8062","mode":"agent","planId":"51fa4e84-5bdf-47a1-98c7-ab69c0400d4e","openedAt":"2026-12-24T08:32:03.440Z","savedAt":"2026-12-24T08:33:23.837Z","durationMs":80397,"editsBeforeSave":0,"violationsBlocked":0}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:33:29.645Z","service":"api","event":"plan_session.opened","requestId":"8b2e9d5b-d701-4848-a80b-9530ca0798ee","sessionId":"66dd2cd6-40cb-4ba1-96da-7f0bbcf10332","groupId":"ae31eacd-10b6-4aab-bfe7-e966e4cbb940","mode":"manual","openedAt":"2026-12-24T08:33:29.448Z"}
{"level":"info","time":"2026-12-24T08:35:11.977Z","service":"api","event":"plan_session.saved","requestId":"ee52b974-d896-4869-af9d-29e03f16a1c8","groupId":"ae31eacd-10b6-4aab-bfe7-e966e4cbb940","sessionId":"66dd2cd6-40cb-4ba1-96da-7f0bbcf10332","mode":"manual","planId":"d60296f6-3eed-436b-abe2-7d7070573011","openedAt":"2026-12-24T08:33:29.448Z","savedAt":"2026-12-24T08:35:11.583Z","durationMs":102135,"editsBeforeSave":0,"violationsBlocked":0}
```

### `mv07`

Abandoned manual session (reopened the manual planning page before starting the timed run):

```text
{"level":"info","time":"2026-12-24T08:37:17.852Z","service":"api","event":"plan_session.opened","requestId":"46c24c28-ed49-4783-8c4f-b6f94abc5848","sessionId":"fa54c9b3-c514-4653-99e6-1e352d504a21","groupId":"61ed55e4-2eed-4408-8d5b-36301af2da0c","mode":"manual","openedAt":"2026-12-24T08:37:17.653Z"}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:37:53.624Z","service":"api","event":"plan_session.opened","requestId":"9bc10807-481e-4fae-b6cd-e05bde5f092f","sessionId":"88e04b76-7639-4467-888e-0b4e3b3ac91d","groupId":"61ed55e4-2eed-4408-8d5b-36301af2da0c","mode":"manual","openedAt":"2026-12-24T08:37:53.395Z"}
{"level":"info","time":"2026-12-24T08:39:24.496Z","service":"api","event":"plan_session.saved","requestId":"f24c5b9a-e695-45c1-aca2-a2569546fcda","groupId":"61ed55e4-2eed-4408-8d5b-36301af2da0c","sessionId":"88e04b76-7639-4467-888e-0b4e3b3ac91d","mode":"manual","planId":"8e6924b1-52bb-49dc-b65c-12d3d74ddfef","openedAt":"2026-12-24T08:37:53.395Z","savedAt":"2026-12-24T08:39:22.711Z","durationMs":89316,"editsBeforeSave":0,"violationsBlocked":0}
```

Agent:

```text
{"level":"info","time":"2026-12-24T08:39:39.061Z","service":"api","event":"plan_session.opened","requestId":"7fe3034f-fe61-4545-b5dd-adf9129ddc2c","sessionId":"e4fc72e4-0e7a-4880-9d09-ab9b8a070b8f","groupId":"61ed55e4-2eed-4408-8d5b-36301af2da0c","mode":"agent","openedAt":"2026-12-24T08:39:38.862Z"}
{"level":"info","time":"2026-12-24T08:41:02.106Z","service":"api","event":"plan_session.saved","requestId":"2564e349-5086-4ff6-ba4c-03c0068a9254","runId":"9e1cfe0f-c7e6-45be-bd51-6e7a12fc5442","groupId":"61ed55e4-2eed-4408-8d5b-36301af2da0c","traceId":"9e1cfe0fc7e645bebd516e7a12fc5442","sessionId":"e4fc72e4-0e7a-4880-9d09-ab9b8a070b8f","mode":"agent","planId":"47f507f8-dc69-4444-926a-b14565dc93e7","openedAt":"2026-12-24T08:39:38.862Z","savedAt":"2026-12-24T08:41:00.699Z","durationMs":81837,"editsBeforeSave":0,"violationsBlocked":7}
```

### `mv08`

Agent:

```text
{"level":"info","time":"2026-12-24T08:42:45.024Z","service":"api","event":"plan_session.opened","requestId":"1eb1ac84-9bf4-4856-b4c1-e2ff0c8118ef","sessionId":"06c37fca-9970-4c84-ad59-9a6d96213dad","groupId":"31310ca5-ac01-4253-b2f9-b599dd997fe2","mode":"agent","openedAt":"2026-12-24T08:42:44.825Z"}
{"level":"info","time":"2026-12-24T08:44:19.241Z","service":"api","event":"plan_session.saved","requestId":"dce98c88-6f22-4c07-a1fb-a9ace8cb51b4","runId":"3eb7ca11-ea2e-48f2-a265-6d36c863c443","groupId":"31310ca5-ac01-4253-b2f9-b599dd997fe2","traceId":"3eb7ca11ea2e48f2a2656d36c863c443","sessionId":"06c37fca-9970-4c84-ad59-9a6d96213dad","mode":"agent","planId":"8e616b9d-2bf7-4d94-aa46-5b603af4a007","openedAt":"2026-12-24T08:42:44.825Z","savedAt":"2026-12-24T08:44:18.744Z","durationMs":93919,"editsBeforeSave":0,"violationsBlocked":1}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:44:27.174Z","service":"api","event":"plan_session.opened","requestId":"3074137e-15c0-4150-a4c0-773241c1349f","sessionId":"3e74a6a8-f3ae-497f-b9e2-dd69baa25023","groupId":"31310ca5-ac01-4253-b2f9-b599dd997fe2","mode":"manual","openedAt":"2026-12-24T08:44:26.975Z"}
{"level":"info","time":"2026-12-24T08:45:37.787Z","service":"api","event":"plan_session.saved","requestId":"d3ca720d-7e4d-4e1c-b2bd-4d5303a4f8fc","groupId":"31310ca5-ac01-4253-b2f9-b599dd997fe2","sessionId":"3e74a6a8-f3ae-497f-b9e2-dd69baa25023","mode":"manual","planId":"d1a6789f-1563-465e-8b30-bab64dcb8541","openedAt":"2026-12-24T08:44:26.975Z","savedAt":"2026-12-24T08:45:37.371Z","durationMs":70396,"editsBeforeSave":0,"violationsBlocked":0}
```

### `mv09`

Manual:

```text
{"level":"info","time":"2026-12-24T08:47:32.955Z","service":"api","event":"plan_session.opened","requestId":"35563be4-86b7-4c18-b768-7448cd800b46","sessionId":"ac98746e-4069-42cf-899b-a752c7976f3f","groupId":"8811a920-a660-4b1f-b831-9bae6e623fc0","mode":"manual","openedAt":"2026-12-24T08:47:32.754Z"}
{"level":"info","time":"2026-12-24T08:49:57.319Z","service":"api","event":"plan_session.saved","requestId":"dbd71519-8920-406e-9aa4-47d29d9956a7","groupId":"8811a920-a660-4b1f-b831-9bae6e623fc0","sessionId":"ac98746e-4069-42cf-899b-a752c7976f3f","mode":"manual","planId":"cf347314-c09c-4861-8f8b-f4948a693214","openedAt":"2026-12-24T08:47:32.754Z","savedAt":"2026-12-24T08:49:56.927Z","durationMs":144173,"editsBeforeSave":0,"violationsBlocked":0}
```

Agent:

```text
{"level":"info","time":"2026-12-24T08:50:08.275Z","service":"api","event":"plan_session.opened","requestId":"3e93474a-729d-4b90-96a2-bb47bd99e220","sessionId":"4a84ebc7-eb92-4758-840c-bd5b2f9b150a","groupId":"8811a920-a660-4b1f-b831-9bae6e623fc0","mode":"agent","openedAt":"2026-12-24T08:50:08.051Z"}
{"level":"info","time":"2026-12-24T08:51:38.717Z","service":"api","event":"plan_session.saved","requestId":"ba97c274-15db-42ea-9beb-0a759259f498","runId":"8be434f9-5608-4dcd-bef7-003594dfa106","groupId":"8811a920-a660-4b1f-b831-9bae6e623fc0","traceId":"8be434f956084dcdbef7003594dfa106","sessionId":"4a84ebc7-eb92-4758-840c-bd5b2f9b150a","mode":"agent","planId":"293d7e09-2f73-4794-87b2-a31231ace54a","openedAt":"2026-12-24T08:50:08.051Z","savedAt":"2026-12-24T08:51:38.325Z","durationMs":90274,"editsBeforeSave":0,"violationsBlocked":0}
```

### `mv10`

Agent:

```text
{"level":"info","time":"2026-12-24T08:53:31.627Z","service":"api","event":"plan_session.opened","requestId":"96e8932a-0bb5-4c24-aba1-8525e005a3f1","sessionId":"34477c04-4029-43bb-894c-dec6c9307667","groupId":"c3e67420-7adc-439c-8262-b0d5dc4e494a","mode":"agent","openedAt":"2026-12-24T08:53:31.304Z"}
{"level":"info","time":"2026-12-24T08:55:15.281Z","service":"api","event":"plan_session.saved","requestId":"b0e17f1e-2ffe-4360-992c-5c3ac4c3c9da","runId":"96bee491-1016-4b59-a5af-97c647af39f9","groupId":"c3e67420-7adc-439c-8262-b0d5dc4e494a","traceId":"96bee49110164b59a5af97c647af39f9","sessionId":"34477c04-4029-43bb-894c-dec6c9307667","mode":"agent","planId":"ca5831be-2a47-41ae-a44d-5cffc825abf7","openedAt":"2026-12-24T08:53:31.304Z","savedAt":"2026-12-24T08:55:14.890Z","durationMs":103586,"editsBeforeSave":0,"violationsBlocked":3}
```

Manual:

```text
{"level":"info","time":"2026-12-24T08:55:20.261Z","service":"api","event":"plan_session.opened","requestId":"fb6af351-8027-4b3d-babc-92af8e0fb78c","sessionId":"71cf126e-3591-4d30-92c6-72a5d85c7bd6","groupId":"c3e67420-7adc-439c-8262-b0d5dc4e494a","mode":"manual","openedAt":"2026-12-24T08:55:20.059Z"}
{"level":"info","time":"2026-12-24T08:56:44.869Z","service":"api","event":"plan_session.saved","requestId":"b2efbef0-ccfe-4a12-932d-cff29e9d6b9c","groupId":"c3e67420-7adc-439c-8262-b0d5dc4e494a","sessionId":"71cf126e-3591-4d30-92c6-72a5d85c7bd6","mode":"manual","planId":"cffa95be-4430-4a82-922d-7cab279e9312","openedAt":"2026-12-24T08:55:20.059Z","savedAt":"2026-12-24T08:56:44.477Z","durationMs":84418,"editsBeforeSave":0,"violationsBlocked":0}
```
