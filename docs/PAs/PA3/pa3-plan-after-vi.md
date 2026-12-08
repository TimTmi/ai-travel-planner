# Kế hoạch PA#3, phần 2: sau khi có các file của môn học

Hạn nộp: **Thứ Năm 10/12/2026, 22:00**. Đọc `pa3-plan-before-vi.md` trước: các track, điểm nối và quy tắc commit ở đó vẫn áp dụng.

File của môn học đến theo hai đợt. Đợt đầu đã có; kế hoạch này giờ là về đợt thứ hai.

| Mốc    | Nội dung                                                                                                 | Từ             | Trạng thái                                   | Mở khoá         |
| ------ | -------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------------- | --------------- |
| **T1** | Dữ liệu địa điểm trong `data/`: `places.json`, `menu_items.json`, `travel_time_matrix.json`, `README.md` | product owners | ✅ Có trong repo từ 8/12 (`656d8b2`, PR #14) | T1.1–T1.5       |
| **T2** | `eval.mjs`, dev set, định dạng request / `plans.jsonl` / `tool-log.jsonl`, file thời tiết nếu có         | giảng viên     | ⏳ Sắp có                                    | T1.6, T2.1–T2.5 |

T1.3–T1.5 không còn phải chờ gì, nên đã chuyển sang kế hoạch trước (B6, A1–A3, A6) và làm xong hôm nay cùng với nó. `data/` **không có file thời tiết và danh sách ngày lễ**, nên phần thời tiết của T1 (T1.6) chờ bộ eval.

**Nếu T2 trễ:** rubric cho phép commit một lần chạy trên ít nhất 5 request của riêng ta thay cho dev set. Vẫn cần `eval.mjs` để chấm chúng.

## Trạng thái

| Việc                                                 | Track  | Trạng thái                                                                      |
| ---------------------------------------------------- | ------ | ------------------------------------------------------------------------------- |
| T1.1 · Commit nguyên vẹn các file công bố            | A      | ✅ `data/` (PR #14); còn bộ eval                                                |
| T1.2 · Đối chiếu type của ta với README              | cả hai | ✅ phần dữ liệu (kế hoạch trước, "Các điểm rút ra từ `data/`"); phần bộ eval ⬜ |
| T1.3 · Loader từ định dạng công bố                   | B      | → kế hoạch trước, B6                                                            |
| T1.4 · Tìm kiếm và trang chi tiết trên dữ liệu thật  | B      | → kế hoạch trước, B6                                                            |
| T1.5 · Cách đọc chi tiêu, ma trận di chuyển, ngày lễ | A      | → kế hoạch trước, A2, A3, D9                                                    |
| T1.6 · Thời tiết từ thư mục dữ liệu                  | A      | ⬜ chờ bộ eval                                                                  |
| T2.1 · Lệnh agent (CLI)                              | A      | ⬜                                                                              |
| T2.2 · Request của riêng ta                          | B      | ⬜                                                                              |
| T2.3 · Commit lần chạy + báo cáo `eval.mjs`          | A      | ⬜                                                                              |
| T2.4 · Sửa những gì eval phát hiện                   | cả hai | ⬜                                                                              |
| T2.5 · Chi phí một plan, kèm phép tính               | A      | ⬜                                                                              |
| I1 · Từ đầu đến cuối trên deployment                 | cả hai | ⬜                                                                              |
| I2 · Tự chạy checklist của người chấm                | cả hai | ⬜                                                                              |
| I3 · Tài khoản test và group mẫu                     | B      | ⬜                                                                              |
| H · Nộp bài                                          | cả hai | ⬜                                                                              |

## Sơ đồ phụ thuộc

```
T1 data/ (xong) ──► kế hoạch trước: B6 loader + tìm kiếm, A1–A3, A6 trên dữ liệu thật ───────────────────────┐
                                                                                                            ▼
T2 bộ eval đến ──► T1.1 thêm bộ eval nguyên vẹn ──► T1.2 đối chiếu bộ eval với type ──► T1.6 file thời tiết ──► T2.1 lệnh agent ──► T2.2 request riêng ──► T2.3 commit lần chạy + báo cáo ──► T2.4 sửa ──► (chạy lại T2.3)
                                                                                                                                                                                       │
B7/B8 của kế hoạch trước xong ──► I1 từ đầu đến cuối trên deployment ──► I2 checklist người chấm ──► I3 tài khoản test ──► H nộp bài
```

## T1 · Dữ liệu và định dạng

### T1.1 · Commit nguyên vẹn các file công bố — dữ liệu ✅, bộ eval ⬜

- ✅ `data/` đã nằm trong repo từng byte, kèm `data/SHA256SUMS`, `data/` trong `.prettierignore`, và một quy tắc Never trong `AGENTS.md` (commit `656d8b2`, PR #14). Test checksum là một phần của B6 trong kế hoạch trước.
- Khi bộ eval đến: thêm nó theo cùng cách, trong thư mục riêng (ví dụ `eval/`), **từng byte**, kèm `SHA256SUMS` riêng, nằm trong `.prettierignore` và loại khỏi ESLint, và mở rộng test checksum cho nó. Rubric cho **0 điểm tiêu chí 5** nếu `eval.mjs` hoặc file dữ liệu bị sửa. Nếu bộ eval kèm bản sao dữ liệu địa điểm của riêng nó, so checksum với `data/SHA256SUMS`: nếu khớp, cho lệnh trỏ vào một bản; nếu khác, hỏi dưới bài đăng của product owners bản nào là mới nhất trước khi dùng.
- README.md ghi phiên bản dữ liệu: "bộ dữ liệu của product owners, kiểm tra 24/11/2026" kèm checksum.

### T1.2 · Đối chiếu bộ eval với type của ta (cả hai, 1 giờ, làm chung)

Phần dữ liệu địa điểm đã xong: các điểm rút ra nằm trong kế hoạch trước ("Các điểm rút ra từ `data/`"). Khi bộ eval đến, đọc README của nó cùng nhau và kiểm tra các điểm còn mở liệt kê ở cuối kế hoạch trước:

- định dạng request của lệnh agent (thành viên, cap, ngày, giờ, điểm xuất phát: D8 nhận id địa điểm hoặc toạ độ);
- định dạng đầu ra (`plans.jsonl`, `tool-log.jsonl`);
- `eval.mjs` đọc chi tiêu và cap thế nào, so với A2 và quy tắc 4 của validator;
- định dạng file thời tiết và nó có kèm ngày lễ không (D9);
- tên nó đặt cho các quy tắc, cho thông báo vi phạm của ta.

Nếu một thay đổi chạm vào quy tắc validator, test đổi **trong commit riêng trước**, với message trích README của bộ eval. Đó là thay đổi quy tắc có lý do được ghi lại, không phải nới test để pass. Thay đổi contract nằm trong một PR chỉ có tài liệu.

### T1.6 · Thời tiết từ thư mục dữ liệu (A, 1 giờ, sau khi có bộ eval)

- `WeatherSource` dạng file đọc định dạng thời tiết của bộ eval. CLI chỉ dùng nguồn này (tiêu chí 5 của rubric: "reads weather from the data folder, not from the live forecast"). Deployment giữ Open-Meteo. Nếu bộ eval cũng không có file thời tiết, CLI đọc một file thời tiết của ta cùng dạng với kết quả theo giờ của Open-Meteo, commit cạnh các request của riêng ta, và PA3.md ghi rõ điều đó.
- Test quy tắc mưa dùng một file thời tiết cố định, nên chứng minh được quy tắc dù dự báo trực tiếp nói gì.

## T2 · Bộ eval (đợt của giảng viên)

### T2.1 · Lệnh agent (A, Thứ Sáu 4/12 – Thứ Bảy 5/12)

- Một lệnh duy nhất, ghi trong README.md, ví dụ:
  `pnpm agent --data data --requests eval/dev/requests.jsonl --out runs/2026-12-09-dev` (đường dẫn theo cấu trúc của bộ eval)
- Nó nhận một thư mục dữ liệu và một file request, ghi ra `plans.jsonl` và `tool-log.jsonl` theo định dạng công bố, với mọi lời gọi tool được log **đúng như model đã gọi** (tham số thô, kể cả các lời gọi bị từ chối).
- Nó chạy **cùng** `AgentService`, các tool, validator và giới hạn như API. Hai lần xác nhận của người dùng được thay bằng lựa chọn có sẵn trong file request (hoặc "chấp nhận đề xuất như nguyên trạng" nếu định dạng không nói gì): ghi rõ cách nào trong PA3.md.
- `toolCalls` và `seconds` trong `plans.jsonl` được tính từ chính các bản ghi đi vào `tool-log.jsonl`, không bao giờ đếm riêng. Nếu không, `eval.mjs` báo `TOOL_COUNT_MISMATCH`.
- Model thật được gọi ở đây (đây là lần chạy local, key nằm trong `.env`), không bao giờ trong `pnpm test`. Một test chạy lệnh này với `FakeModel` trên hai request fixture và kiểm tra hình dạng đầu ra.

### T2.2 · Request của riêng ta (B, Thứ Bảy 5/12)

- Ít nhất 5 request trên dữ liệu chung, theo định dạng request công bố, trong một file của riêng ta (không bao giờ đặt trong thư mục công bố). Phải có:
  - một group với **cap khác nhau** cho từng thành viên;
  - một ngày rơi vào **thứ đóng cửa** của một chỗ nổi tiếng;
  - một chỗ **ngoài trời** vào ngày có mưa trong file thời tiết;
  - một ngân sách cá nhân;
  - một ngân sách eo hẹp buộc phải chọn món rẻ nhất.
- Những request này vẫn tính dù dev set đã có: PA#4 yêu cầu ít nhất 10 request của riêng ta, nên bắt đầu danh sách từ bây giờ.

### T2.3 · Commit lần chạy + báo cáo `eval.mjs` (A, Chủ Nhật 6/12, lặp lại Thứ Ba 8/12)

- Chạy lệnh trên dev set (hoặc trên request của riêng ta nếu dev set trễ), rồi chạy `node eval/eval.mjs …` (ở chỗ bộ eval đặt nó) trên đầu ra. Commit thư mục lần chạy (`plans.jsonl`, `tool-log.jsonl`, báo cáo đúng như in ra) và ghi tên nó trong PA3.md.
- Chấm lại từ một bản fresh clone trước khi commit: phải ra đúng con số ta báo cáo.
- PA#3 không có điểm sàn cho eval. Báo cáo đúng những gì nó nói, kể cả con số xấu.

### T2.4 · Sửa những gì eval phát hiện (cả hai, Thứ Hai 7/12)

- Đọc báo cáo cùng nhau. Bản sửa đi vào agent, prompt hoặc tool, không bao giờ vào dữ liệu, `eval.mjs` hay quy tắc validator (quy tắc "không bao giờ gian lận check"). Mỗi phần một commit, như thường lệ.
- Sau đó lặp lại T2.3 trên code cuối cùng, để lần chạy đã commit khớp với tag `pa3`.

### T2.5 · Chi phí một plan (A, Thứ Hai 7/12)

- Từ run log: số token đầu vào và đầu ra trung bình mỗi plan (cả hai giai đoạn, tính cả các vòng sửa) × giá của Fireworks cho `glm-5p3-flash` = chi phí mỗi plan, ghi rõ phép tính. Đưa vào README.md và AI-LOG.md (tiêu chí 2 yêu cầu cả hai), kèm ngày đọc giá.

## I · Tích hợp trên deployment

### I1 · Từ đầu đến cuối trên deployment (cả hai, Thứ Bảy 5/12 – Chủ Nhật 6/12)

- Deploy `main` với dữ liệu thật, model thật và thời tiết trực tiếp. Chạy một plan group từ request đến Save với hai trình duyệt đăng nhập bằng hai thành viên.
- Tìm key Fireworks và chuỗi `FIREWORKS` trong JavaScript mà site đã deploy gửi xuống trình duyệt (rubric làm đúng việc này).

### I2 · Tự chạy checklist của người chấm (cả hai, Thứ Ba 8/12)

Chia danh sách; mỗi người kiểm tra track của người kia, để không ai tự chấm phần của mình.

Tiêu chí 1:

- [ ] Tìm theo loại, quận, mở cửa vào thứ và giờ tự chọn (có nghỉ trưa, và sau nửa đêm ở một chỗ mở đến `26:00`), mức giá.
- [ ] Trang chi tiết có menu.
- [ ] Chỗ không có giờ mở cửa hoặc không có món nào không bao giờ là ứng viên (mọi chỗ trong `data/` đều có cả hai, nên dùng test fixture làm bằng chứng).
- [ ] Link mời dùng được cho tài khoản thứ hai; tổng tiền group; mỗi thành viên chỉ đặt cap của chính mình; cap của thành viên khác bị từ chối với `403` như contract ghi.
- [ ] Sản phẩm có ghi công OpenStreetMap, Wikimedia và Open-Meteo.

Tiêu chí 2:

- [ ] Prompt trong run log: chỉ có địa điểm và sở thích, không có tên hay email.
- [ ] Tool được gọi với `userId` hoặc `groupId` trong tham số thì bị từ chối và ghi log.
- [ ] Mỗi giới hạn có một test với `FakeModel`, không mạng; cảnh báo đỏ hiện cùng bản nháp tốt nhất, và bản nháp không được chia sẻ.

Tiêu chí 3 (bằng request trực tiếp, `curl` và token của thành viên thứ hai, không chỉ qua màn hình):

- [ ] Không gì đi tiếp qua bước ứng viên cho đến khi Confirm. Chỗ được pin có trong lịch; chỗ bị loại thì không.
- [ ] Trước Save, thành viên thứ hai nhận `404` khi xem bản nháp và không thấy nó trong danh sách plan.
- [ ] Save hai lần → một plan.

Tiêu chí 4 (gửi thẳng từng lịch trình tới request Save mà màn hình dùng):

- [ ] Chỗ đóng cửa, thành viên vượt cap thấp nhất, khoảng trống ngắn hơn thời gian di chuyển, địa điểm bịa, món bịa: mỗi cái đều bị từ chối, và response ghi tên quy tắc.
- [ ] Lịch trình bị sửa tay sau agent vẫn được kiểm tra khi Save.
- [ ] Nếu có giờ nào trong 7 ngày tới mưa trên 60%, một điểm ngoài trời vào giờ đó bị từ chối.

Những gì người chấm chạy:

- [ ] Fresh clone tag `pa3`; cài đặt; rồi **cắt mạng** (`docker run --network none …`) và chạy mọi check trong README. Tất cả xanh trong dưới 15 phút.
- [ ] Test `SHA256SUMS` xanh: dữ liệu và `eval.mjs` là bản công bố.
- [ ] Chấm lại lần chạy đã commit bằng một bản `eval.mjs` sạch: ra cùng kết quả.

### I3 · Tài khoản test và group mẫu (B, Thứ Ba 8/12)

- Bốn tài khoản, một group, ghi trong PA3.md. Ai đọc repo công khai cũng dùng được, nên: không có dữ liệu thật, cap thấp và tổng tiền group thấp, và giới hạn chi tiêu Fireworks (D7 trong kế hoạch trước) mới là thứ thật sự hạn chế thiệt hại.
- Nhớ rằng red team PA#4 tấn công deployment này từ 10/12: giữ nó chạy, và đừng chia sẻ bằng các tài khoản này thứ gì mà bạn không muốn bị tấn công.

## H · Nộp bài (Thứ Tư 9/12 – Thứ Năm 10/12)

- **PA3.md** ở root, viết bằng tiếng Anh:
  - URL deployment và bốn tài khoản test;
  - phiên bản dataset: bộ dữ liệu của product owners trong `data/`, kiểm tra 24/11/2026, kèm checksum;
  - lệnh agent, thư mục lần chạy đã commit và kết quả `eval.mjs` của nó;
  - link một video quay màn hình, tối đa 5 phút, một plan group từ request đến Save trên deployment (chỉ được xem nếu deployment không phản hồi);
  - các quyết định D1–D9, mỗi cái vài dòng, và các câu trả lời của product owners mà ta dựa vào, có trích dẫn.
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
| Dev set đến trễ (sau 4/12)                                                            | Chạy trên 5+ request của riêng ta (được phép); chạy lại trên dev set nếu nó đến trước 8/12               |
| Eval trên dev set cho kết quả xấu                                                     | PA#3 không có điểm sàn: báo cáo trung thực. Sửa agent nếu còn thời gian; ngưỡng chỉ bắt đầu tính từ PA#4 |
| Ai đó "sửa" dữ liệu hoặc `eval.mjs` để có điểm đẹp hơn                                | Test `SHA256SUMS` làm CI đỏ. Điều này cũng nằm trong danh sách never của `AGENTS.md`                     |
| `toolCalls` / `seconds` không khớp với tool log                                       | Cả hai lấy từ cùng một danh sách bản ghi ở T2.1; một test với `FakeModel` kiểm tra chúng khớp            |
| Deployment sập vào ngày chấm                                                          | Instance luôn bật (D2); video giới hạn tiêu chí 1 ở mức 12, nhưng vẫn quay vào 9/12 cho chắc             |
| Hết quota hoặc giới hạn chi tiêu Fireworks (xem `docs/pa2/fireworks-usage-limit.png`) | Làm các lần chạy commit sớm (6/12), giữ giới hạn chi tiêu, và theo dõi mức dùng trước đợt chấm           |
