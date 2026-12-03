import { Collapse } from 'antd';
import { Link } from 'react-router-dom';
import Breadcrumb from '../../components/Breadcrumb';
import { FAQ } from '../../content/site';
import usePageMeta from '../../hooks/usePageMeta';

const GROUPS = [
  { audience: 'candidate', title: 'Dành cho ứng viên' },
  { audience: 'employer', title: 'Dành cho nhà tuyển dụng' },
];

export default function FaqPage() {
  usePageMeta('Câu hỏi thường gặp', 'Hỏi đáp dành cho ứng viên và nhà tuyển dụng về điểm phù hợp, CV, tin tuyển dụng và tài khoản.');
  return (
    <div className="doc">
      <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Câu hỏi thường gặp' }]} />
      <header>
        <h1>Câu hỏi thường gặp</h1>
        <p className="doc__lead">Không thấy câu trả lời bạn cần? Hãy gửi câu hỏi qua trang <Link to="/contact">Liên hệ</Link>.</p>
      </header>
      {GROUPS.map((g) => (
        <section key={g.audience}>
          <h2>{g.title}</h2>
          <Collapse
            ghost={false}
            items={FAQ.filter((f) => f.audience === g.audience).map((f, i) => ({
              key: `${g.audience}-${i}`,
              label: <strong>{f.question}</strong>,
              children: <p style={{ margin: 0, lineHeight: 1.75 }}>{f.answer}</p>,
            }))}
          />
        </section>
      ))}
    </div>
  );
}
