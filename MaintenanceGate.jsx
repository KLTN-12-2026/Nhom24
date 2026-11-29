import { Button } from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { isServerDown, lastServerCheck, probeServer, subscribeServerStatus } from '../utils/serverStatus';
import ErrorPage from './ErrorPage';

const RETRY_SECONDS = 15;

// Trang bảo trì phủ toàn màn hình khi máy chủ không trả lời. Ứng dụng bên dưới vẫn được giữ nguyên (không mất dữ liệu đang nhập)
// và được vô hiệu bằng `inert` cho trình đọc màn hình. Tự thử lại mỗi 15 giây, tự biến mất khi máy chủ trả lời.
function MaintenanceScreen() {
  const [left, setLeft] = useState(RETRY_SECONDS);
  const [busy, setBusy] = useState(false);
  const checkedAt = useSyncExternalStore(subscribeServerStatus, lastServerCheck);

  const retry = async () => {
    setBusy(true);
    await probeServer();
    setBusy(false);
    setLeft(RETRY_SECONDS);
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setLeft((n) => {
        if (n <= 1) {
          probeServer();
          return RETRY_SECONDS;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="maintenance">
      <ErrorPage
        role="status"
        code="Bảo trì"
        title="Hệ thống đang tạm thời gián đoạn"
        description={`Máy chủ chưa phản hồi. Trang sẽ tự thử lại sau ${left} giây, bạn không cần làm gì thêm. Những gì bạn đang nhập trên trang vẫn được giữ lại.`}
      >
        <Button type="primary" loading={busy} onClick={retry}>
          Thử lại ngay
        </Button>
        {checkedAt && <span className="muted">Lần kiểm tra gần nhất: {dayjs(checkedAt).format('HH:mm:ss')}</span>}
      </ErrorPage>
    </div>
  );
}

/** Bọc ứng dụng: kiểm tra /health một lần lúc mở trang và hiện trang bảo trì khi máy chủ ngừng */
export default function MaintenanceGate({ children }) {
  const down = useSyncExternalStore(subscribeServerStatus, isServerDown);
  useEffect(() => {
    probeServer();
  }, []);
  return (
    <>
      <div inert={down ? '' : undefined} aria-hidden={down || undefined}>
        {children}
      </div>
      {down && <MaintenanceScreen />}
    </>
  );
}
