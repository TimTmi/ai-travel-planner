# Kế hoạch PA#3, phần 1: trước khi có các file của môn học

Hạn nộp: **Thứ Năm 10/12/2026, 22:00**. Rubric: `docs/pa3/pa3-rubric.pdf`. Brief: `docs/brief.md`, mục 3–7.

File này gồm những việc **không** phụ thuộc vào bộ eval của giảng viên, thứ ta còn đang chờ:

| File                                                                                                     | Ai công bố     | Trạng thái                                                                                |
| -------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| Dữ liệu địa điểm trong `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `README.md` | product owners | ✅ Đã có trong repo từ 8/12 (commit `656d8b2`, PR #14), nguyên vẹn, kèm `data/SHA256SUMS` |
| `eval.mjs`, dev set, định dạng request / `plans.jsonl` / `tool-log.jsonl`, file thời tiết nếu có         | giảng viên     | ⏳ Chưa có                                                                                |

Kiểm tra Classroom và bài đăng Facebook "AI Travel Planner — questions for the product owners" (`#AWAD23KTPM1`) để biết khi nào có bộ eval.

Mọi việc phụ thuộc vào bộ eval nằm ở `pa3-plan-after-vi.md`. Dữ liệu địa điểm không còn là phỏng đoán: `data/README.md` định nghĩa định dạng, và các việc bên dưới giờ dùng trực tiếp định dạng đó (xem **Các điểm rút ra từ `data/`** ngay sau đây). Quy tắc vẫn giữ: **một loader đọc `data/`, phần còn lại của code làm việc trên domain type của riêng ta**, để API, các tool, validator và lệnh agent cùng thấy một catalog.

## Các điểm rút ra từ `data/` mà các việc dựa vào

Đọc `data/README.md` một lần. Những gì ảnh hưởng tới code:

| Chủ đề              | Dữ liệu nói gì                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Id                  | Địa điểm `p001`…`p150` (string). Món `<place_id>-m<n>`, mỗi món có `place_id`                                                                                                                                                                                                                                                                                            |
| Field của địa điểm  | `name`, `name_en` (có thể `null`), `category` (12 giá trị) + `category_vi`, `district` (20 tên quận cũ), `address`, `lat`/`lon`, `description`, `indoor_outdoor`, `ticket_price_vnd` (0 = miễn phí), `price_level` 1–4, `typical_duration_min`, `opening_hours`, `opening_hours_note`, `interests`, `sources`. **Không có ảnh**                                          |
| Giờ mở cửa          | Khoá `mon`…`sun`, mỗi khoá là danh sách `["HH:MM","HH:MM"]` theo giờ Việt Nam (UTC+7). `[]` = nghỉ cả ngày. Giờ đóng trên 24 (`["17:00","26:00"]`) là mở qua nửa đêm và **thuộc về ngày mở cửa**. `["00:00","24:00"]` = mở cả ngày. Các khung không chồng nhau. Trong dữ liệu: 13 chỗ nghỉ trưa, 10 chỗ nghỉ vào một thứ nào đó, 7 chỗ mở qua nửa đêm, 45 chỗ ngoài trời |
| Ngày lễ             | Máy không đọc được: chỉ là text tự do trong `opening_hours_note`. `data/` không có danh sách ngày lễ                                                                                                                                                                                                                                                                     |
| Chi tiêu            | **Chi phí một điểm dừng là tổng các món được chọn. Không bao giờ cộng thêm `ticket_price_vnd`**: mọi chỗ có vé đều đã có vé là một món trong menu. `ticket_price_vnd` chỉ để hiển thị và lọc. Giá là số nguyên VND                                                                                                                                                       |
| Menu                | 602 món, `kind` là `ticket`, `food`, `drink` hoặc `service`. Điểm tham quan có thể chỉ có một món ("Vào cửa", 0đ); quán ăn, cà phê, bar, trung tâm thương mại có 3–8 món                                                                                                                                                                                                 |
| Ứng viên            | Quyết định 1 của product owners: một địa điểm được đưa vào lịch khi có giờ mở cửa và ít nhất một món. Hiện cả 150 chỗ đều đạt, nên `isCandidate` được chứng minh bằng fixture, không phải bằng dữ liệu                                                                                                                                                                   |
| Thời gian di chuyển | `minutes[i][j]` với `i`, `j` tra trong `place_ids` (không bao giờ giả định thứ tự của `places.json`). 3–176 phút, A→B có thể khác B→A. Bốn cặp chung một toà nhà: 0 m, vẫn 3 phút. **Chỉ giữa các địa điểm**: không có thời gian từ một điểm xuất phát bất kỳ                                                                                                            |
| Sở thích            | Danh sách cố định 17 tag (`history`, `culture`, `art`, `architecture`, `religion`, `nature`, `photography`, `food`, `street_food`, `cafe`, `nightlife`, `shopping`, `entertainment`, `local_life`, `family`, `music`, `view`)                                                                                                                                            |
| Thời tiết           | Không có trong `data/`. Open-Meteo cho deployment; định dạng file cho lệnh agent đến cùng bộ eval                                                                                                                                                                                                                                                                        |
| Ghi công nguồn      | © OpenStreetMap contributors (ODbL), định tuyến bằng OSRM, thời tiết bằng Open-Meteo (CC BY 4.0). Rubric còn kiểm tra ghi công Wikimedia                                                                                                                                                                                                                                 |
| Phiên bản           | "Bộ dữ liệu của product owners, kiểm tra 24/11/2026", nhận diện bằng `data/SHA256SUMS`                                                                                                                                                                                                                                                                                   |

## Trạng thái

