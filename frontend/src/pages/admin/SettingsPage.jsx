import { App, Alert, Button, Card, Form, InputNumber, Popconfirm, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { getModerationSettings, updateModerationSettings } from '../../api/admin';
import { getErrorMessage } from '../../api/axios';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDateTime } from '../../components/jobFormat';
import usePageMeta from '../../hooks/usePageMeta';

const FIELDS = [
  {
    name: 'maxViolations',
    label: 'Số vi phạm tối đa còn được tự đăng',
    help: 'Công ty có nhiều tin bị từ chối hoặc bị gỡ hơn số này trong cửa sổ bên dưới thì mọi tin phải duyệt tay. Đặt 0 nếu một lần vi phạm là đủ.',
    min: 0,
    max: 20,
  },
  {
    name: 'violationDays',
    label: 'Cửa sổ tính vi phạm (ngày)',
    help: 'Chỉ đếm các tin bị từ chối hoặc gỡ trong chừng này ngày gần nhất.',
    min: 1,
    max: 365,
  },
  {
    name: 'reportThreshold',
    label: 'Số người báo cáo để đưa tin về chờ duyệt',
    help: 'Tin đang đăng bị chừng này người dùng khác nhau (đã xác minh email) báo cáo thì tự về chờ duyệt và báo cho quản trị viên.',
    min: 1,
    max: 50,
  },
  {
    name: 'similarity',
    label: 'Ngưỡng gần trùng với tin khác (0,5 đến 1)',
    help: 'Nội dung giống tin khác trong 7 ngày từ mức này trở lên thì gắn dấu hiệu "Gần trùng tin khác".',
    min: 0.5,
    max: 1,
    step: 0.05,
  },
];

export default function AdminSettingsPage() {
  usePageMeta('Cài đặt đăng tin');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['admin-moderation-settings'], queryFn: getModerationSettings });

  useEffect(() => {
    if (data) form.setFieldsValue(data);
  }, [data, form]);

  const save = useMutation({
    mutationFn: updateModerationSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(['admin-moderation-settings'], next);
      message.success('Đã lưu cài đặt');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không lưu được cài đặt, vui lòng thử lại')),
  });

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  return (
    <div>
      <PageHeader
        title="Cài đặt đăng tin"
        subtitle="Công ty đã xác minh được đăng tin ngay nếu tin qua bộ kiểm tra tự động; công ty khác vẫn chờ quản trị viên duyệt"
      />
      <Card title="Công tắc tự đăng toàn hệ thống">
        <div className="ai-switch">
          <div>
            <strong id="auto-publish-label">{data.enabled ? 'Tự đăng đang bật' : 'Tự đăng đang tắt: mọi tin đều chờ duyệt'}</strong>
            <p className="muted ai-switch__hint">
              Khi tắt, công ty đã xác minh cũng phải chờ duyệt tay. Tin đang hiển thị giữ nguyên. Giá trị mặc định lấy từ biến môi trường{' '}
              <code>AUTO_PUBLISH_VERIFIED</code> ({data.defaults.enabled ? 'bật' : 'tắt'}).
            </p>
          </div>
          <Switch
            aria-labelledby="auto-publish-label"
            checked={data.enabled}
            loading={save.isPending}
            checkedChildren="Bật"
            unCheckedChildren="Tắt"
            onChange={(enabled) => save.mutate({ enabled })}
          />
        </div>
      </Card>

      <Card title="Ngưỡng" className="gap-top">
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Lý do chờ duyệt chi tiết và dấu hiệu tự động chỉ hiển thị ở đây và trang Duyệt tin. Nhà tuyển dụng chỉ thấy thông báo chung."
        />
        <Form form={form} layout="vertical" onFinish={({ maxViolations, violationDays, reportThreshold, similarity }) => save.mutate({ maxViolations, violationDays, reportThreshold, similarity })}>
          {FIELDS.map((f) => (
            <Form.Item
              key={f.name}
              name={f.name}
              label={f.label}
              extra={`${f.help} Mặc định: ${data.defaults[f.name]}${data.overridden.includes(f.name) ? ' (đang dùng giá trị khác)' : ''}.`}
              rules={[{ required: true, message: 'Vui lòng nhập giá trị' }]}
            >
              <InputNumber min={f.min} max={f.max} step={f.step || 1} precision={f.step ? 2 : 0} style={{ width: 160 }} />
            </Form.Item>
          ))}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <Button type="primary" htmlType="submit" loading={save.isPending}>
              Lưu ngưỡng
            </Button>
            <Popconfirm
              title="Về giá trị mặc định?"
              description="Xóa mọi giá trị admin đã đặt và dùng lại biến môi trường."
              okText="Về mặc định"
              cancelText="Hủy"
              onConfirm={() => save.mutate({ reset: true })}
            >
              <Button disabled={save.isPending || !data.overridden.length}>Về mặc định</Button>
            </Popconfirm>
            {data.updatedAt && <span className="muted">Cập nhật lần cuối {formatDateTime(data.updatedAt)}</span>}
          </div>
        </Form>
      </Card>
    </div>
  );
}
