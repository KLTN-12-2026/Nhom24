import { SwapOutlined } from '@ant-design/icons';
import { Button, Dropdown } from 'antd';
import { useState } from 'react';
import { EMPLOYER_APPLICATION_TRANSITIONS, EMPLOYER_STATUS_LABEL } from '../constants';
import StatusDialog from './StatusDialog';

/**
 * Nút đổi trạng thái đơn (employer). Chỉ liệt kê chuyển hợp lệ theo CONTRACT 5.4; mỗi lựa chọn mở hộp thoại
 * tương ứng (lịch phỏng vấn, lý do từ chối, ghi chú). Đơn ở trạng thái cuối thì không hiện nút.
 */
export default function StatusChangeButton({ application, size = 'small', onChanged, compact = false }) {
  const [target, setTarget] = useState(null);
  const next = EMPLOYER_APPLICATION_TRANSITIONS[application.status] || [];
  if (next.length === 0) return null;

  return (
    <>
      <Dropdown
        trigger={['click']}
        menu={{
          items: next.map((s) => ({ key: s, label: EMPLOYER_STATUS_LABEL[s], danger: s === 'rejected' })),
          onClick: ({ key }) => setTarget(key),
        }}
      >
        <Button size={size} icon={<SwapOutlined />} aria-label="Đổi trạng thái" title="Đổi trạng thái">
          {compact ? null : 'Đổi trạng thái'}
        </Button>
      </Dropdown>
      <StatusDialog application={application} target={target} onClose={() => setTarget(null)} onChanged={onChanged} />
    </>
  );
}
