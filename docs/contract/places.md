# Places API: contract, version 1

Read-only endpoints over the shared checked place catalog (`data/`): search by category, district, opening time and price level, and read one place with its menu.

This file is the specification. If the code and this file disagree, the code is wrong. Contract changes belong in a separate commit that states why, never in the same commit as code or tests.

## 1. Shared rules

JSON UTF-8 conventions, integer VND amounts, RFC 9457 problem details (`application/problem+json`), and `/v1` versioning follow [`spending-cap.md`](spending-cap.md) sections 1, 3, and 6, with two differences specific to the catalog:

- **Public read-only:** `GET /v1/places` and `GET /v1/places/{id}` do not require an `Authorization` header (the checked place data is public and contains no PII). Signed-in requests work identically.
- **Place and item ids:** catalog string ids (`p001`…`p150`, `p001-m1`), matched case-sensitively, not UUIDs.

Opening hours are in Vietnam time (UTC+7). A closing time past `24:00` (e.g. `["17:00", "26:00"]` = 02:00 the next day) belongs to the opening weekday.

## 2. Resources

**PlaceSummary** (item in `GET /v1/places`):

```json
{
  "id": "p001",
  "name": "Bảo tàng Chứng tích Chiến tranh",
  "nameEn": "War Remnants Museum",
  "category": "museum",
  "categoryVi": "Bảo tàng",
  "district": "Quận 3",
  "address": "28 Võ Văn Tần, phường Xuân Hòa, Quận 3, TP.HCM",
  "lat": 10.7795,
  "lon": 106.692,
  "indoorOutdoor": "indoor",
  "ticketPriceVnd": 60000,
  "priceLevel": 2,
  "typicalDurationMin": 120,
  "openingHours": {
    "mon": [["07:30", "17:30"]],
    "tue": [["07:30", "17:30"]],
    "wed": [["07:30", "17:30"]],
    "thu": [["07:30", "17:30"]],
    "fri": [["07:30", "17:30"]],
    "sat": [["07:30", "17:30"]],
    "sun": [["07:30", "17:30"]]
  },
  "interests": ["history", "culture"],
  "isCandidate": true
}
```

**PlaceDetail** (returned by `GET /v1/places/{id}`): every field of `PlaceSummary`, plus:

| Field              | Meaning                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `description`      | short description of the place                                                                                                                   |
| `openingHoursNote` | free-text note on holidays, last ticket time, etc., or `null`                                                                                    |
| `images`           | array of usable Wikimedia Commons photos: `{ "url": string, "author": string, "license": string, "licenseUrl": string \| null, "page": string }` |
| `sources`          | array of `{ "url": string, "covers": string[] }`                                                                                                 |
| `menu`             | array of `{ "id": string, "name": string, "kind": "ticket" \| "food" \| "drink" \| "service", "priceVnd": integer }`                             |

**Photo licence rule.** Only entries from `data/places.json` whose `page` starts with `https://commons.wikimedia.org/wiki/File:`, whose `author` is non-empty, and whose `license` is known (non-empty and not starting with `chưa rõ` or `unknown`, case-insensitive) are returned in `images`. Because `data/images/` is not bundled in the repository, `url` is built from the Commons file name in `page`: `https://commons.wikimedia.org/wiki/Special:FilePath/<file>?width=800`. Places with no usable open-licensed Commons photo return `images: []`. `PlaceSummary` never includes `images`.

**Candidate rule.** `ticketPriceVnd` is required when the catalog loads (`load-catalog.ts`), so no place without a ticket price is ever served, let alone offered as a candidate. Among loaded places, `isCandidate` is `true` only when the place has at least one opening period in the week and at least one menu item (product owners' decision 1). Places with `isCandidate: false` may still appear in user search results here, but the agent's `search_places` tool never returns them as candidates.

## 3. `GET /v1/places`

Searches the catalog. All query parameters are optional and combined with AND.

| Query param  | Rule                                                                                                                                                                                          |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `category`   | one of the 12 categories (`museum`, `landmark`, `religious_site`, `park_nature`, `entertainment`, `art_culture`, `shopping_mall`, `market`, `street_food`, `restaurant`, `cafe`, `nightlife`) |
| `district`   | non-empty string matched exactly against the place's `district` (an unknown district returns an empty `places` list, not an error)                                                            |
| `priceLevel` | integer `1`, `2`, `3`, or `4`                                                                                                                                                                 |
| `openAt`     | `<weekday>-<HH:MM>` where `<weekday>` is `mon`…`sun` and `<HH:MM>` is `00:00`…`23:59` (UTC+7), e.g. `sat-14:30`                                                                               |

**How `openAt` matches.** A place matches `openAt` when the chosen instant lies inside any opening period of that weekday (`opens <= time < closes`), **or** inside a previous weekday's period that extends past `24:00` (e.g. `sat-01:00` matches Friday `["17:00", "26:00"]`). A midday break (e.g. `[["08:00", "11:30"], ["13:00", "17:00"]]`) does not match `12:00`.

Check order:

1. Validate all query parameters; any invalid `category`, `priceLevel`, or `openAt` returns **`400 validation`** listing every broken parameter (`pointer: ""`).
2. Return **`200`**:

```json
{
  "places": [],
  "filters": {
    "categories": [{ "value": "museum", "labelVi": "Bảo tàng" }],
    "districts": ["Bình Thạnh", "Quận 1", "Quận 3"],
    "priceLevels": [1, 2, 3, 4]
  }
}
```

- `places` is ordered by `id` ascending.
- `filters` is computed dynamically from the loaded catalog (never hard-coded in the frontend).

## 4. `GET /v1/places/{id}`

Returns full details and menu for one place.

Check order:

1. Look up `{id}` in the catalog; if missing, return **`404 not-found`**.
2. Return **`200`** with `PlaceDetail`.
