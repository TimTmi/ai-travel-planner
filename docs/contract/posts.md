# Posts API: contract, version 1

Endpoints for community moment posts, business promotional posts with admin moderation, likes, and comments (brief section 4.9, rule `P3`).

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

- **Kinds & statuses:**
  - `kind`: `"MOMENT"` | `"PROMO"`
  - `status`: `"PUBLISHED"` | `"PENDING"` | `"APPROVED"` | `"REJECTED"`
  - A `"MOMENT"` post is created with `status: "PUBLISHED"` and is publicly visible immediately.
  - A `"PROMO"` post may be created only by a user whose `users.role` is `"BUSINESS"`; it starts with `status: "PENDING"` and becomes publicly visible only after a user with `users.role === "ADMIN"` sets `decision: "APPROVED"`.
- **Visibility & privacy:**
  - Only posts with `status` `"PUBLISHED"` or `"APPROVED"` are public.
  - A `"PENDING"` or `"REJECTED"` post is never returned by `GET /v1/posts`, cannot be liked or commented on (`404 not-found`), and its comments are hidden (`404 not-found`) from everyone except its author and `"ADMIN"` users.
  - No response ever exposes an author's email address or raw `userId`.
- **Rule `P3` (agent isolation):** Promotional posts never reach or influence the AI planning agent.
- **Additional problem slug:**

| Slug               | Status | Title                      | Meaning                                                                   |
| ------------------ | ------ | -------------------------- | ------------------------------------------------------------------------- |
| `post-not-pending` | 409    | Post is not pending review | Admin tried to decide a post that is not a `"PROMO"` in `"PENDING"` state |

## 2. Resources

**PostSummary**:

```json
{
  "id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "kind": "MOMENT",
  "status": "PUBLISHED",
  "text": "Sáng cuối tuần ghé Bảo tàng Chứng tích Chiến tranh rất đáng đi!",
  "placeId": "p001",
  "place": {
    "placeId": "p001",
    "name": "Bảo tàng Chứng tích Chiến tranh",
    "nameEn": "War Remnants Museum",
    "category": "museum",
    "categoryVi": "Bảo tàng",
    "district": "Quận 3",
    "address": "28 Võ Văn Tần, phường Xuân Hòa, Quận 3, TP.HCM",
    "lat": 10.7795,
    "lon": 106.692
  },
  "authorLabel": "Minh",
  "authorRole": "MEMBER",
  "isMine": true,
  "likeCount": 2,
  "commentCount": 1,
  "likedByMe": false,
  "reviewedAt": null,
  "createdAt": "2026-12-23T10:00:00.000Z",
  "updatedAt": "2026-12-23T10:00:00.000Z"
}
```

`authorLabel` is the author's trimmed `displayName` when set; otherwise `"Bạn"` when `isMine` is `true`, `"Đối tác doanh nghiệp"` for `"BUSINESS"`, `"Quản trị viên"` for `"ADMIN"`, or `"Thành viên"` for `"MEMBER"`. `place` is `null` when `placeId` is `null`.

**PostComment**:

```json
{
  "id": "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
  "postId": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "authorLabel": "Thành viên",
  "authorRole": "MEMBER",
  "isMine": false,
  "text": "Cảm ơn bạn đã chia sẻ!",
  "createdAt": "2026-12-23T10:05:00.000Z"
}
```

## 3. `GET /v1/posts`

Public read-only feed of publicly visible posts (`status` `"PUBLISHED"` or `"APPROVED"`), ordered newest `createdAt` first. If a valid `Authorization: Bearer <token>` header is sent, `isMine` and `likedByMe` reflect the caller; an invalid or missing header is treated as anonymous (never fails with `401`).

Query parameters:

| Param  | Rule                                                     |
| ------ | -------------------------------------------------------- |
| `kind` | optional. `"MOMENT"` or `"PROMO"`, else `400 validation` |

Returns **`200`** `{ "posts": PostSummary[] }`.

## 4. `GET /v1/me/posts`

