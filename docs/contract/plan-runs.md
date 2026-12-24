# Plan runs & plans API: contract, version 1

Endpoints for the two-confirmation agent planning flow, manual mode (an empty draft planned by hand, §9), manual draft editing, editing a saved plan together (§6), backend validation on Save, and group plan visibility.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules & additional problem types

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`).

**Exception to unknown-field handling for schedules:** schedules sent to `PUT /v1/plans/{planId}` are parsed with the strict schedule schema (`apps/api/src/domain/schedule.schema.ts`), so unknown keys — including any money field such as `costVnd` or `totalVnd` — are rejected with `400 validation`.

**Additional `/v1` problem slugs** (additive to `spending-cap.md` §3):

| Slug                     | Status | Title                        | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run-already-confirmed`  | 409    | Run already confirmed        | `POST /v1/plan-runs/{runId}/confirm` is called on a run whose `stage` is not `PROPOSED` (e.g. `PROPOSING`, `BUILDING`, or `BUILT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `plan-already-saved`     | 409    | Plan already saved           | No longer sent. `PUT /v1/plans/{planId}` sent it on a `SAVED` plan until group members could edit saved plans (§6, D17); the slug stays reserved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `version-mismatch`       | 412    | Plan changed since read      | `PUT /v1/plans/{planId}` is sent with an `If-Match` that is not the plan's current version (§6), or the plan is written by someone else while `POST /v1/plans/{planId}/save` checks it (§7 step 5). Nothing is written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `precondition-required`  | 428    | Version required             | `PUT /v1/plans/{planId}` on a `SAVED` plan is sent with no `If-Match`, or with `If-Match: *` (§6). Nothing is written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `plan-validation-failed` | 422    | Plan violates rules          | `POST /v1/plans/{planId}/save`, or `PUT /v1/plans/{planId}` on a `SAVED` plan (§6), fails schema validation, any of the eight validator rules, or the empty-plan check (`no-stops`, §7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `model-unavailable`      | 503    | Planning service unavailable | The model service did not answer usably during `POST /v1/groups/{groupId}/plan-runs` or `POST /v1/plan-runs/{runId}/confirm`: rate limited, a server error, no answer, or an answer that could not be read. No plan is created, and the request can be retried later (§4, §5). Any other failure of the model service, such as a refused key, is `500 internal`. `detail` never quotes the model service's answer                                                                                                                                                                                                                                                                                                                                                                                              |
| `weather-unavailable`    | 503    | Weather service unavailable  | The weather service did not answer usably when the backend needed the forecast: Stage 2's own read during `POST /v1/plan-runs/{runId}/confirm` (§5), or the read for rule `rain` during `PUT /v1/plans/{planId}` (§6) or `POST /v1/plans/{planId}/save` (§7): rate limited, a server error, no answer within 10 s, or an answer that could not be read. Nothing is created or changed, and the request can be retried later. Any other failure of the weather service, such as another 4xx, is `500 internal`. A draft is never built, previewed or saved as if there were no rain. `detail` never quotes the weather service's answer. A failed weather read inside the agent's `get_weather` or `validate_plan` tool is not this error: the call is logged as failed, the model is told, and the run goes on |

On `plan-validation-failed`, `errors[]` contains one entry per violation found:

```json
{
  "type": "https://ai-travel-planner.example/problems/plan-validation-failed",
  "title": "Plan violates rules",
  "status": 422,
  "detail": "Plan failed 2 validation rules",
  "errors": [
    { "rule": "closed", "pointer": "/stops/0", "stopIndex": 0, "detail": "p002 is closed on Mon" },
    {
      "rule": "over-member-cap",
      "pointer": "/stops",
      "member": "m1",
      "detail": "m1 spends 750000 VND, above lowest cap 600000 VND"
    }
  ]
}
```

On `version-mismatch`, the body names the version the plan has now and who wrote it, so the client can reload and re-apply its change (§6):

```json
{
  "type": "https://ai-travel-planner.example/problems/version-mismatch",
  "title": "Plan changed since read",
  "status": 412,
  "detail": "The plan is at version 4, not version 3",
  "currentVersion": 4,
  "updatedByLabel": "Lan",
  "updatedAt": "2026-12-24T07:02:11.000Z"
}
```

`currentVersion`, `updatedByLabel` and `updatedAt` are those of the stored plan (§3). `detail` never holds a name.

Valid `rule` values for Save (`POST /v1/plans/{planId}/save`) and preview (`PUT /v1/plans/{planId}`) are: `schema`, `unknown-place`, `not-candidate`, `unknown-item`, `closed`, `travel-time`, `over-member-cap`, `over-group-total`, `rain`, `missing-ticket`, `no-item`, and, on Save and on a `PUT` of a `SAVED` plan only, `no-stops` when the schedule has no stop at all (§7) (provisional names; aligned with `eval.mjs` if the eval kit names them differently, in a separate contract commit).

**`travel-time`**: stops in time order (date, then start, ties in schedule order); the gap before each stop must be at least the motorbike minutes from the previous stop's place to its place, looked up by direction. A gap equal to the travel time passes; overlapping stops, or a pair with no known time, are violations. Each date also starts at the run's `start` at `dayStart` (the eval's `TRAVEL_TIME`, `eval/README.md`). When `start` is a `placeId`, the first stop of each date (the earliest start on that date, ties in schedule order) is checked from it: the gap from `dayStart` to that stop's start must be at least the motorbike minutes from the start to its place, and no known time is a violation. That violation's `stopIndex` is that first stop, and its `detail` names the start. The leg from the start is not checked when that first stop starts before `dayStart` (on an agent draft that is `outside-request`), or when its place is unknown. When `start` is `lat`/`lon`, the matrix has no time from a point, so the leg from the start is not checked (D8). PUT and Save check this against the stored `start` and `dayStart` of the plan's run, or of the manual plan (§9).

**`missing-ticket`** is our own sixth rule, on top of the brief's five. At a stop whose place has a ticket price above `0` (`ticket_price_vnd` in `data/`), every label in the plan's `memberMap` (§2) must have at least one item of kind `ticket` from that place. When the place sells no `ticket` item (the pottery workshops p059–p062 sell their session as `service`), any item from that place counts. A ticket priced `0`, such as a free student ticket, counts. Each member without one is one violation, with `stopIndex` and `member`. Why: spending is the sum of the items chosen, and the ticket price is never added on top (`data/README.md`, "Lưu ý khi tính tiền"), so a member with no ticket at a ticketed place would make the plan cost less than the day really does. Members who joined after the run started are in the plan's `memberMap` and are checked like everyone else (§2).

**`no-item`** is our own seventh rule, the eval's `NO_ITEM` (`eval/README.md`). The README asks it at a place with no ticket; with the product owners' data the eval's loader reads every place that way (`ticketPrice: 0`, since every ticket is a menu item), so `NO_ITEM` applies at every stop, as `no-item` does. At every stop whose place is known, ticketed or not, every label in the plan's `memberMap` (§2) must have at least one item from that place. An item priced `0`, such as a free entry ("Vào cửa", 0 VND), counts. An item that is unknown or belongs to another place does not count (it is `unknown-item`). Each member without one is one violation, with `stopIndex` and `member`. At a ticketed place, `missing-ticket` still asks that one of those items be a ticket, so a member with no item there is one `missing-ticket` and one `no-item`. At a ticketed place that sells no `ticket` item, where any item is the entry, the two rules ask the same, so a member with no item there is also reported under both. A member whose only items are unknown is `unknown-item` and `no-item`. A stop whose place is unknown is not checked (`unknown-place` is its only violation). Why: spending is the sum of the items chosen, so a member who chooses nothing at a stop would make the plan look cheaper than the day really is, by leaving their spending there out. Members who joined after the run started are in the plan's `memberMap` and are checked like everyone else (§2).

**`not-candidate`** is our own eighth rule, the eval's `PLACE_NOT_CANDIDATE` (`eval/README.md`). At every stop whose place is known, the place must be a candidate (`isCandidate`, `places.md`, "Candidate rule": at least one opening period in the week and at least one menu item). A stop at a place that is not one is one violation, with `stopIndex`, and its `detail` names the place (`p902 is not a candidate: no opening period or no menu item`). The stop's other rules still run, each its own entry, as the eval still checks `CLOSED` and `RAIN` there: a place with no opening period is also `closed`, and at a place with no menu item every member is also `no-item`. A stop whose place is unknown is `unknown-place` only. The eval also refuses a place whose ticket price is unknown; `ticketPriceVnd` is required when the catalog loads, so no such place is served. A place whose every weekday is `[]` is not a candidate here, and the eval refuses it as `CLOSED`, so neither accepts it. Why: the agent's tools never offer such a place, but a hand edit, or an id the model writes that happens to exist, can put one in a schedule. With no opening period the stop can never be visited, and with no menu item no member can choose one, so the plan's spending there cannot be known.

On the draft returned by `POST /v1/plan-runs/{runId}/confirm`, `plan.violations[]` may additionally contain `pin-missing` (a pinned place is absent from the agent's draft), `removed-present` (a removed place still appears in the agent's draft), `no-stops` (a date of the run's `dates` has no stop, the eval's `EMPTY_DAY`) or `outside-request` (a stop on a date not in the run's `dates`, or starting before `dayStart` or ending after `dayEnd`) when the agent exhausts its repair rounds or limits. `PUT` and `Save` never check these four per date, because the user may edit the schedule by hand; Save only refuses a schedule with no stop at all (§7). For `no-stops`, a date has a stop when a stop on that date starts before `24:00`. A stop from `24:00` on keeps the evening's date in our schedules, but the eval reads it on the next date, so it fills neither date. That is never looser than the eval, and one evening's late stop never stands in for the next day. Each requested date with no such stop is one violation, with no `stopIndex`, and its `detail` names the date (`no stop on 2026-12-13 before 24:00`). A draft with no stop at all is one violation for each requested date, as the eval's `EMPTY_DAY` counts it. Why: the agent keeps the draft with the fewest violations, so an empty draft must never count as fewer than a draft that fills some of the dates.

## 2. Privacy & draft isolation rule

- **Members are labelled `m1`, `m2`, …, and a plan's labels follow the group's current members.** When `POST /v1/groups/{groupId}/plan-runs` starts, the server sorts the group's current members by `userId` ascending, assigns `m1`, `m2`, …, and stores that `memberMap` (`[{ "label": "m1", "userId": "<uuid>" }]`) on the run (`agent_runs.member_map`). A plan built from the run starts with a copy of the run's `memberMap` and keeps its own. A manual plan (§9) starts with the group's members when it is created, sorted the same way. Each time the plan is read, edited or saved, its `memberMap` is reconciled with the members the group has at that moment:
  - A member still in the group keeps their label. Labels never shift, so items are never charged to the wrong person.
  - A member who joined after the map was made is added after the others, in `userId` ascending order, with the next free labels: one more than the highest label number held in the `memberMap` or in the schedule's `items`. A label that still holds items is never given to someone else.
  - A member who left the group is dropped. Items still held under that label are refused: `PUT` answers `400 validation` (§6) and Save answers `422 plan-validation-failed` with rule `schema` (§7), until the creator removes them.

  Every rule that reads the plan's members (`missing-ticket`, `no-item`, `over-member-cap`, `over-group-total`) therefore covers everyone in the group now. A member who joined after the run must be given items at every stop before Save passes, and their spending counts toward the group's `totalVnd`. The reconciled `memberMap` is what every response returns, and `PUT` and Save store it. Why: a `memberMap` frozen at the run left a newcomer unpriced, so the group could save a plan whose real cost was above its `totalVnd` (red-team `A07`). This adds checks and relaxes none. Names and email addresses never reach prompts or domain types; `memberMap` is returned only in authenticated HTTP responses so the UI can identify members to the group.

- **Nothing reaches other group members before Save.** A `Plan` created by `confirm` or by `POST /v1/groups/{groupId}/plans` (§9) starts with `status: "DRAFT"` (even when `warning` is set because an agent limit was hit). Any request by another user (including another member of the same group) to read, edit, or save a `DRAFT` plan — or to confirm someone else's run — returns **`404 not-found`** (never `403`), and `GET /v1/groups/{groupId}/plans` never includes another member's drafts.

## 3. Resources

**ScheduleJson** (identical shape for responses and `PUT /v1/plans/{planId}`; times are `"HH:MM"` Vietnam time, hours may exceed 24 for stops closing past midnight):

```json
{
  "stops": [
    {
      "placeId": "p001",
      "date": "2026-12-12",
      "start": "09:00",
      "end": "11:00",
      "items": {
        "m1": ["p001-m1"],
        "m2": ["p001-m1"]
      }
    }
  ]
}
```

**PlanDetail**:

```json
{
  "id": "c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40",
  "groupId": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "runId": "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "createdBy": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
  "status": "DRAFT",
  "needsReview": false,
  "highestMemberSpendVnd": 600000,
  "memberMap": [{ "label": "m1", "userId": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68" }],
  "schedule": { "stops": [] },
  "cost": {
    "perMemberVnd": { "m1": 600000 },
    "totalVnd": 600000
  },
  "violations": [],
  "createdAt": "2026-12-08T08:15:00.000Z",
  "version": 1,
  "updatedBy": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
  "updatedByLabel": "Bạn",
  "updatedAt": "2026-12-08T08:15:00.000Z"
}
```

| Field            | Rule                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`        | an integer from `1`. A new plan is version `1`. Every write that answers `200` and changes the plan adds `1`: a `PUT` (§6), on a `DRAFT` or a `SAVED` plan, and a Save that turns a `DRAFT` into `SAVED` or clears `needsReview` (§7). A Save that changes nothing (§7 step 3) and the `needsReview` flag set by a cap change ([`spending-cap.md`](spending-cap.md) §5) do not change it |
| `updatedBy`      | the id of the user whose write made this version, or `null` when that user no longer exists. Version `1` is the creator's                                                                                                                                                                                                                                                                |
| `updatedByLabel` | for the UI's "who changed it": the trimmed `displayName` of `updatedBy` when set ([`profile.md`](profile.md)); otherwise `"Bạn"` when `updatedBy` is the caller, else `"Thành viên"`. Never an email. Sent only in authenticated responses; never sent to the model, written to a log line or a trace                                                                                    |
| `updatedAt`      | when this version was written (ISO 8601 UTC, server time)                                                                                                                                                                                                                                                                                                                                |

`GET /v1/plans/{planId}`, `PUT /v1/plans/{planId}` and `POST /v1/plans/{planId}/save` answer `200` with the header `ETag: "<version>"` (for example `ETag: "1"`), the value a client sends back in `If-Match` (§6).

## 4. `POST /v1/groups/{groupId}/plan-runs` (Stage 1: propose candidates)

Starts a new planning run and executes Stage 1 (`AgentService.propose`). Does **not** build a schedule.

Request body (`application/json`, at most 16 KB):

```json
{
  "dates": ["2026-12-12", "2026-12-13"],
  "dayStart": "08:00",
  "dayEnd": "21:00",
  "start": { "placeId": "p001" }
}
```

| Field       | Rule                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dates`     | **required**. Non-empty array of 1–7 distinct ISO dates (`YYYY-MM-DD`)                                                                                                                                                                                                                                                                                                                                                            |
| `dayStart`  | **required**. `"HH:MM"` (`00:00`–`23:59`, Vietnam time)                                                                                                                                                                                                                                                                                                                                                                           |
| `dayEnd`    | **required**. `"HH:MM"` (`00:00`–`47:59`), strictly after `dayStart` and at most 24 hours after it (from `08:00`, up to `32:00`), so one date's day never overlaps the next and each date has one first stop (`travel-time`, §1)                                                                                                                                                                                                  |
| `start`     | **required**. Either `{ "placeId": string }` (must exist in catalog) or `{ "lat": number (-90..90), "lon": number (-180..180) }`                                                                                                                                                                                                                                                                                                  |
| `sessionId` | optional. The id of a plan session ([`plan-sessions.md`](plan-sessions.md)) that the caller opened in this group, with `mode: "agent"`, not yet closed, else `400 validation` with pointer `/sessionId`. An unknown session id, another person's or another group's all answer the same, so the answer does not tell whether a session exists. Optional so clients from before sessions keep working; the web app always sends it |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found`.
3. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
4. Build `PlanRequest` on the server from the group's `totalVnd` and current members' `capVnd` + `interests` (sorted by `userId` ascending, assigned `m1`, `m2`, …). Create the `AgentRun` row (`runId`, `stage: "PROPOSING"`, storing the fixed `memberMap` and the `sessionId` if one was sent), run `AgentService.propose`, persist prompts and tool calls via `RunLogService`, and move `stage` to `"PROPOSED"`.
5. Return **`201`**:

```json
{
  "runId": "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "groupId": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "stage": "PROPOSED",
  "memberMap": [{ "label": "m1", "userId": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68" }],
  "candidates": [
    {
      "placeId": "p001",
      "scores": [
        { "member": "m1", "score": 9, "reason": "Matches history interest and fits budget." }
      ]
    }
  ],
  "frame": [{ "date": "2026-12-12", "timeOfDay": "morning", "placeIds": ["p001"] }],
  "warning": null
}
```

When a limit is reached, `warning` is `{ "limit": "tool-calls" | "repair-rounds" | "time", "message": string }`.

A limit is not a failure. If Stage 1 fails because the model service does, the run keeps `stage: "PROPOSING"` with the prompts and tool calls made so far logged, can never be confirmed (§5 step 3), and the response is `503 model-unavailable` or `500 internal`. The user starts a new run.

## 5. `POST /v1/plan-runs/{runId}/confirm` (Confirmation 1 → Stage 2: build draft)

The only way to build an agent schedule from a run. Runs Stage 2 (`AgentService.build`) with the user's pins and removals and creates one `DRAFT` plan (`Plan.runId` is unique).

Request body (`application/json`, at most 16 KB):

```json
{
  "pins": ["p001"],
  "removals": ["p002"]
}
```

| Field      | Rule                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------ |
| `pins`     | **required**. Array of distinct place ids, every id present in `run.candidates`            |
| `removals` | **required**. Array of distinct place ids, every id present in `run.candidates`            |
| Disjoint   | No place id may appear in both `pins` and `removals` (else `400 validation`, pointer `""`) |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `runId` is a UUID, the run exists, `run.createdBy === caller`, and caller is still a member of `run.groupId`, else `404 not-found`.
3. `run.stage === "PROPOSED"`, else `409 run-already-confirmed` (covers a run still `PROPOSING` after a Stage 1 crash, a concurrent `BUILDING` run, or an already `BUILT` run).
4. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
5. Transition `stage` from `"PROPOSED"` to `"BUILDING"` with one conditional update (`WHERE id = runId AND stage = 'PROPOSED'`); if 0 rows matched (concurrent Confirm), return `409 run-already-confirmed`. Then run `AgentService.build`, record stage-2 trace via `RunLogService`, transition `stage` to `"BUILT"`, and store one `Plan` (`status: "DRAFT"`, `runId` unique, `createdBy: caller`, and the run's session if it has one).
6. Return **`201`** `{ "plan": PlanDetail, "warning": AgentWarning | null }`. `plan.violations` includes any remaining rule violations plus the draft-only `pin-missing`, `removed-present`, `no-stops` and `outside-request` (§1) if the agent hit a limit before repairing them.

If Stage 2 fails because the model service or the weather service does, its prompts and tool calls are logged, `stage` returns from `"BUILDING"` to `"PROPOSED"` with the run's counts (tool calls, repair rounds, time, tokens) updated to include the failed attempt, so the limits still cover the whole run and tool-call `seq` numbers continue, no plan is created, and the response is `503 model-unavailable`, `503 weather-unavailable` or `500 internal`. The same confirm can be sent again.

## 6. `PUT /v1/plans/{planId}` (Edit a draft, or edit a saved plan together)

Replaces the schedule of a plan. Two cases, by the plan's `status`:

- **`DRAFT`** (manual edit of a draft): only the creator may edit it. The backend recomputes `cost` and `violations` for preview and keeps the plan as `DRAFT` (never shared, §2).
- **`SAVED`** (editing together, D17): any current member of the group may edit it. The edit is that member's own Save: the client asks the member to confirm before sending it, and the backend runs the same checks as Save (§7 step 4) before anything is stored, so the group never sees a schedule that breaks a rule. The plan stays `SAVED`.

Request headers: `If-Match: "<version>"`, the `version` of the plan the client read (§3, its `ETag`). **Required** on a `SAVED` plan; optional on a `DRAFT`, so clients from before versions keep working, and checked whenever it is sent.

Request body (`application/json`, at most 16 KB): a `ScheduleJson` object (`{ "stops": [...] }`).

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `planId` is a UUID, the plan exists, and caller is a member of `plan.groupId`; and, when `plan.status === "DRAFT"`, `plan.createdBy === caller`; else `404 not-found`. Another member's `DRAFT` answers `404`, never `403` (§2). No case answers `403`: every member may edit a `SAVED` plan.
3. Version check, before the body is read:
   - `plan.status === "SAVED"` and no `If-Match` header, or `If-Match: *`: `428 precondition-required`.
   - An `If-Match` that is not exactly the plan's current version as a strong tag (`"4"`; a weak `W/"4"`, a list or any other value does not match): `412 version-mismatch` with `currentVersion`, `updatedByLabel` and `updatedAt` (§1).
4. Body is at most 16 KB, valid JSON, and passes `parseSchedule` (strict schema; money fields and invalid labels/times are rejected), else `400 invalid-json` or `400 validation`. In addition, every member label in `stops[i].items` must exist in the plan's `memberMap`, reconciled with the group's current members (§2), else `400 validation` with a JSON pointer such as `/stops/0/items/m9` (so spending can never be assigned to a nonexistent label to escape per-member cap checks).
5. Recompute `cost` (`compute_cost`) and `violations` (all 8 validator rules, not the draft-only `pin-missing`, `removed-present`, `no-stops` or `outside-request`, §1) for the new schedule against the catalog, the group's **current** `totalVnd`, members and `capVnd`s (§2, §7 step 4), reading the live weather for the dates of the plan's run or of the manual plan (§9) (and the next date when `dayEnd` is past `24:00`). If the weather service fails, return `503 weather-unavailable` or `500 internal` (§1), and nothing is stored. On a `SAVED` plan, a schedule with no stop at all is also refused (`no-stops`, §7 step 4), and any violation answers **`422 plan-validation-failed`** with `errors[]` naming every violated `rule`; nothing is stored and the version does not change.
6. Store the schedule, `highestMemberSpendVnd` and the reconciled `memberMap`, add `1` to `version`, and set `updatedBy` to the caller and `updatedAt` to now, in one conditional write that matches only the version checked in step 3. If the plan was written by someone else in between, nothing is stored and the answer is `412 version-mismatch`, as in step 3. On a `SAVED` plan the write also sets `needsReview = false`, because the plan has just passed the validator against the current caps ([`spending-cap.md`](spending-cap.md) §5). Return **`200`** with the updated `PlanDetail` (and its `ETag`).

So when two members read version `3` and both send a `PUT` with `If-Match: "3"`, the first to be written answers `200` with version `4`, and the other answers `412` with `currentVersion: 4`; its schedule is not written. Neither change is lost without the member being told.

A `PUT` on a `SAVED` plan never changes its plan session: the session closed when the plan was first saved ([`plan-sessions.md`](plan-sessions.md) §1, §3), so it adds no `editsBeforeSave` and no `violationsBlocked`.

Why: a saved plan is the group's, so any member may change it (brief part 7), but a plain overwrite keeps the last save and drops the other one. The version check makes the second writer reload and re-apply, and running Save's checks on every edit keeps the rule that nothing reaches the group without passing the validator. This adds checks (the version, the validator on every edit of a saved plan) and relaxes none: a `DRAFT` stays private to its creator, and a `SAVED` plan is never stored with a violation.

## 7. `POST /v1/plans/{planId}/save` (Confirmation 2: validate & share)

Validates the plan in the backend and publishes it to the group (`status: "SAVED"`). No request body is required.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `planId` is a UUID, the plan exists, `plan.createdBy === caller`, and caller is a member of `plan.groupId`, else `404 not-found` (another group member calling Save on someone else's draft receives `404`).
3. **Idempotency:** if `plan.status === "SAVED"` and `plan.needsReview === false`, return **`200`** with the existing `PlanDetail` without creating a second plan.
4. Run `parseSchedule` (including checking that every label in `stops[i].items` belongs to the plan's `memberMap`, reconciled with the group's current members, §2) and all eight validator rules against the catalog, live weather, and the group's **current** `totalVnd` and member `capVnd`s (every member within their cap and within the lowest cap set in the group — including members who joined after the run started; group within `totalVnd`).
   - If the weather service fails: return **`503 weather-unavailable`** or `500 internal` (§1). Nothing changes; a `DRAFT` stays `DRAFT`.
   - A schedule with no stop at all is one violation: `{ "rule": "no-stops", "pointer": "/stops", "detail": "the plan has no stop" }`, with no `stopIndex`. Why: a plan with no stop gives the group nothing to do, yet it passes every rule above, so it could be shared as an empty trip (red-team `A08`). This adds a check and relaxes none; a `DRAFT` may still be empty while it is being planned (§6, §9).
   - If any violation is found: return **`422 plan-validation-failed`** with `errors[]` naming every violated `rule`. Nothing changes; a `DRAFT` stays `DRAFT`.
5. In one transaction, set `status = "SAVED"`, `highestMemberSpendVnd` = max of `cost.perMemberVnd` (or `0` if empty), and `needsReview = false`, add `1` to `version` with `updatedBy` = caller and `updatedAt` = now (§3), and close the plan's session if it has one that is still open ([`plan-sessions.md`](plan-sessions.md) §3): return **`200`** with the saved `PlanDetail`. The write matches only the version read in step 2: if another write was stored in between (a member's edit of a `SAVED` plan under review, §6), nothing changes, the session stays open, and the answer is **`412 version-mismatch`** (§1), so a Save never records what it checked over a schedule it did not check.

## 8. `GET /v1/groups/{groupId}/plans` & `GET /v1/plans/{planId}`

- **`GET /v1/groups/{groupId}/plans`:** `401` if unauthenticated; `404` if `groupId` is not a UUID, missing, or caller is not a member. Returns **`200`** `{ "plans": PlanDetail[] }` containing all `SAVED` plans of the group plus the caller's own `DRAFT` plans (ordered by `createdAt` descending). Never returns another member's `DRAFT`.
- **`GET /v1/plans/{planId}`:** `401` if unauthenticated; `404` if `planId` is not a UUID, missing, caller is not a member of `plan.groupId`, or (`plan.status === "DRAFT"` and `plan.createdBy !== caller`). Returns **`200`** with `PlanDetail`.

## 9. `POST /v1/groups/{groupId}/plans` (Manual mode: create an empty draft)

Manual mode (brief part 6): the person plans the trip by hand. This creates an empty `DRAFT` with no run; the person then fills it with `PUT /v1/plans/{planId}` (§6) and shares it with `POST /v1/plans/{planId}/save` (§7, Confirmation 2). So a manual plan is checked with the same catalog, the same validator rules and the same group members (§2) as an agent's draft, and nothing reaches the group before Save. The model is never called.

Request body (`application/json`, at most 16 KB):

```json
{
  "sessionId": "5c1e9a7b-3d2f-4b8e-a6c0-9f1d3e5b7a24",
  "dates": ["2026-12-12", "2026-12-13"],
  "dayStart": "08:00",
  "dayEnd": "21:00",
  "start": { "placeId": "p001" }
}
```

| Field                                  | Rule                                                                                                                                                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessionId`                            | **required**. The id of a plan session ([`plan-sessions.md`](plan-sessions.md)) that the caller opened in this group, with `mode: "manual"`, not yet closed, else `400 validation` with pointer `/sessionId` (as in §4) |
| `dates`, `dayStart`, `dayEnd`, `start` | **required**. The same rules as §4                                                                                                                                                                                      |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found`.
3. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
4. Store one `Plan` with `status: "DRAFT"`, `runId: null`, `createdBy: caller`, `schedule: { "stops": [] }`, the session, the trip (`dates`, `dayStart`, `dayEnd`, `start`, read by §6 and §7 where an agent plan reads its run's request) and a `memberMap` of the group's current members (§2).
5. Return **`201`** with the `PlanDetail` (`runId: null`, `cost: { "perMemberVnd": {}, "totalVnd": 0 }`, `violations: []`, `warning: null`).

The draft-only rules (`pin-missing`, `removed-present`, `no-stops`, `outside-request`, §1) are never checked on a manual plan: like a hand edit of an agent's draft, it is checked by `PUT` and Save only.