| Việc                                            | Track  | Trạng thái     |
| ----------------------------------------------- | ------ | -------------- |
| S0 · Các quyết định                             | cả hai | ✅ PR #17      |
| S1 · Điểm nối: type, fixture, interface         | cả hai | ✅ PR #18      |
| S2 · Prisma migration cho PA3                   | cả hai | ✅ PR #20      |
| S3 · Contract: groups, places, plan runs        | cả hai | ✅ PR #21      |
| A1 · Giờ mở cửa                                 | A      | ✅ PR #22      |
| A2 · `compute_cost`                             | A      | ✅ PR #25      |
| A3 · Validator (8 quy tắc)                      | A      | ✅ PR #26      |
| A4 · Model client + model giả                   | A      | ✅ PR #27      |
| A5 · Vòng lặp agent + giới hạn                  | A      | ✅ PR #28      |
| A6 · Bảy tool                                   | A      | ✅ PR #30      |
| A7 · Nguồn thời tiết                            | A      | ✅ PR #31      |
| A8 · Run log + kiểm tra không lộ PII            | A      | ✅ PR #33, #34 |
| A9 · Prompt + chạy thử với model thật           | A      | ✅ PR #38      |
| B1 · Bộ khung deployment                        | B      | ✅ PR #23      |
| B2 · Đăng nhập web, layout, ghi công nguồn      | B      | ✅ PR #35      |
| B3 · Groups: API                                | B      | ✅ PR #36      |
| B4 · Groups: màn hình                           | B      | ✅ PR #37      |
| B5 · Hồ sơ sở thích                             | B      | ✅ PR #39      |
| B6 · Loader, catalog + tìm kiếm trên `data/`    | B      | ✅ PR #43      |
| B7 · Endpoint plan-run (hai lần xác nhận, Save) | B      | ✅ PR #44      |
| B8 · Màn hình plan-run                          | B      | ✅ PR #52      |

## Vai trò: hai track

Giống PA#2, A và B là track, không phải người. Chọn theo người sẽ giải thích phần code nào ở buổi vấn đáp PA#6, và commit bằng tài khoản của chính mình để lịch sử sau này khớp với `OWNERS.md`.

| Track A: agent và quy tắc (lõi backend)                                                                                                                   | Track B: sản phẩm và nền tảng                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Giờ mở cửa, `compute_cost`, validator, model client, vòng lặp agent và các giới hạn, bảy tool, thời tiết, run log, prompt, và sau này là lệnh agent (CLI) | Deployment, đăng nhập trên web, groups và lời mời, hồ sơ, catalog địa điểm và tìm kiếm, các endpoint plan-run (cả hai lần xác nhận, Save), mọi màn hình |
| Phần điểm rubric gánh: tiêu chí 2 (25), 4 (20), 5 (10)                                                                                                    | Phần điểm rubric gánh: tiêu chí 1 (20), 3 (15), và deployment mà mọi tiêu chí đều chấm trên đó                                                          |

Track A nặng về logic, track B nặng về số lượng bề mặt. Nếu một track chạy trước, những việc tự nhiên nhất để chuyển là **A7 thời tiết** (sang B) hoặc **B5 hồ sơ** (sang A).

### Các điểm nối giữa hai track

Hai track chỉ gặp nhau ở những điểm này. Thống nhất chúng cùng nhau trong ngày 1 (S1), sau đó mỗi bên làm trên bản stub của bên kia.

| Điểm nối                     | Chủ    | Bên dùng | Là gì                                                                                                                                                                                                      |
| ---------------------------- | ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/domain/`       | A      | B        | Type của riêng ta: `Place`, `OpeningPeriod`, `MenuItem`, `HourlyWeather`, `PlanRequest`, `Schedule`, `Stop`, `Violation`, dựng từ các field trong `data/README.md`. Kèm schema cho lịch trình model trả về |
| Test fixture                 | cả hai | cả hai   | ~10 địa điểm **theo định dạng công bố** (một `places.json`, `menu_items.json` và ma trận nhỏ), chọn sao cho chạm đủ mọi quy tắc (xem S1), đọc bằng chính loader đó                                         |
| `PlaceCatalog`               | B      | A        | `search(filters)`, `get(id)`, `menu(id)`, `travelMinutes(fromId, toId)`, `isCandidate(place)`. Chỉ đọc, nạp từ `data/`                                                                                     |
| `AgentService`               | A      | B        | `propose(session, request) → { runId, candidates, frame, warning? }` và `build(session, runId, pins, removals) → { schedule, cost, violations, warning? }`                                                 |
| `docs/contract/plan-runs.md` | B      | A        | Phía HTTP của hai lần xác nhận và Save                                                                                                                                                                     |

## Sơ đồ phụ thuộc

```
S0 quyết định ──► S1 điểm nối (type, fixture, interface) ──┬─► S2 migration ──┬─► B3 groups API ──► B4 màn hình groups
                                                           │                  ├─► B5 hồ sơ
                                                           │                  └─► A8 run log
                                                           ├─► S3 contract ───────► B7 endpoint plan-run ──► B8 màn hình plan-run
                                                           │                            ▲   (dùng AgentService stub đến khi có A5)
                                                           ├─► A1 giờ mở cửa ──┬─► A3 validator ─┐
                                                           │                   └─► B6 catalog + tìm kiếm
                                                           ├─► A2 chi phí ────────────────────────┤
                                                           ├─► A4 model client ──► A5 vòng lặp agent + giới hạn ──► A6 tool ──► A9 prompt + chạy thử
                                                           │                                                         ▲   ▲
                                                           │                       B6 catalog ───────────────────────┘   │
                                                           │                       A7 thời tiết ─────────────────────────┘
