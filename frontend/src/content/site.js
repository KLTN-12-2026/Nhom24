// Nội dung dùng chung của khung công khai: điều hướng, chân trang, liên hệ, hỏi đáp.
// Thông tin liên hệ là thông tin minh họa của đồ án (tên miền .example không có thật).

export const CONTACT = {
  email: 'lienhe@tuyendung-ai.example',
  address: 'Số 1 Đường Mẫu, Quận 1, Thành phố Hồ Chí Minh (địa chỉ minh họa)',
  hours: 'Thứ Hai đến thứ Sáu, 8:30 - 17:30',
};

export const DEMO_NOTICE = 'Dữ liệu minh họa phục vụ đồ án tốt nghiệp';

export const MAIN_NAV = [
  { to: '/jobs', label: 'Việc làm' },
  { to: '/companies', label: 'Công ty' },
  { to: '/guides', label: 'Cẩm nang' },
  { to: '/employers', label: 'Dành cho nhà tuyển dụng' },
];

// Mỗi liên kết ở chân trang phải dẫn tới một trang có nội dung (xem bảng kiểm trong báo cáo)
export const FOOTER_COLUMNS = [
  {
    title: 'Ứng viên',
    links: [
      { to: '/jobs', label: 'Tìm việc làm' },
      { to: '/companies', label: 'Danh sách công ty' },
      { to: '/guides', label: 'Cẩm nang nghề nghiệp' },
      { to: '/register', label: 'Tạo tài khoản ứng viên', guestOnly: true },
      { to: '/candidate/recommendations', label: 'Việc làm gợi ý cho bạn', role: 'candidate' },
    ],
  },
  {
    title: 'Nhà tuyển dụng',
    links: [
      { to: '/employers', label: 'Giải pháp tuyển dụng' },
      { to: '/register?role=employer', label: 'Đăng ký nhà tuyển dụng', guestOnly: true },
      { to: '/login', label: 'Đăng nhập', guestOnly: true },
      { to: '/employer/jobs/new', label: 'Đăng tin tuyển dụng', role: 'employer' },
      { to: '/faq', label: 'Hỏi đáp cho nhà tuyển dụng' },
    ],
  },
  {
    title: 'Về chúng tôi',
    links: [
      { to: '/about', label: 'Giới thiệu' },
      { to: '/contact', label: 'Liên hệ' },
      { to: '/terms', label: 'Điều khoản sử dụng' },
      { to: '/privacy', label: 'Chính sách bảo mật' },
    ],
  },
  {
    title: 'Hỗ trợ',
    links: [
      { to: '/faq', label: 'Câu hỏi thường gặp' },
      { to: '/guides/nhan-biet-tin-tuyen-dung-lua-dao', label: 'Nhận biết tin lừa đảo' },
      { to: '/guides/viet-cv-dung-cach', label: 'Hướng dẫn viết CV' },
      { to: '/contact', label: 'Gửi phản hồi' },
    ],
  },
];

