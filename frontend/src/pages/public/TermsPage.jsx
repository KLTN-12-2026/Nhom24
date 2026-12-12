import { Link } from 'react-router-dom';
import DocPage from '../../components/DocPage';
import { TERMS_VERSION_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

// Đổi nội dung thì tăng TERMS_VERSION (frontend/src/constants.js và backend PRIVACY.TERMS_VERSION)
const SECTIONS = [
  {
    heading: '1. Dịch vụ và chấp nhận điều khoản',
    body: [
      'Tuyển dụng AI là nền tảng đăng tin tuyển dụng, nộp hồ sơ và hỗ trợ sàng lọc, gợi ý bằng trí tuệ nhân tạo. Bằng việc tạo tài khoản (kể cả bằng Google) và tick đồng ý, bạn chấp nhận các điều khoản này và Chính sách quyền riêng tư. Chúng tôi lưu phiên bản và thời điểm bạn đồng ý. Nếu không đồng ý, vui lòng không tạo tài khoản.',
    ],
  },
  {
    heading: '2. Tài khoản',
    body: [
      {
        ul: [
          'Bạn phải cung cấp thông tin đúng sự thật, dùng email thật của mình (email dùng một lần bị từ chối) và giữ bí mật mật khẩu. Mọi hoạt động từ tài khoản của bạn được coi là do bạn thực hiện.',
          'Vai trò (ứng viên hoặc nhà tuyển dụng) chọn lúc đăng ký và không đổi được. Mỗi người nên dùng một tài khoản.',
          'Bạn có thể xóa tài khoản bất cứ lúc nào trong trang Tài khoản; hậu quả được nêu ở Chính sách quyền riêng tư.',
          'Chúng tôi có thể khóa hoặc gỡ tài khoản, tin tuyển dụng hay nội dung vi phạm điều khoản, hoặc bị báo cáo là lừa đảo.',
        ],
      },
    ],
  },
  {
    heading: '3. Trách nhiệm của ứng viên',
    body: [
      {
        ul: [
          'Thông tin hồ sơ, CV, thư giới thiệu phải trung thực. Không mạo danh người khác, không tải CV của người khác lên khi chưa được phép.',
          'Chỉ tải lên CV và ảnh bạn có quyền sử dụng. Tránh đưa số giấy tờ tùy thân và thông tin nhạy cảm không cần thiết vào CV.',
        ],
      },
    ],
  },
  {
    heading: '4. Trách nhiệm của nhà tuyển dụng',
    body: [
      {
        ul: [
          'Tin tuyển dụng phải đúng sự thật, đúng công ty và đúng pháp luật. Không thu phí ứng viên, không đăng tin gây hiểu lầm hoặc phân biệt đối xử trái luật.',
          'Dữ liệu ứng viên (CV, email, số điện thoại, tin nhắn) chỉ được dùng cho đúng mục đích tuyển dụng vị trí đó. Không bán, chia sẻ, đưa vào danh sách tiếp thị hay lưu trữ quá mức cần thiết sau khi kết thúc tuyển dụng.',
          'Công ty cung cấp giấy phép kinh doanh và mã số thuế đúng sự thật để được xác minh. Tin của công ty chưa xác minh có thể phải chờ duyệt và bị giới hạn số lần gửi.',
          'Khi ứng viên xóa tài khoản, bạn chỉ còn thấy đơn ở dạng ẩn danh và phải tôn trọng việc đó.',
        ],
      },
    ],
  },
  {
    heading: '5. Nội dung và hành vi không được phép',
    body: [
      {
        ul: [
          'Lừa đảo, mạo danh, thu phí ứng viên, đăng tin giả hoặc trùng lặp có chủ ý.',
          'Tải lên nội dung vi phạm pháp luật, xâm phạm quyền của người khác hoặc chứa mã độc.',
          'Dùng thông tin ứng viên cho mục đích khác ngoài tuyển dụng; liên hệ ứng viên ngoài hệ thống để lừa đảo hay quấy rối.',
          'Tấn công, dò mật khẩu, thu thập dữ liệu hàng loạt, vượt giới hạn tần suất, dùng nhiều tài khoản hoặc công cụ tự động để lạm dụng tính năng AI.',
          'Chèn chỉ dẫn vào CV, tin hay câu trả lời nhằm điều khiển hoặc đánh lừa hệ thống AI. Các đoạn như vậy bị loại bỏ khi xử lý.',
        ],
      },
    ],
  },
  {
    heading: '6. Nội dung do AI tạo và giới hạn sử dụng AI',
    body: [
      {
        ul: [
          'Điểm phù hợp, nhận xét CV, thư xin việc, câu hỏi phỏng vấn, tư vấn nghề nghiệp và gợi ý được tạo tự động, chỉ mang tính tham khảo và có thể sai hoặc thiếu. Chúng không phải đánh giá chính thức về năng lực của ai và không thay thế quyết định của nhà tuyển dụng. Bạn tự kiểm tra và chịu trách nhiệm với nội dung bạn dùng (ví dụ thư xin việc).',
          'Mỗi người có số lượt AI mỗi ngày và mỗi giờ nhất định. Toàn hệ thống cũng có ngân sách AI mỗi ngày: khi đã dùng hết hoặc khi quản trị viên tạm tắt AI, các công cụ vẫn dùng được nhưng trả nội dung mẫu, được gắn nhãn rõ "Bản mẫu", và quay lại bình thường từ 00:00 giờ Việt Nam hôm sau hoặc khi AI được bật lại.',
          'Nội dung bạn gửi vào tính năng AI được chuyển tới nhà cung cấp mô hình ngôn ngữ như mô tả trong Chính sách quyền riêng tư.',
        ],
      },
    ],
  },
  {
    heading: '7. Ví điểm và nạp tiền',
    body: [
      {
        ul: [
          'Ứng viên có thể nạp tiền để có điểm và dùng điểm cho các công cụ AI (chấm CV theo tin, viết thư xin việc, tạo bộ câu hỏi phỏng vấn, nhận xét câu trả lời luyện tập) khi đã hết lượt miễn phí trong ngày. Bảng giá, các gói nạp, điểm thưởng và số lượt miễn phí được công bố trong trang Ví điểm và có thể thay đổi; giá áp dụng là giá hiển thị tại thời điểm bạn dùng.',
          'Hiện dịch vụ đang chạy ở chế độ thử nghiệm (cổng thanh toán giả lập hoặc môi trường sandbox của cổng thanh toán): không có khoản tiền thật nào được thu và điểm nạp trong chế độ này chỉ có giá trị dùng thử.',
          'Điểm không quy đổi ra tiền, không chuyển nhượng hay tặng cho tài khoản khác, và không hết hạn trong thời gian tài khoản còn tồn tại. Điểm đã nạp không được hoàn tiền, trừ trường hợp lỗi hệ thống (ví dụ cổng thanh toán báo thành công nhưng điểm chưa vào ví): hãy liên hệ chúng tôi qua trang Liên hệ kèm mã đơn nạp để được kiểm tra và bù điểm.',
          'Điểm chỉ được cộng khi cổng thanh toán xác nhận thành công với máy chủ của chúng tôi (không dựa vào trang bạn được chuyển về sau thanh toán). Đơn nạp chờ quá thời hạn sẽ tự hết hạn.',
          'Mỗi lượt dùng điểm được giữ chỗ trước khi gọi AI và chỉ được tính khi có kết quả do AI viết. Nếu AI lỗi, hệ thống hết ngân sách AI hoặc kết quả chỉ là bản mẫu thì điểm được hoàn lại đủ. Kết quả đã lưu cho cùng hồ sơ và tin được dùng lại miễn phí.',
          'Mọi biến động điểm (nạp, tiêu, hoàn, thưởng, điều chỉnh) được ghi vào lịch sử giao dịch của bạn. Quản trị viên có thể điều chỉnh điểm khi có lý do (ví dụ bù lỗi) và mọi điều chỉnh đều được ghi kèm lý do.',
          'Khi bạn xóa tài khoản, số điểm còn lại bị xóa cùng tài khoản và không được hoàn tiền; lịch sử đơn nạp và giao dịch được giữ lại ở dạng không còn thông tin cá nhân để đối soát.',
          'Chúng tôi có thể khóa hoặc thu hồi điểm trong trường hợp gian lận, lạm dụng hoặc giao dịch bị cổng thanh toán đảo ngược.',
        ],
      },
    ],
  },
  {
    heading: '8. Giới hạn trách nhiệm',
    body: [
      'Chúng tôi là nền tảng kết nối; việc tuyển dụng và hợp đồng lao động là giữa ứng viên và nhà tuyển dụng. Chúng tôi cố gắng kiểm duyệt nhưng không bảo đảm mọi tin là thật hay mọi ứng viên phù hợp, và không đảm bảo dịch vụ luôn liên tục hoặc không lỗi. Trong phạm vi pháp luật cho phép, chúng tôi không chịu trách nhiệm cho thiệt hại gián tiếp phát sinh từ việc dùng dịch vụ. Hãy cảnh giác với tin yêu cầu chuyển tiền và báo cáo bằng nút "Báo cáo tin".',
    ],
  },
  {
    heading: '9. Thay đổi điều khoản',
    body: [
      'Khi điều khoản hoặc Chính sách quyền riêng tư đổi nội dung, phiên bản (ghi ở đầu trang) tăng lên và bạn được mời đọc, đồng ý lại trong trang Tài khoản. Tiếp tục dùng dịch vụ sau khi đồng ý nghĩa là bạn chấp nhận bản mới.',
    ],
  },
];

export default function TermsPage() {
  usePageMeta('Điều khoản sử dụng', 'Điều khoản sử dụng nền tảng Tuyển dụng AI: tài khoản, trách nhiệm, nội dung AI và giới hạn trách nhiệm.');
  return (
    <DocPage
      title="Điều khoản sử dụng"
      lead={`Phiên bản ${TERMS_VERSION_LABEL}. Quy định khi dùng nền tảng với vai trò ứng viên hoặc nhà tuyển dụng.`}
      updated={TERMS_VERSION_LABEL}
      sections={SECTIONS}
    >
      <p className="muted">
        Đọc thêm <Link to="/privacy">Chính sách quyền riêng tư</Link>. Câu hỏi về điều khoản? Vào trang <Link to="/contact">Liên hệ</Link>.
      </p>
    </DocPage>
  );
}