B1 bộ khung deployment (độc lập, làm đầu tiên) ──► B2 đăng nhập web
```

Chuỗi dài nhất là **S1 → A4 → A5 → A6 → A9**: phải xong trước Thứ Năm 3/12, để lệnh agent có thể hoàn thành ngay ngày `eval.mjs` được công bố.

## S · Làm chung, ngày 1 (Thứ Sáu 27/11), khoảng nửa ngày

### S0 · Các quyết định (30 phút)

Ghi đề xuất trước; chỉ đổi khi có lý do.

| #   | Quyết định                  | Đề xuất                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Model quyết định đến đâu    | **Code cố định các giai đoạn, model tự gọi tool trong từng giai đoạn.** Hai lần xác nhận vốn đã chia một run thành hai phiên model: (1) thu thập ứng viên, chấm điểm, đề xuất 8–12 địa điểm và khung ngày; (2) sau khi người dùng xác nhận, dựng lịch trình, gọi `compute_cost` và `validate_plan`, sửa lỗi. Trong một giai đoạn, model tự chọn tool. Nếu dev set cho thấy model gọi tool kém, chuyển sang chế độ dự phòng ở mục 5 của brief (code gọi tool theo thứ tự cố định) ngay trong các giai đoạn đó. Cả hai chế độ đều có thể đạt điểm tối đa                                                                                                                                                                                                                                                                                                                      |
| D2  | Hosting                     | API trên Render hoặc Railway (một tiến trình Node chạy lâu dài, không bị giới hạn 10 giây như function, vì một request agent có thể kéo dài 90 giây). Web trên Vercel. PostgreSQL trên Prisma Postgres, truy cập qua Prisma ORM bằng URL kết nối trực tiếp `postgres://` (adapter `pg` không dùng được `prisma+postgres://`). Supabase chỉ dùng để đăng nhập, không bao giờ chứa bảng của app. **Gói miễn phí có ngủ** (Render free) có thể dính lỗi "deployment không phản hồi khi chấm": dành vài đô cho một instance luôn bật, hoặc dùng cron ping                                                                                                                                                                                                                                                                                                                       |
| D3  | Địa điểm nằm ở đâu          | **Trong bộ nhớ**, nạp một lần khi khởi động từ `data/`, thư mục đã commit nguyên vẹn. 150 địa điểm nằm vừa dễ dàng. Khi đó API, các tool, validator và CLI đọc **cùng** một dữ liệu qua một `PlaceCatalog` duy nhất, nên eval đo đúng phần code mà deployment chạy. Không có bảng địa điểm trong PostgreSQL ở PA3. Chỉ xem lại ở PA5 nếu có tính năng cần ghi dữ liệu địa điểm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D4  | Ngân sách cá nhân           | **Một group một người**, tổng tiền là số tiền đó. Không có `groupId` nullable, không có nhánh code thứ hai trong validator hay quy tắc Save                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D5  | Kiểu request agent          | **Đồng bộ**: request chờ giai đoạn kết thúc (tối đa 90 giây, do agent áp giới hạn). Không queue, không polling. Chỉ xem lại nếu host cắt request dài                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D6  | Thư viện schema             | Thêm **`zod`** vào `apps/api` (thêm dependency: hỏi trước, theo `AGENTS.md`). Mỗi tool một schema cho tham số (`.strict()`, để một key lạ như `userId` bị từ chối), một schema cho lịch trình model trả về, mỗi request body một schema. Nó cũng sinh ra JSON Schema để gửi cho model làm định nghĩa tool                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D7  | Giới hạn chi tiêu Fireworks | Đặt ngay trên tài khoản (rubric nói ai có tài khoản test công khai cũng chạy được plan). Ghi lại con số cho README và AI-LOG                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| D8  | Điểm xuất phát              | **Là id địa điểm hoặc `lat`/`lon`** (nhập tay, chọn trên bản đồ, hoặc bấm một lần lấy vị trí của trình duyệt). Mỗi ngày bắt đầu ở điểm xuất phát lúc `dayStart`. Với **id địa điểm**, chặng từ điểm xuất phát tới điểm dừng đầu tiên của mỗi ngày **bị kiểm tra** như mọi chặng khác: khoảng trống từ `dayStart` phải đủ thời gian đi xe máy trong ma trận từ điểm xuất phát, tra theo chiều (`TRAVEL_TIME` của eval, `eval/README.md`; T1.7 của kế hoạch sau). Ma trận chỉ có thời gian giữa các địa điểm, nên với **`lat`/`lon`** chặng đó **không bị kiểm tra** và không có thời gian di chuyển tự bịa. Điểm xuất phát cũng dùng để chọn và sắp thứ tự các điểm dừng (bắt đầu gần nó). Không đưa công thức khoảng cách nào cho người dùng như là thời gian di chuyển: brief để việc ước tính di chuyển ngoài phạm vi. Với lệnh agent, theo định dạng request của bộ eval |
| D9  | Ngày lễ                     | `data/` không có ở dạng code đọc được. Giữ một danh sách nhỏ các ngày lễ Việt Nam từ tháng 12/2026 đến tháng 1/2027, commit kèm nguồn, `get_weather` dùng nó. Ngày lễ **không** làm đổi giờ mở cửa trong code (ghi chú ngày lễ trong dữ liệu là text tự do); agent chỉ có thể nhắc tới                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Ghi các quyết định vào AI-LOG.md (ngày, quyết định, lý do) để có lập luận cho buổi vấn đáp PA#6.

### S1 · Điểm nối (2–3 giờ, làm cặp)

- `apps/api/src/domain/types.ts` với các type liệt kê ở trên, dựng từ các field trong **Các điểm rút ra từ `data/`**. Giữ tên của riêng ta (camelCase, `priceVnd`), chỉ ánh xạ tên công bố (`ticket_price_vnd`, `item_id`, …) trong loader. Giờ trong domain là số phút tính từ nửa đêm của ngày mở cửa, nên `26:00` đơn giản là 1560. Chỉ định dạng request và đầu ra của lệnh agent còn là `// provisional` cho đến khi có bộ eval.
- Tiền là số nguyên VND ở mọi nơi (`number` trong code domain, `BigInt` trong Prisma), như PA#2.
- **Domain không bao giờ gọi tên thành viên.** Một request liệt kê thành viên là `m1, m2, …` kèm sở thích và cap; tên và email ở lại trong database. Chính điều này giúp A8 chứng minh không có PII nào đến model.
- `apps/api/test/fixtures/data/`, khoảng 10 địa điểm **theo định dạng công bố** (chép entry thật khi phù hợp, ví dụ p001), gồm:
  - một chỗ nghỉ trưa (hai khung giờ trong cùng một ngày);
  - một chỗ đóng cửa vào một thứ trong tuần (`[]`);
  - một chỗ mở qua nửa đêm (`["17:00","26:00"]`);
  - một chỗ ngoài trời;
  - một chỗ không có giờ mở cửa và một chỗ không có món nào (không bao giờ được làm ứng viên; dữ liệu thật không có chỗ nào như vậy, nên chỉ fixture chứng minh được);
  - một chỗ có vé mà vé là một món trong menu, để chứng minh `ticket_price_vnd` không bao giờ bị cộng;
  - hai chỗ có thời gian di chuyển dài hơn một khoảng trống ngắn, và một cặp lệch chiều (A→B ≠ B→A).
  - Một bảng thời tiết fixture có một buổi chiều mưa trên 60%, và một ngày lễ.
- Interface `PlaceCatalog` và `AgentService`, kèm bản stub (catalog dựa trên fixture; agent trả về một đề xuất và lịch trình soạn sẵn) để B bắt đầu B6–B8 trước khi có A5.

