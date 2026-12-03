import { Link } from 'react-router-dom';
import DocPage from '../../components/DocPage';
import { TERMS_VERSION_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

// Nội dung phải khớp dữ liệu hệ thống thật sự thu thập. Đổi nội dung thì tăng TERMS_VERSION
// (frontend/src/constants.js và backend PRIVACY.TERMS_VERSION) để người dùng được mời đồng ý lại.
const SECTIONS = [
  {
    heading: '1. Chúng tôi thu thập những dữ liệu nào',
    body: [
      'Chỉ những dữ liệu dưới đây, và chỉ khi bạn cung cấp hoặc khi bạn dùng tính năng tương ứng.',
      {
        ul: [
          'Tài khoản: email, họ tên, số điện thoại (tùy chọn với ứng viên, bắt buộc với nhà tuyển dụng), vai trò, mật khẩu (chỉ lưu bản băm một chiều, không đọc lại được), mã định danh Google nếu bạn đăng nhập bằng Google, ảnh đại diện nếu bạn tải lên, trạng thái xác minh email và số điện thoại, thời điểm đăng nhập gần nhất, cài đặt thông báo, phiên bản điều khoản bạn đã đồng ý và thời điểm đồng ý.',
          'Hồ sơ ứng viên: tiêu đề, giới thiệu, nơi ở, ngày sinh, mục tiêu nghề nghiệp, mức lương mong muốn, kỹ năng, kinh nghiệm, học vấn, chứng chỉ, ngoại ngữ, tin việc làm đã lưu; tệp CV (PDF hoặc DOCX), nội dung phân tích từ CV và một vector số biểu diễn hồ sơ dùng để so khớp.',
          'Hoạt động: đơn ứng tuyển (thư giới thiệu, bản chụp CV và hồ sơ tại thời điểm nộp, điểm phù hợp, lịch sử trạng thái, lịch phỏng vấn, tin nhắn trao đổi), tìm kiếm đã lưu, công ty theo dõi, thông báo, kết quả các công cụ AI (chấm CV theo tin, thư xin việc, bộ câu hỏi và câu trả lời luyện phỏng vấn, tư vấn nghề nghiệp) và số lượt AI bạn đã dùng.',
          'Ví điểm (ứng viên): số dư điểm, lịch sử giao dịch điểm (nạp, tiêu, hoàn, thưởng, điều chỉnh của quản trị viên kèm lý do) và các đơn nạp (gói, số tiền, trạng thái, mã giao dịch do cổng thanh toán trả về).',
          'Nhà tuyển dụng: thông tin công ty (tên, mô tả, ngành, quy mô, website, địa chỉ, email liên hệ, logo, ảnh bìa), mã số thuế và giấy phép kinh doanh để xác minh, các tin tuyển dụng, đánh giá sao và ghi chú nội bộ về từng đơn.',
          'Kỹ thuật chống lạm dụng: một mã thiết bị ngẫu nhiên lưu trong trình duyệt của bạn; địa chỉ IP chỉ được băm một chiều để đếm giới hạn số lần thao tác trong bộ nhớ máy chủ. Chúng tôi không lưu địa chỉ IP gốc trong cơ sở dữ liệu hay nhật ký.',
        ],
      },
      'Chúng tôi không thu thập vị trí, danh bạ hay giấy tờ tùy thân, không bao giờ nhận hay lưu số thẻ và thông tin thẻ (việc thanh toán diễn ra trên trang của cổng thanh toán), và không dùng cookie quảng cáo hay công cụ theo dõi của bên thứ ba. Trình duyệt chỉ lưu cục bộ mã phiên đăng nhập và mã thiết bị nói trên.',
    ],
  },
  {
    heading: '2. Dùng vào mục đích gì',
    body: [
      {
        ul: [
          'Vận hành tài khoản và bảo mật: đăng nhập, xác minh email và số điện thoại, đặt lại mật khẩu, chặn lạm dụng.',
          'Kết nối ứng viên với nhà tuyển dụng: hiển thị tin, nộp và xử lý đơn, hẹn phỏng vấn, trao đổi tin nhắn.',
          'Tính năng AI: đọc CV, tính điểm phù hợp, gợi ý việc làm hoặc ứng viên, chấm CV, viết thư xin việc, luyện phỏng vấn, tư vấn nghề nghiệp.',
          'Gửi thông báo trong hệ thống và email về đơn ứng tuyển, lịch phỏng vấn, việc làm mới khớp tìm kiếm bạn đã lưu (bạn tắt được trong Tài khoản).',
          'Quản trị: duyệt tin và công ty, xử lý báo cáo vi phạm, theo dõi chi phí và lượt dùng AI ở dạng số liệu tổng hợp.',
        ],
      },
      'Chúng tôi không bán dữ liệu của bạn và không dùng nó để quảng cáo.',
    ],
  },
  {
    heading: '3. Ai xem được dữ liệu của bạn',
    body: [
      {
        ul: [
          'Nhà tuyển dụng của tin bạn ứng tuyển: xem CV, hồ sơ, thư giới thiệu, email và số điện thoại bạn đã nộp cho tin đó, và trao đổi tin nhắn với bạn.',
          'Nhà tuyển dụng khác: chỉ khi bạn bật "Cho phép nhà tuyển dụng tìm thấy hồ sơ của tôi" (mặc định bật cho hồ sơ mới). Khi đó họ thấy họ tên, tiêu đề, nơi ở, kỹ năng và số năm kinh nghiệm trong gợi ý ứng viên. Họ không thấy email, số điện thoại, ảnh đại diện hay CV cho tới khi bạn ứng tuyển vào tin của họ. Bạn tắt công tắc này trong Tài khoản bất cứ lúc nào và hồ sơ biến mất khỏi gợi ý ngay.',
          'Quản trị viên: quản lý tài khoản, duyệt tin, xem giấy phép kinh doanh của công ty đang xin xác minh, đọc tin nhắn của một đơn khi tin liên quan có báo cáo vi phạm đang chờ xử lý.',
          'Ứng viên không thấy ghi chú và đánh giá sao nội bộ của nhà tuyển dụng về đơn của mình.',
        ],
      },
    ],
  },
  {
    heading: '4. Dịch vụ bên thứ ba',
    body: [
      {
        ul: [
          'Nhà cung cấp mô hình ngôn ngữ (Google Gemini, Anthropic hoặc OpenAI, tùy cấu hình của hệ thống): nhận văn bản CV và hồ sơ, nội dung tin tuyển dụng và câu trả lời phỏng vấn bạn gửi khi dùng tính năng AI. Nếu CV của bạn có email hay số điện thoại thì chúng nằm trong văn bản đó; hãy tránh ghi số giấy tờ tùy thân và thông tin nhạy cảm không cần thiết vào CV. Chúng tôi không gửi mật khẩu hay mã phiên.',
          'Google, nếu bạn chọn đăng nhập bằng Google: Google xác nhận danh tính và cho chúng tôi biết email, họ tên đã xác minh.',
          'Cổng thanh toán (hiện là cổng giả lập hoặc môi trường sandbox của VNPAY, không thu tiền thật): khi bạn nạp điểm, chúng tôi gửi mã đơn, số tiền và địa chỉ IP của bạn (theo yêu cầu của cổng; chúng tôi không lưu địa chỉ này) và nhận lại kết quả thanh toán. Thông tin thẻ do bạn nhập trực tiếp trên trang của cổng, chúng tôi không nhìn thấy.',
          'Dịch vụ gửi thư (SMTP) do hệ thống cấu hình: nhận địa chỉ email và nội dung thư xác minh, thông báo.',
        ],
      },
      'Các bên này có chính sách riêng và có thể xử lý dữ liệu ở nước ngoài. Khi hệ thống đạt giới hạn chi phí AI trong ngày hoặc quản trị viên tạm tắt AI, các tính năng AI trả nội dung mẫu và không gửi dữ liệu của bạn tới nhà cung cấp.',
    ],
  },
  {
    heading: '5. Lưu trong bao lâu',
    body: [
      {
        ul: [
          'Tài khoản, hồ sơ, CV, đơn ứng tuyển, tìm kiếm đã lưu, kết quả AI: cho đến khi bạn xóa tài khoản. Mỗi tin và mỗi công cụ AI chỉ giữ tối đa 5 kết quả gần nhất; tư vấn nghề nghiệp giữ tối đa 10 bản.',
          'Phiên đăng nhập: tự hết hạn sau 7 ngày không làm mới; đường dẫn xác minh email, mã OTP và đường dẫn đặt lại mật khẩu hết hạn sau 24 giờ, 5 phút và 60 phút rồi được dọn trong 7 ngày.',
          'Thông báo trong hệ thống: 180 ngày. Lịch sử báo việc mới: 90 ngày.',
          'Đơn nạp và lịch sử giao dịch điểm: giữ để đối soát kế toán, kể cả sau khi bạn xóa tài khoản (khi đó chỉ còn mã người dùng đã ẩn danh, không còn thông tin cá nhân). Số dòng giữ chỗ điểm đã kết thúc: 30 ngày.',
          'Số lượt AI theo từng người: 3 đến 14 ngày. Thống kê AI tổng hợp của hệ thống (không chứa nội dung): 90 ngày.',
          'Sau khi bạn xóa tài khoản: dữ liệu cá nhân bị xóa ngay; các đơn ứng tuyển cũ còn lại ở dạng ẩn danh cho nhà tuyển dụng (xem mục 6). Bản sao lưu cơ sở dữ liệu của bên vận hành, nếu có, có thể còn dữ liệu cũ thêm một thời gian ngắn cho đến khi bản sao lưu bị ghi đè.',
        ],
      },
    ],
  },
  {
    heading: '6. Quyền của bạn và cách thực hiện',
    body: [
      'Tất cả đều làm được trực tiếp trong trang Tài khoản và Hồ sơ, không cần gửi yêu cầu.',
      {
        ul: [
          'Xem và sửa: chỉnh hồ sơ, đổi CV, đổi số điện thoại, đổi mật khẩu, rút đơn ứng tuyển.',
          'Tải dữ liệu: tải một tệp JSON gồm tài khoản, hồ sơ, đơn ứng tuyển, tìm kiếm đã lưu, kết quả AI, tin nhắn bạn gửi, số dư và lịch sử ví điểm (cần nhập lại mật khẩu, tối đa 3 lần mỗi giờ).',
          'Ẩn hồ sơ: tắt "Cho phép nhà tuyển dụng tìm thấy hồ sơ của tôi".',
          'Tắt thông báo email và thông báo việc làm mới.',
          'Xóa tài khoản (cần nhập lại mật khẩu và gõ lại email): xóa hồ sơ, CV, ảnh, tìm kiếm đã lưu, kết quả AI, thông báo và mọi phiên đăng nhập. Đơn ứng tuyển đã nộp không bị xóa khỏi nhà tuyển dụng nhưng bị ẩn danh: họ chỉ thấy "Ứng viên đã xóa tài khoản" cùng trạng thái đơn, không còn tên, email, số điện thoại, thư giới thiệu hay CV. Tin nhắn bạn đã gửi được thay bằng "Tin nhắn đã bị xóa". Số điểm còn lại trong ví bị xóa (không hoàn tiền); đơn nạp và lịch sử giao dịch được giữ lại ở dạng không còn thông tin cá nhân để đối soát. Nhà tuyển dụng xóa tài khoản thì các tin đang đăng bị đóng và đơn đang xử lý được đóng lại, ứng viên được báo.',
          'Rút lại sự đồng ý: xóa tài khoản. Nếu cần hỗ trợ hoặc muốn khiếu nại về dữ liệu cá nhân, hãy liên hệ qua trang Liên hệ.',
        ],
      },
    ],
  },
  {
    heading: '7. Bảo mật',
    body: [
      'Mật khẩu được băm, phiên đăng nhập dùng mã có thời hạn và thu hồi được, tệp CV chỉ tải được bởi chủ hồ sơ và nhà tuyển dụng của đơn tương ứng, giấy phép kinh doanh chỉ quản trị viên xem, ảnh công khai được xử lý lại để loại siêu dữ liệu (kể cả vị trí chụp). Hệ thống có giới hạn số lần thao tác để chống dò mật khẩu và lạm dụng. Không hệ thống nào an toàn tuyệt đối; nếu phát hiện sự cố ảnh hưởng đến dữ liệu của bạn, chúng tôi sẽ thông báo cho người bị ảnh hưởng.',
    ],
  },
  {
    heading: '8. Thay đổi chính sách',
    body: [
      'Khi nội dung thay đổi, phiên bản (ghi ở đầu trang) được tăng lên và bạn được mời đọc, đồng ý lại trong trang Tài khoản. Phiên bản bạn đã đồng ý và thời điểm đồng ý được lưu cùng tài khoản.',
    ],
  },
];

export default function PrivacyPage() {
  usePageMeta('Chính sách quyền riêng tư', 'Tuyển dụng AI lưu những dữ liệu nào, dùng vào việc gì, lưu bao lâu và bạn có quyền gì.');
  return (
    <DocPage
      title="Chính sách quyền riêng tư"
      lead={`Phiên bản ${TERMS_VERSION_LABEL}. Những dữ liệu hệ thống lưu, dùng vào việc gì, ai xem được, lưu bao lâu và quyền của bạn.`}
      updated={TERMS_VERSION_LABEL}
      sections={SECTIONS}
    >
      <p className="muted">
        Đọc thêm <Link to="/terms">Điều khoản sử dụng</Link>. Quản lý dữ liệu của bạn tại <Link to="/account#quyen-rieng-tu">Tài khoản</Link>. Cần hỗ trợ? Vào trang{' '}
        <Link to="/contact">Liên hệ</Link>.
      </p>
    </DocPage>
  );
}
