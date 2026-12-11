# Nền tảng tuyển dụng trực tuyến hỗ trợ sàng lọc ứng viên bằng AI

Đồ án: nghiên cứu và phát triển nền tảng tuyển dụng trực tuyến có sàng lọc ứng viên thông minh và định hướng nghề nghiệp dựa trên AI.

Ba vai trò: **candidate** (ứng viên), **employer** (nhà tuyển dụng), **admin** (quản trị viên). Hợp đồng chung về API, enum và cấu trúc thư mục nằm ở [`CONTRACT.md`](CONTRACT.md) (nguồn sự thật duy nhất).

## Cấu trúc

```
backend/    API Node.js (Express 4, Mongoose 8)
frontend/   Giao diện React 18 + Vite + Ant Design
data/       Dữ liệu mẫu (seed_users.json, jobs/seed_jobs.json, demo/ cho giao diện)
docs/       Tài liệu, báo cáo
```

> Trạng thái hiện tại: backend đã có auth, meta, hồ sơ ứng viên, công ty, tin tuyển dụng, ứng tuyển, thông báo, quản trị và thống kê nhà tuyển dụng. Đã nối AI ở backend: upload và phân tích CV, embedding, chấm điểm lúc ứng tuyển, gợi ý việc làm (`/ai/recommendations`), điểm phù hợp (`/ai/match/:jobId`), gợi ý ứng viên (`/ai/candidates-for-job/:jobId`). Tư vấn định hướng (`/ai/advice`, trang `/candidate/career-advice`): kỹ năng thiếu và điểm sẵn sàng tính bằng thuật toán từ các tin đang tuyển, LLM chỉ viết lời tư vấn và lộ trình (lỗi/429 thì dùng bản mẫu).

## Yêu cầu

- Node.js >= 20
- MongoDB 7 (cài local hoặc dùng Atlas free)

## Cài đặt

```bash
cd backend
npm install
cp .env.example .env     # rồi sửa các giá trị trong .env
```

## Cấu hình `.env`

File `backend/.env` không được commit (đã nằm trong `.gitignore`). Các biến chính (xem đầy đủ trong `backend/.env.example`):

| Biến | Ý nghĩa |
|---|---|
| `PORT` | Cổng API (mặc định 5000) |
| `MONGODB_URI` | Chuỗi kết nối MongoDB, ví dụ `mongodb://127.0.0.1:27017/recruitment_ai` |
| `CLIENT_URL` | Origin của frontend để bật CORS (mặc định `http://localhost:5173`) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Khóa ký token. **Bắt buộc đổi** khỏi giá trị `change_me_*` khi chạy production |
| `AUTO_APPROVE_JOBS` | `true`: tin gửi duyệt được đăng ngay (tiện demo); từ v1.14 chỉ áp cho công ty đã xác minh |
| `AUTO_PUBLISH_VERIFIED` | v1.27, mặc định `true`: công ty đã xác minh được đăng tin ngay nếu qua bộ kiểm tra tự động; admin đổi lúc chạy ở `/admin/settings` |
| `AUTO_PUBLISH_MAX_VIOLATIONS`, `AUTO_PUBLISH_VIOLATION_DAYS` | v1.27, mặc định `1` và `30`: số tin bị từ chối / gỡ trong cửa sổ ngày mà công ty còn được tự đăng |
| `AUTO_PUBLISH_REPORT_THRESHOLD`, `AUTO_PUBLISH_SIMILARITY` | v1.27, mặc định `3` và `0.85`: số người dùng khác nhau báo cáo để tin về chờ duyệt; ngưỡng "gần trùng" với tin khác trong 7 ngày |
| `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_*` | Gửi thư xác minh: `log` (mặc định, ghi thư ra log máy chủ) hoặc `smtp` (nodemailer) |
| *(gửi thư thật qua Gmail)* | 1) Bật Xác minh 2 bước cho tài khoản Google. 2) Tạo mật khẩu ứng dụng tại myaccount.google.com/apppasswords. 3) Trong `backend/.env` đặt `MAIL_PROVIDER=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`. 4) Đặt `SMTP_USER` là địa chỉ Gmail, `SMTP_PASS` là mật khẩu ứng dụng, `MAIL_FROM` dạng `Tên <gmail của bạn>`. 5) Khởi động lại backend; thiếu biến sẽ báo lỗi ngay, gửi lỗi chỉ ghi log và không làm hỏng thao tác chính |
| `SMS_PROVIDER`, `REQUIRE_PHONE_OTP` | SMS `mock` (ghi mã ra log); `REQUIRE_PHONE_OTP=true` bắt buộc OTP điện thoại trước khi nộp đơn / đăng tin |
| *(v1.16)* Quên mật khẩu | `POST /auth/forgot-password` gửi thư `${CLIENT_URL}/reset-password?token=...` qua `MAIL_PROVIDER` (với `log`, đường dẫn nằm trong log máy chủ); trang tài khoản ở `/account` |
| `MAX_LICENSE_SIZE_MB` | Dung lượng tối đa giấy phép kinh doanh (mặc định 5) |
| `UPLOAD_DIR` | Thư mục lưu file tải lên (logo, CV), mặc định `uploads` |
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`... | Cấu hình AI (dùng từ giai đoạn tích hợp AI); khóa API chỉ để trong `.env` |

## Chạy dev

```bash
cd backend
npm run dev        # API tại http://localhost:5000/api/v1
```

Kiểm tra: `GET http://localhost:5000/api/v1/health`.