### S2 · Prisma migration cho PA3 (1 giờ, một người làm, người kia review)

Một migration cho mọi thứ PA3 lưu trữ, làm một lần để hai track không giành nhau `schema.prisma`:

- `User.interests` (mảng text).
- `Group.inviteToken` (unique, ngẫu nhiên, đổi được) và `Group.createdBy`.
- `Plan`: thêm `createdBy`, `schedule` (JSON), `runId` (unique, nullable: plan do agent dựng trỏ về run của nó; **unique** nghĩa là bấm Save hai lần không bao giờ tạo ra hai plan). Giữ nguyên `status` (`DRAFT` / `SAVED`), `highestMemberSpendVnd` và `needsReview` mà endpoint spending-cap đang dùng. Đổi mặc định của `status` thành `DRAFT`.
- `AgentRun`: `id`, `groupId`, `createdBy`, `stage`, `request` (JSON), `candidates` (JSON), `pins`, `removals`, `warning`, `toolCalls`, `repairRounds`, `startedAt`, `durationMs`.
- `ToolCall`: `runId`, `seq`, `tool`, `args` (JSON, đúng như model gửi), `ok`, `error`, `durationMs`.
- `ModelPrompt` (hoặc một cột JSON trên `ToolCall`/`AgentRun`): các prompt đã gửi, để người chấm kiểm tra không có tên và email.

Sau bước này, **mọi thay đổi schema về sau là một PR nhỏ riêng**, merge trước phần code cần nó. Báo trong nhóm chat trước khi tạo migration, để hai người không bao giờ tạo migration song song.

### S3 · Contract (2 giờ, chia: B viết, A review)

Contract-first vẫn là quy tắc của nhóm (`AGENTS.md`). Viết ngắn: trỏ về mục 1–3 của `docs/contract/spending-cap.md` cho quy ước, đăng nhập và lỗi thay vì chép lại (việc tham chiếu đó là một thay đổi tài liệu, nằm trong commit riêng). Mỗi contract vào bằng một PR chỉ có tài liệu, trước test của nó.

- `groups.md`: tạo group (`totalVnd`), đọc group và thành viên kèm cap, tạo/đổi link mời, tham gia bằng token mời. Quy tắc: chỉ thành viên mới đọc được group (ngược lại `404`); tham gia hai lần không phải lỗi.
- `places.md`: `GET /v1/places?category&district&openAt&priceLevel` và `GET /v1/places/{id}` kèm menu. `category` là một trong 12 giá trị, `district` là một trong 20 tên có trong dữ liệu, `priceLevel` 1–4. `openAt` ghi thứ và giờ (ví dụ `sat-14:30`), để người chấm chọn được giờ bất kỳ, không chỉ "bây giờ"; `sat-01:00` cũng khớp một khung của thứ Sáu kéo tới `26:00`. Response dùng tên field của ta; id là string id của dữ liệu (`p001`), không phải UUID.
- `plan-runs.md`, trái tim của tiêu chí 3:
  1. `POST /v1/groups/{groupId}/plan-runs`: request (ngày, giờ, điểm xuất phát) → chạy giai đoạn 1 → `{ runId, candidates[8–12] kèm điểm và lý do, frame, warning? }`.
  2. `POST /v1/plan-runs/{runId}/confirm`: `{ pins[], removals[] }` → chạy giai đoạn 2 → một plan **nháp**: `{ planId, schedule, costPerMember, violations, warning? }`. Không thể dựng lịch mà bỏ qua bước này: không có endpoint nào khác dựng lịch.
  3. `PUT /v1/plans/{planId}`: người dùng sửa tay bản nháp → tính lại chi phí và vi phạm (chỉ xem trước, không chia sẻ gì).
  4. `POST /v1/plans/{planId}/save`: kiểm tra schema, rồi validator, **ở backend**. Qua → `SAVED`, group thấy được. Không qua → `422` với `errors[]`, mỗi vi phạm một entry, mỗi entry ghi tên quy tắc. Save một plan đã lưu trả lại đúng plan đó (`200`, không có plan thứ hai).
  5. `GET /v1/groups/{groupId}/plans` và `GET /v1/plans/{planId}`: các thành viên khác chỉ thấy plan `SAVED`; bản nháp là `404` với mọi người trừ người tạo (không phải `403`: không để lộ nó tồn tại).
  6. Mã vi phạm, mỗi quy tắc một mã: `unknown-place`, `not-candidate`, `unknown-item`, `closed`, `travel-time`, `over-member-cap`, `over-group-total`, `rain`, `missing-ticket`, `no-item` (tên tạm; khớp với cách gọi của `eval.mjs` sau nếu nó có tên riêng).

## Track A · agent và quy tắc

Quy tắc cho mọi việc của A là quy tắc validator hoặc giới hạn (tiêu chí 6): **test vào trong một commit trước code, hoặc cùng commit, không bao giờ sau.** Push commit test lên PR trước để CI hiện đỏ, rồi mới tới commit code. Không bao giờ nới lỏng test trong commit làm nó chuyển xanh.

### A1 · Giờ mở cửa (Thứ Sáu–Thứ Bảy)

- `isOpenDuring(place, date, from, to)`: chỉ đúng khi một khung giờ duy nhất bao trọn chuyến ghé. Một chuyến ghé vắt qua giờ nghỉ trưa tính là đóng cửa. Khung có giờ đóng trên 24 thuộc về ngày nó mở: một chuyến ghé lúc 01:00 Chủ Nhật cũng được kiểm tra với các khung của thứ Bảy. `[]` là nghỉ cả ngày; `["00:00","24:00"]` là mở cả ngày. Giờ là giờ Việt Nam (UTC+7), nên tính thứ trong tuần theo UTC+7, không bao giờ theo múi giờ của server. Ngày lễ không làm đổi giờ (D9).
- Hàm thuần, unit test từ fixture. B6 dùng nó cho `openAt`, A3 dùng cho quy tắc "trong giờ mở cửa": một bản cài đặt cho cả hai.

### A2 · `compute_cost` (Thứ Bảy)

