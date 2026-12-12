import { Button, Form, Input, Select } from 'antd';
import Breadcrumb from '../../components/Breadcrumb';
import { CONTACT } from '../../content/site';
import usePageMeta from '../../hooks/usePageMeta';

const TOPICS = ['Góp ý về sản phẩm', 'Báo cáo tin tuyển dụng đáng ngờ', 'Hỗ trợ tài khoản', 'Khác'];

export default function ContactPage() {
  usePageMeta('Liên hệ', 'Gửi góp ý, báo cáo tin đáng ngờ hoặc hỏi về tài khoản.');
  const [form] = Form.useForm();

  // Không có máy chủ gửi thư: biểu mẫu mở ứng dụng email của người dùng với nội dung đã điền
  const submit = (values) => {
    const subject = `[${values.topic}] ${values.name}`;
    const body = `${values.message}\n\n---\nNgười gửi: ${values.name}${values.email ? ` (${values.email})` : ''}`;
    window.location.href = `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  return (
    <div className="doc">
      <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Liên hệ' }]} />
      <header>
        <h1>Liên hệ</h1>
        <p className="doc__lead">Gửi góp ý, báo cáo tin tuyển dụng đáng ngờ hoặc hỏi về tài khoản của bạn.</p>
      </header>

      <div className="contact-layout">
        <section aria-labelledby="contact-info">
          <h2 id="contact-info">Thông tin liên hệ</h2>
          <dl className="dl">
            <div>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
              </dd>
            </div>
            {CONTACT.address && (
              <div>
                <dt>Địa chỉ</dt>
                <dd>{CONTACT.address}</dd>
              </div>
            )}
            {CONTACT.hours && (
              <div>
                <dt>Giờ làm việc</dt>
                <dd>{CONTACT.hours}</dd>
              </div>
            )}
          </dl>
          <p className="muted" style={{ marginTop: 12 }}>
            Nếu bạn gặp tin tuyển dụng yêu cầu nộp tiền hoặc có dấu hiệu lừa đảo, hãy chọn chủ đề báo cáo ở biểu mẫu và nêu đường dẫn của tin.
          </p>
        </section>

        <section aria-labelledby="contact-form">
          <h2 id="contact-form">Gửi tin nhắn</h2>
          <Form form={form} layout="vertical" onFinish={submit} initialValues={{ topic: TOPICS[0] }} requiredMark={false}>
            <Form.Item label="Họ tên" name="name" rules={[{ required: true, message: 'Vui lòng nhập họ tên' }]}>
              <Input autoComplete="name" />
            </Form.Item>
            <Form.Item label="Email của bạn" name="email" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}>
              <Input autoComplete="email" placeholder="Không bắt buộc" />
            </Form.Item>
            <Form.Item label="Chủ đề" name="topic">
              <Select options={TOPICS.map((t) => ({ value: t, label: t }))} />
            </Form.Item>
            <Form.Item
              label="Nội dung"
              name="message"
              rules={[
                { required: true, message: 'Vui lòng nhập nội dung' },
                { min: 10, message: 'Nội dung tối thiểu 10 ký tự' },
              ]}
            >
              <Input.TextArea rows={6} showCount maxLength={3000} />
            </Form.Item>
            <Button type="primary" htmlType="submit">
              Mở email để gửi
            </Button>
            <p className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
              Nút này mở ứng dụng email trên thiết bị của bạn với nội dung đã điền; thư chỉ được gửi khi bạn bấm gửi trong ứng dụng đó.
            </p>
          </Form>
        </section>
      </div>
    </div>
  );
}
