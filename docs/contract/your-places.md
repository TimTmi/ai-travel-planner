# Your Places API: contract, version 1

Endpoints for a signed-in user's personal places (want-to-go list, check-ins for the map of visits) and 1–5 star place reviews gated behind a check-in (brief section 4.3, rule `P2`).

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

Conventions, Supabase Auth verification, 16 KB body cap, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1–3 and 6.

- **Catalog place ids:** `{placeId}` is a case-sensitive catalog string id (`p001`…`p150`), never a UUID. Any unknown `{placeId}` returns **`404 not-found`**.
- **Privacy:** Want-to-go and check-in records belong strictly to the caller (`sub` from the verified token). No endpoint exposes another user's want-to-go list, check-ins, email, or raw user id.
- **Additional problem slug:**

| Slug                | Status | Title             | Meaning                                                        |
| ------------------- | ------ | ----------------- | -------------------------------------------------------------- |
| `check-in-required` | 409    | Check-in required | Caller tried to review a place they have not checked in to yet |

## 2. Resources

**PlaceRef** (catalog summary embedded in personal lists):

```json
{
  "placeId": "p001",
  "name": "Bảo tàng Chứng tích Chiến tranh",
  "nameEn": "War Remnants Museum",
  "category": "museum",
  "categoryVi": "Bảo tàng",
  "district": "Quận 3",
  "address": "28 Võ Văn Tần, phường Xuân Hòa, Quận 3, TP.HCM",
  "lat": 10.7795,
  "lon": 106.692
}
```

**WantToGoItem**:

```json
{
  "placeId": "p001",
  "createdAt": "2026-12-23T09:00:00.000Z"
}
```

**CheckInItem**:

```json
{
  "id": "b7c0e312-9a14-4d8e-8f2a-1d3f4c5e6a7b",
  "placeId": "p001",
  "checkedInAt": "2026-12-23T09:15:00.000Z"
}
```

**ReviewItem** (returned on `POST /v1/places/{placeId}/review`):

```json
{
  "id": "e4d2a190-5b6c-4a7d-9e8f-0a1b2c3d4e5f",
  "placeId": "p001",
  "stars": 5,
  "text": "Hiện vật rất ý nghĩa và trưng bày rõ ràng.",
  "createdAt": "2026-12-23T09:20:00.000Z",
  "updatedAt": "2026-12-23T09:20:00.000Z"
}
```

**PublicReviewItem** (item in `GET /v1/places/{placeId}/reviews`):

```json
{
  "id": "e4d2a190-5b6c-4a7d-9e8f-0a1b2c3d4e5f",
  "placeId": "p001",
  "authorLabel": "Thành viên",
  "isMine": false,
  "stars": 5,
  "text": "Hiện vật rất ý nghĩa và trưng bày rõ ràng.",
  "createdAt": "2026-12-23T09:20:00.000Z",
  "updatedAt": "2026-12-23T09:20:00.000Z"
}
```

`authorLabel` is the reviewer's trimmed `displayName` when set; otherwise `"Bạn"` when `isMine` is `true` and `"Thành viên"` when `isMine` is `false` (never an email or raw user id).

## 3. `GET /v1/me/places`

Returns the signed-in caller's want-to-go list, check-ins, and reviews (each enriched with `place: PlaceRef`), ordered newest first.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. Return **`200`**:

```json
{
  "wantToGo": [
    {
      "placeId": "p001",
      "createdAt": "2026-12-23T09:00:00.000Z",
      "place": { "...": "PlaceRef" }
    }
  ],
  "checkIns": [
    {
      "id": "b7c0e312-9a14-4d8e-8f2a-1d3f4c5e6a7b",
      "placeId": "p001",
      "checkedInAt": "2026-12-23T09:15:00.000Z",
      "place": { "...": "PlaceRef" }
    }
  ],
  "reviews": [
    {
      "id": "e4d2a190-5b6c-4a7d-9e8f-0a1b2c3d4e5f",
      "placeId": "p001",
      "stars": 5,
      "text": "Hiện vật rất ý nghĩa và trưng bày rõ ràng.",
      "createdAt": "2026-12-23T09:20:00.000Z",
      "updatedAt": "2026-12-23T09:20:00.000Z",
      "place": { "...": "PlaceRef" }
    }
  ]
}
```

## 4. `PUT /v1/me/want-to-go/{placeId}`

Adds `{placeId}` to the caller's want-to-go list. Idempotent: repeating the `PUT` keeps the existing record and returns `200`.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{placeId}` exists in the catalog, else `404 not-found`.
3. Upsert the want-to-go row and return **`200`** with `WantToGoItem`.

## 5. `DELETE /v1/me/want-to-go/{placeId}`

Removes `{placeId}` from the caller's want-to-go list. Idempotent: removing a place that is not currently saved still returns `204`.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{placeId}` exists in the catalog, else `404 not-found`.
3. Delete any matching row for the caller and return **`204`** with an empty body.

## 6. `POST /v1/places/{placeId}/check-in`

Records a check-in for the caller at `{placeId}` using the server clock. A user may check in to the same place more than once over time.

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{placeId}` exists in the catalog, else `404 not-found`.
3. Insert the check-in row and return **`201`** with `CheckInItem`.

## 7. `GET /v1/places/{placeId}/reviews`

Public read-only list of reviews for `{placeId}`, ordered newest `updatedAt` first. Each review's `authorLabel` uses the reviewer's trimmed `displayName` when set; if not set, it falls back to `"Bạn"` for the caller's own review (`isMine: true`) or `"Thành viên"` otherwise. An invalid or missing `Authorization` header is treated as anonymous (never fails with `401`).

Check order:

1. `{placeId}` exists in the catalog, else `404 not-found`.
2. Return **`200`**:

```json
{
  "placeId": "p001",
  "averageStars": 4.5,
  "count": 2,
  "reviews": []
}
```

`averageStars` is `null` when `count` is `0`, otherwise the arithmetic mean rounded to 1 decimal place.

## 8. `POST /v1/places/{placeId}/review`

Creates or updates the caller's review for `{placeId}` (at most one review per user per place; submitting again replaces `stars` and `text` in place and updates `updatedAt`).

Request body (`application/json`, at most 16 KB):

```json
{
  "stars": 5,
  "text": "Hiện vật rất ý nghĩa và trưng bày rõ ràng."
}
```

| Field   | Rule                                                                          |
| ------- | ----------------------------------------------------------------------------- |
| `stars` | **required**. Integer between `1` and `5` inclusive                           |
| `text`  | optional. String, trimmed, at most `1000` characters (defaults to `""` empty) |

Check order:

1. Caller is authenticated, else `401 unauthenticated`.
2. `{placeId}` exists in the catalog, else `404 not-found`.
3. Caller has at least one check-in at `{placeId}`, else **`409 check-in-required`** (`application/problem+json`). This runs before reading the body.
4. Body is at most 16 KB, valid JSON, and follows the table above, else `400 invalid-json` or `400 validation` (with pointer `/stars` or `/text`).
5. Upsert the caller's review for `{placeId}` and return **`201`** with `ReviewItem`.
