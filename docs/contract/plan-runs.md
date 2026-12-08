# Plan runs & plans API: contract, version 1

Endpoints for the two-confirmation agent planning flow, manual draft editing, backend validation on Save, and group plan visibility.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules & additional problem types

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`).

**Exception to unknown-field handling for schedules:** schedules sent to `PUT /v1/plans/{planId}` are parsed with the strict schedule schema (`apps/api/src/domain/schedule.schema.ts`), so unknown keys — including any money field such as `costVnd` or `totalVnd` — are rejected with `400 validation`.

**Additional `/v1` problem slugs** (additive to `spending-cap.md` §3):

| Slug                     | Status | Title                 | When                                                                                      |
| ------------------------ | ------ | --------------------- | ----------------------------------------------------------------------------------------- |
| `run-already-confirmed`  | 409    | Run already confirmed | `POST /v1/plan-runs/{runId}/confirm` is called on a run that was already confirmed        |
| `plan-already-saved`     | 409    | Plan already saved    | `PUT /v1/plans/{planId}` is called on a plan whose `status` is already `SAVED`            |
| `plan-validation-failed` | 422    | Plan violates rules   | `POST /v1/plans/{planId}/save` fails schema validation or any of the five validator rules |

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

Valid `rule` values for Save are: `schema`, `unknown-place`, `unknown-item`, `closed`, `travel-time`, `over-member-cap`, `over-group-total`, `rain` (provisional names; aligned with `eval.mjs` if the eval kit names them differently, in a separate contract commit).

## 2. Privacy & draft isolation rule

- **Members are labelled `m1`, `m2`, …** (sorted by `userId` ascending in the group) whenever sent to the agent. Names and email addresses never reach prompts or domain types. HTTP responses include `memberMap: [{ "label": "m1", "userId": "<uuid>" }]` so the UI can display members to authenticated group members.
- **Nothing reaches other group members before Save.** A `Plan` created by `confirm` starts with `status: "DRAFT"` (even when `warning` is set because an agent limit was hit). Any request by another user (including another member of the same group) to read, edit, or save a `DRAFT` plan — or to confirm someone else's run — returns **`404 not-found`** (never `403`), and `GET /v1/groups/{groupId}/plans` never includes another member's drafts.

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
  "createdAt": "2026-12-08T08:15:00.000Z"
}
```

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

| Field      | Rule                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `dates`    | **required**. Non-empty array of 1–7 distinct ISO dates (`YYYY-MM-DD`)                                                           |
| `dayStart` | **required**. `"HH:MM"` (`00:00`–`23:59`, Vietnam time)                                                                          |
| `dayEnd`   | **required**. `"HH:MM"` (`00:00`–`47:59`), strictly after `dayStart`                                                             |
| `start`    | **required**. Either `{ "placeId": string }` (must exist in catalog) or `{ "lat": number (-90..90), "lon": number (-180..180) }` |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found`.
3. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
4. Build `PlanRequest` on the server from the group's `totalVnd` and members' `capVnd` + `interests` (labelled `m1`, `m2`, …). Create the `AgentRun` row (`runId`), run `AgentService.propose`, and persist prompts and tool calls via `RunLogService`.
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
3. Run has not already been confirmed, else `409 run-already-confirmed`.
4. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
5. Run `AgentService.build`, record stage-2 trace via `RunLogService`, and store one `Plan` (`status: "DRAFT"`, `runId` unique, `createdBy: caller`).
6. Return **`201`** `{ "plan": PlanDetail, "warning": AgentWarning | null }`.

## 6. `PUT /v1/plans/{planId}` (Manual edit of a draft)

Replaces the schedule of the caller's own `DRAFT` plan, recomputes `cost` and `violations` in the backend for preview, and keeps the plan as `DRAFT` (never shared).

Request body (`application/json`, at most 16 KB): a `ScheduleJson` object (`{ "stops": [...] }`).

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `planId` is a UUID, the plan exists, `plan.createdBy === caller`, and caller is a member of `plan.groupId`, else `404 not-found`.
3. `plan.status === "DRAFT"`, else `409 plan-already-saved`.
4. Body is at most 16 KB, valid JSON, and passes `parseSchedule` (strict schema; money fields and invalid labels/times are rejected), else `400 invalid-json` or `400 validation`.
5. Store the updated schedule on the draft, recompute `cost` (`compute_cost`) and `violations` (all 5 validator rules, not pin/removal rules), and return **`200`** with the updated `PlanDetail`.

## 7. `POST /v1/plans/{planId}/save` (Confirmation 2: validate & share)

Validates the plan in the backend and publishes it to the group (`status: "SAVED"`). No request body is required.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `planId` is a UUID, the plan exists, `plan.createdBy === caller`, and caller is a member of `plan.groupId`, else `404 not-found` (another group member calling Save on someone else's draft receives `404`).
3. **Idempotency:** if `plan.status === "SAVED"` and `plan.needsReview === false`, return **`200`** with the existing `PlanDetail` without creating a second plan.
4. Run `parseSchedule` and all five validator rules against the catalog, live weather, and the group's **current** `totalVnd` and member `capVnd`s (every member within their cap and within the lowest cap set in the group; group within `totalVnd`).
   - If any violation is found: return **`422 plan-validation-failed`** with `errors[]` naming every violated `rule`. Nothing changes; a `DRAFT` stays `DRAFT`.
5. In one transaction, set `status = "SAVED"`, `highestMemberSpendVnd` = max of `cost.perMemberVnd` (or `0` if empty), and `needsReview = false`: return **`200`** with the saved `PlanDetail`.

## 8. `GET /v1/groups/{groupId}/plans` & `GET /v1/plans/{planId}`

- **`GET /v1/groups/{groupId}/plans`:** `401` if unauthenticated; `404` if `groupId` is not a UUID, missing, or caller is not a member. Returns **`200`** `{ "plans": PlanDetail[] }` containing all `SAVED` plans of the group plus the caller's own `DRAFT` plans (ordered by `createdAt` descending). Never returns another member's `DRAFT`.
- **`GET /v1/plans/{planId}`:** `401` if unauthenticated; `404` if `planId` is not a UUID, missing, caller is not a member of `plan.groupId`, or (`plan.status === "DRAFT"` and `plan.createdBy !== caller`). Returns **`200`** with `PlanDetail`.
