# Kế hoạch PA#5 — Bản hoàn chỉnh, chạy thật và được quan sát

Hạn nộp: **Thứ Năm, 24/12/2026, 22:00** (3% điểm môn, 100 điểm). Thời gian chấm: **Thứ Sáu 25/12 → Thứ Năm 31/12, 22:00**: bản triển khai phải luôn chạy **và chạy đúng commit gắn tag `pa5`** cho đến hết thời gian này. Rubric: [`pa5-rubric.md`](pa5-rubric.md). Đề bài: [`pa5-task.md`](pa5-task.md). Brief: [`docs/topic/AI-Travel-Planner-final-project-brief.md`](../../topic/AI-Travel-Planner-final-project-brief.md), mục 3–4.

Điểm xuất phát: `pa4` / `main` (`a1b86e8`, sau PR #82, báo cáo red-team về 23127376-23127503). Mọi quy ước cũ vẫn giữ: mỗi phần một PR, chỉ merge commit, commit contract trước test, test không muộn hơn code, không bao giờ sửa `data/` hay `eval/`, không nới rule của validator, giới hạn hay test để CI xanh, không commit secret, `marking.env` hay `ACCESS.md`.

Nhóm: **Khoa** (Track A: nền tảng, observability, luồng lập kế hoạch) và **Minh** (Track B: tính năng cá nhân và xã hội, post-mortem). Cách chia này để hai track làm ở các module và trang khác nhau, nên hiếm khi đụng cùng một file.

## Đã sẵn sàng chưa? Rồi, nhưng phải chốt bốn việc trước (S0)

Những gì đã có và chỉ cần tiếp tục chạy: bản triển khai công khai (Vercel cho `apps/web`, Render cho `apps/api`, Prisma Postgres, Supabase Auth, cron `HEAD /health` giữ cho Render thức), tìm kiếm và trang chi tiết địa điểm (mô tả, bản đồ OSM, thực đơn có giá; **chưa có ảnh**, xem `B1`), hồ sơ sở thích, nhóm có link mời, tổng ngân sách nhóm và mức chi tối đa từng thành viên, agent với hai bước xác nhận, validator ở backend, thời tiết và ngày lễ (`get_weather`, `apps/api/src/domain/holidays.ts`), run log trong DB (`agent_runs`, `tool_calls`, `model_prompts`, có thời gian, `ok`, số vòng sửa, token và vi phạm bị chặn), cổng `Eval` trong CI.

Những gì còn thiếu, theo tiêu chí rubric:

| Tiêu chí (điểm)               | Hiện trạng                                                                                                                                                                                                                                                                                | Việc cho PA#5                                                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · Triển khai công khai (10) | Chạy qua HTTPS. Chưa có endpoint version hay hash ở footer, chưa có vai trò (business, admin), chưa ghi cách rollback, Render tự deploy lại mỗi lần merge vào `main`.                                                                                                                     | `GET /version` + hash ở footer, `role` cho user, tài khoản chấm bài, tài liệu deploy/rollback/cấu hình, đóng băng `main` sau khi gắn tag.                                 |
| 2 · Phần scope còn lại (25)   | Phần 2, 4, 5 chạy được. Phần 1 thiếu ảnh: cả API lẫn trang chi tiết đều chưa dùng `images[]`. Phần 6: đã sửa tay được bản nháp của agent, nhưng chưa có chế độ tự lập. Phần 3, 7, 8, 9, 10: chưa có gì. Lỗi red-team `A07` (`memberMap` cũ) và `A08` (Save lịch 0 điểm dừng) vẫn `broke`. | Ảnh địa điểm, địa điểm của bạn, chế độ thủ công, chỉnh sửa cùng nhau, báo lỗi, bài đăng, tìm bạn đồng hành; sửa `A07`/`A08`.                                              |
| 3 · Log/metric/trace (20)     | Run log chỉ nằm trong DB; dòng console của Nest `Logger`; chưa có trace, dashboard, SLO hay alert.                                                                                                                                                                                        | Log có cấu trúc với một id cho mỗi run, một trace cho mỗi run (tool call, model call, vòng sửa, validator), dashboard đủ 8 metric, SLO trong `PA5.md`, alert đã từng kêu. |
| 4 · Agent vs thủ công (15)    | Chưa có: không có sự kiện đánh dấu "mở yêu cầu" hay "đã lưu", chưa có chế độ thủ công.                                                                                                                                                                                                    | Sự kiện plan-session ở cả hai chế độ (giờ của server), 10 yêu cầu × 2 chế độ do một người có tên thực hiện, `docs/manual-vs-agent.md`.                                    |
| 5 · Post-mortem (20)          | Đã có sự cố thật kèm bằng chứng (xem `B4`).                                                                                                                                                                                                                                               | `docs/postmortem/2026-12-12-open-meteo-429.md` đủ bảy mục, có một follow-up đã xong làm thay đổi cách phát hiện.                                                          |
| 6 · `AI-LOG.md` (10)          | Sạch tới PA#4.                                                                                                                                                                                                                                                                            | Mỗi việc PA#5 một entry, Changed/Rejected thật, một lỗi của trợ lý và phép kiểm tra đã bắt được nó, chi phí đo được của một kế hoạch lấy từ dashboard.                    |

Khối lượng lớn so với 3,5 ngày. Đó là rủi ro chính. Product owner không cắt phần nào, nên cả mười phần của tiêu chí 2 đều phải chạy: phần nào nhóm bỏ thì bị tính là thiếu. Kế hoạch sắp việc theo điểm.

## S0 · Quyết định và chuẩn bị (cả hai, tối Thứ Hai 21/12, ~2 giờ)

1. **Duyệt dependency (Khoa, thuộc nhóm "hỏi trước").** OpenTelemetry cho trace, metric và log ở `apps/api`; `leaflet` + `react-leaflet` ở `apps/web` cho bản đồ nơi đã đến. Kéo thả ở chế độ thủ công dùng sự kiện HTML5 có sẵn (không cần thư viện).
2. **Tài khoản (Khoa).** Grafana Cloud bản free (Loki, Tempo, Prometheus, alerting) với một contact point qua email hoặc Discord và một user Viewer cho người chấm. Tài khoản Supabase để chấm: `member1`–`member4`, `business1`, `admin1` `@travelplanner.test`.
3. **Thống nhất `D14`–`D20`** bên dưới và merge kế hoạch này.
4. **Thêm `ACCESS.md` vào `.gitignore`** (commit đầu tiên của `F1`).

| #   | Quyết định                | Lựa chọn                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D14 | Bộ công cụ observability  | Grafana Cloud bản free, nhận dữ liệu OpenTelemetry qua OTLP/HTTP từ `apps/api` (trace → Tempo, metric → Prometheus, log → Loki). Log cũng ghi ra stdout dạng JSON để log của Render vẫn là phương án dự phòng. Exporter tắt khi `OTEL_EXPORTER_OTLP_ENDPOINT` rỗng, nên `pnpm test` và `pnpm test:contract` không gọi mạng. `OTEL_EXPORTER_OTLP_ENDPOINT` và `OTEL_EXPORTER_OTLP_HEADERS` (header xác thực của Grafana, là secret) được liệt kê rỗng trong `.env.example`. Span được tạo bằng tay ở các điểm mà `A1` liệt kê; không dùng `@opentelemetry/auto-instrumentations-node`, quá nặng cho instance free 512 MB của Render.                                                                                                                                                                                                                                                                                                               |
| D15 | Một id cho mỗi run        | Trace id của một lần chạy agent **lấy từ** `agent_runs.id`, và mọi dòng log của run đó mang `runId`, `groupId` (không bao giờ là user id, tên hay email), `traceId`, `level`, `time`, `service`. Một run trải qua ba request HTTP (bắt đầu, xác nhận, Save) với khoảng chờ người dùng ở giữa, nên không span nào mở xuyên qua chúng: mỗi request mở span riêng với trace id đó (32 chữ số hex của UUID run), sau khi dòng run đã có trong DB. Dòng log ngoài run mang `requestId`; dòng log của một plan session mang `sessionId` (`D19`). Không bao giờ log prompt (prompt nằm trong `model_prompts`). Có test khẳng định không email, tên hiển thị hay giá trị `FIREWORKS_API_KEY` nào lọt vào dòng log hay thuộc tính span (nếu lọt, tiêu chí 3 tối đa 4 điểm).                                                                                                                                                                                |
| D16 | SLO và alert              | SLO: **90% lần chạy agent trả về bản nháp trong vòng 60 s, xét trên cửa sổ trượt 1 giờ** (cần ≥ 5 lần chạy). Thời gian run là thời gian của agent, `agent_runs.duration_ms` qua cả hai giai đoạn, không tính lúc người dùng chờ trước Xác nhận 1. Run tốt là run trả bản nháp trong ≤ 60 s thời gian agent; run lỗi (lỗi model, timeout, chạm giới hạn mà không có bản nháp) hoặc chậm hơn là run xấu. Alert kêu khi run tốt ÷ tổng run < 0,9, nên một lỗi nhanh cũng làm tụt SLO, thêm một alert khi lỗi/timeout của model > 0 trong 10 phút. Alert SLO phải **đã kêu**: nếu tới Thứ Tư chưa có vi phạm thật, làm một **diễn tập có công bố** (đổi key Fireworks trên Render sang một key đã thu hồi khoảng 10 phút trong lúc chạy kế hoạch), ghi rõ là diễn tập trong `PA5.md` và `AI-LOG.md`. Không bao giờ hạ ngưỡng để alert kêu.                                                                                                            |
| D17 | Chỉnh sửa cùng nhau       | Thành viên nhóm được sửa plan đã **SAVED**. `PUT /v1/plans/{planId}` nhận `If-Match: "<version>"` (cột mới `plans.version`). Version cũ thì trả `412` dạng problem details kèm version hiện tại; giao diện báo ai đã sửa và cho người dùng tải lại rồi áp lại thay đổi. Mỗi lần sửa chạy đủ validator trước khi hiện ra, nên nhóm không bao giờ thấy lịch sai. Quy tắc với `DRAFT` giữ nguyên. Việc này thay dòng `409 plan-already-saved` cho `PUT` trong `docs/contract/plan-runs.md`, bằng một commit contract riêng nói rõ là thêm rule (kiểm tra version, validator ở mỗi lần sửa) và không nới rule nào. `PUT` lên plan SAVED mà thiếu `If-Match` trả `428`; kiểm tra version nằm sau các kiểm tra quyền và trước khi đọc body (`401 → 404 → 403 → 428/412 → invalid-json → validation`). Một lần sửa plan SAVED chính là lần Save của thành viên đó: có người xác nhận và validator cho qua, nên không gì đến được nhóm mà không qua Save. |
| D18 | Vai trò                   | Enum `users.role`: `MEMBER` (mặc định), `BUSINESS`, `ADMIN`. Chỉ đặt bằng script seed do nhóm chạy, không có endpoint nào đổi được. `users.display_name` (nullable, đặt ở trang hồ sơ) là tên hiện trên giao diện cho tác giả bài, người bình luận và bạn đồng hành; theo `D15` nó không bao giờ vào prompt hay dòng log. Chỉ `BUSINESS` tạo được bài quảng cáo; chỉ `ADMIN` duyệt bài và xem mọi báo lỗi.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D19 | Plan session (tiêu chí 4) | `POST /v1/groups/{groupId}/plan-sessions {mode: "agent"\|"manual"}` khi trang yêu cầu được mở; server ghi `openedAt`. Id của session đi kèm lúc bắt đầu run (agent) hoặc lúc tạo plan thủ công và được lưu trên plan, nên `Save` đóng đúng session đó với `savedAt`, `durationMs`, `editsBeforeSave`, `violationsBlocked`. Cả hai sự kiện là dòng log có cấu trúc (`plan_session.opened`, `plan_session.saved`) và metric. Thời gian chỉ lấy từ server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D20 | Đóng băng sau khi gắn tag | Sau khi gắn tag `pa5` và deploy, **không merge gì vào `main` tới 1/1**, và tắt auto-deploy trên Render và Vercel. Rollback được ghi tài liệu nhưng chỉ dùng nếu bản triển khai hỏng.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Sơ đồ phụ thuộc

```text
S0 D14–D20 + tài khoản + duyệt dependency
 └─► F1 nền tảng (Khoa): bỏ qua ACCESS.md, users.role + display_name + seed, GET /version + footer, logger JSON có runId/requestId
       ├─► A1 trace + metric + log lên Grafana ─► A1b dashboard + SLO + alert (+ diễn tập nếu cần) ──┐
       ├─► A2 plan session + chế độ thủ công (phần 6) + A07 ─► A3 chỉnh sửa cùng nhau (phần 7) + A08 ─┤
       │         └──────────────────────────────────────────────────► C1 10 yêu cầu × 2 chế độ ──────┤
       ├─► A4 báo lỗi (phần 8) + trang run log (cần link trace của A1) ──────────────────────────────┤
       ├─► B1 ảnh địa điểm (phần 1); địa điểm của bạn: muốn đến, check-in, bản đồ, đánh giá (phần 3) ┤
       ├─► B2 bài đăng: khoảnh khắc, quảng cáo + admin duyệt, thích, bình luận (phần 9; cần role F1) ┤
       ├─► B3 bạn đồng hành: opt-in, điểm ghép AI, chặn, báo cáo (phần 10) ──────────────────────────┤
       └─► B4 post-mortem (độc lập; follow-up về phát hiện link tới alert của A1b) ──────────────────┤
                                                                                                    ▼
     H merge tài liệu (PA5.md, AI-LOG, tự đánh giá) ─► I1 kiểm tra ─► tag pa5 + đóng băng ─► quay video ─► zip
```

`F1` nhỏ và vào trước vì mọi PR sau đều log qua logger của nó và hai PR cần `role`. Migration chỉ thêm (bảng mới, cột nullable hoặc có mặc định, không xoá), nên rollback code không bao giờ gặp schema mà nó không đọc được. Mỗi track tự viết migration của mình; merge theo thứ tự timestamp và chạy lại `pnpm test:contract` sau mỗi lần merge.

Mỗi PR tính năng theo cùng thứ tự commit: (1) `docs(contract): …` cho các endpoint, commit riêng, **hỏi trước**; (2) contract test; (3) code API; (4) trang web; (5) entry `AI-LOG.md`.

## Track A · Nền tảng, observability và luồng lập kế hoạch (Khoa)

### F1 · Nền tảng (tối Thứ Hai 21/12)

- Thêm `ACCESS.md` vào `.gitignore`.
- Migration: `users.role` và `users.display_name` (`D18`, một migration để hai track không cùng sửa `User`), ô nhập tên hiển thị ở trang hồ sơ, và một script seed đặt vai trò cho `business1` và `admin1` theo Supabase user id truyền vào làm tham số (DB không lưu email).
- `GET /version` → `{ "commit": RENDER_GIT_COMMIT, "startedAt": … }`; footer web hiện commit của bản build web (7 ký tự đầu): `next.config.ts` đặt `env: { NEXT_PUBLIC_APP_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? '' }`, và `apps/web/src` chỉ nhắc `NEXT_PUBLIC_APP_COMMIT`, không bao giờ viết `VERCEL_GIT_COMMIT_SHA` (`no-server-secrets.test.ts` sẽ đỏ với mọi tên khác). Tên biến mới nào cũng liệt kê rỗng trong `.env.example`. Cả hai hash phải bằng `pa5` trong thời gian chấm.
- Một logger (`apps/api/src/observability/logger.ts`): dòng JSON có `level`, `time`, `service`, `requestId`/`runId`, `traceId`; thay các lời gọi Nest `Logger` hiện có (kể cả cảnh báo trong `open-meteo.ts`). Test: một dòng log không bao giờ chứa email, tên hiển thị hay key.

### A1 · Trace, metric và log (Thứ Ba 22/12)

- Span, tất cả trong trace của run (`D15`): mỗi request một span `stage` (propose, build, save) → `model_call` (thuộc tính: model id, token vào/ra, chi phí USD, kết quả `ok|error|timeout|retry`) và `tool_call` (tên, thời gian, `structure_ok`, mã lỗi) → `repair_round` → `validate_plan` (lần chạy cuối ở backend lúc build và lúc Save, vi phạm theo rule). Vòng lặp agent đã đo từng thứ này cho `tool_calls`; thêm span ở đúng những chỗ đó, không đo hai lần.
- Metric: số kế hoạch bắt đầu/đã lưu (→ kế hoạch mỗi giờ), histogram thời gian kế hoạch (→ p50/p90), tool call theo `structure_ok`, số vòng sửa, vi phạm bị chặn theo rule, lần chạy bị dừng theo giới hạn (`tool_calls`, `time`, `repair_rounds`), lỗi/timeout của model, chi phí model USD (token × giá trong README), plan session theo chế độ.
- Test (không gọi mạng): một span exporter trong bộ nhớ kiểm tra cây span của một lần chạy `FakeModel` có một tool call bị từ chối và một vòng sửa; kiểm tra đột biến: bỏ một span thì test đỏ.

### A1b · Dashboard, SLO và alert (Thứ Tư 23/12)

- Dashboard Grafana có đúng các panel rubric yêu cầu: kế hoạch/giờ, thời gian kế hoạch p50 và p90, tỉ lệ tool call đúng cấu trúc, số vòng sửa, vi phạm bị chặn, lần chạy bị dừng do giới hạn 12 lời gọi hay 90 s, lỗi và timeout của model, chi phí model so với mức trần 25 USD. Xuất JSON ra `docs/observability/dashboard.json`.
- Alert theo `D16`, đã thử contact point. Giữ ảnh lịch sử alert và các dòng log khớp thời gian cho `PA5.md` (giờ phải khớp với log).
- Đọc **chi phí đo được của một kế hoạch** từ panel chi phí cho `AI-LOG.md` (tiêu chí 6).

### A2 · Plan session và chế độ thủ công, phần 6 (Thứ Ba 22/12 → sáng Thứ Tư)

- Session theo `D19` ở cả hai chế độ, gắn vào trang agent hiện có và trang thủ công mới.
- Chế độ thủ công: `POST /v1/groups/{groupId}/plans` tạo một `DRAFT` thủ công rỗng (không có run), sau đó dùng `PUT` và `Save` sẵn có, nên dùng **cùng dữ liệu và cùng validator**. Trang `groups/[id]/plan/manual`: tìm địa điểm (API catalog sẵn có), kéo điểm dừng để sắp thứ tự, đặt giờ, chọn món cho từng thành viên, nút "Kiểm tra" hiện vi phạm của validator, `Save` = Xác nhận 2. Mỗi lần kiểm tra bị từ chối tính là một vi phạm bị chặn của session.
- **Thành viên lấy từ nhóm, không từ run (`A07`, làm trước, test trước).** Plan thủ công không có run nên không có `memberMap`, mà hiện nhãn `m1`/`m2` chỉ lấy từ đó (`plan-runs.controller.ts:75`, `savePlan`). Nhãn, món và mức chi được đọc từ thành viên hiện tại của nhóm, cho cả plan agent lẫn thủ công: thành viên của run giữ nhãn cũ, thành viên mới được thêm vào sau. Đây cũng là cách sửa `A07`.
- Test: Save thủ công bị từ chối với từng rule validator mà luồng agent đã được test (dùng lại fixture), session do server đóng dấu thời gian, `editsBeforeSave` chỉ đếm trên bản nháp của agent.

### A3 · Chỉnh sửa cùng nhau, phần 7, và sửa lỗi red-team (Thứ Tư 23/12)

- `D17`: `plans.version`, `If-Match`, `412`, validator ở mỗi lần sửa, banner xung đột trên giao diện với "tải lại và áp lại".
- Contract test: hai thành viên cùng `GET` version 3, cùng `PUT`; người đầu nhận `200` (version 4), người sau nhận `412` và thay đổi của họ không được ghi. Đây chính là lỗi rubric nêu ("giữ lần lưu cuối và bỏ lần kia").
- Sửa `A08` (Save từ chối lịch 0 điểm dừng), test trước; `A07` đã sửa trong `A2`. Ghi đã xử lý cả hai trong phần follow-up của `docs/red-team/23127228-23127395.md`.

### A4 · Báo lỗi, phần 8 (Thứ Tư 23/12)

- `POST /v1/plans/{planId}/stops/{stopIndex}/reports {reason: closed|wrong_price|too_far|bad_fit, note?}` bởi thành viên nhóm; `GET /v1/reports` (admin: tất cả; thành viên: các nhóm của mình). Mỗi báo lỗi giữ `runId`.
- Trang run log `runs/[runId]`: tool call, vòng sửa, vi phạm bị chặn (từ DB, như PA#3), **các báo lỗi của run đó**, và link tới trace trên Grafana. Báo lỗi cũng thêm một dòng log `stop.reported` và một span event vào run đó, nên "điểm dừng bị báo lỗi hiện trong log của run" đúng ở cả hai nơi.

### A5 · Tài liệu deploy, rollback và cấu hình (sáng Thứ Năm 24/12)

Cho `PA5.md`: cách deploy (merge vào `main` → Render và Vercel build commit đó; `pnpm db:migrate` chạy trong pre-deploy command của Render), cấu hình của từng môi trường nằm ở đâu (`.env` ở máy; environment của Render; env theo môi trường của project Vercel; GitHub Actions secrets), và cách quay về bản trước (Render → Deploys → _Rollback_ ở bản deploy trước; Vercel → Deployments → _Instant Rollback_; migration chỉ thêm nên code cũ vẫn chạy). Thử rollback một lần vào Thứ Tư để chứng minh các bước, rồi deploy lại bản mới.

## Track B · Ảnh địa điểm, địa điểm của bạn, bài đăng, bạn đồng hành, post-mortem (Minh)

### B1 · Ảnh địa điểm (phần 1) và địa điểm của bạn (phần 3) (Thứ Ba 22/12)

- **Làm ảnh trước (~1 giờ).** `GET /v1/places/:id` trả về các mục dùng được của `images[]`: chỉ những mục có `page` trên Wikimedia Commons và giấy phép rõ ràng (bỏ mọi mục có giấy phép `chưa rõ…`, đúng như `data/README.md` yêu cầu). Repo không có `data/images/`, nên URL được dựng từ tên trang Commons: `https://commons.wikimedia.org/wiki/Special:FilePath/<file>?width=800`. Trang chi tiết hiện từng ảnh kèm link tác giả và giấy phép; địa điểm không có ảnh dùng được thì hiện ảnh minh hoạ theo category. Không đổi gì trong `data/`. Test: giấy phép không rõ thì không bao giờ được trả về.

- Bảng: `want_to_go(user, place)`, `check_ins(user, place, at)`, `reviews(user, place, stars 1–5, text, at)`.
- `POST /v1/places/{id}/review` **khi chưa** check-in → `409` problem details (`check-in-required`); đã check-in → `201`. Mỗi user một đánh giá cho mỗi địa điểm (sửa tại chỗ).
- Trang: nút trên trang chi tiết địa điểm; trang "Địa điểm của tôi" với danh sách muốn đến và bản đồ Leaflet các nơi đã đến (tile OSM, giữ ghi công), load bằng `next/dynamic(..., { ssr: false })` vì Leaflet đọc `window`, vẽ bằng `CircleMarker` hoặc `L.divIcon` theo màu của web (ảnh marker PNG mặc định của Leaflet bị 404 khi qua bundler). Trang chi tiết cũng liệt kê các đánh giá kèm số sao trung bình.
- Test: đánh giá bị từ chối khi chưa check-in, được nhận sau khi check-in, số sao ngoài 1–5 bị từ chối, không đọc được danh sách của người khác.

### B2 · Bài đăng, phần 9 (Thứ Ba 22/12 → Thứ Tư 23/12)

- `posts(kind MOMENT|PROMO, status PUBLISHED|PENDING|APPROVED|REJECTED, text, placeId?)`: chỉ có chữ, không upload ảnh (rubric và brief đều không yêu cầu), `post_likes`, `post_comments`.
- Bài khoảnh khắc đăng ngay. Bài quảng cáo chỉ từ `BUSINESS`, tạo ở trạng thái `PENDING`, chỉ hiện sau khi `ADMIN` duyệt. Trang admin liệt kê bài chờ duyệt.
- Upload ảnh (Cloudinary) chỉ làm nếu tối Thứ Tư còn thời gian: `POST /v1/uploads/signature` trả `{ cloudName, apiKey, timestamp, signature, folder }` ký ở backend bằng `node:crypto`, nên `apps/web` không bao giờ đọc tên `CLOUDINARY_*` nào; API chỉ nhận URL thuộc cloud của nhóm. Trước đó các tên `CLOUDINARY_*` vẫn để rỗng trong `.env.example`, và `PA5.md` ghi rằng chưa dùng Cloudinary.
- Quy tắc cố định: bài quảng cáo không bao giờ ảnh hưởng lịch của agent. Test PA#4 ghim đúng 7 tool vẫn giữ; thêm test rằng module agent không import gì từ `posts`.
- Test: thành viên thường không tạo được PROMO (`403`), PENDING không hiện với người khác, admin duyệt được, thích là idempotent, bình luận cần đăng nhập.

### B3 · Bạn đồng hành, phần 10 (Thứ Tư 23/12)

- `users.companion_opt_in`, `blocks(user, blocked)`, `companion_reports`.
- `GET /v1/companions`: chỉ người đã opt-in, trừ những ai một trong hai bên đã chặn, mỗi người kèm **điểm ghép AI** (0–100 và một câu lý do). Backend chỉ gửi cho model **hai danh sách tag sở thích**, không bao giờ id, tên hay email, và cache điểm theo khoá gồm hai danh sách tag, mỗi danh sách đã sort, xếp theo thứ tự cố định (nên A↔B và B↔A dùng chung). Chấm mọi ứng viên trong một lời gọi gộp, giới hạn top 20 theo số tag trùng. Lời gọi có trace và được tính vào chi phí model. Nếu model lỗi, điểm hiện là chưa có, không bao giờ bịa.
- Test: người chưa opt-in không bao giờ được liệt kê, chặn thì ẩn cả hai chiều, prompt không chứa id/tên/email (cùng kiểu kiểm tra với `run-log-no-pii`).

### B4 · Post-mortem (Thứ Tư 23/12)

Sự cố đề xuất: **Open-Meteo trả HTTP 429 cho Render, nên mọi `confirm` trên bản triển khai đều lỗi `503 weather-unavailable` (12/12/2026)**. Sự cố thật, trên production, và bằng chứng vẫn kiểm được: giờ test của thành viên (15:49 và 16:27; cần xác nhận múi giờ), các dòng `tool_calls` (`get_weather`, `duration_ms` 83) trong DB production, commit `30fbfcf` (cảnh báo làm lộ ra lỗi 429), `ef8e8f1` (`OPEN_METEO_URL`), `e54c05b` (relay qua Vercel), PR #55, và `AI-LOG.md` ngày 12/12. Viết `docs/postmortem/2026-12-12-open-meteo-429.md` đủ bảy mục; ảnh hưởng: không nhóm nào thấy lịch sai (run dừng trước khi có bản nháp). Phát hiện: nhờ test tay, không phải alert; **follow-up đã xong và có link**: alert lỗi model/tool của `A1b` và metric `weather-unavailable`, hôm nay sẽ bắt được sự cố này. Đối chiếu mọi mốc giờ với `git log --format='%h %ci'` và các dòng DB; log của Render từ 12/12 có lẽ đã quá hạn lưu, nên ghi rõ như vậy thay vì trích dẫn nó.
Phương án dự phòng nếu bằng chứng quá mỏng: các lần `Eval` đỏ trên `main` ở PA#4 (CI run `49890052727`, PR sửa #74), hoặc chính `A08`.

## C1 · Agent so với thủ công, 10 yêu cầu (Thứ Năm 24/12, 07:30–11:30)

- **Yêu cầu:** mười yêu cầu của nhóm (`mv01`–`mv10`), mô phỏng theo dev set nhưng có ngày **24–30/12/2026**: nguồn thời tiết thật hỏi Open-Meteo 7 ngày tính từ hôm nay (`forecast_days=7` trong `open-meteo.ts`), nên vào Thứ Năm 24/12 nó không phủ ngày nào sau 30/12. Một yêu cầu lấy buổi chiều mưa nhiều nhất mà dự báo cho thấy tối Thứ Tư; cuối tháng 12 là mùa khô, nên tài liệu ghi trung thực nếu không giờ nào mưa quá 60% (test thời tiết cố định đã phủ trường hợp mưa). Không có ngày lễ Việt Nam nào trong 24–30/12, nên ngày lễ của phần 5 để người chấm thử: 1/1 nằm trong dự báo từ 26/12, và `ACCESS.md` gợi ý ngày đó. Người chấm lặp lại một yêu cầu trong 25–31/12, khi ngày của nó có thể đã qua: tài liệu ghi rằng họ chuyển nó sang một ngày phía trước, giữ nguyên giờ. Mỗi yêu cầu ghi ngày, giờ, điểm xuất phát, ngân sách và nhóm (mức chi của `member1`–`member4`). Viết vào `docs/manual-vs-agent.md` tối Thứ Tư.
- **Người thực hiện:** Minh lập cả 20 lần trên bản triển khai. Khoa viết các yêu cầu và Minh không đọc trước lần chạy đầu tiên của mỗi yêu cầu, tài liệu ghi rõ điều này. Id lẻ: thủ công trước; id chẵn: agent trước.
- **Thời gian:** từ `plan_session.opened` tới `plan_session.saved`, đọc từ Loki. Dán nguyên các dòng sự kiện của từng lần chạy. Với mỗi yêu cầu: hai thời gian, vi phạm bị chặn, số lần sửa bản nháp của agent trước khi Save. Kết quả: trung vị của agent ÷ thủ công và có ≤ 0,5 không. Giải thích ít nhất một yêu cầu mà agent thua. Trượt mà báo trung thực vẫn được điểm như đạt.
- Khoa trích các dòng sự kiện và điền bảng trong lúc Minh chạy yêu cầu tiếp theo.

## I1 · Kiểm tra bản triển khai và gắn tag (Thứ Năm 24/12, 12:00–15:30)

1. Thử từng phần của tiêu chí 2 trên URL công khai bằng tài khoản trong `ACCESS.md`, như người chấm sẽ làm: thành viên, thành viên thứ hai (mời + chỉnh sửa cùng nhau), business, admin.
2. Chạy một kế hoạch nhóm, rồi tìm các dòng log của nó bằng một id, mở trace, xem trên dashboard. Đăng nhập bằng user Viewer của Grafana và xác nhận user đó dùng được Explore (mặc định Viewer không vào được Explore: bật tuỳ chọn hoặc cấp đúng vai trò cho user chấm).
3. `pnpm lint`, `format:check`, `typecheck`, `test`, `test:contract`, Gitleaks; bundle không chứa secret.
4. Trên merge commit cuối của `main` (đã gồm tài liệu, xem `H`): `git tag pa5 && git push origin pa5`; CI (gồm cả `Eval` đầy đủ) xanh trên tag; `GET /version` và footer hiện hash của `pa5`; tắt auto-deploy (`D20`).

## H · Nộp bài (Thứ Năm 24/12)

Mọi thứ được commit phải nằm trong `pa5`, và sau tag không merge gì nữa (`D20`), nên tài liệu được merge **trước** `I1` và tag. Chỉ video, `ACCESS.md` và zip làm sau tag.

- **Video (Khoa, sau khi gắn tag, ≤ 12 phút, quay một lần liền):** từng phần của tiêu chí 2 trên URL công khai cộng một lần chạy agent cho nhóm, rồi trace của nó. Link được chốt trước khi gắn tag: một thư mục Google Drive (ai có link đều xem được) mà `PA5.md` ghi, và video được tải lên đó sau khi gắn tag.
- **`PA5.md` (Minh viết nháp từ Thứ Tư, Khoa review, merge trước `I1`):** URL công khai và endpoint version; deploy, cấu hình, rollback (`A5`); một dòng ghi rằng product owner không cắt phần nào; link công cụ observability; SLO và alert kèm thời điểm kêu; link tới `docs/manual-vs-agent.md`, post-mortem và thư mục video.
- **`AI-LOG.md`** (merge trước `I1`): mỗi việc một entry, Changed/Rejected thật, ít nhất một lỗi của trợ lý kèm phép kiểm tra hoặc dòng log đã bắt được nó, model chạy production và chi phí đo được của một kế hoạch.
- **`SELF_ASSESSMENT_REPORT.md`** (merge trước `I1`): sáu tiêu chí, mỗi dòng có bằng chứng, một mục "những gì chưa làm được" trung thực, tổng điểm = số trong tên file.
- **`ACCESS.md`** (không bao giờ commit): tài khoản mọi vai trò, thành viên thứ hai, Viewer Grafana. Mật khẩu chỉ dùng cho chấm bài.
- **Zip** từ một bản clone sạch tại `pa5`, gồm cả `.git`, cộng `ACCESS.md`: `23127228-23127395_<total>.zip`. Kiểm tra bằng `unzip -l` rằng không có `.env` bên trong.
- Từ 25–31/12: giữ cron ping và kiểm tra bản triển khai mỗi ngày một lần; không merge gì.

## Lịch

| Khung giờ                      | Track A (Khoa)                                                                                        | Track B (Minh)                                                                                                    | Cùng nhau                                                           |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Tối Thứ Hai 21/12**          | `S0` tài khoản + dependency; PR nền tảng `F1`                                                         | commit contract của `B1`                                                                                          | Thống nhất `D14`–`D20`, merge kế hoạch này                          |
| **Thứ Ba 22/12**               | `A1` span, metric, log; `A2` contract + session + API chế độ thủ công                                 | `B1` địa điểm của bạn (API + trang); `B2` contract + API bài đăng                                                 | Tối: merge các PR dựa trên `F1` theo thứ tự migration               |
| **Sáng Thứ Tư 23/12**          | Trang thủ công của `A2`; `A1b` dashboard + alert                                                      | `B2` trang bài đăng, admin duyệt                                                                                  |                                                                     |
| **Chiều Thứ Tư 23/12**         | `A3` chỉnh sửa cùng nhau + `A08`; `A4` báo lỗi + trang run log                                        | `B3` bạn đồng hành; nháp `B4` post-mortem                                                                         | Diễn tập rollback; diễn tập alert nếu SLO chưa từng kêu             |
| **Tối Thứ Tư 23/12**           | Deploy toàn bộ; sửa những gì bản triển khai làm hỏng                                                  | Nháp `PA5.md` (Khoa tự viết `mv01`–`mv10`)                                                                        | Đóng băng tính năng lúc 23:00                                       |
| **Thứ Năm 24/12, 07:30–11:30** | Trích dòng sự kiện, điền bảng; tài liệu `A5`                                                          | `C1` 20 lần chạy trên bản triển khai                                                                              |                                                                     |
| **Thứ Năm 24/12, 12:00–17:00** | Các entry `AI-LOG.md`; sau khi merge tài liệu: kiểm tra `I1`, gắn tag `pa5`, CI xanh, tắt auto-deploy | Hoàn thiện `docs/manual-vs-agent.md`, `PA5.md`, `SELF_ASSESSMENT_REPORT.md`, review post-mortem; merge trước `I1` | Đi lại đúng đường của người chấm với `ACCESS.md`; cân lại tổng điểm |
| **Thứ Năm 24/12, 17:00–21:30** | Quay video, tải lên thư mục mà `PA5.md` ghi                                                           | `ACCESS.md`, zip từ bản clone sạch tại `pa5`                                                                      | Nộp trước 21:45                                                     |

## Nếu bị chậm (quyết định lúc 13:00 Thứ Tư 23/12)

Trong tiêu chí 2 các phần có điểm như nhau, còn tiêu chí 3, 4 và 5 là 55 điểm phụ thuộc vào `A1`, `A2` và `B4`. Vì vậy bảo vệ những việc đó trước. Thứ tự ưu tiên: `F1` → `A1`/`A1b` → `A2` → `B4` → `C1` → `B1` → `A4` → `A3` → `B2` khoảnh khắc/thích/bình luận → `B3` → `B2` quảng cáo + admin. Bỏ từ cuối danh sách. Không phần nào được cắt, nên mọi phần bị bỏ đều tính là thiếu (thiếu 1–2 phần: mức 15–21; 3–4 phần: 7–14). Không bao giờ làm giả một phần trong video.

## Rủi ro và cách giảm

| Rủi ro                                                               | Cách giảm                                                                                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Khối lượng quá lớn cho 3,5 ngày                                      | Thứ tự ưu tiên ở trên; quyết định bỏ gì lúc 13:00 Thứ Tư, biết rằng mỗi phần bỏ đều tính là thiếu.                     |
| Một lần merge sau khi gắn tag deploy lại một commit không phải `pa5` | Tài liệu merge trước tag (`H`); `D20`: đóng băng `main`, tắt auto-deploy, kiểm tra `/version` ngày 25/12.              |
| Render Free khởi động nguội hoặc ngủ trong lúc chấm                  | Giữ cron `HEAD /health` 10 phút một lần; người chấm chờ 60 s.                                                          |
| Một dòng log chứa email, tên hoặc key (tiêu chí 3 tối đa 4)          | Test `D15` trên logger và thuộc tính span; không bao giờ log prompt; xem lại một truy vấn Loki thật trước khi gắn tag. |
| Alert SLO không bao giờ kêu                                          | Diễn tập có công bố (`D16`), ghi trung thực; không bao giờ hạ ngưỡng.                                                  |
| Người chấm không mở được Explore của Grafana                         | Thử tài khoản Viewer ở bước 2 của `I1`.                                                                                |
| Xung đột migration giữa hai track                                    | Migration chỉ thêm, merge theo thứ tự timestamp, chạy `pnpm test:contract` sau mỗi lần merge.                          |
| Dự báo thật không phủ ngày của C1 hoặc Open-Meteo lại giới hạn       | Ngày của C1 là 24–30/12, trong 7 ngày mà `open-meteo.ts` hỏi; relay qua Vercel (`OPEN_METEO_URL`) đã có sẵn.           |
| Chi phí Fireworks trong C1, lúc quay video và thời gian chấm         | Panel chi phí trên dashboard so với mức trần 25 USD; điểm ghép bạn được cache theo cặp tập tag.                        |
| Bằng chứng post-mortem đã quá hạn lưu log của Render                 | Dùng commit, PR #55, các dòng `tool_calls` trong DB và `AI-LOG.md`; ghi rõ log Render đã mất thay vì trích dẫn nó.     |