- Đầu vào: lịch trình và các thành viên. Đầu ra: chi tiêu mỗi thành viên và tổng của group, số nguyên VND. Mỗi thành viên: **tổng các món được chọn cho họ ở từng điểm dừng. Không bao giờ cộng `ticket_price_vnd`** (`data/README.md`, "Lưu ý khi tính tiền"): vé đã là một trong các món. Một test với chỗ có vé trong fixture chứng minh vé không bị tính hai lần.
- Code thuần, không có model. Model không bao giờ được đưa ra con số mà ta dùng: lịch trình của nó ghi địa điểm, giờ và **id món**; giá luôn lấy từ catalog.
- Rubric cho biết các giới hạn: mỗi thành viên trong cap thấp nhất của group, và group trong tổng tiền. Việc `eval.mjs` có đọc "chi tiêu" theo cách nào khác không là điều duy nhất còn phải kiểm tra khi có bộ eval. Giữ công thức ở đúng một chỗ.

### A3 · Validator, tám quy tắc (Chủ Nhật–Thứ Ba)

Một PR, mỗi quy tắc một commit (test trước hoặc đi cùng):

1. Mọi địa điểm và mọi món đều tồn tại (và `place_id` của món là địa điểm của điểm dừng đó).
2. Mọi điểm dừng đều trong giờ mở cửa (A1).
3. Thời gian đi xe máy từ điểm trước vừa khoảng trống giữa hai điểm dừng, tra theo đúng chiều (A→B, không phải B→A). Mỗi ngày bắt đầu ở điểm xuất phát lúc `dayStart`: với điểm xuất phát là id địa điểm, điểm dừng đầu tiên của mỗi ngày cũng cần đủ thời gian từ điểm xuất phát sau `dayStart`; với điểm xuất phát là `lat`/`lon` thì chặng đó không bị kiểm tra (D8).
4. Mỗi thành viên trong số tiền của họ hoặc cap thấp nhất của group; group trong tổng tiền (A2). Cùng cách đọc với mục 4 của `spending-cap.md`: thành viên không có cap vẫn bị giới hạn bởi cap thấp nhất mà người khác đặt.
5. Không có điểm ngoài trời khi xác suất mưa giờ đó trên 60%, với những ngày trong dự báo 7 ngày. Xa hơn 7 ngày: không kiểm tra.
6. Quy tắc riêng của nhóm, ngoài năm quy tắc của brief (`missing-ticket`, `plan-runs.md` mục 1): ở điểm dừng có `ticketPriceVnd > 0`, mọi thành viên trong `memberMap` của run đều có một món `ticket` của địa điểm đó, hoặc một món bất kỳ khi địa điểm không bán món `ticket` nào (p059–p062). Chi tiêu là tổng các món đã chọn, nên thiếu quy tắc này thì một vé bị quên làm plan trông rẻ hơn chi phí thật của ngày đó. Thành viên vào group sau khi run bắt đầu không bị kiểm tra.
7. Quy tắc riêng của nhóm, thêm ở T1.8 của kế hoạch sau (`no-item`, `plan-runs.md` mục 1; `NO_ITEM` của eval): ở mọi điểm dừng có địa điểm đã biết, có bán vé hay không, mọi thành viên trong `memberMap` của run đều có ít nhất một món của địa điểm đó, kể cả vé vào cửa 0 VND; món không tồn tại thì không tính. Ở địa điểm có vé, quy tắc 6 vẫn yêu cầu một trong các món đó là vé, nên thành viên không có món nào ở đó vi phạm cả hai quy tắc, mỗi quy tắc một vi phạm. Chi tiêu là tổng các món đã chọn, nên thiếu quy tắc này thì một thành viên không chọn gì làm plan trông rẻ hơn chi phí thật của ngày đó. Áp dụng cả khi Save: sửa tay có thể bỏ hết món của một thành viên. Thành viên vào group sau khi run bắt đầu không bị kiểm tra.
8. Quy tắc riêng của nhóm, thêm ở T1.9 của kế hoạch sau (`not-candidate`, `plan-runs.md` mục 1; `PLACE_NOT_CANDIDATE` của eval): mọi điểm dừng có địa điểm đã biết đều ở một ứng viên (`isCandidate`: có khung giờ mở cửa trong tuần và có món). Các quy tắc khác của điểm dừng đó vẫn chạy, mỗi quy tắc một vi phạm (eval vẫn kiểm `CLOSED` và `RAIN` ở đó). Các tool không bao giờ đưa ra chỗ như vậy, nhưng sửa tay hoặc một id do model viết có thể đưa nó vào lịch: không có khung giờ thì không thể ghé, không có món thì không ai chọn được món. Áp dụng cả khi Save.

- Đầu vào là kết quả của zod schema, không bao giờ là text thô của model. `validate(schedule, ctx) → Violation[]`, mỗi vi phạm có mã quy tắc, điểm dừng liên quan và một dòng mô tả.
- `ctx` mang các nhãn thành viên của run (`memberMap`). Món nằm dưới nhãn nào khác là một vi phạm `schema`, kèm điểm dừng và nhãn đó: schema của lịch chỉ kiểm tra dạng của nhãn, và `compute_cost` bỏ các món đó khỏi mọi con số (A2), nên thiếu bước này thì một bản nháp của agent có món dưới `m9` trông rẻ hơn mà không có vi phạm nào, cho tới khi Save từ chối nó.
- Export thêm **kiểm tra pin/removal**, chỉ dùng cho bản nháp của agent: mọi địa điểm được pin đều có trong lịch, không có địa điểm bị loại nào. Vi phạm ở đây đưa agent vào một vòng sửa. Nó _không_ phải quy tắc Save: người dùng được phép tự tay bỏ một chỗ họ đã pin.
- Export thêm **kiểm tra request**, chỉ dùng cho bản nháp của agent, như kiểm tra pin/removal: mọi điểm dừng ở một ngày của request, trong `dayStart`–`dayEnd` (`outside-request`), và ngày nào của request cũng có một điểm dừng bắt đầu trong ngày đó trước 24:00 (`no-stops`, `EMPTY_DAY` của eval, T1.9 của kế hoạch sau): mỗi ngày trống một vi phạm, kể cả với bản nháp không có điểm dừng nào, nên bản nháp trống không bao giờ bị tính ít vi phạm hơn bản nháp đã lấp được vài ngày. Một điểm dừng từ 24:00 giữ ngày của buổi tối ở đây nhưng thuộc ngày hôm sau với eval, nên nó không lấp ngày nào. Nó không phải quy tắc Save: người dùng được phép tự tay xoá trống một ngày.

