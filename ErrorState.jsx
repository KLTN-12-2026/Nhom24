import { Button } from 'antd';
import { getErrorMessage } from '../api/axios';

// Nhận `error` (lỗi axios) hoặc `message`; có `onRetry` thì hiện nút thử lại; `children` là hành động thêm.
// `headingLevel` (1-6) đổi tiêu đề thành thẻ heading, dùng khi trạng thái này là nội dung chính của trang (ví dụ "không tìm thấy").
export default function ErrorState({ error, message, onRetry, title = 'Không tải được dữ liệu', headingLevel, children }) {
  const text = message || (error ? getErrorMessage(error) : '');
  const Title = headingLevel ? `h${headingLevel}` : 'p';
  return (
    <div className="state state--boxed" role="alert">
      <Title className="state__title">{title}</Title>
      {text && <p className="state__text">{text}</p>}
      {(onRetry || children) && (
        <div className="state__actions">
          {onRetry && <Button onClick={onRetry}>Thử lại</Button>}
          {children}
        </div>
      )}
    </div>
  );
}
