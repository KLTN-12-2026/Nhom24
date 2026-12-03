import { Button } from 'antd';
import { Link } from 'react-router-dom';
import MatchPanel from '../../components/MatchPanel';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';
import { ROLE_HOME } from '../../constants';

// Kết quả minh họa cho khối giải thích điểm, dựng theo đúng cấu trúc MatchResult. Không phải dữ liệu thật.
const SAMPLE_RESULT = {
  totalScore: 76,
  label: 'good',
  breakdown: {
    skillMatch: 80,
    semantic: 70,
    experienceEducation: 75,
    weights: { skillMatch: 0.5, semantic: 0.3, experienceEducation: 0.2 },
  },
  matchedSkills: ['react', 'javascript', 'git'],
  missingRequiredSkills: ['typescript'],
  missingNiceToHave: ['docker'],
  extraSkills: ['figma'],
  skillLabels: { react: 'React', javascript: 'JavaScript', git: 'Git', typescript: 'TypeScript', docker: 'Docker', figma: 'Figma' },
  experience: { candidateYears: 2, requiredYears: 2, met: true },
  education: { candidate: 'bachelor', required: 'bachelor', met: true },
  explanation:
    'Ứng viên khớp phần lớn kỹ năng bắt buộc và đủ kinh nghiệm theo yêu cầu. Còn thiếu TypeScript, nên hỏi thêm về mức độ làm quen khi phỏng vấn.',
};

const STEPS = [
  {
    title: 'Hoàn thiện hồ sơ công ty',
    text: 'Điền giới thiệu, ngành, quy mô, năm thành lập, phúc lợi và công nghệ sử dụng, rồi tải logo. Thông tin này hiện trên trang công ty và trong mỗi tin của bạn.',
  },
  {
    title: 'Tạo tin và gửi duyệt',
    text: 'Nhập mô tả, yêu cầu, quyền lợi, khoảng lương, kỹ năng bắt buộc và ưu tiên, hạn nộp. Tin được lưu nháp cho đến khi bạn gửi duyệt; quản trị viên xem xét rồi tin mới hiển thị công khai.',
  },
  {
    title: 'Nhận đơn và xử lý theo điểm',
    text: 'Đơn ứng tuyển được xếp theo điểm phù hợp giảm dần. Bạn mở từng hồ sơ, xem lý do chấm điểm, ghi chú nội bộ và chuyển trạng thái đơn qua các bước phỏng vấn, trúng tuyển hoặc từ chối.',
  },
];