### A4 · Model client + model giả (Thứ Bảy–Chủ Nhật)

- `ModelClient` với hai bản cài đặt: Fireworks (`accounts/fireworks/models/glm-5p3-flash`, chat completions tương thích OpenAI có tool, key lấy từ `FIREWORKS_API_KEY`, chỉ ở `apps/api`) và `FakeModel` (một kịch bản câu trả lời cho test). Hai bản cài đặt thật, nên interface có lý do tồn tại.
- Truyền abort signal của bên gọi (hạn chót của cả lượt chạy ở A5) xuống, để giới hạn 90 giây cắt được một lời gọi đang chạy; không có timeout riêng cho từng lời gọi, vì nó có thể cắt một câu trả lời chậm nhưng hợp lệ trước giới hạn của A5.
- Không test nào gọi tới Fireworks: unit test chỉ tạo Fireworks client với một `fetch` giả, và phần setup của unit test và contract test thay `fetch` toàn cục bằng một hàm luôn báo lỗi.

### A5 · Vòng lặp agent và các giới hạn (Thứ Hai–Thứ Tư)

Test trước, dùng `FakeModel` và đồng hồ giả, không mạng:

- **12 lời gọi tool**: lời gọi thứ 13 không bao giờ được thực thi.
- **2 vòng sửa**: sau lần sửa thứ hai thất bại, dừng lại.
- **90 giây**: đo trên toàn bộ run (cả hai giai đoạn), với đồng hồ được inject.
- Khi chạm bất kỳ giới hạn nào: kết quả là **bản nháp tốt nhất đến lúc đó** (ít vi phạm nhất) kèm `warning: { limit, message }`. Bản nháp vẫn chỉ là bản nháp: nó đi tới màn hình review, không bao giờ tới group (cái bẫy "cảnh báo đỏ nhưng vẫn chia sẻ" trong rubric).
- Lịch trình của model đi qua zod schema trước; schema sai tính là một vi phạm cần sửa, không phải crash.
- Vòng lặp ghi lại mọi lời gọi tool (A8) đúng như model đã gọi, kể cả các lời gọi bị từ chối.

### A6 · Bảy tool (Thứ Ba–Thứ Năm), mỗi tool một commit

- Mỗi tool = một zod schema cho tham số (`.strict()`) + một handler nhận `(args, session)`. `session` chứa `userId`, `groupId`, `runId`, lấy từ request đã xác thực, **không bao giờ từ tham số của model**. Không schema tham số nào có field user hay group, và có một test gửi `{ userId: "…" }` cho từng tool và mong bị từ chối.
- Mọi tham số được kiểm tra trước khi handler chạy; tham số sai trả lỗi tool về cho model và được ghi log.
- `get_profile`: sở thích của các thành viên dưới dạng `m1, m2, …` và các địa điểm đã đến (rỗng cho đến khi có check-in ở PA5). `search_places`: lọc theo `category`, `district`, `priceLevel`, `interests` và mở cửa trong khoảng giờ, chỉ trả ứng viên, mỗi chỗ một bản ghi ngắn (id, tên, loại, quận, trong nhà/ngoài trời, mức giá, thời gian tham quan thường mất, sở thích, giờ mở cửa ngày đó) để 150 địa điểm không bao giờ nằm chung một prompt. `get_menu`: các món của một chỗ kèm `item_id`, `kind` và giá. `get_travel_time`: số phút giữa hai id địa điểm. `get_weather`: A7. `compute_cost`: A2. `validate_plan`: A3. Tham số đã đổi theo eval ở T1.11 của kế hoạch sau.

### A7 · Nguồn thời tiết (Thứ Tư)

- `WeatherSource` với hai bản cài đặt: Open-Meteo trực tiếp (xác suất mưa theo giờ cho TP.HCM, 7 ngày, cache ~1 giờ) cho deployment, và nguồn từ file cho test và CLI (CLI phải đọc thời tiết từ thư mục dữ liệu, không từ dự báo trực tiếp). `data/` không có file thời tiết, nên tạm thời định dạng file là định dạng fixture của ta, và đổi sang định dạng của bộ eval khi nó đến (kế hoạch sau, T1.6). Ngày lễ: danh sách đã commit ở D9.
- Gọi với `forecast_days=7` và không có `past_days`. Validator kiểm mọi giờ có dòng dữ liệu và không có đồng hồ riêng (A3), nên chính tham số này giữ quy tắc 5 trong 7 ngày dự báo.

### A8 · Run log và kiểm tra không lộ PII (Thứ Tư)

- Lưu mỗi run: request (với nhãn thành viên, không có tên), mọi prompt, mọi lời gọi tool kèm tham số thô, số vòng sửa, các vi phạm đã chặn, thời lượng, cảnh báo.
- Một test dựng một run cho các thành viên có tên và email trông như thật, và khẳng định không prompt nào chứa chúng.

### A9 · Prompt và chạy thử với model thật (Thứ Năm 3/12)

- Prompt giai đoạn 1: chấm mỗi ứng viên 0–10 cho từng thành viên, một câu lý do chỉ dựa trên dữ liệu từ tool, đề xuất 8–12 địa điểm và khung ngày. Prompt giai đoạn 2: dựng lịch trình dạng JSON, chọn ít nhất một món cho mọi thành viên ở mọi điểm dừng (quy tắc 7 của A3), trong đó có một món vé ở địa điểm có vé (quy tắc 6), rồi gọi `compute_cost` và `validate_plan`.
- Một script chạy local (không phải test, không ở CI) chạy một request group với model thật trên `data/`, để sớm biết `glm-5p3-flash` dùng tool tốt đến đâu. Nếu kém, chuyển sang chế độ dự phòng của D1 **ngay**, trước khi xây thêm gì lên trên.
- Ghi lại số token mỗi giai đoạn: đó là điểm khởi đầu cho phép tính "một plan tốn bao nhiêu".

## Track B · sản phẩm và nền tảng

Mọi endpoint API theo đúng trình tự PA#2: PR contract → contract test (đỏ) → implementation (xanh), trên cùng một PR, mỗi phần một PR.

### B1 · Bộ khung deployment (Thứ Sáu–Thứ Bảy, làm đầu tiên)

