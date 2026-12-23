# Plan sessions API: contract, version 1

A plan session is the time a person takes to plan one trip, from opening the request page to Save, in agent mode or in manual mode. It is how the agent is compared with manual planning (brief section 3, the fourth target: a saved schedule with no violations in at most half the time a person takes by hand; PA#5 criterion 4). Every time is stamped by the server, never sent by the browser, so the times read from the logs are the times the system saw.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6. Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`).

- **A session belongs to the person who opened it**, in one group. Only that person can use its id, and only in that group.
- **Where a session id goes** ([`plan-runs.md`](plan-runs.md)): an `agent` session goes with `POST /v1/groups/{groupId}/plan-runs` (`sessionId`, §4) and is copied to the plan that run builds. A `manual` session goes with `POST /v1/groups/{groupId}/plans` (§9). One session may hold several runs (a person who starts over keeps the same clock), and so several plans.
- **Save closes the session.** The first `POST /v1/plans/{planId}/save` that turns one of its plans from `DRAFT` to `SAVED` closes it (§3). A closed session takes no more runs or plans, and nothing later changes it.
- **Privacy:** a session holds a group id, the opener's id and counts, never a place a person typed, a name or an email. Its id never reaches the model.

## 2. `POST /v1/groups/{groupId}/plan-sessions` (open a session)

Sent when the request page opens: the agent page (`/groups/{groupId}/plan`) or the manual page (`/groups/{groupId}/plan/manual`).

Request body (`application/json`, at most 16 KB):

```json
{ "mode": "agent" }
```

| Field  | Rule                                   |
| ------ | -------------------------------------- |
| `mode` | **required**. `"agent"` or `"manual"`. |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found`.
3. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
4. Store the session with `openedAt` = the server's time now, and return **`201`**:

```json
{
  "id": "5c1e9a7b-3d2f-4b8e-a6c0-9f1d3e5b7a24",
  "groupId": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "mode": "agent",
  "openedAt": "2026-12-24T01:30:00.000Z"
}
```

## 3. What a session counts, and when it closes

While a session is open, the server counts:

- **`editsBeforeSave`** (agent mode only): each `PUT /v1/plans/{planId}` that answers `200` on a `DRAFT` built by one of the session's runs, and whose schedule differs from the one stored before it, is one edit. A `PUT` that changes nothing, or any `PUT` on a manual plan, is not counted.
- **`violationsBlocked`** (both modes): each check that refuses adds the number of problems it found:
  - a `PUT /v1/plans/{planId}` that answers `200` with `violations` not empty adds `violations.length` (this is the manual page's "Check");
  - a `POST /v1/plans/{planId}/save` that answers `422 plan-validation-failed` adds `errors.length`;
  - when an agent session closes, the problems the agent's own checks refused in the session's runs (each run's `violationsBlocked` in the run log) are added once.

  A `400`, `404`, `409` or `503` answer is not a check and adds nothing.

When Save closes the session it stores `savedAt` = the server's time now and `durationMs` = `savedAt − openedAt` in milliseconds, with the two counts as they stand. Save's own response is unchanged ([`plan-runs.md`](plan-runs.md) §7). A session that is never saved stays open, with no `savedAt`.

## 4. Log lines and metrics

Each event is one structured log line ([`D15`](../PAs/PA5/pa5-plan.md)), with the service's `time`, and no user id, name or email:

- `plan_session.opened`: `sessionId`, `groupId`, `mode`, `openedAt`.
- `plan_session.saved`: `sessionId`, `groupId`, `mode`, `planId`, `runId` (agent mode: the run of the saved plan), `openedAt`, `savedAt`, `durationMs`, `editsBeforeSave`, `violationsBlocked`.

The counter `plan_sessions{mode, event}` counts the same events (`mode`: `agent` or `manual`; `event`: `opened` or `saved`); each of its four series starts at `0` when the service starts.

The time of a session is read from its `plan_session.saved` line, which carries both server times; the `plan_session.opened` line with the same `sessionId` shows when it began.
