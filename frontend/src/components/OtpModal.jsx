import { Modal } from 'antd';
import PhoneVerifyBox from './PhoneVerifyBox';

// Hộp thoại xác minh số điện thoại (khi backend trả PHONE_NOT_VERIFIED / PHONE_REQUIRED)
export default function OtpModal({ open, onClose, onVerified, reason }) {
  return (
    <Modal title="Xác minh số điện thoại" open={open} onCancel={onClose} footer={null} destroyOnHidden width={440}>
      <p style={{ marginTop: 0 }}>{reason || 'Hãy xác minh số điện thoại bằng mã OTP để tiếp tục.'}</p>
      <PhoneVerifyBox
        onVerified={() => {
          onVerified?.();
          onClose();
        }}
      />
    </Modal>
  );
}
