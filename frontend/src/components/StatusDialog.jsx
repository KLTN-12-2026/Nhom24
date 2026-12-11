import { App, DatePicker, Form, Input, InputNumber, Modal, Radio } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { updateApplicationStatus } from '../api/applications';
import { getErrorMessage } from '../api/axios';
import { setInterview } from '../api/hiring';
import { EMPLOYER_STATUS_LABEL, INTERVIEW_MODE_LABEL } from '../constants';
import TemplatePicker from './TemplatePicker';

const REFRESH_KEYS = ['employer-applications', 'application', 'employer-dashboard', 'interviews', 'notifications'];

const TITLES = {
  interview: 'Hẹn phỏng vấn',
  rejected: 'Từ chối hồ sơ',
  offered: 'Gửi đề nghị làm việc',
  hired: 'Xác nhận đã nhận',
};

const HINTS = {
  offered: 'Ứng viên sẽ nhận thông báo. Hãy gửi chi tiết lương và ngày bắt đầu trong phần tin nhắn của hồ sơ.',
  hired: 'Ứng viên sẽ nhận thông báo trúng tuyển. Đây là bước cuối, không chuyển ngược lại được.',
  rejected: 'Đây là bước cuối, không chuyển ngược lại được. Lý do dưới đây sẽ gửi cho ứng viên.',
};

const NOTE_RULES = [{ max: 2000, message: 'Ghi chú tối đa 2000 ký tự' }];

/**
 * Hộp thoại đổi trạng thái đơn của nhà tuyển dụng (CONTRACT 5.4, 8.5, 8.12):
 *  - `interview`: nhập thời gian, hình thức, địa điểm hoặc link, lời nhắn; đơn đang ở `interview` thì là sửa lịch (PUT);
 *  - `rejected`: lý do ngắn gửi ứng viên (tùy chọn, có mẫu);
 *  - còn lại: xác nhận kèm ghi chú nội bộ (ứng viên không thấy).
 * `target` rỗng thì đóng.
 */
