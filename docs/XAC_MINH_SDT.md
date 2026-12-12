# Xác minh số điện thoại bằng Firebase Phone Auth

Hệ thống có hai cách xác minh số điện thoại, chọn bằng biến `PHONE_VERIFY_PROVIDER` của backend:

| Giá trị | Cách hoạt động | Dùng khi |
|---|---|---|
| trống hoặc `otp` (mặc định) | Backend sinh mã 6 số và gửi qua `SMS_PROVIDER` (`mock` chỉ ghi ra log) | Phát triển, test |
| `firebase` | Firebase gửi SMS thật từ trình duyệt; backend kiểm tra ID token | Chạy thật |

`REQUIRE_PHONE_OTP` (bắt buộc xác minh trước khi nộp đơn hoặc đăng tin) độc lập với hai chế độ trên và vẫn mặc định `false`.

## Luồng ở chế độ `firebase`

1. Người dùng bấm **Xác minh** (trang Hồ sơ, trang Tài khoản, hộp thoại khi nộp đơn / đăng tin).
2. Giao diện lưu số (nếu mới) rồi gọi `POST /api/v1/auth/phone/firebase/start`. Backend kiểm tra hạn mức; quá hạn mức thì trả 429 và giao diện **không** gọi Firebase.
3. Trình duyệt dùng reCAPTCHA vô hình và `signInWithPhoneNumber` (số đổi sang `+84…`). Chỉ khi Firebase nhận lời gửi, giao diện mới báo "Đã gửi mã".
4. Người dùng nhập mã 6 số; trình duyệt lấy ID token và gọi `POST /api/v1/auth/phone/firebase/verify`.
5. Backend xác minh token bằng `firebase-admin`, kiểm tra: đăng nhập bằng SMS, vừa xảy ra (trong 10 phút), số trong token (đổi `+84` sang `0`) trùng số của tài khoản. Hợp lệ thì đặt `phoneVerified=true` và `phoneVerifiedAt`. Số đã xác minh thì không đổi gì.

Ở chế độ này `POST /auth/phone/send-otp` và `/auth/phone/verify-otp` trả 501.

## Hạn mức gửi SMS (mỗi SMS tốn tiền)

- Cách nhau tối thiểu 60 giây giữa hai lần xin gửi; giao diện đếm ngược.
- Mỗi tài khoản: `PHONE_SMS_PER_HOUR` lần mỗi giờ (mặc định 3), `PHONE_SMS_PER_DAY` lần mỗi ngày (mặc định 8).
- Mỗi IP: 6 lần xin gửi mỗi giờ, cộng thêm giới hạn chung 10 lần mỗi giờ mỗi tài khoản của các thao tác gửi mã.
- Giới hạn này do backend đếm ở bước `start`. Vì SMS do trình duyệt gọi thẳng Firebase, một người cố tình bỏ qua giao diện vẫn có thể gọi Firebase trực tiếp. Hãy đặt thêm hạn mức SMS theo ngày và theo vùng ở Firebase / Google Cloud (xem mục "Chống lạm dụng").

## Cấu hình Firebase

1. Vào https://console.firebase.google.com, tạo dự án (hoặc dùng dự án có sẵn).
2. **Build > Authentication > Get started > Sign-in method**: bật **Phone**.
3. **Authentication > Settings > Authorized domains**: thêm tên miền chạy web (`localhost` đã có sẵn).
4. **Project settings > Your apps**: thêm ứng dụng **Web**, lấy `apiKey`, `authDomain`, `projectId`, `appId`.
5. **Project settings > Service accounts > Generate new private key**: tải file JSON về máy chủ backend, để ngoài thư mục mã nguồn hoặc trong thư mục đã bị Git bỏ qua. **Không commit, không gửi qua chat.**
6. SMS thật cần nâng dự án lên gói trả theo mức dùng (Blaze). Chưa nâng thì Firebase trả lỗi, giao diện hiện "Tính năng gửi SMS thật hiện chưa khả dụng, vui lòng thử lại sau."
7. **Authentication > Settings > SMS region policy**: chỉ cho phép Việt Nam (chống gửi SMS sang vùng đắt tiền).
8. (Khuyến nghị) Google Cloud Console > APIs & Services: đặt hạn mức cho Identity Toolkit API; đặt ngân sách và cảnh báo chi phí.

## Biến môi trường

Backend (`backend/.env`):

| Biến | Ý nghĩa |
|---|---|
| `PHONE_VERIFY_PROVIDER` | `firebase` để bật; trống hoặc `otp` giữ chế độ cũ |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Đường dẫn tới file khóa dịch vụ (JSON) |
| `PHONE_SMS_PER_HOUR`, `PHONE_SMS_PER_DAY` | Hạn mức mỗi tài khoản (tùy chọn) |

Frontend (`frontend/.env`, giá trị lấy ở bước 4; build lại frontend sau khi đổi):

`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`.

Thiếu một biến frontend thì giao diện hiện thông báo "chưa khả dụng" thay vì gửi.

## Thử bằng số thử nghiệm (không tốn tiền, không cần nâng gói)

1. **Authentication > Sign-in method > Phone > Phone numbers for testing**: thêm số, ví dụ `+84 912 345 678` với mã `123456`.
2. Đặt tài khoản thử có đúng số `0912345678`, bấm **Xác minh**, nhập `123456`.
3. Số thử nghiệm không gửi SMS thật, nên dùng được cả khi dự án chưa bật thanh toán. Số không nằm trong danh sách mà dự án chưa bật thanh toán sẽ nhận thông báo "chưa khả dụng".

## Giới hạn thừa nhận

- Hệ thống **chưa có quy tắc một số điện thoại chỉ thuộc một tài khoản** (không có chỉ mục duy nhất trên `users.phone`). Hai tài khoản vẫn có thể cùng xác minh một số. Chưa tự thêm vì cần quyết định cách xử lý dữ liệu hiện có.
- Hạn mức ở bước `start` không chặn được người gọi Firebase trực tiếp bằng khóa web (khóa này công khai); cần hạn mức phía Firebase / Google Cloud.
- Bộ đếm theo IP nằm trong bộ nhớ từng tiến trình backend.
- Chưa có test tự động cho phần giao diện; luồng với Firebase thật cần thử thủ công.
