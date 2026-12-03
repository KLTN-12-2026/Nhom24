import { Button } from 'antd';
import { Link } from 'react-router-dom';
import DocPage from '../../components/DocPage';
import { DEMO_NOTICE } from '../../content/site';
import usePageMeta from '../../hooks/usePageMeta';

const SECTIONS = [
  {
    heading: 'Chúng tôi làm gì',
    body: [
      'Tuyển dụng AI là nền tảng tuyển dụng trực tuyến kết nối ứng viên với nhà tuyển dụng. Điểm khác biệt nằm ở khâu đối chiếu: thay vì chỉ lọc theo từ khóa, hệ thống đọc CV, so với yêu cầu của từng tin và cho biết ứng viên khớp những kỹ năng nào, còn thiếu gì.',
      'Với ứng viên, điều này giúp biết nên ứng tuyển tin nào và cần bổ sung gì trước khi nộp. Với nhà tuyển dụng, đơn ứng tuyển được xếp theo điểm kèm lý do, để đọc trước những hồ sơ đáng xem nhất.',
    ],
  },
  {
    heading: 'Nguyên tắc thiết kế',
    body: [
      {
        ul: [
          'Người dùng là người quyết định. Điểm phù hợp là thông tin tham khảo, không phải kết luận tuyển hay không tuyển.',
          'Giải thích được. Điểm được tính bằng công thức cố định từ kỹ năng, nội dung và kinh nghiệm học vấn; mô hình ngôn ngữ chỉ viết phần nhận xét từ số liệu đã tính, không tự chấm điểm.',
          'Minh bạch về giới hạn. Kết quả đọc CV tự động có thể sai, nên người dùng luôn xem và chỉnh sửa được.',
          'Bảo vệ thông tin cá nhân. CV chỉ đến tay nhà tuyển dụng của tin mà ứng viên chọn ứng tuyển, hoặc phần tóm tắt không có thông tin liên hệ khi ứng viên bật chế độ công khai.',
        ],
      },
    ],
  },
  {
    heading: 'Tình trạng của sản phẩm',
    body: [
      `Đây là sản phẩm được xây dựng cho đồ án tốt nghiệp với đề tài nghiên cứu và phát triển nền tảng tuyển dụng trực tuyến hỗ trợ sàng lọc ứng viên thông minh và định hướng nghề nghiệp dựa trên AI. ${DEMO_NOTICE}: các công ty, tin tuyển dụng và tài khoản mẫu đều là hư cấu, không đại diện cho tổ chức thật.`,
      'Do đó hệ thống không có thanh toán, không gửi email thật và không nên dùng để nộp hồ sơ cho nhu cầu tìm việc thực tế. Những hướng chưa làm gồm phỏng vấn video, trò chuyện thời gian thực, đọc CV dạng ảnh quét và ứng dụng di động.',
    ],
  },
  {
    heading: 'Công nghệ',
    body: [
      'Giao diện xây dựng bằng React và Ant Design; máy chủ dùng Node.js, Express và MongoDB. Phần AI gọi mô hình ngôn ngữ và mô hình nhúng văn bản qua một lớp trừu tượng nên có thể đổi nhà cung cấp mà không đổi phần còn lại của hệ thống.',
    ],
  },
];

export default function AboutPage() {
  usePageMeta('Giới thiệu', 'Tuyển dụng AI là nền tảng tuyển dụng hỗ trợ sàng lọc ứng viên và định hướng nghề nghiệp, xây dựng cho đồ án tốt nghiệp.');
  return (
    <DocPage
      title="Giới thiệu"
      lead="Nền tảng tuyển dụng giúp ứng viên thấy rõ mình khớp tin ở đâu, và giúp nhà tuyển dụng đọc trước những hồ sơ phù hợp nhất."
      sections={SECTIONS}
    >
      <div className="doc__actions">
        <Link to="/jobs">
          <Button type="primary">Xem việc làm</Button>
        </Link>
        <Link to="/contact">
          <Button>Liên hệ</Button>
        </Link>
      </div>
    </DocPage>
  );
}
