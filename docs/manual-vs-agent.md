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

_To be filled from Loki after the runs._

Times in seconds, from `durationMs`. "Edits" is `editsBeforeSave` of the agent's draft (manual plans are not counted). "Blocked" is `violationsBlocked`.

| Id     | First  | Agent time (s) | Manual time (s) | Blocked, agent | Blocked, manual | Edits before Save (agent) | Agent ÷ manual |
| ------ | ------ | -------------: | --------------: | -------------: | --------------: | ------------------------: | -------------: |
| `mv01` | manual |              … |               … |              … |               … |                         … |              … |
| `mv02` | agent  |              … |               … |              … |               … |                         … |              … |
| `mv03` | manual |              … |               … |              … |               … |                         … |              … |
| `mv04` | agent  |              … |               … |              … |               … |                         … |              … |
| `mv05` | manual |              … |               … |              … |               … |                         … |              … |
| `mv06` | agent  |              … |               … |              … |               … |                         … |              … |
| `mv07` | manual |              … |               … |              … |               … |                         … |              … |
| `mv08` | agent  |              … |               … |              … |               … |                         … |              … |
| `mv09` | manual |              … |               … |              … |               … |                         … |              … |
| `mv10` | agent  |              … |               … |              … |               … |                         … |              … |

- **Median of agent ÷ manual:** …
- **At most 0.5?** … (yes / no). A miss is reported as measured; we do not rerun a request to improve its ratio.
- **Rain in `mv09`:** … (whether the run-time forecast still had hours above 60%, and what each mode did with outdoor places in them).

### Where the agent lost

_At least one request where the agent was slower than half the manual time, or needed edits before Save, and why, from its run's log lines and trace._

…

## 4. Raw event lines

_The `plan_session.opened` and `plan_session.saved` lines of each run, pasted from Loki as they are._

### `mv01`

Manual:

```text
…
```

Agent:

```text
…
```

### `mv02`

Agent:

```text
…
```

Manual:

```text
…
```

### `mv03`

Manual:

```text
…
```

Agent:

```text
…
```

### `mv04`

Agent:

```text
…
```

Manual:

```text
…
```

### `mv05`

Manual:

```text
…
```

Agent:

```text
…
```

### `mv06`

Agent:

```text
…
```

Manual:

```text
…
```

### `mv07`

Manual:

```text
…
```

Agent:

```text
…
```

### `mv08`

Agent:

```text
…
```

Manual:

```text
…
```

### `mv09`

Manual:

```text
…
```

Agent:

```text
…
```

### `mv10`

Agent:

```text
…
```

Manual:

```text
…
```
