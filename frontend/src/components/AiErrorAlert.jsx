import { Alert, Button } from 'antd';
import { Link } from 'react-router-dom';
import { getErrorCode, getErrorDetails, getErrorMessage } from '../api/axios';

// Lỗi của công cụ AI, báo bằng tiếng Việt ngay tại chỗ, không chặn phần còn lại của trang
export default function AiErrorAlert({ error, style }) {
  if (!error) return null;
  const code = getErrorCode(error);
  const reason = getErrorDetails(error).find((d) => d.field === 'reason')?.message;

  if (code === 'CV_REQUIRED') {
    return (
      <Alert
        style={style}
        type="info"
        message="Hãy tải lên CV hoặc hoàn thiện hồ sơ để dùng công cụ AI"
        action={
          <Link to="/candidate/profile">
            <Button size="small">Cập nhật hồ sơ</Button>
          </Link>
        }
      />
    );
  }
  // v1.25: hết lượt miễn phí và không đủ điểm
  if (code === 'INSUFFICIENT_POINTS') {
    const need = getErrorDetails(error).find((d) => d.field === 'required')?.message;
    const have = getErrorDetails(error).find((d) => d.field === 'balance')?.message;
    return (
      <Alert
        style={style}
        type="warning"
        message="Bạn đã hết lượt miễn phí và không đủ điểm"
        description={need && have ? `Lượt này cần ${need} điểm, ví của bạn còn ${have} điểm. Nạp thêm điểm để tiếp tục; kết quả đã lưu vẫn xem lại miễn phí.` : getErrorMessage(error)}
        action={
          <Link to="/candidate/wallet">
            <Button size="small" type="primary">
              Nạp điểm
            </Button>
          </Link>
        }
      />
    );
  }
  if (code === 'CONFLICT') {
    return <Alert style={style} type="info" message="Yêu cầu này đang được xử lý" description={getErrorMessage(error)} />;
  }
  if (code === 'RATE_LIMITED') {
    return (
      <Alert
        style={style}
        type="warning"
        message={reason === 'daily_limit' ? 'Bạn đã dùng hết lượt AI hôm nay' : 'Bạn thao tác quá nhanh'}
        description={getErrorMessage(error)}
      />
    );
  }
  if (code === 'AI_UNAVAILABLE') {
    return <Alert style={style} type="warning" message="Dịch vụ AI tạm thời không khả dụng" description={getErrorMessage(error)} />;
  }
  return <Alert style={style} type="error" message={getErrorMessage(error)} />;
}
