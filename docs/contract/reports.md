# Stop reports & run log API: contract, version 1

Endpoints for reporting a problem with a stop of a saved plan, listing those reports, and reading the log of a plan run with the reports on it (brief section 4, part 8: "Report a problem on any stop (closed, wrong price, too far, not a good fit), and a log of each run: tools called, repair rounds, violations blocked").

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6. Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`).

- **Reports are on saved plans only.** A `DRAFT` is private to its creator ([`plan-runs.md`](plan-runs.md) §2), and every member of a group can list the reports on its plans (§4), so a report on a draft would show that draft's stop to the group.
- **A report names the stop it was made on.** A saved plan can be edited by any member ([`plan-runs.md`](plan-runs.md) §6), so a stop index alone would name another place after an edit. A report stores the plan's `version`, the `stopIndex`, and that stop's `placeId` and `date` at report time, and is never changed by later edits.
- **A report keeps the plan's run.** `runId` is the plan's `runId` when the report is made: the run that built it, or `null` for a manual plan ([`plan-runs.md`](plan-runs.md) §9).
- **Reports never reach the model or a schedule.** No agent tool reads reports, and no report or note is ever put in a prompt, changes a candidate or a schedule, or changes a validator rule (brief section 3). A report is read by people: the group and admins.
- **Privacy.** No response here holds an email, a display name other than a `reporterLabel`, or a user id. The run log (§5) never returns prompts (`model_prompts`) or the run's `memberMap`.
- **Logs and traces.** A report writes one `stop.reported` log line and one `stop.reported` span event in the run's trace (PA#5 `D15`): a `stage` span with `stage: "report"` whose trace id is the run's (its UUID's 32 hex digits), so the report shows up in the run's log in Grafana as well as on the run-log page. The line and the event carry `reportId`, `planId`, `runId`, `groupId`, `traceId`, `stopIndex`, `placeId` and `reason` only: never the note, the reporter's id or display name, or any header the client sent. A report on a manual plan (`runId: null`) has no run trace: its line carries no `runId` or `traceId` of a run.
- **Reasons:** `closed` (the place was closed), `wrong_price` (a price differs from the menu), `too_far` (the travel to or from it is too long), `bad_fit` (not a good fit for the group).
- **Additional problem slug** (additive to [`spending-cap.md`](spending-cap.md) §3 and [`plan-runs.md`](plan-runs.md) §1):

| Slug             | Status | Title              | When                                                                                                    |
| ---------------- | ------ | ------------------ | ------------------------------------------------------------------------------------------------------- |
| `plan-not-saved` | 409    | Plan not saved yet | `POST /v1/plans/{planId}/stops/{stopIndex}/reports` on the caller's own `DRAFT` (§3). Nothing is stored |

`version-mismatch` (412) and `precondition-required` (428) are those of [`plan-runs.md`](plan-runs.md) §1, with the same body.

## 2. Resources

**StopReport**:

```json
{
  "id": "e7a1c3b5-2d4f-4a6b-8c0e-1f3a5b7c9d2e",
  "planId": "c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40",
  "groupId": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "runId": "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "planVersion": 3,
  "stopIndex": 1,
  "placeId": "p001",
  "placeName": "Bảo tàng Chứng tích Chiến tranh",
  "date": "2026-12-26",
  "reason": "closed",
  "note": "Đóng cửa sửa chữa đến hết tháng.",
  "reporterLabel": "Bạn",
  "isMine": true,
  "createdAt": "2026-12-26T03:15:00.000Z"
}
```

| Field           | Rule                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `runId`         | the plan's run at report time, or `null` for a manual plan, or when that run no longer exists                                                                                                                                                   |
| `planVersion`   | the plan's `version` the report was made on (§3 step 4)                                                                                                                                                                                         |
| `stopIndex`     | the index of the stop in that version's `schedule.stops`, from `0`                                                                                                                                                                              |
| `placeId`       | that stop's `placeId`; `placeName` is its catalog `name` ([`places.md`](places.md)), or `null` if the catalog has no such place                                                                                                                 |
| `date`          | that stop's `date` (`YYYY-MM-DD`)                                                                                                                                                                                                               |
| `note`          | `""` when none was sent                                                                                                                                                                                                                         |
| `reporterLabel` | the reporter's trimmed `displayName` when set ([`profile.md`](profile.md)); otherwise `"Bạn"` when the reporter is the caller, else `"Thành viên"` (the rule of `PlanDetail.updatedByLabel`, [`plan-runs.md`](plan-runs.md) §3). Never an email |
| `isMine`        | `true` when the caller made the report                                                                                                                                                                                                          |

## 3. `POST /v1/plans/{planId}/stops/{stopIndex}/reports` (report a problem with a stop)

Request headers: `If-Match: "<version>"`, **required**: the `version` of the plan the client read (its `ETag`, [`plan-runs.md`](plan-runs.md) §3), so the stop the person saw is the stop reported.

Request body (`application/json`, at most 16 KB):

```json
{ "reason": "closed", "note": "Đóng cửa sửa chữa đến hết tháng." }
```

| Field    | Rule                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| `reason` | **required**. One of `closed`, `wrong_price`, `too_far`, `bad_fit`                                                    |
| `note`   | optional. String (or `null`/omitted → `""`), trimmed, at most `500` Unicode code points, no control chars except `\n` |

Any other key is `400 validation`.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `planId` is a UUID, the plan exists, the caller is a current member of `plan.groupId`, and, when `plan.status === "DRAFT"`, `plan.createdBy === caller`; and `stopIndex` is a decimal integer written without sign or leading zero (`0`, `1`, `12`; not `-1`, `01`, `1.0` or `x`); else `404 not-found`. Another member's `DRAFT` answers `404`, never `403` ([`plan-runs.md`](plan-runs.md) §2). No case answers `403`: every member may report a stop of a saved plan.
3. `plan.status === "SAVED"`, else `409 plan-not-saved` (the caller's own `DRAFT`).
4. Version check, before the body is read, as [`plan-runs.md`](plan-runs.md) §6 step 3: no `If-Match` header, or `If-Match: *`, is `428 precondition-required`; an `If-Match` that is not exactly the plan's current version as a strong tag (`"4"`) is `412 version-mismatch` with `currentVersion`, `updatedByLabel` and `updatedAt`.
5. `stopIndex` is less than the number of stops in that version's schedule, else `404 not-found`. This comes after the version check because an index names a stop only within one version.
6. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation` (pointer `/reason`, `/note`, the unknown key, or `""` for the whole body).
7. Store the report (§1, §2) with the caller as reporter, write the `stop.reported` log line and span event (§1), and return **`201`** with the `StopReport`. The plan, its version, its schedule and its run are not changed.

