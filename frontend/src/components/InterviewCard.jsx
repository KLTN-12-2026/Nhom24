import { CalendarOutlined } from '@ant-design/icons';
import { App, Button, DatePicker, Form, Input, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { getErrorMessage } from '../api/axios';
import { respondInterview } from '../api/hiring';
import {
  INTERVIEW_CONFIRMATION_LABEL,
  INTERVIEW_CONFIRMATION_LABEL_CANDIDATE,
  INTERVIEW_MODE_LABEL,
} from '../constants';
import Chip from './Chip';
import StatusDialog from './StatusDialog';

const CONFIRMATION_TONE = { pending: 'warn', confirmed: 'accent', reschedule_requested: 'warn', cancelled: 'danger' };
const REFRESH_KEYS = ['applications', 'application', 'interviews', 'notifications'];

export const formatInterviewTime = (d) => dayjs(d).format('dddd, DD/MM/YYYY [lúc] HH:mm');
const isLink = (s) => /^https?:\/\/\S+$/i.test(s || '');

/** Một dòng "nhãn: giá trị" trong thẻ lịch */
const Row = ({ label, children }) => (
  <div className="interview__row">
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

function RescheduleModal({ open, onClose, onSubmit, loading }) {
  const [form] = Form.useForm();
  return (
    <Modal
      open={open}
      title="Đề nghị đổi giờ phỏng vấn"
      okText="Gửi đề nghị"
      cancelText="Hủy"
      okButtonProps={{ loading }}
      onCancel={() => !loading && onClose()}
      onOk={() =>
        form.validateFields().then((v) => onSubmit({ response: 'reschedule', proposedAt: v.proposedAt.toISOString(), ...(v.note?.trim() && { note: v.note.trim() }) }))
      }
      destroyOnHidden
    >
      <Form form={form} layout="vertical" preserve={false} requiredMark={false}>
        <Form.Item
          name="proposedAt"
          label="Giờ bạn có thể tham dự"
          rules={[
            { required: true, message: 'Chọn giờ bạn đề nghị' },
            { validator: (_, v) => (!v || v.isAfter(dayjs()) ? Promise.resolve() : Promise.reject(new Error('Giờ đề nghị phải ở tương lai'))) },
          ]}
        >
          <DatePicker showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} placeholder="Chọn ngày và giờ" disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} />
        </Form.Item>
        <Form.Item name="note" label="Lý do (không bắt buộc)" rules={[{ max: 500, message: 'Tối đa 500 ký tự' }]}>
          <Input.TextArea rows={3} showCount maxLength={500} placeholder="Ví dụ: hôm đó em có lịch thi" />
        </Form.Item>
        <p className="form-note">Nhà tuyển dụng sẽ nhận thông báo và đặt lại lịch nếu đồng ý.</p>
      </Form>
    </Modal>
  );
}

/**
 * Thẻ lịch phỏng vấn của một đơn (CONTRACT 8.12).
 *  - `role="employer"`: xem trạng thái xác nhận của ứng viên, đặt hoặc sửa lịch;
 *  - `role="candidate"`: xác nhận hoặc đề nghị đổi giờ.
 * Đơn không phải `interview` và chưa từng có lịch thì không hiện gì.
 */
export default function InterviewCard({ application, role }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [rescheduling, setRescheduling] = useState(false);
  const i = application.interview;
  const employer = role === 'employer';
  const active = application.status === 'interview';

  const respond = useMutation({
    mutationFn: (body) => respondInterview(application.id, body),
    onSuccess: (_, body) => {
      message.success(body.response === 'confirm' ? 'Đã xác nhận tham dự phỏng vấn' : 'Đã gửi đề nghị đổi giờ cho nhà tuyển dụng');
      setRescheduling(false);
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không gửi được phản hồi'));
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
  });

  if (!i?.scheduledAt && !(employer && active)) return null;

  if (!i?.scheduledAt) {
    return (
      <>
        <p className="muted" style={{ marginTop: 0 }}>
          Đơn đang ở bước hẹn phỏng vấn nhưng chưa có lịch cụ thể. Đặt lịch để ứng viên nhận thông báo và email.
        </p>
        <Button type="primary" icon={<CalendarOutlined />} onClick={() => setDialog('interview')}>
          Đặt lịch phỏng vấn
        </Button>
        <StatusDialog application={application} target={dialog} onClose={() => setDialog(null)} />
      </>
    );
  }

  const past = dayjs(i.scheduledAt).isBefore(dayjs());
  const labels = employer ? INTERVIEW_CONFIRMATION_LABEL : INTERVIEW_CONFIRMATION_LABEL_CANDIDATE;
  const cancelled = i.confirmation === 'cancelled';
  const canRespond = !employer && active && !past && !cancelled;

  return (
    <div className="interview">
      <div className="interview__head">
        <span className="interview__when">{formatInterviewTime(i.scheduledAt)}</span>
        <Chip tone={CONFIRMATION_TONE[i.confirmation]}>{labels[i.confirmation] || i.confirmation}</Chip>
        {past && !cancelled && <Chip>Đã diễn ra</Chip>}
      </div>
      <dl className="interview__list">
        <Row label="Hình thức">
          {INTERVIEW_MODE_LABEL[i.mode]}, dự kiến {i.durationMinutes} phút
        </Row>
        <Row label={i.mode === 'online' ? 'Phòng họp' : 'Địa điểm'}>
          {i.mode === 'online' && isLink(i.location) ? (
            <a href={i.location} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere' }}>
              {i.location}
            </a>
          ) : (
            <span style={{ overflowWrap: 'anywhere' }}>{i.location}</span>
          )}
        </Row>
        {i.message && (
          <Row label="Lời nhắn">
            <span style={{ whiteSpace: 'pre-line' }}>{i.message}</span>
          </Row>
        )}
        {i.confirmation === 'reschedule_requested' && i.proposedAt && (
          <Row label={employer ? 'Ứng viên đề nghị' : 'Bạn đề nghị'}>
            <strong>{formatInterviewTime(i.proposedAt)}</strong>
            {i.responseNote && <span style={{ display: 'block', whiteSpace: 'pre-line' }}>{i.responseNote}</span>}
          </Row>
        )}
        {i.rescheduleCount > 0 && <Row label="Đã đổi lịch">{i.rescheduleCount} lần</Row>}
      </dl>

      {employer && active && (
        <div className="interview__actions">
          <Button size="small" icon={<CalendarOutlined />} onClick={() => setDialog('interview')} type={i.confirmation === 'reschedule_requested' ? 'primary' : 'default'}>
            {i.confirmation === 'reschedule_requested' ? 'Đặt lại lịch' : 'Sửa lịch'}
          </Button>
        </div>
      )}
      {canRespond && (
        <div className="interview__actions">
          {i.confirmation !== 'confirmed' && (
            <Button type="primary" size="small" loading={respond.isPending && respond.variables?.response === 'confirm'} onClick={() => respond.mutate({ response: 'confirm' })}>
              Xác nhận tham dự
            </Button>
          )}
          <Button size="small" onClick={() => setRescheduling(true)}>
            Đề nghị đổi giờ
          </Button>
        </div>
      )}
      {employer && <StatusDialog application={application} target={dialog} onClose={() => setDialog(null)} />}
      {!employer && <RescheduleModal open={rescheduling} onClose={() => setRescheduling(false)} onSubmit={respond.mutate} loading={respond.isPending} />}
    </div>
  );
}
