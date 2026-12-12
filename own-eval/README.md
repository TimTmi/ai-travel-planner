# Own Evaluation Requests (T2.2)

This directory contains our team's own 10 evaluation requests (`o01`–`o10`), kept outside `data/` and `eval/` so the published files and their `SHA256SUMS` remain untouched byte for byte.

## Files

- `requests.jsonl` — 10 requests in the `eval/README.md` JSONL format (`asOf: 2026-12-14`, all dates within the 7-day forecast window `2026-12-14`..`2026-12-20`, all starting points in `data/travel_time_matrix.json`, all interest tags from our 17 allowed tags).
- `weather.json` — Derived from `data/weather.json` with afternoon rain on `2026-12-16` raised above 60% (`12:00`–`16:59`: `75, 85, 90, 80, 65`) and an exact `60%` boundary hour at `11:00` (since the frozen dev-set `data/weather.json` has no hour above 60%).
- `build-data.mjs` — Copies `places.json`, `menu_items.json`, and `travel_time_matrix.json` from `data/` alongside `own-eval/weather.json` into a target directory outside `data/` (defaulting to the gitignored `.cache/own-eval-data`).

## Scenario Coverage

| ID    | Date(s) (Weekday)       | Hours         | Start  | Budget                                                       | Focus / Constraint Tested                                                                            |
| ----- | ----------------------- | ------------- | ------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `o01` | `2026-12-19` (Sat)      | `09:00–18:00` | `p014` | Group (4), total 1,000,000, caps `150k / 300k / 450k / null` | **Different member caps:** lowest cap (`150,000 VND`) binds every member.                            |
| `o02` | `2026-12-14` (Mon)      | `08:30–17:30` | `p014` | Group (2), total 500,000, caps `250k / 250k`                 | **Closed weekday:** Monday closes 7 major museums/art spaces (`p002`, `p008`, `p063`, `p064`, etc.). |
| `o03` | `2026-12-16` (Wed)      | `09:00–17:00` | `p037` | Group (3), total 900,000, caps `300k / 300k / none`          | **Outdoor + rain > 60%:** outdoor-leaning interests; morning dry (`<= 60%`), afternoon > 60% rain.   |
| `o04` | `2026-12-17` (Thu)      | `10:00–20:00` | `p018` | Individual (`me`), 250,000                                   | **Individual budget:** standard single-person day plan.                                              |
| `o05` | `2026-12-18` (Fri)      | `09:00–17:00` | `p128` | Individual (`me`), 75,000                                    | **Tight budget:** forces selecting cheapest menu items (e.g., 35k drink + 35k food <= 75k).          |
| `o06` | `2026-12-15` (Tue)      | `09:00–18:00` | `p037` | Group (3), total 900,000, caps `250k / 350k / 300k`          | **Tuesday closure + family:** `p048` Dam Sen Water Park and `p059` closed on Tuesday; mixed caps.    |
| `o07` | `2026-12-19` (Sat)      | `10:00–16:00` | `p005` | Individual (`me`), 180,000                                   | **Midday lunch breaks:** split opening periods (e.g., `p005`, `p015`, `p033` closed around noon).    |
| `o08` | `2026-12-20` (Sun)      | `08:00–16:30` | `p030` | Group (3), total 400,000, caps `80k / 200k / none`           | **Tight group cap in Cho Lon (District 5):** `80,000 VND` lowest cap across 3 members.               |
| `o09` | `2026-12-18` (Fri)      | `17:30–23:30` | `p017` | Group (2), total 1,200,000, caps `500k / 700k`               | **Late evening & nightlife:** evening window up to `23:30` without crossing midnight.                |
| `o10` | `2026-12-19..20` (S–Su) | `08:30–19:30` | `p017` | Group (3), total 1,500,000, no caps                          | **Two-day weekend group:** weekend closure (`p026`), multi-day `EMPTY_DAY`, group-total-only budget. |

## Usage

Assemble the combined data folder (outside `data/`) and validate it:

```bash
node own-eval/build-data.mjs
node eval/eval.mjs --data .cache/own-eval-data --check-data
```

Run `eval.mjs` against agent outputs produced on `own-eval/requests.jsonl`:

```bash
node eval/eval.mjs \
  --data .cache/own-eval-data \
  --requests own-eval/requests.jsonl \
  --plans runs/<date>-own/plans.jsonl \
  --tools runs/<date>-own/tool-log.jsonl
```
