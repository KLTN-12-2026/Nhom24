import { FlagOutlined } from '@ant-design/icons';
import { App, Button, Form, Input, Modal, Radio } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getErrorCode, getErrorMessage } from '../api/axios';
import { reportJob } from '../api/jobs';
import { useAuth } from '../context/AuthContext';
import { REPORT_REASON, REPORT_REASON_LABEL } from '../constants';

// Nút "Báo cáo tin" ở trang chi tiết việc làm: người đã đăng nhập, mỗi người báo một tin một lần
export default function ReportJobButton({ job }) {
  const { isAuthenticated } = useAuth();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [form] = Form.useForm();
  const reason = Form.useWatch('reason', form);

  const mutation = useMutation({
    mutationFn: (values) => reportJob(job.id, { reason: values.reason, detail: values.detail?.trim() || undefined }),
    onSuccess: () => {
      message.success('Đã gửi báo cáo. Quản trị viên sẽ xem xét tin này.');
      setDone(true);
      setOpen(false);
    },
    onError: (err) => {
      if (getErrorCode(err) === 'CONFLICT') {
        setDone(true);
        setOpen(false);
      }
      message.error(getErrorMessage(err, 'Không gửi được báo cáo'));
    },
  });

  const start = () => {
    if (!isAuthenticated) {
      message.info('Hãy đăng nhập để báo cáo tin này');
      navigate('/login', { state: { from: location } });
      return;
    }
    setOpen(true);
  };

  return (
    <>
      <Button size="large" icon={<FlagOutlined />} onClick={start} disabled={done}>
        {done ? 'Đã báo cáo' : 'Báo cáo tin'}
      </Button>
      <Modal
        title="Báo cáo tin tuyển dụng"
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        okText="Gửi báo cáo"
        cancelText="Hủy"
        confirmLoading={mutation.isPending}
        destroyOnHidden
        width={480}
      >
        <p style={{ marginTop: 0 }}>
          Tin "{job.title}" có vấn đề gì? Mỗi người chỉ báo cáo một tin một lần; thông tin của bạn không gửi cho nhà tuyển dụng.
        </p>
        <Form form={form} layout="vertical" onFinish={(v) => mutation.mutate(v)} requiredMark={false} preserve={false}>
          <Form.Item name="reason" rules={[{ required: true, message: 'Vui lòng chọn lý do' }]} style={{ marginBottom: 12 }}>
            <Radio.Group className="report-reasons">
              {REPORT_REASON.map((r) => (
                <Radio key={r} value={r}>
                  {REPORT_REASON_LABEL[r]}
                </Radio>
              ))}
            </Radio.Group>
          </Form.Item>
          <Form.Item
            name="detail"
            label={reason === 'other' ? 'Mô tả vấn đề' : 'Chi tiết (không bắt buộc)'}
            rules={[
              { required: reason === 'other', whitespace: true, message: 'Vui lòng mô tả vấn đề' },
              { max: 1000, message: 'Tối đa 1000 ký tự' },
            ]}
            style={{ marginBottom: 0 }}
          >
            <Input.TextArea rows={4} showCount maxLength={1000} placeholder="Ví dụ: tin yêu cầu chuyển khoản phí hồ sơ trước khi phỏng vấn" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
