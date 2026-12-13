# Nạp điểm bằng QR chuyển khoản

Ứng viên chọn gói điểm, quét mã VietQR rồi chuyển khoản. Điểm chỉ được cộng khi nhà cung cấp đối soát gọi webhook báo tiền đã vào tài khoản.

> Trạng thái hiện tại: đã kiểm thử bằng chế độ giả lập và webhook giả trong test. **Chưa nối với nhà cung cấp thật.** Adapter SePay viết theo hiểu biết về định dạng của họ, **chưa đối chiếu với tài liệu chính thức**.

## 1. Luồng xử lý

```mermaid
sequenceDiagram
    participant U as Ứng viên
    participant W as Trang web
    participant S as Máy chủ
    participant B as Ngân hàng
    participant P as Nhà cung cấp đối soát

    U->>W: Chọn gói nạp
    W->>S: POST /wallet/orders { packageId }
    S->>S: Tính tiền và điểm theo bảng giá, sinh mã NAPxxxxxxxx
    S-->>W: Đơn (pending, có hạn)
    W->>S: GET /wallet/orders/:id
    S-->>W: Ngân hàng, số tài khoản, số tiền, nội dung, ảnh QR
    U->>B: Chuyển khoản với nội dung = mã đơn
    B-->>P: Biến động số dư
    P->>S: POST /wallet/bank/webhook (khóa trong header)
    S->>S: Xác thực khóa, tìm mã đơn, kiểm tiền vào, số tiền, hạn
    S->>S: Một transaction: ghi giao dịch, chốt đơn, cộng điểm
    S-->>P: 200 { "success": true }
    loop 4 giây một lần
        W->>S: GET /wallet/orders/:id
    end
    S-->>W: success hoặc expired
```

Trạng thái đơn: `pending` (chờ chuyển khoản), `success` (đã nhận tiền, đã cộng điểm; giao diện hiện "Thành công"), `expired` (quá hạn), `failed`, `cancelled` (người dùng tự hủy). Tên `success` giữ nguyên như các cổng thanh toán có sẵn trong hệ thống.

## 2. Quy tắc đối soát

| Tình huống | Kết quả | Ghi trong `bankTransactions.outcome` |
|---|---|---|
| Đủ tiền, đơn còn hạn và đang chờ | Cộng điểm của gói | `credited` |
| Chuyển thừa | Cộng đúng điểm của gói, phần thừa hoàn tay | `credited`, kèm `excessVnd` |
| Chuyển thiếu | Không cộng, đơn vẫn chờ. Không cộng dồn nhiều lần chuyển | `amount_short` |
| Tiền đến sau khi đơn hết hạn | Không tự cộng, đối soát tay | `order_expired` |
| Đơn đã thành công hoặc đã hủy | Không cộng | `order_closed` |
| Nội dung không có mã đơn hợp lệ | Không cộng | `no_order` |
| Giao dịch tiền ra | Không cộng | `not_incoming` |
| Vào số tài khoản khác với cấu hình | Không cộng | `wrong_account` |

Mã nguồn của mã đơn: tìm `NAP…` trong `content` (nguồn chính); nếu không có thì tìm trong trường `code` mà SePay rút theo tiền tố cấu hình (nguồn phụ).

Mã HTTP trả cho nhà cung cấp (SePay chỉ coi là thành công khi HTTP 200/201 và thân đúng `{"success": true}` trong 30 giây, khác đi thì gửi lại):

- `200 { "success": true }`: giao dịch đã cộng điểm, giao dịch trùng (đã xử lý), tiền ra, không khớp đơn, thiếu tiền, đơn hết hạn hoặc đã đóng, dữ liệu sai định dạng. Tất cả đều được ghi nhật ký (trừ dữ liệu sai định dạng) và không cần gửi lại.
- `401 { "success": false }`: sai hoặc thiếu khóa. Không ghi gì.
- `429`: gọi quá nhiều trong một phút (SePay sẽ gửi lại).
- `500`: lỗi hệ thống thật sự (ví dụ mất kết nối cơ sở dữ liệu), để SePay gửi lại. Gửi lại vẫn không cộng đôi vì giao dịch chỉ được ghi cùng lúc với việc cộng điểm, và `id` giao dịch là khóa duy nhất.

