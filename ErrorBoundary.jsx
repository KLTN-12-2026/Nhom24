import { Button } from 'antd';
import { Component } from 'react';
import ErrorPage from './ErrorPage';

const RELOAD_FLAG = 'chunk-reload';

// Gói JS cũ không còn trên máy chủ sau khi triển khai bản mới: tải lại trang là cách sửa duy nhất
const isStaleChunk = (error) =>
  /dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError/i.test(`${error?.name} ${error?.message}`);

const safeSession = (fn) => {
  try {
    return fn(window.sessionStorage);
  } catch {
    return null;
  }
};

/**
 * Bắt mọi lỗi render của cả ứng dụng. Lỗi tải gói JS sau khi triển khai bản mới được tự tải lại đúng một lần.
 * Giao diện thay thế dùng thẻ <a> thường (tải lại cả trang) vì router có thể là nguồn gây lỗi.
 * Không ghi nội dung lỗi lên màn hình (có thể chứa dữ liệu người dùng); chi tiết chỉ ở console khi chạy dev.
 */
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    if (import.meta.env?.DEV) console.error(error);
    if (isStaleChunk(error) && !safeSession((s) => s.getItem(RELOAD_FLAG))) {
      safeSession((s) => s.setItem(RELOAD_FLAG, '1'));
      window.location.reload();
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleChunk(error);
    return (
      <main className="error-boundary">
        <ErrorPage
          code="Lỗi ứng dụng"
          title={stale ? 'Có phiên bản mới của trang web' : 'Đã xảy ra lỗi ngoài ý muốn'}
          description={
            stale
              ? 'Trang web vừa được cập nhật nên cần tải lại để tiếp tục. Dữ liệu của bạn không bị mất.'
              : 'Trang không hiển thị được. Hãy tải lại trang; nếu lỗi vẫn lặp lại, bạn có thể quay về trang chủ hoặc báo cho chúng tôi qua trang Liên hệ.'
          }
        >
          <Button
            type="primary"
            onClick={() => {
              safeSession((st) => st.removeItem(RELOAD_FLAG));
              window.location.reload();
            }}
          >
            Tải lại trang
          </Button>
          <Button href="/">Về trang chủ</Button>
          <Button href="/contact">Liên hệ</Button>
        </ErrorPage>
      </main>
    );
  }
}