Returns all posts authored by the signed-in caller (including `"PENDING"` and `"REJECTED"` promotional posts), ordered newest `createdAt` first.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`** `{ "posts": PostSummary[] }`.

## 5. `POST /v1/posts`

Creates a moment or promotional post.

Request body (`application/json`, at most 16 KB):

```json
{
  "kind": "MOMENT",
  "text": "Sáng cuối tuần ghé Bảo tàng Chứng tích Chiến tranh rất đáng đi!",
  "placeId": "p001"
}
```

| Field     | Rule                                                                                                        |
| --------- | ----------------------------------------------------------------------------------------------------------- |
| `kind`    | **required**. `"MOMENT"` or `"PROMO"`                                                                       |
| `text`    | **required**. String, trimmed, `1` to `2000` characters                                                     |
| `placeId` | optional. `null`, omitted, or a case-sensitive catalog place id (`p001`…`p150`); unknown → `400 validation` |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
3. If `kind === "PROMO"` and caller's `users.role` is not `"BUSINESS"`, return **`403 forbidden`**.
4. Insert the post (`status: "PUBLISHED"` for `"MOMENT"`, `"PENDING"` for `"PROMO"`) and return **`201`** with `PostSummary`.

## 6. `GET /v1/admin/posts`

Lists promotional posts for moderation.

Query parameters:

| Param    | Rule                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------- |
| `status` | optional. `"PENDING"` (default), `"APPROVED"`, `"REJECTED"`, or `"ALL"`, else `400 validation` |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Caller's `users.role` is `"ADMIN"`, else **`403 forbidden`**.
3. Validate `status` query parameter, else `400 validation`.
4. Return **`200`** `{ "posts": PostSummary[] }` (only `"PROMO"` posts; oldest first when `status === "PENDING"`, newest first otherwise).

## 7. `POST /v1/admin/posts/{postId}/decision`

Approves or rejects a pending promotional post.

Request body (`application/json`, at most 16 KB):

```json
{ "decision": "APPROVED" }
```

| Field      | Rule                                       |
| ---------- | ------------------------------------------ |
| `decision` | **required**. `"APPROVED"` or `"REJECTED"` |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Caller's `users.role` is `"ADMIN"`, else **`403 forbidden`**.
3. `{postId}` is a valid UUID of an existing post, else **`404 not-found`**.
4. Post has `kind === "PROMO"` and `status === "PENDING"`, else **`409 post-not-pending`** (runs before reading the body).
5. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
6. Update `status`, `reviewedBy`, and `reviewedAt`, and return **`200`** with `PostSummary`.

## 8. `PUT /v1/posts/{postId}/like` and `DELETE /v1/posts/{postId}/like`

Idempotent like and unlike on a publicly visible post.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{postId}` is a valid UUID of a publicly visible post (`status` `"PUBLISHED"` or `"APPROVED"`), else **`404 not-found`**.
3. Upsert (`PUT`) or delete (`DELETE`) the caller's like and return **`200`**:

```json
{
  "postId": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "likedByMe": true,
  "likeCount": 1
}
```

## 9. `GET /v1/posts/{postId}/comments`

Lists comments on a post, ordered oldest `createdAt` first. Supports optional `Authorization: Bearer <token>` (same anonymous fallback as `GET /v1/posts`).

Check order:

1. `{postId}` is a valid UUID of a post visible to the caller (publicly visible, or caller is the author or `"ADMIN"`), else **`404 not-found`**.
2. Return **`200`** `{ "postId": string, "comments": PostComment[] }`.

## 10. `POST /v1/posts/{postId}/comments`

Adds a comment to a publicly visible post.

Request body (`application/json`, at most 16 KB):

```json
{ "text": "Cảm ơn bạn đã chia sẻ!" }
```

| Field  | Rule                                                    |
| ------ | ------------------------------------------------------- |
| `text` | **required**. String, trimmed, `1` to `1000` characters |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{postId}` is a valid UUID of a publicly visible post (`status` `"PUBLISHED"` or `"APPROVED"`), else **`404 not-found`**.
3. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation`.
4. Insert the comment and return **`201`** with `PostComment`.
