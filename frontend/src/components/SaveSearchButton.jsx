import { BellOutlined } from '@ant-design/icons';
import { Alert, App, Button, Form, Input, Modal, Radio } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createSavedSearch } from '../api/alerts';
import { getErrorCode, getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { FREQUENCY_OPTIONS } from '../utils/savedSearch';
import Chip, { ChipList } from './Chip';

const NAME_MAX = 80;

/**
 * Nút "Lưu tìm kiếm" ở danh sách việc làm. `filters` là bộ lọc gửi lên API (đã bỏ trường rỗng), `labels` là nhãn hiển thị
 * của các bộ lọc đó, `ignored` là nhãn các bộ lọc đang chọn nhưng chưa lưu được (kỹ năng, kinh nghiệm, ngày đăng).
 */
export default function SaveSearchButton({ filters, labels, ignored = [], type = 'default' }) {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [error, setError] = useState(null);
  const [initial, setInitial] = useState({ name: '', frequency: 'instant' });

  const mutation = useMutation({
    mutationFn: createSavedSearch,
    onSuccess: (saved) => {
      setOpen(false);
      queryClient.invalidateQueries({ queryKey: ['saved-searches'] });
      message.success(saved.frequency === 'off' ? 'Đã lưu tìm kiếm (thông báo đang tắt)' : 'Đã lưu tìm kiếm. Bạn sẽ nhận thông báo khi có tin mới khớp.');
    },
    onError: (err) => setError({ code: getErrorCode(err), text: getErrorMessage(err, 'Không lưu được tìm kiếm') }),
  });

  if (isAuthenticated && role !== 'candidate') return null;

  const openModal = () => {
    if (!isAuthenticated) {
      message.info('Vui lòng đăng nhập để lưu tìm kiếm và nhận thông báo việc mới');
      navigate('/login', { state: { from: location } });
      return;
    }
    setError(null);
    setInitial({ name: labels.slice(0, 3).join(', ').slice(0, NAME_MAX), frequency: 'instant' });
    setOpen(true);
  };

  const hasFilters = Object.keys(filters).length > 0;

  return (
    <>
      <Button type={type} icon={<BellOutlined />} onClick={openModal}>
        Lưu tìm kiếm
      </Button>
      <Modal
        title="Lưu tìm kiếm và báo việc mới"
        open={open}
        onCancel={() => setOpen(false)}
        okText="Lưu tìm kiếm"
        cancelText="Hủy"
        okButtonProps={{ disabled: !hasFilters, loading: mutation.isPending }}
        onOk={() => form.submit()}
        destroyOnHidden
        width="min(520px, calc(100vw - 32px))"
      >
        <p className="muted" style={{ marginTop: 0 }}>
          Khi có tin mới được duyệt khớp bộ lọc dưới đây, bạn sẽ nhận thông báo trên chuông và qua email.
        </p>
        {hasFilters ? (
          <ChipList>
            {labels.map((l) => (
              <Chip key={l} tone="accent">
                {l}
              </Chip>
            ))}
          </ChipList>
        ) : (
          <Alert type="warning" showIcon message="Hãy chọn từ khóa, thành phố, ngành, cấp bậc, hình thức hoặc mức lương để lưu tìm kiếm." />
        )}
        {ignored.length > 0 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Chưa lưu được: {ignored.join(', ')}.
          </p>
        )}
        {error && (
          <Alert
            type="error"
            showIcon
            style={{ marginTop: 12 }}
            message={error.text}
            description={error.code === 'CONFLICT' ? <Link to="/candidate/saved-searches">Quản lý tìm kiếm đã lưu</Link> : undefined}
          />
        )}
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={initial}
          style={{ marginTop: 16 }}
          onFinish={(v) => {
            setError(null);
            mutation.mutate({ name: v.name.trim(), frequency: v.frequency, filters });
          }}
        >
          <Form.Item
            label="Tên tìm kiếm"
            name="name"
            rules={[{ required: true, whitespace: true, message: 'Vui lòng đặt tên' }, { max: NAME_MAX, message: `Tối đa ${NAME_MAX} ký tự` }]}
          >
            <Input maxLength={NAME_MAX} placeholder="Ví dụ: Backend tại TP. Hồ Chí Minh" />
          </Form.Item>
          <Form.Item label="Tần suất thông báo" name="frequency" style={{ marginBottom: 0 }}>
            <Radio.Group className="check-stack" options={FREQUENCY_OPTIONS} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
