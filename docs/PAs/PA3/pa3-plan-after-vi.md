# Kế hoạch PA#3, phần 2: sau khi có các file của môn học

Hạn nộp: **Thứ Năm 10/12/2026, 22:00**. Đọc `pa3-plan-before-vi.md` trước: các track, điểm nối và quy tắc commit ở đó vẫn áp dụng.

Cả hai đợt file của môn học đã nằm trong repository, nguyên vẹn từng byte, mỗi đợt kèm `SHA256SUMS` riêng, và `apps/api/src/catalog/published-files.spec.ts` làm CI đỏ nếu một file trong hai thư mục bị đổi, thêm hoặc mất (PR #42).

| Đợt    | Nội dung                                                                                                                                | Từ             | Trong repo                                                                                                                                                                                                                                                                      |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1** | Dữ liệu địa điểm trong `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `weather.json`, `README.md`, `csv/`        | product owners | ✅ PR #40: `data/` của họ ở commit `b8b2dd5` (10/12). Nó thay bản export từ bài đăng Facebook của họ (commit `656d8b2`), bản mà `eval.mjs --check-data` từ chối (AI-LOG, 2026-12-11). Dev set được làm trên commit `50d277c` của họ (9/12); địa điểm, menu và ma trận giống hệt |
| **T2** | `eval/`: `eval.mjs`, `README.md`, `dev-set/` (12 request `d01`–`d12`, `weather.json` cố định), `fixtures/` (hư cấu, chỉ để thử bộ chấm) | giảng viên     | ✅ PR #41, đúng như công bố ngày 10/12                                                                                                                                                                                                                                          |

`node eval/eval.mjs --data data --check-data` cho `PASS`. README của bộ eval (`eval/README.md`) định nghĩa định dạng request, plan và tool log, cùng các quy tắc có chỗ khác với của ta: T1.2 liệt kê chúng, và T1.6–T1.11 là phần việc chúng sinh ra.

## Trạng thái

| Việc                                                                          | Track  | Trạng thái                                                   |
| ----------------------------------------------------------------------------- | ------ | ------------------------------------------------------------ |
| T1.1 · Commit nguyên vẹn các file công bố                                     | A      | ✅ PR #40 (dữ liệu), #41 (eval), #42 (test)                  |
| T1.2 · Đối chiếu bộ eval với code của ta                                      | cả hai | ✅ kết quả bên dưới                                          |
| T1.3 · Loader từ định dạng công bố                                            | B      | → kế hoạch trước, B6                                         |
| T1.4 · Tìm kiếm và chi tiết trên dữ liệu thật                                 | B      | → kế hoạch trước, B6                                         |
| T1.5 · Cách tính chi tiêu, ma trận di chuyển, ngày lễ                         | A      | → kế hoạch trước, A2, A3, D9                                 |
| T1.6 · Thời tiết từ thư mục dữ liệu, theo định dạng bộ eval                   | A      | ✅ PR #46                                                    |
| T1.7 · Validator: chặng đầu của mỗi ngày                                      | A      | ✅ PR #47                                                    |
| T1.8 · Validator: mỗi thành viên có món ở mọi điểm dừng                       | A      | ✅ PR #48                                                    |
| T1.9 · Validator: ngày nào cũng có điểm dừng, từ chối chỗ không phải ứng viên | A      | ✅ PR #49                                                    |
| T1.10 · Mưa chỉ trong cửa sổ dự báo tính từ `asOf`                            | A      | ✅ PR #50                                                    |
| T1.11 · Tham số tool theo tên của eval                                        | A      | ✅ đổi theo eval (a), AI-LOG 2026-12-12                      |
| T2.1 · Lệnh agent (CLI)                                                       | A      | ✅ `pnpm agent`, AI-LOG 2026-12-12                           |
| T2.2 · Request của riêng ta                                                   | B      | ✅ PR #53 (`own-eval/`, 10 requests)                         |
| T2.3 · Commit lần chạy + báo cáo `eval.mjs`                                   | A      | ✅ `runs/2026-12-12-dev`, `-own`: PASS, PA3.md               |
| T2.4 · Sửa những gì eval phát hiện                                            | cả hai | ⬜                                                           |
| T2.5 · Chi phí một plan, kèm phép tính                                        | A      | ✅ $0.0148 một plan (lần chạy dev), README.md                |
| I1 · Từ đầu đến cuối trên deployment                                          | cả hai | ✅ PASS (PR #55 `/api/open-meteo`, E2E 2 tài khoản, 0 key)   |
| I2 · Tự chạy checklist của người chấm                                         | cả hai | ✅ đều đạt: offline 37 s, deployment, AI-LOG 2026-12-13      |
| I3 · Tài khoản test và group mẫu                                              | B      | ✅ 4 tài khoản, group `8ddee4d5-7d57-4eb4-b2f0-d4e986d57e66` |
| H · Nộp bài                                                                   | cả hai | ⬜                                                           |

Toàn bộ các việc của kế hoạch trước đã hoàn thành (**B6** PR #43, **B7** PR #44, **B8** PR #52). Còn lại: **T2.4** (để lại cho PA#4) và **H · Nộp bài**. Trong H, PA3.md và README.md đã viết xong, trừ link video quay màn hình (AI-LOG 2026-12-13); còn SELF_ASSESSMENT_REPORT.md, tag `pa3` và file zip.

## Sơ đồ phụ thuộc

```
T1 + T2 trong repo (xong) ──► T1.2 kết quả (xong) ──┬─► T1.6 đọc thời tiết ─────────────┐
                                                    ├─► T1.7–T1.10 validator, cửa sổ ───┤
                                                    └─► T1.11 tham số tool ─────────────┴─► T2.1 lệnh agent ──► T2.2 request riêng ──► T2.3 commit lần chạy + báo cáo ──► T2.4 sửa ──► (chạy lại T2.3)
                                                                                                                                                                      │
B6–B8 kế hoạch trước ──► I1 từ đầu đến cuối trên deployment ──► I2 checklist người chấm ──► I3 tài khoản test ──► H nộp bài ◄──────────────────────────────────────────┘
```

## T1 · Dữ liệu và định dạng

### T1.1 · Commit nguyên vẹn các file công bố ✅

- `data/` và `eval/` giống từng byte bản công bố, mỗi thư mục có `SHA256SUMS`, cả hai nằm trong `.prettierignore` (ESLint chỉ chạy trong `apps/`), và test checksum kiểm cả hai. `AGENTS.md` cấm sửa `data/`; `eval/` cũng vậy (rubric: 0 điểm tiêu chí 5 nếu `eval.mjs` hoặc file dữ liệu bị sửa).
- README.md và PA3.md ghi phiên bản dữ liệu bằng commit của product owners (`b8b2dd5`, dữ liệu ngày 9/12 cộng `weather.json` ngày 10/12) và checksum trong `data/SHA256SUMS`. "Kiểm tra 24/11/2026" là ngày các địa điểm được kiểm tra, không phải phiên bản.

### T1.2 · Đối chiếu bộ eval với code của ta ✅

Đã đọc `eval/README.md` đối chiếu với type domain, validator, các tool và agent. Những gì nó thay đổi:

**Định dạng** (cả ba là việc của CLI, T2.1):

| Định dạng         | Của bộ eval                                                                                                                                                                                                                  | Của ta                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Request (đầu vào) | `id`, `asOf`, `dates[]`, `hours: {from, to}`, `startingPoint` (một place id với dữ liệu của product owners), `budget` (`individual` + `amount`, hoặc `group` + `total` + `members[{id, cap?}]`), `interests` theo thành viên | `PlanRequest`: `dates`, `dayStart`/`dayEnd`, `start`, `groupTotalVnd`, `members` gắn nhãn `m1, m2, …` |
| Plan (đầu ra)     | mỗi request một dòng: `requestId`, `stops[{date, place, start, end, items[{item, qty?, for?}]}]`, `perPersonCost`, `toolCalls`, `seconds`                                                                                    | `Schedule`: `stops[{placeId, date, start, end, items: {m1: [ids]}}]`                                  |
| Tool log (đầu ra) | mỗi lời gọi một dòng: `requestId`, `seq`, `tool`, `args` (là chuỗi khi tham số của model không phải JSON hợp lệ)                                                                                                             | run log của ta (A8)                                                                                   |

- Thành viên của ngân sách cá nhân tên là `me`, và id thành viên group là id của chính request: CLI ánh xạ chúng sang nhãn của ta và ngược lại.
- Giờ: eval muốn điểm dừng sau nửa đêm nằm ở ngày hôm sau (`01:00`), và một điểm dừng không bao giờ vắt qua nửa đêm. Ta ghi nó là `25:00` ở ngày mở cửa, nên CLI phải đổi.
- `interests` là chữ tự do trong định dạng (fixture dùng `coffee`, `markets`). Dev set chỉ dùng 17 tag của ta. Eval không chấm sở thích.

**Quy tắc** (validator, `apps/api/src/domain/validate.ts`):

| Quy tắc của eval                                                                              | Của ta                                                                             | Việc  |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----- |
| `PLACE_NOT_FOUND`, `ITEM_NOT_FOUND`                                                           | `unknown-place`, `unknown-item`                                                    | —     |
| `PLACE_NOT_CANDIDATE`: không có giờ, không có giá vé hoặc không có menu                       | `not-candidate`, cả khi Save; mọi quy tắc khác của điểm dừng vẫn chạy              | T1.9  |
| `NO_ITEM`: mỗi thành viên chọn ít nhất một món ở mọi điểm dừng, kể cả vé vào cửa 0 VND        | `no-item` ở mọi điểm dừng (T1.8); `missing-ticket` vẫn ở chỗ có bán vé             | T1.8  |
| `OUTSIDE_REQUEST`                                                                             | `outside-request` (chỉ trên bản nháp)                                              | —     |
| `CLOSED`: nằm trong một khung giờ của thứ đó; khung qua nửa đêm bị tách ở 24:00               | `closed` (A1 giữ nó ở ngày mở cửa; cùng kết quả với điểm dừng không vắt qua 24:00) | —     |
| `TRAVEL_TIME`, kể cả **điểm dừng đầu tiên của mỗi ngày, từ `startingPoint` lúc `hours.from`** | `travel-time` chỉ giữa các điểm dừng; chặng từ điểm xuất phát bị bỏ qua (D8)       | T1.7  |
| `RAIN`: trên 60% ở giờ mà điểm dừng chạm vào, chỉ cho các ngày từ `asOf` đến `asOf` + 6       | `rain` trên mọi giờ mà nguồn thời tiết trả về                                      | T1.10 |
| `OVER_AMOUNT`, `OVER_CAP` (mỗi thành viên trong cap **thấp nhất**), `OVER_TOTAL`              | `over-member-cap`, `over-group-total`, cùng cách hiểu (A3 quy tắc 4)               | —     |
| `COST_MISMATCH`: `perPersonCost` bằng con số eval tính, đủ mọi thành viên                     | `compute_cost` (A2); CLI ghi kết quả của nó, không bao giờ của model               | T2.1  |
| `EMPTY_DAY`: ngày được yêu cầu nào cũng có điểm dừng                                          | `no-stops` cho mỗi ngày không có điểm dừng nào trước 24:00 (chỉ trên bản nháp)     | T1.9  |
| `TOOL_LIMIT`, `TIME_LIMIT`, `TOOL_COUNT_MISMATCH`                                             | các giới hạn A5; số đếm lấy từ chính các bản ghi của log                           | T2.1  |
| `SCHEMA`, `MISSING_PLAN`, `MALFORMED_LINE`, `UNKNOWN_REQUEST`, `DUPLICATE_PLAN`               | CLI ghi đúng một dòng hợp lệ cho mỗi request                                       | T2.1  |

Eval không đọc mã quy tắc của ta: API giữ tên riêng (`plan-runs.md`), và PA3.md ánh xạ chúng sang tên của eval.

**Tham số tool.** Eval chấm cấu trúc mọi lời gọi trong log, theo tên tham số của nó và không có tham số thừa (mục tiêu: ít nhất 80% đúng, tính từ PA#4). Tool nào của ta cũng khác:

| Tool                            | Tham số của eval                                                                              | Của ta                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `get_profile`                   | `member` (bắt buộc)                                                                           | không có                                                        |
| `search_places`                 | tuỳ chọn `type`, `district`, `setting` (`indoor`/`outdoor`), `date`, `time`, `priceLevel` 1–4 | `category`, `district`, `priceLevel`, `interests`, `openDuring` |
| `get_menu`                      | `place` (một chỗ)                                                                             | `placeIds` (một danh sách)                                      |
| `get_travel_time`               | `from`, `to` (một cặp)                                                                        | `placeIds` (một danh sách)                                      |
| `get_weather`                   | `date`, tuỳ chọn `hour` 0–23                                                                  | không có                                                        |
| `compute_cost`, `validate_plan` | `stops`, theo định dạng plan ở trên                                                           | định dạng lịch trình của ta                                     |

Chỉ tham số được kiểm: tool trả về gì là việc của ta (T1.11).

**Ngưỡng** (tính từ PA#4; PA#3 chỉ báo cáo): 0 plan vượt cap hoặc tổng, ít nhất 80% lời gọi tool đúng cấu trúc, p90 của `seconds` dưới 60 giây, không có `TOOL_LIMIT` hay `TIME_LIMIT`, không vi phạm nào khác. Thiếu plan là trượt, và bản nháp có cảnh báo đỏ mà vi phạm quy tắc cũng trượt.

Nếu một thay đổi chạm vào quy tắc validator, test đổi **trong commit riêng trước**, với message trích `eval/README.md`. Đó là thay đổi quy tắc có lý do được ghi lại, không phải nới test để pass. Mỗi quy tắc Save mới hoặc thay đổi vào `docs/contract/plan-runs.md` trước, trong một commit chỉ có tài liệu (contract-first).

### T1.6 · Thời tiết từ thư mục dữ liệu, theo định dạng bộ eval (A) ✅

- Định dạng của bộ eval: `{"days": {"2026-12-14": {"holiday": null, "rain": [24 giá trị, % mỗi giờ từ 00:00]}}}`, ở `<data>/weather.json`. `fileWeatherSource` của ta đọc dạng theo giờ của Open-Meteo, nên thêm một bộ đọc cho dạng này (mưa theo giờ và tên ngày lễ). CLI chỉ dùng nguồn này (tiêu chí 5: "reads weather from the data folder, not from the live forecast"). Deployment giữ Open-Meteo và danh sách ngày lễ đã commit (D9).
- Bộ đọc nhận mọi file mà eval chấp nhận và trả về mọi ngày có trong file. Nó không biết `asOf` của request, nên cửa sổ dự báo và việc kiểm tra giờ bị thiếu thuộc T1.10.
- Test quy tắc mưa vẫn dùng file thời tiết cố định, nên chứng minh được quy tắc dù dự báo trực tiếp nói gì.

### T1.7 · Validator: chặng đầu của mỗi ngày (A) ✅

- Mỗi ngày bắt đầu ở điểm xuất phát lúc `dayStart`: điểm dừng đầu tiên của mỗi ngày cần đủ thời gian di chuyển từ điểm xuất phát, tra theo chiều, trước khi bắt đầu. Khi điểm xuất phát là **place id**, ma trận có nó, nên kiểm (`TRAVEL_TIME` của eval). Khi điểm xuất phát là **toạ độ** (deployment, D8), vẫn không có thời gian từ chỗ đến chỗ: bỏ qua chặng đó như hiện nay. Cập nhật D8 trong kế hoạch trước và `plan-runs.md`.
- Test: điểm dừng đầu bắt đầu quá sớm sau `dayStart`, ở mỗi ngày của lịch hai ngày; khoảng trống bằng đúng thời gian di chuyển thì qua.

### T1.8 · Validator: mỗi thành viên có món ở mọi điểm dừng (A) ✅

- Mỗi thành viên trong `memberMap` có ít nhất một món ở mọi điểm dừng, kể cả vé vào cửa 0 VND (`NO_ITEM` của eval). `missing-ticket` giữ nguyên: ở chỗ có bán vé, một trong các món đó là vé. Một mã quy tắc mới, `no-item` (`plan-runs.md` mục 1, quy tắc 7 của A3 trong kế hoạch trước), áp dụng cả khi Save, vì sửa tay có thể bỏ hết món của một thành viên.
- Những gì nó kiểm ở chỗ khác eval (AI-LOG, 2026-12-11): một món không tồn tại, hoặc món của địa điểm khác, không được tính là món (eval tính nó và chỉ báo `ITEM_NOT_FOUND`), nên chặt hơn. Một địa điểm không tồn tại chỉ được kiểm bởi `unknown-place`, như eval bỏ qua nó. Một địa điểm không phải ứng viên vẫn được kiểm (eval bỏ qua; T1.9 từ chối nó). Thành viên không có món ở địa điểm có vé là một `missing-ticket` và một `no-item`; ở các xưởng gốm p059–p062 hai quy tắc yêu cầu như nhau, và cả hai đều được báo.
- `entry` của `get_menu` bỏ `"none"`: là `"ticket"` khi địa điểm có giá vé và bán món vé, còn lại là `"any-item"`, kể cả địa điểm miễn phí. Prompt giai đoạn 2 nói mọi thành viên có một món ở mọi điểm dừng.
- Test: một thành viên không có món ở một điểm tham quan miễn phí; một thành viên chỉ có đồ uống ở quán cà phê thì qua; một thành viên không có món ở địa điểm có vé bị báo cả hai quy tắc.

### T1.9 · Validator: ngày nào cũng có điểm dừng, từ chối chỗ không phải ứng viên (A) ✅

- `EMPTY_DAY`: mở rộng `no-stops` cho từng ngày được yêu cầu (chỉ trên bản nháp, như `no-stops` hiện nay: người dùng có thể xoá trống một ngày bằng tay). Bản nháp của CLI đi qua nó, nên agent sẽ sửa.
- `PLACE_NOT_CANDIDATE`: điểm dừng ở chỗ không phải ứng viên (`isCandidate`) bị từ chối, cả khi Save. Mọi chỗ trong `data/` hiện đều qua, nên test dùng p901 và p902 của fixture.
- Những gì nó kiểm ở chỗ khác eval (AI-LOG, 2026-12-12): một ngày được lấp bởi một điểm dừng trong ngày đó bắt đầu trước 24:00; điểm dừng từ 24:00 không lấp ngày nào (eval đọc nó ở ngày hôm sau), nên chặt hơn, không bao giờ lỏng hơn. Ở chỗ không phải ứng viên, mọi quy tắc khác vẫn chạy, kể cả `no-item` (eval bỏ qua `NO_ITEM` ở đó), nên chặt hơn. Một địa điểm mà ngày nào cũng là `[]` thì ở đây là `not-candidate` và `closed`, với eval chỉ là `CLOSED`. Trong CLI, giờ của eval kết thúc muộn nhất lúc 24:00, nên điểm dừng từ 24:00 đã là `outside-request`.

### T1.10 · Mưa chỉ trong cửa sổ dự báo tính từ `asOf` (A) ✅

- Quy tắc mưa áp dụng cho các ngày từ `asOf` đến `asOf` + 6 (`asOf` là ngày 1). Thời tiết của dev set có dòng cho 21–22/12, ngoài cửa sổ của dev set (14–20/12). Giữ validator không có đồng hồ (A7): nguồn thời tiết của CLI bỏ các dòng nằm ngoài cửa sổ theo `asOf` của request. Trên deployment, `forecast_days=7` của Open-Meteo đã cho đúng cửa sổ đó.
- Thiếu một giờ trong cửa sổ là dữ liệu sai với eval (mã thoát 2, `loadRequests`): lệnh agent cũng từ chối, trước mọi lời gọi model, ghi tên file, request, ngày và giờ đó. Phạm vi theo eval: mỗi ngày được yêu cầu nằm trong cửa sổ, từ `hours.from` đến `hours.to`.
- Test: một giờ mưa ở ngày `asOf` + 7 không từ chối gì; hàm kiểm tra nêu một giờ bị thiếu trong cửa sổ, theo ngày và giờ, và không nêu giờ thiếu ngoài cửa sổ. Lệnh thuộc T2.1, nên việc lệnh dừng được test ở đó.

### T1.11 · Tham số tool theo tên của eval (A, quyết định trước) ✅

**Quyết định:** đổi bảy tool theo tham số của eval trước lần chạy commit (khuyến nghị: cổng PA#4 tính nó, và không phải chạy lại), hoặc giữ tham số của ta cho PA#3 và báo cáo trung thực điểm cấu trúc. Cách nào cũng ghi vào AI-LOG.

Nếu đổi:

- Schema zod của mỗi tool (`.strict()`) nhận đúng tham số của eval. Prompt và định nghĩa tool gửi cho model đổi theo.
- **`get_profile {member}` vẫn an toàn** (bẫy của tiêu chí 2: "`get_profile` đọc member id từ tham số của model"): `member` là một nhãn trong request của chính lần chạy (`me`, `m1`, …), chỉ được tra trong lần chạy của session. Giá trị khác là lỗi tool. Một test gửi nhãn của lần chạy khác và một user id.
- **Giới hạn 12 lời gọi chặt hơn** khi `get_menu` một chỗ mỗi lần và `get_travel_time` một cặp mỗi lần. Tham số là cố định, nhưng tool trả về gì là của ta: `search_places` có thể trả về món của mỗi chỗ kèm id và giá, và số phút di chuyển từ điểm xuất phát, để một plan cần ít lời gọi `get_menu` và `get_travel_time`. Kiểm số lời gọi trên các request hai ngày (d04, d10) và group 5 người (d08).
- **Model cần chặng đầu của mỗi ngày** (T1.7): số phút từ điểm xuất phát là id địa điểm tới điểm dừng đầu tiên của mỗi ngày. `get_travel_time` của ta nhận 13 id cho việc đó, 12 chỗ của đề xuất và điểm xuất phát; với một cặp mỗi lần gọi, `search_places` trả về số phút từ điểm xuất phát (ở trên) giúp nó không tốn một lời gọi cho mỗi ngày.
- `compute_cost` và `validate_plan` nhận `stops` theo định dạng plan; model cũng viết lịch trình theo định dạng đó, và một schema ánh xạ nó sang `Schedule` của ta. HTTP API giữ định dạng riêng (`plan-runs.md`).
- `search_places` mất bộ lọc `interests`: model đọc sở thích của mỗi chỗ từ kết quả.

**Đã quyết (AI-LOG, 2026-12-12): ta đổi theo eval.** Những gì ta chọn ở chỗ eval để ngỏ:

- **Kiểu.** Tên tham số đúng như của eval, và mỗi kiểu bằng của eval hoặc chặt hơn, không bao giờ lỏng hơn: `type` và `district` là enum (các loại của ta, các quận của ứng viên), một điểm dừng là strict object, `stops` tối đa 30. Một giá trị mà cấu trúc của eval chấp nhận vẫn có thể là lỗi tool với lần chạy này (một ngày hay một thành viên không thuộc lần chạy).
- **Nhãn.** Model thấy và gửi nhãn của ta `m1, m2, …` (ngân sách cá nhân là `m1`): lệnh agent ánh xạ id của request (`me`, id của group) sang chúng và ngược lại (T2.1). `get_profile {member}` trả về một thành viên trong request của chính lần chạy; giá trị khác (`m3` trong lần chạy hai người, `me`, một user id) là lỗi tool.
- **`search_places`.** `type` là `category` của ta (eval đọc `category` của product owners là loại địa điểm), `setting` là `indoor_outdoor`. `date`, một ngày của lần chạy: các chỗ mở cửa lúc nào đó trong giờ của ngày đó. `time` (`00:00`–`24:00`): các chỗ mở cửa ở phút đó (một khoảng có giờ mở <= time < giờ đóng), vào `date`, hoặc vào bất kỳ ngày nào của lần chạy nếu không có `date`. Kết quả vẫn xếp theo sở thích của các thành viên và liệt kê sở thích của từng chỗ.
- **Nó trả về gì, để 12 lời gọi là đủ.** Mỗi chỗ còn có menu (`entry` và các món, như `get_menu` trả), `minutesFromStart` (`null` khi điểm xuất phát không phải địa điểm hoặc không biết đường) và `minutesTo`, số phút từ nó tới từng chỗ khác trong danh sách. Ở giai đoạn 2, các ứng viên người dùng giữ lại đứng đầu và chỗ đã bị bỏ không bao giờ xuất hiện (ngữ cảnh tool mang cả hai), nên một lần tìm cho giai đoạn 2 mọi menu và mọi chặng, kể cả chặng đầu của mỗi ngày. `get_menu {place}` và `get_travel_time {from, to}` (một chiều) dành cho chỗ hay chặng mà lần tìm không cho.
- **`get_weather {date, hour?}`.** `date` là một trong các ngày quy tắc 5 đọc cho lần chạy (`weatherDates`: mỗi ngày, và ngày sau khi ngày kết thúc sau 24:00), nếu không là lỗi tool; nó trả 24 giờ của ngày đó, hoặc một giờ, và ngày lễ của ngày đó. Nó chỉ đọc nguồn nó được tạo cùng, nên khi T2.1 tạo tool cho từng request trên `forecastWindowSource` thì cửa sổ vẫn giữ.
- **`stops`.** `compute_cost`, `validate_plan` và câu trả lời của giai đoạn 2 nhận `stops` theo định dạng plan, và một schema (`domain/plan-stops.schema.ts`) kiểm hình dạng của eval và ánh xạ nó sang `Schedule` của ta: mỗi mục cho mỗi thành viên trong `for` (mọi người nếu không có) món đó `qty` lần, và một thành viên không thuộc lần chạy là lỗi schema; một điểm dừng bắt đầu và kết thúc không muộn hơn `dayStart` vào ngày sau một ngày được yêu cầu có giờ kết thúc sau 24:00 thuộc về tối hôm đó (`00:30` ngày sau là `24:30`); điểm dừng vắt qua `dayStart` ở lại ngày của nó, nằm ngoài yêu cầu ở cả hai ngày, nên một điểm dừng bị dời không bao giờ kết thúc lúc `48:00`, giờ mà định dạng lịch của ta từ chối. Trong lệnh agent giờ kết thúc không quá 24:00, nên không điểm dừng nào bị dời. Chiều ngược lại, `Schedule` sang định dạng plan, là việc của T2.1.
- **Ngân sách lời gọi**, bằng suy luận (không gọi model thật). d04 và d10, hai ngày: giai đoạn 1 là một lần tìm và `get_weather` cho mỗi ngày (3), giai đoạn 2 một lần tìm, `compute_cost` và `validate_plan` (3), 6 trên 12, còn chỗ cho `validate_plan` của một vòng sửa và vài `get_menu` hay `get_travel_time`. d08, một ngày và 5 thành viên: không cần `get_profile` (request đã cho sở thích của từng thành viên), nên 2 + 3. Một test `FakeModel` tạo một bản nháp hợp lệ hai ngày trong 6 lời gọi.

## T2 · Bộ eval

### T2.1 · Lệnh agent (A) ✅

- Một lệnh duy nhất, ghi trong README.md:
  `pnpm agent --data data --requests eval/dev-set/requests.jsonl --out runs/<ngày>-dev`
  Nó build `apps/api` rồi chạy `dist/agent/command/main.js` từ thư mục gốc của repository, nên các đường dẫn tính từ gốc. Cả ba tùy chọn đều bắt buộc. Nó từ chối một thư mục `--out` đã có một trong ba file của nó, để một lần chạy đã commit không bao giờ bị ghi đè, và một thư mục nó không ghi được (một file, hoặc một thư mục nằm dưới một file): exit 2, trước mọi lời gọi model.
- Nó đọc định dạng request của bộ eval và ghi ba file vào `--out`, theo thứ tự các request: mỗi request một dòng trong `plans.jsonl` và `runs.jsonl`, mỗi lời gọi tool một dòng trong `tool-log.jsonl`:
  - `plans.jsonl`, theo định dạng plan của bộ eval (T1.2);
  - `tool-log.jsonl`, mọi lời gọi tool **đúng như model đã gọi** (tham số thô, kể cả lời gọi bị từ chối, tham số không phải JSON thì ghi thành chuỗi);
  - `runs.jsonl`, của ta, eval không đọc: `requestId`, `inputTokens`, `outputTokens`, `repairRounds`, `elapsedMs`, giới hạn của cảnh báo, các vi phạm của bản nháp, và giai đoạn cùng loại lỗi của lần chạy lỗi. Chi phí của T2.5 lấy từ đây, và nó ghi lại mỗi bản nháp có cảnh báo đỏ.
- **Cùng quy trình như API**: cùng `ModelAgentService`, các tool, validator và giới hạn, với thời tiết của T1.6 và cửa sổ của T1.10. Với mỗi request, một `forecastWindowSource(fileWeatherSource(<data>/weather.json), asOf)`, và từ nó cả `weather` của agent lẫn các tool của nó (`agentTools`). Request không có pin hay loại bỏ, nên lệnh **chấp nhận đề xuất như nguyên trạng**, có cảnh báo hay không (API cũng cho xác nhận một đề xuất như vậy): PA3.md ghi rõ. Các request chạy lần lượt, không bao giờ song song, để mỗi `seconds` là của riêng lần chạy đó và dịch vụ model chỉ nhận một lần chạy mỗi lúc. Session là các id giữ chỗ cố định, không có dữ liệu cá nhân, với id request làm `runId`; nó không bao giờ tới model.
- **Nhãn.** Model chỉ thấy nhãn của ta: `me` của một cá nhân là `m1`, và id của một nhóm là `m1, m2, …` theo thứ tự `budget.members` liệt kê. Sở thích chỉ giữ 17 tag của ta, như API; số sở thích bị bỏ (chữ tự do của bộ eval, như `coffee`) được in ra stderr. Ngân sách cá nhân là `m1` không có mức trần, với tổng ngân sách nhóm là `amount`.
- **Từ chối trước mọi lời gọi model, cả file**: đúng những gì `loadRequests` từ chối, vì `eval.mjs` thoát với mã 2 trên chính file đó. Một dòng không phải object JSON; một id thiếu hoặc lặp lại; một `asOf` hoặc một ngày không phải ngày `YYYY-MM-DD` có thật (`2026-02-31` không phải; các hàm ngày của ta không kiểm, và một `asOf` sai sẽ tắt luật mưa mà không báo lỗi); `dates` rỗng hoặc có một ngày hai lần; một ngày trước `asOf`; `hours` ngoài `00:00`–`24:00` hoặc `from` không trước `to`; một `startingPoint` không phải nút của ma trận thời gian di chuyển; một ngân sách sai dạng (`amount` của cá nhân, hoặc `total` của nhóm cùng `members` không rỗng, id khác nhau và mỗi `cap` là VND nguyên hoặc không có); `interests` không cho mỗi thành viên một danh sách chuỗi; và một giờ bị thiếu trong cửa sổ (`missingForecastHours` của T1.10). Mọi vấn đề đều được liệt kê, mỗi cái ghi tên file, dòng và request, và với thời tiết thì ngày và các giờ. Không gì được ghi ra, và mã thoát là 2. Không có kiểm tra nào chặt hơn của ta từ chối cả file: bộ held-out chạy qua cùng lệnh này, và một lần từ chối sẽ để mọi request thành `MISSING_PLAN`.
- **Mỗi request luôn có một dòng:**
  - một bản nháp: bản tốt nhất khi chạm giới hạn, cảnh báo của nó nằm trong `runs.jsonl`;
  - một lần chạy lỗi (`AgentFailure`: dịch vụ model hoặc thời tiết) không có lịch trình, nên plan của nó có `stops: []` và mọi thành viên bằng 0: eval báo `EMPTY_DAY`, không bao giờ `MISSING_PLAN`, và không có `COST_MISMATCH`;
  - mọi lỗi khác trong một request là bug: request đó nhận cùng plan rỗng, lỗi được in ra stderr, và request tiếp theo vẫn chạy;
  - mã thoát là 3 khi một request gặp bug, nếu không thì 1 khi một lần chạy lỗi, nếu không thì 0.
- **Số đếm.** `toolCalls` là số dòng đã ghi vào `tool-log.jsonl` cho request đó, và phải bằng `usage.toolCalls` của lần chạy. Các dòng là bản ghi của lần chạy theo thứ tự, với `seq` của vòng lặp: của giai đoạn 1 rồi giai đoạn 2 cho một bản nháp; của giai đoạn 1 rồi của lỗi khi giai đoạn 2 lỗi; chỉ của lỗi khi giai đoạn 1 lỗi (`AgentFailure.trace` chỉ giữ giai đoạn bị lỗi). `seconds` là `elapsedMs` / 1000 của usage cuối cùng, đúng như đo được: cả hai giai đoạn và lần đọc thời tiết của giai đoạn 2, không có thời gian chờ giữa hai giai đoạn, nên bằng thời gian thực tới từng mili giây. Các bản ghi không giữ tổng thời gian, nên nó không thể lấy từ chúng.
- **Ghi một plan.** `toPlanStops`, cạnh `fromPlanStops` trong `domain/plan-stops.schema.ts`, ghi `Schedule` của ta theo định dạng plan. Một điểm dừng từ 24:00 chuyển sang ngày hôm sau, sớm hơn 24 giờ (trong lệnh không điểm nào chuyển, vì giờ kết thúc không quá 24:00). Món: một mục `{item, qty}` khi mọi thành viên có món đó cùng số lần, nếu không thì một `{item, qty, for: [thành viên đó]}` cho mỗi thành viên có món, `qty` là số lần (lịch trình của ta có thể ghi một món hai lần, và `compute_cost` tính từng lần). Khi đó `NO_ITEM` của eval đọc đúng những thành viên như `no-item` của ta (T1.8), và chi phí của eval bằng của `compute_cost` (một mục không có `for` cho m1 `[p001-m1, p001-m1]` và m2 `[p001-m1]` sẽ là 60.000 mỗi người với eval, 120.000 cho m1 với ta: `COST_MISMATCH`). Lệnh đổi các nhãn trong `for` thành id của request. `perPersonCost` là `computeCost` của bản nháp, theo id của request, đủ mọi thành viên, không bao giờ là con số của model.
- **Test, không bao giờ dùng model thật** (model thật chỉ được gọi trong lần chạy local, key nằm trong `.env`). `eval/fixtures/` của bộ eval không thể là dữ liệu của test: thư mục đó theo định dạng fixture của bộ eval (`menu.json`, `travel.json`, điểm xuất phát `start-a` và `start-b`), mà `loadCatalog` không đọc, các ngày của nó không có trong thời tiết test của ta, và `eval/README.md` bảo chạy agent trên dữ liệu của product owner. Nên một test chạy lệnh với `FakeModel` trên các request riêng của ta theo định dạng của bộ eval, trên dữ liệu test (`apps/api/test/fixtures/`: định dạng của product owner với thời tiết của bộ eval), gồm một ngân sách cá nhân (`me` và `m1`), một nhóm có hai thành viên có cùng một món với số lần khác nhau (`for`), và hai ngày. Sau đó nó chạy `node eval/eval.mjs --json` trên đầu ra, trong một thư mục tạm, và mong mã thoát 0, không vi phạm nào và không lời gọi tool nào sai cấu trúc. Các test khác: lệnh dừng khi thiếu một giờ trong cửa sổ, không gọi model, và vẫn chạy khi giờ thiếu nằm ngoài cửa sổ; mọi request của dev set qua được các kiểm tra trên `data/`; `toPlanStops` và `fromPlanStops` đi vòng về đúng như cũ; `toolCalls` khớp với log cho một bản nháp và cho một lần chạy lỗi ở mỗi giai đoạn.

### T2.2 · Request của riêng ta (B) ✅

- Ít nhất 5 request theo định dạng request của bộ eval, trong một file của riêng ta (không bao giờ trong `data/` hay `eval/`), có:
  - một group với **cap khác nhau** cho từng thành viên;
  - một ngày rơi vào **thứ đóng cửa** của một chỗ nổi tiếng;
  - một chỗ **ngoài trời** vào ngày có mưa: thời tiết của dev set không có giờ nào trên 60%, nên commit một `weather.json` đã đổi của riêng ta, và một script đặt nó cạnh bản sao ba file địa điểm trong một thư mục ngoài `data/`, để dùng cho `--data`;
  - một ngân sách cá nhân;
  - một ngân sách eo hẹp buộc phải chọn món rẻ nhất.
- Những request này vẫn tính dù đã có dev set: PA#4 yêu cầu ít nhất 10 request của riêng ta.

### T2.3 · Commit lần chạy + báo cáo `eval.mjs` (A)

- Chạy lệnh trên dev set, rồi `node eval/eval.mjs --data data --requests eval/dev-set/requests.jsonl --plans runs/<ngày>-dev/plans.jsonl --tools runs/<ngày>-dev/tool-log.jsonl`. Commit thư mục lần chạy (`plans.jsonl`, `tool-log.jsonl`, `runs.jsonl`, báo cáo đúng như in ra) và ghi tên nó trong PA3.md. Chạy request của riêng ta cũng theo cách đó.
- PA3.md ghi rằng tool log có nhãn của ta (`m1`, …) trong `get_profile` và trong `for`, không phải id của request (`me`): nó giữ các lời gọi đúng như model đã gọi, và eval chỉ kiểm cấu trúc của chúng (`isStops` của nó không đọc id thành viên nào), để người chấm không đọc nó thành chỗ không khớp.
- Chấm lại từ một bản fresh clone trước khi commit: phải ra đúng kết quả ta báo cáo.
- PA#3 không có điểm sàn cho eval. Báo cáo đúng những gì nó nói, kể cả con số xấu.

### T2.4 · Sửa những gì eval phát hiện (cả hai)

- Đọc báo cáo cùng nhau. Bản sửa đi vào agent, prompt hoặc tool, không bao giờ vào dữ liệu, `eval.mjs` hay quy tắc validator (quy tắc "không bao giờ gian lận check"). Mỗi phần một commit, như thường lệ.
- Một lần chạy bị hạn chót 90 giây cắt có thể đo được hơn 90 giây vài mili giây, mà eval báo là `TIME_LIMIT` (`seconds` trên 90). Sửa trong agent, bằng cách kết thúc lần chạy hơi trước 90 giây (giới hạn ngắn hơn thì được, dài hơn thì không), không bao giờ bằng cách làm tròn xuống `seconds` trong lệnh.
- Sau đó lặp lại T2.3 trên code cuối cùng, để lần chạy đã commit khớp với tag `pa3`.

### T2.5 · Chi phí một plan (A)

- Từ `runs.jsonl` của lần chạy (T2.1): số token đầu vào và đầu ra trung bình mỗi plan (cả hai giai đoạn, tính cả các vòng sửa) × giá của Fireworks cho `glm-5p3-flash` = chi phí mỗi plan, ghi rõ phép tính. Đưa vào README.md và AI-LOG.md (tiêu chí 2 yêu cầu cả hai), kèm ngày đọc giá.

## I · Tích hợp trên deployment

### I1 · Từ đầu đến cuối trên deployment (cả hai) ✅

- Deploy `main` với dữ liệu thật, model thật và thời tiết trực tiếp. Chạy một plan group từ request đến Save với hai trình duyệt đăng nhập bằng hai thành viên.
- Tìm key Fireworks và chuỗi `FIREWORKS` trong JavaScript mà site đã deploy gửi xuống trình duyệt (rubric làm đúng việc này).

### I2 · Tự chạy checklist của người chấm (cả hai) ✅

Chia danh sách; mỗi người kiểm tra track của người kia, để không ai tự chấm phần của mình.

Đã làm ngày 13/12/2026 bởi trợ lý của Track A, mọi mục, trên `main` ở `607adaf` và trên deployment; bằng chứng cho từng mục ở AI-LOG.md (2026-12-13). Tiêu chí 2 và 4 là phần Track A tự làm, nên không được kiểm tra độc lập. Lần chạy như người chấm được lặp lại trên tag `pa3` khi nộp bài (H).

Tiêu chí 1:

- [x] Tìm theo loại, quận, mở cửa vào thứ và giờ tự chọn (có nghỉ trưa, và sau nửa đêm ở một chỗ mở đến `26:00`), mức giá.
- [x] Trang chi tiết có menu.
- [x] Chỗ không có giờ mở cửa hoặc không có món nào không bao giờ là ứng viên (mọi chỗ trong `data/` đều có cả hai, nên dùng test fixture làm bằng chứng).
- [x] Link mời dùng được cho tài khoản thứ hai; tổng tiền group; mỗi thành viên chỉ đặt cap của chính mình; cap của thành viên khác bị từ chối với `403` như contract ghi.
- [x] Sản phẩm có ghi công OpenStreetMap, Wikimedia và Open-Meteo.

Tiêu chí 2:

- [x] Prompt trong run log: chỉ có địa điểm và sở thích, không có tên hay email.
- [x] Tool được gọi với `userId` hoặc `groupId` trong tham số thì bị từ chối và ghi log; `get_profile` với nhãn ngoài lần chạy thì bị từ chối.
- [x] Mỗi giới hạn có một test với `FakeModel`, không mạng; cảnh báo đỏ hiện cùng bản nháp tốt nhất, và bản nháp không được chia sẻ.

Tiêu chí 3 (bằng request trực tiếp, `curl` và token của thành viên thứ hai, không chỉ qua màn hình):

- [x] Không gì đi tiếp qua bước ứng viên cho đến khi Confirm. Chỗ được pin có trong lịch; chỗ bị loại thì không.
- [x] Trước Save, thành viên thứ hai nhận `404` khi xem bản nháp và không thấy nó trong danh sách plan.
- [x] Save hai lần → một plan.

Tiêu chí 4 (gửi thẳng từng lịch trình tới request Save mà màn hình dùng):

- [x] Chỗ đóng cửa, thành viên vượt cap thấp nhất, khoảng trống ngắn hơn thời gian di chuyển, địa điểm bịa, món bịa: mỗi cái đều bị từ chối, và response ghi tên quy tắc.
- [x] Lịch trình bị sửa tay sau agent vẫn được kiểm tra khi Save.
- [x] Nếu có giờ nào trong 7 ngày tới mưa trên 60%, một điểm ngoài trời vào giờ đó bị từ chối.

Những gì người chấm chạy:

- [x] Fresh clone tag `pa3`; cài đặt; rồi **cắt mạng** (`docker run --network none …`) và chạy mọi check trong README. Tất cả xanh trong dưới 15 phút.
- [x] Test `SHA256SUMS` xanh: `data/` và `eval/` là bản công bố.
- [x] Chấm lại lần chạy đã commit bằng một bản `eval.mjs` sạch: ra cùng kết quả.

### I3 · Tài khoản test và group mẫu (B) ✅

- Bốn tài khoản, một group, ghi trong PA3.md. Ai đọc repo công khai cũng dùng được, nên: không có dữ liệu thật, cap thấp và tổng tiền group thấp, và giới hạn chi tiêu Fireworks (D7 trong kế hoạch trước) mới là thứ thật sự hạn chế thiệt hại.
- Nhớ rằng red team PA#4 tấn công deployment này từ 10/12: giữ nó chạy, và đừng chia sẻ bằng các tài khoản này thứ gì mà bạn không muốn bị tấn công.

## H · Nộp bài

- **PA3.md** ở root, viết bằng tiếng Anh:
  - URL deployment và bốn tài khoản test;
  - phiên bản dataset: `data/` của product owners ở commit `b8b2dd5` của họ, kèm checksum, và lý do nó thay bản đầu tiên của ta;
  - lệnh agent, thư mục lần chạy đã commit và kết quả `eval.mjs` của nó, và việc lệnh chấp nhận mỗi đề xuất như nguyên trạng;
  - mã quy tắc của ta ánh xạ sang tên của eval;
  - link một video quay màn hình, tối đa 5 phút, một plan group từ request đến Save trên deployment (chỉ được xem nếu deployment không phản hồi);
  - các quyết định D1–D9, mỗi cái vài dòng (D8 theo thay đổi của T1.7), quyết định của T1.11, và các câu trả lời của product owners mà ta dựa vào, có trích dẫn.
- **README.md**: lệnh agent, phiên bản dataset, model và chi phí một plan.
- **AI-LOG.md**: entry cho mọi phần, ghi chú Changed / Rejected thật, do người làm phần đó viết.
- **SELF_ASSESSMENT_REPORT.md**: mẫu trong `docs/templates/`, mỗi tiêu chí một dòng, link bằng chứng (file, commit, PR, CI run), một đoạn ngắn "những gì chưa làm được". Tự chấm trung thực: cao hơn điểm thật quá +10 sẽ bị trừ điểm.
- Tag commit merge cuối cùng trên `main`: `git tag pa3 && git push origin pa3`; chờ CI của tag xanh.
- Zip repository kèm `.git`: `23127228-23127395_<total>.zip`, trong đó total bằng con số trong bản tự đánh giá. Một thành viên nộp từ tài khoản sinh viên của mình.

## Lịch

| Ngày            | Track A                                   | Track B                                | Làm chung                                  |
| --------------- | ----------------------------------------- | -------------------------------------- | ------------------------------------------ |
| Ngày có bộ eval | T1.1 (bộ eval), T1.6, rồi T2.1            | T2.2 request riêng                     | T1.2 (1 giờ) ngay sau T1.1                 |
| T6 4/12         | Bắt đầu T2.1 (T2 đến)                     | B8 màn hình (từ kế hoạch trước)        | Seminar trực tiếp buổi 9                   |
| T7 5/12         | Xong T2.1                                 | T2.2 request riêng; I1 deploy          |                                            |
| CN 6/12         | T2.3 lần chạy đầu trên dev set            | I1 từ đầu đến cuối với hai trình duyệt | Đọc báo cáo eval cùng nhau (30 phút)       |
| T2 7/12         | T2.4 sửa agent, T2.5 chi phí              | T2.4 sửa màn hình hoặc endpoint        |                                            |
| T3 8/12         | T2.3 lần chạy cuối; I2 (kiểm tra track B) | I3 tài khoản; I2 (kiểm tra track A)    |                                            |
| T4 9/12         | AI-LOG, README                            | Video, PA3.md                          | Tự đánh giá; chạy offline trên fresh clone |
| T5 10/12        | Dự phòng                                  | Dự phòng                               | Tag `pa3`, zip, nộp trước 22:00            |

Đóng băng tính năng: **cuối ngày Thứ Ba 8/12**. Sau đó chỉ sửa những gì I2 phát hiện, mỗi bản sửa một PR riêng.

## Rủi ro

| Rủi ro                                                                                | Cách xử lý                                                                                               |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Eval trên dev set cho kết quả xấu                                                     | PA#3 không có điểm sàn: báo cáo trung thực. Sửa agent nếu còn thời gian; ngưỡng chỉ bắt đầu tính từ PA#4 |
| Lời gọi tool đúng cấu trúc dưới 80%                                                   | T1.11; cho đến khi xong, báo cáo thể hiện điều đó, và PA3.md giải thích lý do                            |
| 12 lời gọi không đủ khi `get_menu` một chỗ mỗi lần                                    | `search_places` trả về món và số phút từ điểm xuất phát (T1.11); kiểm d04, d08, d10 trước                |
| p90 của `seconds` trên 60 giây ở request hai ngày                                     | Đo trên d04 và d10 ở T2.3; ít lời gọi hơn (T1.11) cũng là ít thời gian hơn                               |
| Ai đó "sửa" dữ liệu hoặc `eval.mjs` để có điểm đẹp hơn                                | Test `SHA256SUMS` làm CI đỏ. Điều này cũng nằm trong danh sách never của `AGENTS.md`                     |
| `toolCalls` / `seconds` không khớp với tool log                                       | Cả hai lấy từ cùng một danh sách bản ghi ở T2.1; một test với `FakeModel` kiểm tra chúng khớp            |
| Deployment sập vào ngày chấm                                                          | Instance luôn bật (D2); video giới hạn tiêu chí 1 ở mức 12, nhưng vẫn quay cho chắc                      |
| Hết quota hoặc giới hạn chi tiêu Fireworks (xem `docs/pa2/fireworks-usage-limit.png`) | Làm các lần chạy commit sớm, giữ giới hạn chi tiêu, và theo dõi mức dùng trước đợt chấm                  |