export default function EmployersPage() {
  usePageMeta('Dành cho nhà tuyển dụng', 'Đăng tin tuyển dụng, nhận đơn xếp hạng theo điểm phù hợp kèm lý do và gợi ý ứng viên từ kho hồ sơ công khai.');
  const { isAuthenticated, role } = useAuth();
  const isEmployer = role === 'employer';

  const primaryCta = isEmployer ? (
    <Link to={ROLE_HOME.employer}>
      <Button type="primary" size="large">
        Vào bảng điều khiển
      </Button>
    </Link>
  ) : (
    <Link to="/register?role=employer">
      <Button type="primary" size="large">
        Đăng ký tài khoản nhà tuyển dụng
      </Button>
    </Link>
  );

  return (
    <div>
      <section className="hero hero--page">
        <h1>Đọc trước những hồ sơ phù hợp nhất</h1>
        <p>
          Mỗi đơn ứng tuyển có điểm phù hợp với tin của bạn và lý do đi kèm, để bạn dành thời gian cho những ứng viên đáng xem
          trước. Quyết định tuyển vẫn hoàn toàn ở bạn.
        </p>
        <div className="hero-actions">
          {primaryCta}
          {!isAuthenticated && (
            <Link to="/login">
              <Button size="large">Đã có tài khoản? Đăng nhập</Button>
            </Link>
          )}
        </div>
      </section>

      <section className="feature-split" aria-labelledby="rank-title">
        <div>
          <h2 id="rank-title">Xếp hạng ứng viên theo điểm</h2>
          <p>
            Khi ứng viên nộp đơn, hệ thống đối chiếu CV họ gửi với tin của bạn và cho một điểm từ 0 đến 100. Danh sách đơn mặc định
            xếp theo điểm giảm dần, và bạn có thể lọc theo điểm tối thiểu hoặc theo trạng thái.
          </p>
          <p>Điểm gồm ba phần với trọng số cố định:</p>
          <ul className="bullet-list">
            <li>
              <strong>Kỹ năng (50%)</strong>: tỉ lệ kỹ năng bắt buộc và kỹ năng ưu tiên của tin mà ứng viên có. Thiếu toàn bộ kỹ
              năng bắt buộc thì điểm tổng bị chặn ở mức thấp.
            </li>
            <li>
              <strong>Nội dung (30%)</strong>: mức gần nhau về ý nghĩa giữa CV và mô tả công việc, bắt được cả trường hợp ứng viên
              mô tả kỹ năng bằng cách diễn đạt khác.
            </li>
            <li>
              <strong>Kinh nghiệm và học vấn (20%)</strong>: số năm kinh nghiệm so với yêu cầu và trình độ học vấn tối thiểu.
            </li>
          </ul>
        </div>
        <div>
          <div className="panel">
            <div className="panel__head">
              <span className="label">Ví dụ minh họa cách hiển thị</span>
            </div>
            <div className="panel__body">
              <MatchPanel result={SAMPLE_RESULT} perspective="employer" />
            </div>
          </div>
          <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
            Dữ liệu trong khung trên chỉ để minh họa bố cục, không phải hồ sơ của người thật.
          </p>
        </div>
      </section>

      <section className="home-section" aria-labelledby="explain-title">
        <div className="section-head">
          <h2 id="explain-title">Mỗi điểm đều có giải thích</h2>
        </div>
        <div className="two-col-text">
          <p>
            Bên cạnh điểm, bạn thấy ứng viên đã có kỹ năng nào của tin, còn thiếu kỹ năng bắt buộc hoặc ưu tiên nào, kinh nghiệm và
            học vấn có đạt yêu cầu không. Một đoạn nhận xét ngắn tóm tắt điểm mạnh và điểm cần hỏi thêm.
          </p>
          <p>
            Điểm số được tính bằng công thức cố định từ dữ liệu của hồ sơ và tin. Phần nhận xét được viết từ các số liệu đã tính;
            mô hình ngôn ngữ không tự chấm điểm. Nếu dịch vụ AI tạm thời không dùng được, hệ thống vẫn hiển thị điểm cùng nhận
            xét mẫu.
          </p>
        </div>
      </section>

      <section className="home-section" aria-labelledby="suggest-title">
        <div className="section-head">
          <h2 id="suggest-title">Gợi ý ứng viên cho từng tin</h2>
        </div>
        <div className="two-col-text">
          <p>
            Với mỗi tin, bạn có thể xem danh sách ứng viên phù hợp trong kho hồ sơ mà ứng viên đã chủ động bật chế độ công khai, và
            chưa ứng tuyển tin này, xếp theo cùng thang điểm.
          </p>
          <p>
            Để bảo vệ ứng viên, danh sách gợi ý không hiển thị email và số điện thoại. Hệ thống chỉ xét tối đa 300 hồ sơ công khai
            mới cập nhật nhất cho mỗi lần gợi ý.
          </p>
        </div>
      </section>

      <section className="home-section" aria-labelledby="steps-title">
        <div className="section-head">
          <h2 id="steps-title">Đăng tin trong 3 bước</h2>
        </div>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="steps__num num">{i + 1}</span>
              <div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-section" aria-labelledby="limits-title">
        <div className="section-head">
          <h2 id="limits-title">Cần biết trước khi dùng</h2>
        </div>
        <ul className="bullet-list">
          <li>Điểm phù hợp là công cụ hỗ trợ sắp xếp, không thay cho việc đọc hồ sơ và phỏng vấn.</li>
          <li>Chất lượng đọc CV phụ thuộc vào tệp ứng viên tải lên; CV dạng ảnh quét chưa được hỗ trợ.</li>
          <li>Đây là sản phẩm demo của đồ án tốt nghiệp: không có thanh toán, thông báo trong hệ thống không gửi email thật.</li>
        </ul>
      </section>

      <section className="cta-band">
        <div>
          <h2>Bắt đầu với tin tuyển dụng đầu tiên</h2>
          <p>Hồ sơ công ty có thể hoàn thiện dần sau khi đăng ký.</p>
        </div>
        {primaryCta}
      </section>
    </div>
  );
}
