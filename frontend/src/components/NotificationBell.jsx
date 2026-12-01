import { BellOutlined } from '@ant-design/icons';
import { Badge, Button, Popover } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/vi';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listNotifications, markAllRead, markRead } from '../api/notifications';
import usePopoverFocus from '../hooks/usePopoverFocus';
import { Bone } from './Loading';

dayjs.extend(relativeTime);
dayjs.locale('vi');

const KEY = ['notifications', 'bell'];

export default function NotificationBell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const { triggerRef, popoverProps, panelProps } = usePopoverFocus(setOpen);

  const { data, isLoading, isError } = useQuery({
    queryKey: KEY,
    queryFn: () => listNotifications({ limit: 5 }),
    refetchInterval: 60000,
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const readOne = useMutation({ mutationFn: markRead, onSuccess: refresh });
  const readAll = useMutation({ mutationFn: markAllRead, onSuccess: refresh });

  const items = data?.items || [];
  const unread = data?.meta?.unreadCount || 0;

  const openItem = (n) => {
    if (!n.isRead) readOne.mutate(n.id);
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  const panel = (
    <div className="bell" role="group" aria-label="Thông báo mới nhất" {...panelProps}>
      <div className="bell__head">
        <strong>Thông báo</strong>
        <Button type="link" size="small" disabled={!unread} onClick={() => readAll.mutate()}>
          Đánh dấu đã đọc
        </Button>
      </div>
      {isLoading ? (
        <div className="bell__pad" role="status" aria-label="Đang tải thông báo">
          <Bone w="70%" h={14} />
          <Bone h={12} style={{ marginTop: 8 }} />
          <Bone w="40%" h={12} style={{ marginTop: 8 }} />
        </div>
      ) : isError ? (
        <p className="bell__pad muted">Không tải được thông báo. Thử mở lại sau ít phút.</p>
      ) : items.length === 0 ? (
        <p className="bell__pad muted">Chưa có thông báo nào. Khi có đơn ứng tuyển hoặc đổi trạng thái, bạn sẽ thấy ở đây.</p>
      ) : (
        <ul className="notif-list notif-list--compact">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" className={`notif${n.isRead ? '' : ' notif--unread'}`} onClick={() => openItem(n)}>
                <span className="notif__dot" aria-hidden="true" />
                <span className="notif__body">
                  <span className="notif__title">{n.title}</span>
                  <span className="notif__msg">{n.message}</span>
                  <span className="notif__time">{dayjs(n.createdAt).fromNow()}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="bell__foot">
        <Button
          type="link"
          onClick={() => {
            setOpen(false);
            navigate('/notifications');
          }}
        >
          Xem tất cả thông báo
        </Button>
      </div>
    </div>
  );

  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      arrow={false}
      open={open}
      onOpenChange={setOpen}
      content={panel}
      styles={{ body: { padding: 0 } }}
      {...popoverProps}
    >
      <Badge count={unread} size="small" overflowCount={99} color="var(--c-accent)">
        <Button
          ref={triggerRef}
          type="text"
          shape="circle"
          aria-label={unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
          aria-haspopup="true"
          aria-expanded={open}
          icon={<BellOutlined style={{ fontSize: 17 }} />}
        />
      </Badge>
    </Popover>
  );
}