export default function StatusDialog({ application, target, onClose, onChanged }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const editing = target === 'interview' && application?.status === 'interview';
  const open = Boolean(target && application);

  // Giá trị ban đầu tính theo đơn và bước đích; Form được dựng lại (key) mỗi lần mở nên luôn nhận đúng giá trị này
  const initialValues = useMemo(() => {
    if (!open) return {};
    const i = application.interview;
    return target === 'interview'
      ? {
          scheduledAt: i?.scheduledAt && dayjs(i.scheduledAt).isAfter(dayjs()) ? dayjs(i.scheduledAt) : undefined,
          durationMinutes: i?.durationMinutes ?? 60,
          mode: i?.mode ?? 'onsite',
          location: i?.location ?? '',
          message: i?.message ?? '',
        }
      : { employerNote: application.employerNote || '' };
  }, [open, target, application]);

  const mutation = useMutation({
    mutationFn: ({ values }) => {
      if (target === 'interview') {
        const interview = {
          scheduledAt: values.scheduledAt.toISOString(),
          durationMinutes: values.durationMinutes,
          mode: values.mode,
          location: values.location.trim(),
          ...(values.message?.trim() && { message: values.message.trim() }),
        };
        return editing
          ? setInterview(application.id, interview)
          : updateApplicationStatus(application.id, {
              status: 'interview',
              interview,
              ...(values.employerNote?.trim() && { employerNote: values.employerNote.trim() }),
            });
      }
      return updateApplicationStatus(application.id, {
        status: target,
        ...(target === 'rejected' && values.rejectionReason?.trim() && { rejectionReason: values.rejectionReason.trim() }),
        ...(values.employerNote?.trim() && { employerNote: values.employerNote.trim() }),
      });
    },
    onSuccess: (data) => {
      message.success(editing ? 'Đã cập nhật lịch phỏng vấn và báo cho ứng viên' : `Đã chuyển đơn sang "${EMPLOYER_STATUS_LABEL[data.status]}"`);
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      onChanged?.(data);
      onClose();
    },
    onError: (err) => {
      message.error(getErrorMessage(err, 'Không đổi được trạng thái đơn'));
      REFRESH_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
  });

  if (!open) return null;

  return (
    <Modal
      open
      title={editing ? 'Sửa lịch phỏng vấn' : TITLES[target] || `Chuyển sang "${EMPLOYER_STATUS_LABEL[target]}"`}
      okText={target === 'interview' ? (editing ? 'Lưu và báo ứng viên' : 'Hẹn phỏng vấn') : 'Xác nhận'}
      cancelText="Hủy"
      okButtonProps={{ danger: target === 'rejected', loading: mutation.isPending }}
      onCancel={() => !mutation.isPending && onClose()}
      onOk={() => form.validateFields().then((values) => mutation.mutate({ values }))}
      destroyOnHidden
      width={560}
      centered
      styles={{ body: { maxHeight: 'calc(100vh - 200px)', overflowY: 'auto', paddingRight: 4 } }}
    >
      <Form key={`${application.id}-${target}`} form={form} layout="vertical" preserve={false} requiredMark={false} initialValues={initialValues}>
        {HINTS[target] && <p className="form-note" style={{ marginTop: 0 }}>{HINTS[target]}</p>}

        {target === 'interview' && (
          <>
            <Form.Item
              name="scheduledAt"
              label="Thời gian phỏng vấn"
              rules={[
                { required: true, message: 'Chọn thời gian phỏng vấn' },
                { validator: (_, v) => (!v || v.isAfter(dayjs()) ? Promise.resolve() : Promise.reject(new Error('Thời gian phải ở tương lai'))) },
              ]}
            >
              <DatePicker
                showTime={{ format: 'HH:mm', minuteStep: 5 }}
                format="DD/MM/YYYY HH:mm"
                placeholder="Chọn ngày và giờ"
                style={{ width: '100%' }}
                disabledDate={(d) => d.isBefore(dayjs().startOf('day'))}
              />
            </Form.Item>
            <div className="form-row-2">
              <Form.Item name="durationMinutes" label="Thời lượng (phút)" rules={[{ required: true, message: 'Nhập thời lượng' }]}>
                <InputNumber min={15} max={480} step={15} style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item name="mode" label="Hình thức" rules={[{ required: true }]}>
                <Radio.Group optionType="button" buttonStyle="solid" options={Object.entries(INTERVIEW_MODE_LABEL).map(([value, label]) => ({ value, label }))} />
              </Form.Item>
            </div>
            <Form.Item noStyle shouldUpdate={(a, b) => a.mode !== b.mode}>
              {({ getFieldValue }) => {
                const online = getFieldValue('mode') === 'online';
                return (
                  <Form.Item
                    name="location"
                    label={online ? 'Đường dẫn phòng họp' : 'Địa điểm'}
                    rules={[
                      { required: true, whitespace: true, message: online ? 'Nhập đường dẫn phòng họp' : 'Nhập địa điểm' },
                      ...(online ? [{ pattern: /^https?:\/\/\S+$/i, message: 'Đường dẫn phải bắt đầu bằng http:// hoặc https://' }] : []),
                      { max: 300, message: 'Tối đa 300 ký tự' },
                    ]}
                  >
                    <Input placeholder={online ? 'https://meet.google.com/...' : 'Số nhà, đường, quận; tầng, phòng'} />
                  </Form.Item>
                );
              }}
            </Form.Item>
            <Form.Item
              label={
                <span className="field-label-row">
                  Lời nhắn cho ứng viên
                  <TemplatePicker applicationId={application.id} purposes={['interview']} onPick={(body) => form.setFieldValue('message', body)} />
                </span>
              }
              name="message"
              rules={[{ max: 1000, message: 'Lời nhắn tối đa 1000 ký tự' }]}
            >
              <Input.TextArea rows={3} showCount maxLength={1000} placeholder="Ví dụ: mang theo CCCD, đến sớm 10 phút" />
            </Form.Item>
            <p className="form-note">Ứng viên nhận thông báo trong ứng dụng và email, rồi xác nhận hoặc đề nghị đổi giờ.</p>
          </>
        )}

        {target === 'rejected' && (
          <Form.Item
            label={
              <span className="field-label-row">
                Lý do gửi cho ứng viên (không bắt buộc)
                <TemplatePicker applicationId={application.id} purposes={['reject']} onPick={(body) => form.setFieldValue('rejectionReason', body)} />
              </span>
            }
            name="rejectionReason"
            rules={[{ max: 500, message: 'Lý do tối đa 500 ký tự' }]}
          >
            <Input.TextArea rows={4} showCount maxLength={500} placeholder="Ví dụ: vị trí này cần ít nhất 1 năm kinh nghiệm React" />
          </Form.Item>
        )}

        {!editing && (
          <Form.Item name="employerNote" label="Ghi chú nội bộ (ứng viên không thấy)" rules={NOTE_RULES}>
            <Input.TextArea rows={2} showCount maxLength={2000} placeholder="Ghi chú riêng cho đội tuyển dụng" />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
