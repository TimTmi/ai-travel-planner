# Profile API: contract, version 1

Endpoints for a signed-in user to read and update their own travel interests (used by the agent's `get_profile` tool) and the display name other people see, and to read their role.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`). The caller is always `sub` from the verified token.

## 2. Allowed interest tags

Interests come from the fixed 17-tag vocabulary of `data/README.md`:

`history`, `culture`, `art`, `architecture`, `religion`, `nature`, `photography`, `food`, `street_food`, `cafe`, `nightlife`, `shopping`, `entertainment`, `local_life`, `family`, `music`, `view`.

## 3. Resource

**Profile**:

```json
{
  "userId": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
  "interests": ["food", "cafe", "history"],
  "displayName": "Lan",
  "role": "MEMBER"
}
```

| Field         | Meaning                                                                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `displayName` | The name other people see on the caller's posts, comments and companion requests, or `null` if not set. Never sent to the model and never written to a log line or a trace.                                     |
| `role`        | `MEMBER`, `BUSINESS` or `ADMIN`. `MEMBER` unless we set it ourselves with the seed script: no endpoint changes it. `BUSINESS` may create promotional posts; `ADMIN` approves them and sees all problem reports. |

## 4. `GET /v1/me/profile`

Returns the caller's profile. If no `User` row exists yet for `sub`, the server creates one with `interests: []`, `displayName: null` and `role: "MEMBER"`.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** with `Profile`.

## 5. `PUT /v1/me/profile`

Replaces the caller's list of interests, and sets or clears their display name.

Request body (`application/json`, at most 16 KB):

```json
{ "interests": ["food", "cafe", "history"], "displayName": "Lan" }
```

| Field         | Rule                                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interests`   | **required**. Array of distinct strings, each one of the 17 tags in section 2 (empty array allowed)                                                                                                              |
| `displayName` | optional. A string, or `null` to clear it. Leading and trailing white space is removed; what remains is 1–40 characters (Unicode code points) with no control characters. Absent: the display name is unchanged. |

`role` is read-only: a `role` in the body is ignored, like any other unknown field, and never changes the caller's role.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation` (with pointer `/interests`, `/interests/<i>` or `/displayName`).
3. Upsert the caller's `User` row with the new `interests` and, if present, the trimmed `displayName` (or `null`): **`200`** with `Profile`.

**Idempotency.** Repeating the same `PUT` returns `200` with the same `Profile`.