## 3. Các biện pháp an toàn

- **Số tiền do máy chủ tính.** Client chỉ gửi `packageId`; mọi trường số tiền, số điểm gửi kèm đều bị bỏ qua.
- **Xác thực webhook.** Khóa nằm trong header `Authorization`, chấp nhận `Apikey <khóa>` hoặc `Bearer <khóa>`, so sánh bằng `crypto.timingSafeEqual`. Chưa đặt khóa thì từ chối tất cả.
- **Idempotent.** Chỉ mục duy nhất `(provider, providerTxnId)`: cùng một giao dịch gọi lại hay gọi đồng thời chỉ xử lý một lần.
- **Chống cộng đôi.** Chốt đơn bằng điều kiện `status = pending`, ghi giao dịch và cộng điểm trong cùng một transaction MongoDB; sổ cái còn có khóa duy nhất theo đơn. Hai giao dịch khác nhau cho cùng một đơn cũng chỉ cộng một lần.
- **Hạn đơn.** Mặc định 15 phút (`WALLET_ORDER_TTL_MINUTES`). Đơn được đánh dấu hết hạn khi truy vấn và bởi tác vụ bảo trì định kỳ.
- **Không tin trang web.** Không có đường nào để trình duyệt báo "tôi đã trả tiền"; màn hình QR chỉ đọc trạng thái đơn.
- **Mã đơn khó đoán**: `NAP` + 8 ký tự ngẫu nhiên, bỏ các ký tự dễ nhầm. Chỉ chủ đơn xem được đơn.
- **Giới hạn**: số đơn tạo mỗi giờ (`WALLET_ORDERS_PER_HOUR`), số đơn đang chờ mỗi người (`WALLET_MAX_PENDING_ORDERS`), số lần gọi webhook mỗi phút (`WALLET_CALLBACK_PER_MINUTE`).
- **Không lộ thông tin**: phản hồi webhook không cho biết đơn có tồn tại hay không; log không chứa khóa và nội dung chuyển khoản.

## 4. Chạy chế độ giả lập (dùng khi bảo vệ)

Đặt trong tệp cấu hình của backend (không đưa lên Git):

```
PAYMENT_PROVIDER=bank
PAYMENT_SIMULATE=true
```

Khởi động lại backend, đăng nhập bằng tài khoản ứng viên, vào **Ví điểm**, chọn gói, rồi bấm **Giả lập: ngân hàng báo đã nhận tiền**. Chưa khai tài khoản ngân hàng thì màn hình hiện thông tin giả và không có ảnh QR.

Nút này gọi `POST /api/v1/wallet/bank/simulate/:id` (chủ đơn hoặc admin), đi qua đúng hàm đối soát mà webhook thật dùng. Khi `NODE_ENV=production` hoặc không bật `PAYMENT_SIMULATE`, đường dẫn này trả 404 như đường dẫn không tồn tại (có test).

Nếu đã khai tài khoản thật trong lúc giả lập, ảnh QR là QR thật: đừng quét để chuyển tiền khi chỉ muốn thử.

## 5. Cấu hình nhà cung cấp thật

Chỉ liệt kê tên biến; giá trị đặt trên máy chủ, không đưa vào mã hay tài liệu.

| Biến | Ý nghĩa |
|---|---|
| `PAYMENT_PROVIDER` | `bank` |
| `PAYMENT_SIMULATE` | `false` |
| `BANK_CODE` | Mã ngân hàng theo VietQR |
| `BANK_ACCOUNT_NUMBER` | Số tài khoản nhận tiền |
| `BANK_ACCOUNT_NAME` | Tên chủ tài khoản |
| `BANK_WEBHOOK_PROVIDER` | `sepay` |
| `BANK_WEBHOOK_API_KEY` | Khóa nhà cung cấp gửi kèm webhook |

### Cấu hình SePay từng bước