## Nạp dữ liệu mẫu

```bash
cd backend
npm run seed             # nạp thêm, bỏ qua bản ghi đã có
node scripts/seed.js --reset   # xóa sạch dữ liệu rồi nạp lại (chỉ dùng cho dev/demo)
node scripts/seed.js --embed   # nạp xong thì tính embedding cho tin và hồ sơ seed
node scripts/seed.js --full    # nạp thêm 30 tin của bộ đánh giá (data/eval/jobs_extra.json), kết hợp được với --reset --embed
node scripts/seed.js --demo    # nạp thêm 18 công ty và 67 tin giao diện (data/demo/, employer3..20@demo.com / Employer@123), kết hợp được với --reset --full --embed
```

`--embed` dùng provider trong `.env` (`LLM_PROVIDER`, `LLM_API_KEY`, `EMBEDDING_*`), gọi theo lô 10 và in tiến độ (`Tin: 10/30`), không in nội dung; chạy lại chỉ nhúng bản ghi còn thiếu hoặc đã đổi nội dung. Gọi API thật nên tốn quota. Có thể kết hợp `--reset --embed`. Không dùng cờ này thì embedding được tính bù ở lần dùng AI đầu tiên (gợi ý việc làm, chấm điểm), có thể chậm hơn.

Seed đọc `data/seed_users.json` và `data/jobs/seed_jobs.json` (thêm `data/eval/jobs_extra.json` khi có `--full`, tin rải vòng tròn cho các employer seed). Bộ hiện tại là bộ nhỏ (1 admin, 2 employer, 3 candidate, 10 tin); bộ đầy đủ sẽ thay sau.

## Chạy test

```bash
cd backend
npm test
```

Test dùng Vitest + supertest + `mongodb-memory-server` (MongoDB 7.0.14, tự tải lần đầu chạy nên cần mạng), không cần MongoDB cài sẵn.

## Tài khoản mẫu

Chỉ dùng cho môi trường dev/demo; không dùng các mật khẩu này ở nơi công khai.

| Email | Mật khẩu | Vai trò |
|---|---|---|
| `admin@demo.com` | `Admin@123` | admin |
| `employer1@demo.com`, `employer2@demo.com` | `Employer@123` | employer (mỗi người 1 công ty) |
| `candidate1@demo.com` … `candidate3@demo.com` | `Candidate@123` | candidate (đã gắn sẵn hồ sơ và CV đã phân tích) |

## Quy trình làm việc

Nhánh `main` (ổn định), `develop` (tích hợp), `feature/<tên-task>`. Commit theo dạng `feat:`, `fix:`, `docs:`, `test:`. Chi tiết xem mục 14 của `CONTRACT.md`.

## Mở công khai (v1.24)

- `GET /sitemap.xml` và `GET /robots.txt` do backend sinh ở gốc máy chủ. Reverse proxy phải chuyển hai đường dẫn này từ tên miền của site về backend (vite dev và preview đã cấu hình sẵn). Đặt `SITE_URL` (backend) và `VITE_SITE_URL` (frontend) bằng địa chỉ công khai.
- Site là SPA: thẻ Open Graph và JSON-LD gắn bằng JavaScript (Google đọc được; bot mạng xã hội thì chỉ thấy thẻ mặc định).

## Ví điểm và nạp tiền (v1.25)

Ứng viên dùng lượt AI miễn phí mỗi ngày (`AI_TOOLS_DAILY_LIMIT`), hết lượt thì trừ điểm trong ví. Bảng giá, gói nạp và cổng thanh toán cấu hình bằng biến `WALLET_*`, `PAYMENT_PROVIDER`, `VNPAY_*` (xem `backend/.env.example` và CONTRACT mục 4, 7.10, 8.16).

- Mặc định `PAYMENT_PROVIDER=mock`: có trang giả lập thanh toán thành công / thất bại ở `/candidate/wallet/mock-pay`, không cần cấu hình gì. Cổng mock bị từ chối khi `NODE_ENV=production`.
- VNPAY sandbox: đặt `PAYMENT_PROVIDER=vnpay`, `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` (từ email đăng ký merchant sandbox, chỉ để trong `.env`). Địa chỉ IPN `GET /api/v1/wallet/vnpay/ipn` phải là HTTPS công khai (ví dụ qua ngrok) và đăng ký trong cổng quản trị merchant; trang quay lại chỉ hiển thị, điểm chỉ cộng ở IPN.
- **MongoDB phải hỗ trợ transaction** (Atlas, hoặc replica set local: `mongod --replSet rs0`, `rs.initiate()`, `MONGODB_URI=mongodb://127.0.0.1:27017/recruitment_ai?replicaSet=rs0`). Server và script từ chối chạy trên MongoDB đơn lẻ (v1.26).
- `npm run wallet:verify` (trong `backend`): đối chiếu số dư mọi ví với tổng sổ cái, thoát mã 1 nếu lệch.
- Seed (`npm run seed`) có ví mẫu cho `candidate1@demo.com` (50 điểm) và `candidate2@demo.com` (20 điểm).
- Seed có bốn tin kiểm duyệt mẫu (v1.27): một tin tự đăng, một tin chờ vì dấu hiệu tự động, một tin chờ vì bị báo cáo, một tin chờ vì công ty chưa xác minh (`employer-unverified@demo.com` / `Employer@123`). Xem ở trang admin Duyệt tin (bộ lọc lý do, dấu hiệu, nguồn).