## 4. `GET /v1/reports` (the report list)

Returns stop reports, newest `createdAt` first: for a caller whose `users.role` is `"ADMIN"`, every report; for anyone else, the reports on plans of the groups the caller is a member of now. A member who leaves a group no longer sees its reports.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** `{ "reports": StopReport[] }`.

## 5. `GET /v1/plan-runs/{runId}/log` (the log of a run)

The run log of PA#3 (A8), read from the database: the tools the agent called, its repair rounds, the violations blocked, its usage, and the reports on the plan the run built. It is what the run-log page (`/runs/{runId}`) shows, with a link to the run's trace.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `runId` is a UUID and the run exists, and either the caller's `users.role` is `"ADMIN"`, or the caller is a current member of the run's group and (the plan the run built is `SAVED`, or the caller started the run); else `404 not-found`, never `403`. A run whose plan is not saved belongs to the person who started it, like a `DRAFT` ([`plan-runs.md`](plan-runs.md) §2).
3. Return **`200`** with a `RunLog`.

**RunLog**:

```json
{
  "runId": "a1b2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "groupId": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "traceId": "a1b2c3d45e6f4a7b8c9d0e1f2a3b4c5d",
  "stage": "BUILT",
  "startedAt": "2026-12-26T02:58:10.000Z",
  "planId": "c4e8a1f0-3b7d-4a29-8f6e-5d1c9b2a7e40",
  "planStatus": "SAVED",
  "toolCalls": 7,
  "repairRounds": 1,
  "durationMs": 41250,
  "inputTokens": 18342,
  "outputTokens": 2210,
  "warning": null,
  "violationsBlocked": [
    {
      "stage": "build",
      "problems": [
        {
          "rule": "closed",
          "pointer": "/stops/0",
          "stopIndex": 0,
          "detail": "p002 is closed on Mon"
        }
      ]
    }
  ],
  "toolLog": [
    {
      "seq": 1,
      "tool": "get_profile",
      "args": "{}",
      "ok": true,
      "error": null,
      "durationMs": 12,
      "createdAt": "2026-12-26T02:58:11.000Z"
    }
  ],
  "reports": []
}
```

| Field                                                                    | Rule                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `traceId`                                                                | the run's trace id (PA#5 `D15`): its UUID's 32 hex digits, lower case                                                                                                                              |
| `stage`                                                                  | `"PROPOSING"`, `"PROPOSED"`, `"BUILDING"` or `"BUILT"`                                                                                                                                             |
| `planId`, `planStatus`                                                   | the plan the run built and its `status`, or both `null` when it has built none                                                                                                                     |
| `toolCalls`, `repairRounds`, `durationMs`, `inputTokens`, `outputTokens` | the run's counters over both stages, as stored                                                                                                                                                     |
| `warning`                                                                | `{ "propose"?: AgentWarning, "build"?: AgentWarning }` as stored, or `null` when no stage reached a limit                                                                                          |
| `violationsBlocked`                                                      | one entry per answer the checks refused, both stages, in order, as stored: `{ stage, problems }`, where a problem is a stage 1 issue (a string) or a violation ([`plan-runs.md`](plan-runs.md) §1) |
| `toolLog`                                                                | every tool call in `seq` order, rejected ones included: `tool` and `args` exactly as the model wrote them (text, never parsed), `ok`, `error` (or `null`), `durationMs`, `createdAt`               |
| `reports`                                                                | the `StopReport`s whose `runId` is this run, newest first                                                                                                                                          |

Never in a `RunLog`: prompts (`model_prompts`), the run's `request` or `memberMap`, who started it, or any user id, name or email.