1. Đăng nhập SePay, **liên kết tài khoản ngân hàng** nhận tiền (số tài khoản phải trùng `BANK_ACCOUNT_NUMBER`).
2. Vào cấu hình **Cấu trúc mã thanh toán**, đặt tiền tố là `NAP` (mã đơn có dạng `NAP` + 8 ký tự).
3. Vào **Tích hợp Webhooks**, tạo webhook mới:
   - Sự kiện: **Có tiền vào**.
   - Tài khoản ngân hàng: tài khoản vừa liên kết.
   - URL gọi: `https://<tên miền>/api/v1/wallet/bank/webhook`.
   - Kiểu chứng thực: **API Key**, nhập giá trị trùng `BANK_WEBHOOK_API_KEY`.
   - Bật **Chỉ gửi khi có mã thanh toán** (giao dịch không có mã thì SePay không gọi).
4. Đặt các biến ở bảng trên rồi khởi động lại backend.

**Cần đối chiếu:** định dạng header API Key. Code chấp nhận `Authorization: Apikey <khóa>` và `Authorization: Bearer <khóa>`; hãy xem màn hình tạo webhook của SePay để biết họ gửi dạng nào (nếu là header tên khác thì phải sửa adapter). Chưa hỗ trợ ký HMAC vì chưa biết cách ký.

### Cách thử

- Nút **Gửi thử** trong trang webhook của SePay: dữ liệu thử không có mã đơn thật nên được ghi `no_order` và vẫn trả `200 {"success": true}`. Dùng để kiểm tra URL và khóa (sai khóa sẽ thấy 401).
- **Giao dịch giả lập** của SePay (tạo giao dịch tiền vào trên tài khoản thử): tạo đơn nạp trên web, lấy mã `NAP…`, tạo giao dịch giả lập với đúng số tiền và nội dung chứa mã đó, rồi xem đơn chuyển sang "Thành công" và bản ghi trong `bankTransactions`. Gửi lại cùng giao dịch từ SePay không cộng đôi.

Việc phải làm trước khi bật tiền thật:

1. Đối chiếu định dạng header API Key với màn hình tạo webhook của SePay, và múi giờ `transactionDate` (đang coi là giờ Việt Nam).
2. Chuyển thử một khoản nhỏ và kiểm tra bản ghi trong `bankTransactions`.
3. Sửa các câu "không thu tiền thật" ở trang chính sách quyền riêng tư, phần hỏi đáp và bổ sung hai bên thứ ba mới (nhà cung cấp đối soát, VietQR).

Đổi nhà cung cấp: viết một adapter gồm `authenticate(headers)`, `normalize(body)` trả `{ providerTxnId, amount, content, direction, paidAt }` và `ack`, đăng ký bằng `registerBankAdapter`, đặt `BANK_WEBHOOK_PROVIDER`.

## 6. Phụ thuộc bên ngoài

Ảnh QR dựng bằng đường dẫn công khai `img.vietqr.io`, do trình duyệt của người dùng tải trực tiếp. Dịch vụ đó nhận số tài khoản, tên chủ tài khoản, số tiền và mã đơn. Nếu dịch vụ lỗi thì không có ảnh QR, người dùng vẫn chuyển khoản tay theo thông tin trên màn hình.

## 7. Giới hạn thừa nhận

- Thu tiền thật ở quy mô lớn cần pháp nhân, đăng ký kinh doanh phù hợp, kê khai thuế và hóa đơn điện tử. Đồ án không làm các phần này.
- Chưa có màn hình đối soát tay: giao dịch không khớp xem trực tiếp trong bộ sưu tập `bankTransactions`; hoàn tiền thực hiện ngoài hệ thống, bù điểm dùng chức năng điều chỉnh điểm của admin.
- Nếu nhà cung cấp không gửi được webhook, đơn sẽ hết hạn dù tiền đã vào. Hệ thống chưa chủ động tra cứu sao kê.
- `bankTransactions` lưu nội dung chuyển khoản (có thể chứa tên người chuyển), chưa có thời hạn tự xóa và chưa nằm trong chức năng xuất / xóa dữ liệu cá nhân.
