# Travel Companions API: contract, version 1

Endpoints for travel companion discovery with opt-in privacy, batched AI match scoring (zero PII to the model), symmetric caching, bidirectional blocking, and user reporting (brief section 4.10).

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer`). The caller is always `sub` from the verified token (lowercased UUID).

- **Opt-in privacy:**
  - `users.companion_opt_in` defaults to `false`.
  - A user whose `companion_opt_in` is `false` is **never** listed as a companion candidate to anyone.
  - A caller whose own `companion_opt_in` is `false` receives `{ optIn: false, myInterests, candidates: [], blockedCount }` from `GET /v1/companions` and triggers no model call.
- **Bidirectional blocking:**
  - If user A blocks user B, neither A nor B appears in the other's `GET /v1/companions` list until A unblocks B.
- **AI match scoring & zero PII:**
  - Only opted-in, non-blocked candidates are considered, ranked by shared interest count (`sharedCount DESC`, `interests.length DESC`, `createdAt DESC`, `id ASC`) and capped at **20 candidates**.
  - The backend sends the model **only** sorted arrays of allowed interest tags (from the 17-tag vocabulary in [`profile.md`](profile.md) section 2) paired with anonymous sequential keys (`p1`, `p2`, …) — **never** user IDs, display names, or email addresses.
  - Scores are cached symmetrically under the canonical sorted-tag pair key (`a <= b ? a|b : b|a`) so `A↔B` and `B↔A` share the same cached result.
  - All uncached unique tag pairs in a request are scored in **one batched model call**.
  - If the model call fails, times out, or returns an invalid payload, uncached candidates are returned with `match: { status: "unavailable", score: null, reason: null }` — the backend never invents a score.
- **Allowed report reasons:** `SPAM`, `HARASSMENT`, `IMPERSONATION`, `INAPPROPRIATE`, `OTHER`.
- **No direct messaging or real-time location:** Deliberately out of scope (brief section 4).

## 2. Resources

**CompanionMatch**:

```json
{
  "status": "available",
  "score": 84,
  "reason": "Cả hai đều yêu thích ẩm thực đường phố và quán cà phê tại TP.HCM."
}
```

When scoring is unavailable:

```json
{
  "status": "unavailable",
  "score": null,
  "reason": null
}
```

**CompanionCandidate**:

```json
{
  "userId": "1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b",
  "displayLabel": "Minh Anh",
  "interests": ["food", "cafe", "photography"],
  "sharedInterests": ["food", "cafe"],
  "sharedCount": 2,
  "match": {
    "status": "available",
    "score": 84,
    "reason": "Cả hai đều yêu thích ẩm thực đường phố và quán cà phê tại TP.HCM."
  }
}
```

`displayLabel` is the user's trimmed `displayName` when set; otherwise `"Đối tác doanh nghiệp"` for `"BUSINESS"`, `"Quản trị viên"` for `"ADMIN"`, or `"Thành viên"` for `"MEMBER"`. Email addresses are never exposed.

**BlockedUser**:

```json
{
  "userId": "1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b",
  "displayLabel": "Minh Anh",
  "createdAt": "2026-12-23T11:30:00.000Z"
}
```

**CompanionReport**:

```json
{
  "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "reportedUserId": "1f0e5b2a-6c4d-4e8f-9a1b-3c5d7e9f0a2b",
  "reportedLabel": "Minh Anh",
  "reporterLabel": "Bạn",
  "reason": "SPAM",
  "note": "Gửi nội dung quảng cáo không liên quan.",
  "isMine": true,
  "createdAt": "2026-12-23T11:35:00.000Z"
}
```

## 3. `GET /v1/companions`

Returns the caller's opt-in state, current interests, blocked user count, and (when opted in) up to 20 compatible opted-in candidates with AI match scores.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Ensure the caller has a `User` row.
3. If `companionOptIn === false`, return **`200`**:
   ```json
   {
     "optIn": false,
     "myInterests": ["food", "cafe"],
     "candidates": [],
     "blockedCount": 0
   }
   ```
4. Otherwise select opted-in candidates excluding self and bidirectional blocks, cap at 20 by shared tags, score uncached pairs in one batched model call, sort candidates by `match.score DESC` (unavailable last), then `sharedCount DESC`, then `userId ASC`, and return **`200`** with `{ optIn: true, myInterests, candidates, blockedCount }`.

## 4. `PUT /v1/companions/opt-in`

Sets whether the caller participates in travel companion discovery.

Request body (`application/json`, at most 16 KB):

```json
{ "optIn": true }
```

| Field   | Rule                              |
| ------- | --------------------------------- |
| `optIn` | **required**. Strict JSON boolean |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Body is at most 16 KB, valid JSON, and `optIn` is a boolean, else `400 invalid-json` or `400 validation` (pointer `/optIn`).
3. Upsert the caller's `User` row with `companionOptIn = optIn` and return **`200`** `{ "optIn": boolean }`.

**Idempotency.** Repeating the same `PUT` returns `200` with the same `{ "optIn": boolean }`.

## 5. `GET /v1/companions/blocks`

Returns users currently blocked by the caller, newest first.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** `{ "blocks": BlockedUser[] }`.

## 6. `POST /v1/companions/:userId/block`

Blocks another user so neither side appears in the other's companion list.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `:userId` is a valid UUID and references an existing `User` row, else `404 not-found`.
3. `:userId` (lowercased) is not equal to the caller's id, else `400 validation` (pointer `/userId`).
4. Ensure the caller's `User` row exists, upsert `blocks(callerId, targetId)`, and return **`200`** `{ "blockedUserId": "<uuid>", "blocked": true }`.

**Idempotency.** Blocking an already blocked user returns `200` with the same body.

## 7. `DELETE /v1/companions/:userId/block`

Removes a block placed by the caller.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `:userId` is a valid UUID, else `404 not-found`.
3. Delete `blocks(callerId, targetId)` if present and return **`200`** `{ "blockedUserId": "<uuid>", "blocked": false }`.

**Idempotency.** Unblocking a user who is not currently blocked returns `200` with the same body.

## 8. `POST /v1/companions/:userId/report`

Files a report against another user.

Request body (`application/json`, at most 16 KB):

```json
{
  "reason": "SPAM",
  "note": "Gửi nội dung quảng cáo không liên quan."
}
```

| Field    | Rule                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| `reason` | **required**. One of `SPAM`, `HARASSMENT`, `IMPERSONATION`, `INAPPROPRIATE`, `OTHER`                                  |
| `note`   | optional. String (or `null`/omitted → `""`), trimmed, at most `500` Unicode code points, no control chars except `\n` |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `:userId` is a valid UUID and references an existing `User` row, else `404 not-found`.
3. `:userId` (lowercased) is not equal to the caller's id, else `400 validation` (pointer `/userId`).
4. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation` (pointer `/reason` or `/note`).
5. Ensure the caller's `User` row exists, insert `companion_reports`, and return **`201`** with `CompanionReport`.

## 9. `GET /v1/companions/reports`

Returns companion reports newest first: for `"ADMIN"` users, all reports across the system; for `"MEMBER"` and `"BUSINESS"` users, only reports filed by the caller.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** `{ "reports": CompanionReport[] }`.