- Database, host API và host web theo D2, biến môi trường đặt trên dashboard của từng host (không bao giờ commit). `pnpm db:migrate` chạy mỗi lần deploy API. CORS chỉ cho phép origin của web.
- Deploy `main` hiện tại (health check + spending cap) từ đầu đến cuối ngay bây giờ, để vấn đề deployment lộ ra trong tuần này, không phải ngày 9/12.
- Chỉ tự động deploy từ `main`.

### B2 · Đăng nhập web, layout, ghi công nguồn (Thứ Bảy–Chủ Nhật)

- Đăng nhập và đăng ký Supabase trong `apps/web`; một API client gửi access token dạng `Authorization: Bearer`. Với tài khoản test, tắt xác nhận email hoặc xác nhận tay.
- Footer ghi công **OpenStreetMap (© contributors, ODbL), OSRM, Wikimedia và Open-Meteo (CC BY 4.0)** trên mọi trang, kèm link (tiêu chí 1 kiểm tra điều này; câu chữ có trong `data/README.md`, mục "Ghi nguồn trong sản phẩm").
- Test `no-server-secrets` hiện có vẫn xanh; ngoài `NEXT_PUBLIC_SUPABASE_*`, không gì đến được trình duyệt.

### B3 · Groups: API (Thứ Hai–Thứ Ba)

- Các endpoint của `groups.md`, contract test trước. Endpoint cap đã có và đã từ chối cap của thành viên khác bằng `403`.
- Link mời dùng được cho **tài khoản thứ hai** (một contract test với hai token đã ký).

### B4 · Groups: màn hình (Thứ Ba–Thứ Tư)

- Tạo group kèm tổng tiền, copy link mời, trang tham gia, danh sách thành viên kèm cap, **chỉ sửa được cap của chính mình**.

### B5 · Hồ sơ sở thích (Thứ Tư)

- `GET/PUT /v1/me/profile` với `interests`, và một màn hình nhỏ. `get_profile` dùng nó. Sở thích chọn trong 17 tag của dữ liệu (không nhập tự do), để khớp với `interests` của địa điểm và request body dễ kiểm tra.

### B6 · Loader, catalog và tìm kiếm trên `data/` (Thứ Hai–Thứ Tư)

Việc này giờ bao luôn T1.3 và T1.4 của kế hoạch sau, vì chúng không còn phải chờ gì.

- **Test checksum trước:** một unit test băm bốn file trong `data/` và so với `data/SHA256SUMS`, để CI đỏ nếu ai sửa dữ liệu.
- `loadCatalog(dataDir) → PlaceCatalog`: đọc ba file JSON, kiểm tra bằng zod, ánh xạ sang type của ta, và dựng chỉ mục `place_ids` cho ma trận. API đọc thư mục từ một biến môi trường (liệt kê trong `.env.example`, mặc định `data/`); test đọc `test/fixtures/data/`; CLI nhận `--data`. Một test trên thư mục thật: 150 địa điểm, 602 món, ma trận 150×150, `place_id` của mọi món đều tồn tại.
- `isCandidate(place)`: false khi địa điểm không có khung giờ mở cửa nào hoặc không có món nào (quyết định 1 của product owners). `ticket_price_vnd` luôn có trong dữ liệu, nên zod schema kiểm tra nó, không phải ở đây. Test bằng fixture: chỗ như vậy vẫn hiện trong kết quả tìm kiếm cho người dùng, nhưng `search_places` không bao giờ trả nó cho agent.
- `GET /v1/places` với loại, quận, `openAt` (A1, mọi khung giờ, kể cả khung qua nửa đêm) và mức giá; `GET /v1/places/{id}` kèm menu. Các lựa chọn của bộ lọc lấy từ dữ liệu, không hard-code. Contract test trước.
- Trang tìm kiếm và trang chi tiết: tên (và `name_en` nếu có), mô tả, địa chỉ, giờ mở cửa theo từng thứ với mọi khung giờ, `opening_hours_note`, bản đồ (tile OpenStreetMap tại `lat`/`lon`) và menu kèm giá. Dữ liệu **không có ảnh**: rubric PA3 chỉ yêu cầu menu, ảnh (Wikimedia) để đến PA5. Hiện cả các link `sources`, để kiểm chứng được khi giờ hay giá sai.

### B7 · Endpoint plan-run (Thứ Tư–Thứ Năm), hai lần xác nhận và Save

- Các endpoint của `plan-runs.md`, gọi `AgentService` (bản stub cho đến khi có A5/A6, rồi bản thật; endpoint không đổi).
- Contract test cho chính các bước kiểm tra của rubric, viết trước:
  - `build` chỉ đi tới được qua `confirm`; chỗ được pin có trong bản nháp, chỗ bị loại thì không (với một agent stub cố tình bỏ qua cả hai, kiểm tra pin/removal đưa nó vào vòng sửa hoặc bản nháp bị gắn cờ).
  - Token của thành viên thứ hai: `GET` bản nháp → `404`; danh sách plan của group không có nó; `save` nó → `404`.
  - Save chạy validator trên plan **như đang lưu lúc đó**, kể cả sau khi sửa tay (`PUT`). Mỗi lịch trình xấu của rubric đều bị từ chối, kèm tên quy tắc: chỗ đóng cửa, thành viên vượt cap thấp nhất, khoảng trống ngắn hơn thời gian di chuyển, địa điểm bịa, món bịa.
  - Save hai lần → một plan, cùng một response.
  - Chạy với ngân sách cá nhân (group một người) đi qua cùng một đường.
  - Request có `dayEnd` muộn hơn `dayStart` quá 24 giờ → `400 validation` (`plan-runs.md` §4), để mỗi ngày có một điểm dừng đầu tiên.
- PUT và Save dựng context của validator với `start` và `dayStart` của lần chạy, đọc từ `AgentRun.request`: chặng từ điểm xuất phát là id địa điểm tới điểm dừng đầu tiên của mỗi ngày cũng được kiểm ở đó (T1.7 của kế hoạch sau).
- PUT và Save chạy `no-item` (quy tắc 7 của A3, T1.8 của kế hoạch sau): một lần sửa tay để một thành viên không có món nào ở một điểm dừng bị từ chối, kèm điểm dừng và thành viên.
- PUT và Save chạy `not-candidate` (quy tắc 8 của A3, T1.9 của kế hoạch sau): một lần sửa tay đưa p901 hoặc p902 vào lịch bị từ chối, kèm điểm dừng. Chúng không bao giờ chạy `no-stops`, nên một ngày bị xoá trống bằng tay vẫn Save được.

