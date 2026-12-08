# Groups API: contract, version 1

Endpoints for creating groups, listing and reading a group with its members and caps, rotating an invite link, and joining by invite token.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions (JSON UTF-8, integer VND up to `9007199254740991`, lowercase UUIDs, ISO 8601 UTC timestamps, 16 KB request body cap), authentication (Supabase Auth `Authorization: Bearer <access token>`), RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

Every endpoint here requires authentication (`401 unauthenticated` with `WWW-Authenticate: Bearer` if missing or invalid). When a caller is authenticated for the first time, the server ensures a `User` record exists for `sub` before creating or joining a group.

An individual budget is modelled as a group with one member (decision D4).

**Additional problem semantics** (extending [`spending-cap.md`](spending-cap.md) §3):

| Slug        | Status | Title     | When (in this contract)                                                                         |
| ----------- | ------ | --------- | ----------------------------------------------------------------------------------------------- |
| `forbidden` | 403    | Forbidden | the caller is a member of the group, but is not `createdBy` when rotating the invite token (§6) |

## 2. Resources

**Group**: a group, its budget, its current invite token, and its members (ordered by `userId` ascending).

```json
{
  "id": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "totalVnd": 4000000,
  "createdBy": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
  "inviteToken": "9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c",
  "createdAt": "2026-12-08T08:00:00.000Z",
  "members": [
    {
      "userId": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
      "capVnd": null,
      "updatedAt": "2026-12-08T08:00:00.000Z"
    }
  ]
}
```

**GroupSummary** (returned in `GET /v1/groups`):

```json
{
  "id": "0b6c3a2e-5d1f-4c8a-9e7b-2f4d6a8c0e13",
  "totalVnd": 4000000,
  "createdBy": "7d2f9c41-8a3b-4e6d-b5c0-1e9f2a7d4c68",
  "memberCount": 2,
  "createdAt": "2026-12-08T08:00:00.000Z"
}
```

## 3. `POST /v1/groups`

Creates a group and adds the caller as its first member (`capVnd: null`) with a fresh random `inviteToken`.

Request body (`application/json`, at most 16 KB):

```json
{ "totalVnd": 4000000 }
```

| Field      | Rule                                                                       |
| ---------- | -------------------------------------------------------------------------- |
| `totalVnd` | **required**. Integer from `0` to `9007199254740991`. Strings are rejected |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Body is at most 16 KB, valid JSON, and an object following the table above, else `400 invalid-json` or `400 validation`.
3. Create the group and membership in one transaction: **`201`**, with the `Group` as the body.

## 4. `GET /v1/groups`

Lists every group the caller belongs to, ordered by `createdAt` descending (then `id` ascending).

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** `{ "groups": GroupSummary[] }`.

## 5. `GET /v1/groups/{groupId}`

Reads one group and its members (with each member's current `capVnd`).

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found` (never `403`, so group existence is not revealed).
3. Return **`200`** with the `Group`.

## 6. `POST /v1/groups/{groupId}/invite-token`

Rotates the group's invite token. The previous token stops working immediately. No request body is required.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `groupId` is a UUID, the group exists, and the caller is a member, else `404 not-found`.
3. Caller is the group's creator (`createdBy`), else `403 forbidden`.
4. Generate a new unique `inviteToken` and return **`200`** `{ "groupId": "<uuid>", "inviteToken": "<token>" }`.

## 7. `POST /v1/groups/join`

Joins the group identified by an invite token.

Request body (`application/json`, at most 16 KB):

```json
{ "inviteToken": "9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c" }
```

| Field         | Rule                           |
| ------------- | ------------------------------ |
| `inviteToken` | **required**. Non-empty string |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
3. A group has this `inviteToken`, else `404 not-found`.
4. Add the caller as a member (`capVnd: null`) if not already a member: **`200`** with the `Group`.

**Idempotency.** Joining a group the caller already belongs to is not an error: it returns `200` with the current `Group` and leaves the caller's existing `capVnd` and `updatedAt` unchanged.
