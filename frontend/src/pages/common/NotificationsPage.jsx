import { CheckOutlined } from '@ant-design/icons';
import { App, Button, Pagination, Segmented } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getErrorMessage } from '../../api/axios';
import { listNotifications, markAllRead, markRead } from '../../api/notifications';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDateTime } from '../../components/jobFormat';
import { NOTIFICATION_TYPE_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';

dayjs.extend(relativeTime);

const TYPE_TONE = {
  application_status: 'plain',
  new_application: 'accent',
  job_approved: 'accent',
  job_rejected: 'danger',
  system: 'plain',
  job_alert: 'accent',
  company_new_job: 'accent',
  interview: 'accent',
  application_message: 'plain',
};

export default function NotificationsPage() {
  usePageMeta('Thông báo', undefined, { noindex: true });
  const { message } = App.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const limit = 15;

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['notifications', 'list', { filter, page }],
    queryFn: () => listNotifications({ page, limit, unreadOnly: filter === 'unread' ? true : undefined }),
    placeholderData: (prev) => prev,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
  const readOne = useMutation({
    mutationFn: markRead,
    onSuccess: refresh,
    onError: (err) => message.error(getErrorMessage(err, 'Không đánh dấu được thông báo')),
  });
  const readAll = useMutation({
    mutationFn: markAllRead,
    onSuccess: () => {
      message.success('Đã đánh dấu tất cả thông báo là đã đọc');
      refresh();
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không đánh dấu được thông báo')),
  });

  const unread = data?.meta?.unreadCount || 0;

  const open = (n) => {
    if (!n.isRead) readOne.mutate(n.id);
    if (n.link) navigate(n.link);
  };

  return (
    <div>
      <PageHeader
        title="Thông báo"
        subtitle={unread ? `Bạn có ${unread} thông báo chưa đọc` : 'Bạn đã đọc hết thông báo'}
        extra={
          <Button icon={<CheckOutlined />} disabled={!unread} loading={readAll.isPending} onClick={() => readAll.mutate()}>
            Đánh dấu tất cả đã đọc
          </Button>
        }
      />
      <div className="toolbar">
        <Segmented
          value={filter}
          onChange={(v) => {
            setFilter(v);
            setPage(1);
          }}
          options={[
            { value: 'all', label: 'Tất cả' },
            { value: 'unread', label: `Chưa đọc${unread ? ` (${unread})` : ''}` },
          ]}
        />
      </div>
      <div className="panel" style={{ opacity: isFetching && !isLoading ? 0.6 : 1 }}>
        {isLoading ? (
          <div className="panel__body" role="status" aria-label="Đang tải thông báo">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{ marginBottom: 18 }}>
                <Bone w="45%" h={14} />
                <Bone w="80%" h={12} style={{ marginTop: 8 }} />
              </div>
            ))}
          </div>
        ) : isError ? (
          <ErrorState error={error} onRetry={refetch} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={filter === 'unread' ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo nào'}
            description={filter === 'unread' ? 'Bạn đã đọc hết thông báo.' : 'Khi có đơn ứng tuyển hoặc thay đổi trạng thái, thông báo sẽ hiện ở đây.'}
          />
        ) : (
          <ul className="notif-list">
            {data.items.map((n) => (
              <li key={n.id} className={`notif-row${n.isRead ? '' : ' notif-row--unread'}`}>
                <button
                  type="button"
                  className={`notif${n.isRead ? '' : ' notif--unread'}`}
                  style={{ cursor: n.link ? 'pointer' : 'default' }}
                  onClick={() => open(n)}
                >
                  <span className="notif__dot" aria-hidden="true" />
                  <span className="notif__body">
                    <span className="notif__title">
                      {n.title}
                      <Chip tone={TYPE_TONE[n.type]}>{NOTIFICATION_TYPE_LABEL[n.type] || n.type}</Chip>
                    </span>
                    <span className="notif__msg">{n.message}</span>
                    <span className="notif__time" title={formatDateTime(n.createdAt)}>
                      {dayjs(n.createdAt).fromNow()}
                    </span>
                  </span>
                </button>
                {!n.isRead && (
                  <span className="notif-row__act">
                    <Button type="link" size="small" onClick={() => readOne.mutate(n.id)}>
                      Đã đọc
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {data && data.meta.total > data.meta.limit && (
        <Pagination
          style={{ marginTop: 16, textAlign: 'center' }}
          current={data.meta.page}
          pageSize={data.meta.limit}
          total={data.meta.total}
          showSizeChanger={false}
          onChange={setPage}
        />
      )}
    </div>
  );
}