### B8 · Màn hình plan-run (Thứ Năm 3/12 – Thứ Sáu 4/12)

- Form request: ngày, giờ, điểm xuất phát (một địa điểm, một điểm trên bản đồ hoặc vị trí của trình duyệt, D8), ngân sách (số tiền cá nhân, hoặc tổng của group và các cap đã đặt).
- Màn hình ứng viên: 8–12 thẻ kèm điểm và lý do cho từng thành viên; pin / loại; **Confirm** là cách duy nhất để đi tiếp.
- Màn hình review: lịch trình theo buổi, chi tiêu mỗi thành viên và tổng của group (lấy từ API, không bao giờ tính trong trình duyệt), vi phạm theo quy tắc, **cảnh báo đỏ** khi chạm giới hạn, sửa tay (bỏ một điểm, đổi giờ, đổi món), **Save**. Khoá nút Save khi đang lưu; idempotency ở backend mới là thứ thật sự đảm bảo chỉ một plan.

## Commit và PR (tiêu chí 6)

- Mỗi phần một PR: tìm kiếm, groups, từng tool, vòng lặp agent, từng lần xác nhận, validator. Không trộn nhiều phần trong một PR hay một commit.
- Test cho các quy tắc validator và ba giới hạn: nằm trong commit **trước** code hoặc cùng commit. Push commit test trước để lần chạy CI đỏ được ghi lại.
- Không bao giờ rebase, squash hay dựng lại lịch sử sau khi làm xong: rubric đối chiếu thời gian commit với AI-LOG.md.
- Merge `main` vào nhánh của mình thường xuyên; type ở S1 và schema ở S2 là dùng chung, nên merge nhỏ, thường xuyên giữ cho conflict nhỏ.
- Mỗi người tự viết entry AI-LOG cho phần của mình **trong lúc làm**, với ghi chú Changed / Rejected thật (ví dụ trong rubric: một assistant để model tự cộng hoá đơn, hoặc một tool đọc id thành viên từ tham số).

## Lịch

Bài seminar (study) nộp **Chủ Nhật 29/11** và do chính hai người làm: coi như chỉ còn nửa sức vào Thứ Bảy–Chủ Nhật.

| Ngày     | Track A                             | Track B                               | Làm chung                                       |
| -------- | ----------------------------------- | ------------------------------------- | ----------------------------------------------- |
| T6 27/11 | Bắt đầu A1                          | B1 bộ khung deployment                | S0, S1 (nửa ngày); kiểm tra xem có dữ liệu chưa |
| T7 28/11 | A1, A2                              | Xong B1, B2                           | S2 migration; seminar                           |
| CN 29/11 | A4 (nhẹ)                            | B2 (nhẹ), S3 contract                 | Hạn nộp seminar                                 |
| T2 30/11 | A3 quy tắc 1–3, A4                  | B3 groups API, B6 catalog             |                                                 |
| T3 1/12  | A3 quy tắc 4–5, A5 test giới hạn    | Xong B3, B4, B6 endpoint tìm kiếm     |                                                 |
| T4 2/12  | A5, A6 tool, A7 thời tiết, A8       | B4, B5, B6 màn hình, B7 contract test |                                                 |
| T5 3/12  | Xong A6, A9 chạy thử với model thật | B7 endpoint với `AgentService` thật   | 30 phút: chạy một plan từ đầu đến cuối ở local  |
| T6 4/12  | → `pa3-plan-after-vi.md`            | B8 màn hình                           | Dự kiến có dev set; seminar trực tiếp buổi 9    |

Dữ liệu của product owners đã có trong `data/` (8/12). Các việc của nó (loader, tìm kiếm trên dữ liệu thật, chi tiêu và ma trận) giờ là một phần của B6, A1–A3 và A6 ở trên; chỉ còn file thời tiết và bộ eval chờ trong `pa3-plan-after-vi.md`.

## Rủi ro

| Rủi ro                                                                    | Cách xử lý                                                                                                  |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Ai đó (hoặc assistant) sửa hay format lại `data/`                         | Test checksum ở B6 làm CI đỏ; `data/` nằm trong `.prettierignore`, và `AGENTS.md` cấm việc này              |
| Lệch một ngày khi tính giờ (server ở UTC, dữ liệu ở UTC+7; khung `26:00`) | A1 tính thứ theo UTC+7 và có test cho khung tối thứ Bảy kiểm tra lúc 01:00 Chủ Nhật                         |
| `glm-5p3-flash` gọi tool kém                                              | Phát hiện vào 3/12 (A9), không muộn hơn. Chế độ dự phòng D1 giữ nguyên các giai đoạn, xác nhận và validator |
| Host ngủ hoặc cắt request 90 giây                                         | B1 deploy trong tuần này; thử một request 90 giây trên host thật trước 3/12                                 |
| Cả hai cùng sửa `schema.prisma` hoặc `domain/types.ts`                    | Báo trong chat trước; mỗi lúc chỉ một PR migration                                                          |
| Cuối tuần seminar ngốn hết thời gian                                      | Làm S0–S2 vào thứ Sáu để cả hai track làm độc lập được qua cuối tuần                                        |
| Model hoặc test cần mạng trong CI                                         | Test chỉ dùng `FakeModel`; người chấm chạy `pnpm test` khi đã cắt mạng                                      |

## Bàn giao cho kế hoạch "sau"

Dữ liệu địa điểm đã chốt. Khi bộ eval đến, chỉ còn những điểm này phải xem lại (đều liệt kê trong `pa3-plan-after-vi.md`, việc T1.2):

- type request và đầu ra của lệnh agent (vẫn là `// provisional`);
- `eval.mjs` có đọc chi tiêu hay cap khác với A2 và quy tắc 4 của A3 không;
- định dạng file thời tiết (A7) và bộ eval có kèm ngày lễ không (D9);
- request của bộ eval ghi điểm xuất phát là id địa điểm, toạ độ hay thứ gì khác (D8 nhận hai dạng đầu);
- tên mã vi phạm (nếu `eval.mjs` đặt tên quy tắc, dùng đúng chữ của nó trong thông báo; không bao giờ sửa `eval.mjs`).