export const FAQ = [
  {
    audience: 'candidate',
    question: 'Tôi có cần tài khoản để xem tin tuyển dụng không?',
    answer:
      'Không. Danh sách việc làm, trang công ty và cẩm nang xem được công khai. Bạn cần tài khoản ứng viên để lưu tin, nộp hồ sơ, xem điểm phù hợp và nhận gợi ý.',
  },
  {
    audience: 'candidate',
    question: 'Điểm phù hợp trên mỗi tin được tính như thế nào?',
    answer:
      'Hệ thống đối chiếu hồ sơ của bạn với tin theo ba phần: kỹ năng khớp với yêu cầu (trọng số 50%), mức gần nhau về nội dung giữa CV và mô tả công việc (30%), kinh nghiệm và học vấn (20%). Bạn xem được kỹ năng nào đã khớp, kỹ năng bắt buộc nào còn thiếu và một đoạn nhận xét ngắn. Điểm chỉ mang tính tham khảo, không thay thế quyết định của nhà tuyển dụng.',
  },
  {
    audience: 'candidate',
    question: 'Tôi tải CV lên thì dữ liệu được dùng vào việc gì?',
    answer:
      'CV được đọc để tự điền hồ sơ có cấu trúc (thông tin, học vấn, kinh nghiệm, kỹ năng). Bạn xem và chỉnh sửa kết quả trước khi dùng. Khi ứng tuyển, nhà tuyển dụng của tin đó mới thấy CV bạn gửi. Chỉ khi bạn bật chế độ hồ sơ công khai thì nhà tuyển dụng khác mới có thể xem phần thông tin tóm tắt (không gồm email và số điện thoại) trong gợi ý ứng viên.',
  },
  {
    audience: 'candidate',
    question: 'CV của tôi được phân tích sai một số mục, tôi làm gì?',
    answer:
      'Bạn có thể sửa trực tiếp ở trang hồ sơ. Kết quả phân tích tự động có thể thiếu hoặc nhầm, nhất là với CV nhiều cột hoặc có nhiều hình. Hãy dùng tệp PDF hoặc DOCX có chữ thật (không phải ảnh quét) để có kết quả tốt hơn.',
  },
  {
    audience: 'candidate',
    question: 'Tôi có thể rút đơn ứng tuyển không?',
    answer:
      'Được, khi đơn còn ở trạng thái đã nộp, đã xem hoặc vào danh sách ngắn. Vào mục Đơn ứng tuyển trong tài khoản và chọn rút đơn. Đơn đã chuyển sang phỏng vấn, trúng tuyển hoặc bị từ chối thì không rút được.',
  },
  {
    audience: 'candidate',
    question: 'Làm sao biết tin tuyển dụng có đáng tin không?',
    answer:
      'Mỗi tin gắn với hồ sơ công ty. Dù vậy, bạn nên tự kiểm tra thêm. Nhà tuyển dụng chân chính không thu phí của ứng viên. Xem bài hướng dẫn nhận biết tin tuyển dụng lừa đảo trong Cẩm nang, và báo cho chúng tôi qua trang Liên hệ nếu gặp tin đáng ngờ.',
  },
  {
    audience: 'employer',
    question: 'Đăng ký tài khoản nhà tuyển dụng như thế nào?',
    answer:
      'Chọn Đăng ký, chọn vai trò Nhà tuyển dụng và nhập tên công ty. Sau khi đăng nhập, hãy hoàn thiện hồ sơ công ty (giới thiệu, ngành, quy mô, phúc lợi) rồi tạo tin tuyển dụng đầu tiên.',
  },
  {
    audience: 'employer',
    question: 'Tin tuyển dụng có cần được duyệt trước khi hiển thị không?',
    answer:
      'Có thể. Tin mới ở trạng thái nháp, bạn gửi duyệt khi hoàn tất, quản trị viên xem xét rồi mới hiển thị công khai (ở môi trường demo có thể bật chế độ tự duyệt). Bạn được thông báo khi tin được duyệt hoặc bị từ chối kèm lý do, và có thể sửa rồi gửi lại.',
  },
  {
    audience: 'employer',
    question: 'Danh sách ứng viên được xếp hạng ra sao?',
    answer:
      'Mỗi đơn ứng tuyển có điểm phù hợp với tin của bạn, tính theo kỹ năng, nội dung và kinh nghiệm học vấn. Danh sách mặc định xếp theo điểm giảm dần, kèm kỹ năng khớp, kỹ năng thiếu và nhận xét. Bạn vẫn là người xem CV và quyết định; điểm chỉ giúp bạn biết nên đọc hồ sơ nào trước.',
  },
  {
    audience: 'employer',
    question: 'Gợi ý ứng viên lấy từ đâu?',
    answer:
      'Từ các hồ sơ mà ứng viên đã chủ động bật chế độ công khai, và chưa ứng tuyển tin của bạn. Thông tin liên hệ (email, số điện thoại) được ẩn ở danh sách gợi ý.',
  },
  {
    audience: 'employer',
    question: 'Tôi có thể đóng tin hoặc mở lại tin không?',
    answer:
      'Bạn đóng tin đang hiển thị bất cứ lúc nào. Tin đã đóng mở lại được nếu chưa quá hạn nộp hồ sơ; nếu đã quá hạn, hãy cập nhật hạn nộp trước.',
  },
  {
    audience: 'employer',
    question: 'Hệ thống có tính phí không?',
    answer:
      'Đây là sản phẩm demo phục vụ đồ án tốt nghiệp. Nhà tuyển dụng dùng mọi chức năng miễn phí. Ứng viên có số lượt AI miễn phí mỗi ngày; hết lượt thì có thể nạp điểm để dùng tiếp, nhưng hiện chỉ ở chế độ thử nghiệm nên không thu tiền thật.',
  },
];
