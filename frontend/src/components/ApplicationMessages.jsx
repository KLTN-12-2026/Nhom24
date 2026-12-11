import { ReloadOutlined, SendOutlined } from '@ant-design/icons';
import { Alert, App, Button, Input } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getErrorMessage } from '../api/axios';
import { listMessages, markMessagesRead, sendMessage } from '../api/hiring';
import { MESSAGE_MAX } from '../constants';
import ErrorState from './ErrorState';
import { Bone } from './Loading';
import TemplatePicker from './TemplatePicker';
import { formatDateTimeShort, formatTime } from './jobFormat';

const PAGE = 50;
const LIST_KEYS = ['applications', 'employer-applications', 'application', 'notifications'];

const timeText = (d) => formatDateTimeShort(d);

/**
 * Luồng tin nhắn giữa nhà tuyển dụng và ứng viên trong một hồ sơ (CONTRACT 8.12). Không realtime:
 * bấm "Làm mới" hoặc gửi tin để cập nhật. Mở luồng thì đánh dấu đã đọc tin của bên kia.
 */
export default function ApplicationMessages({ applicationId, role }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const [older, setOlder] = useState([]); // các tin cũ hơn trang mới nhất, đã tải thêm
  const [olderHasMore, setOlderHasMore] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const endRef = useRef(null);
  const markedRef = useRef(0);

  const thread = useQuery({
    queryKey: ['messages', applicationId],
    queryFn: () => listMessages(applicationId, { limit: PAGE }),
    staleTime: 0,
  });

  const refreshOutside = () => LIST_KEYS.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));

  const read = useMutation({
    mutationFn: () => markMessagesRead(applicationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', applicationId] });
      refreshOutside();
    },
  });
  const unread = thread.data?.meta.unreadCount ?? 0;
  useEffect(() => {
    // Mỗi mốc số tin chưa đọc chỉ đánh dấu một lần, tránh vòng lặp khi request lỗi
    if (unread > 0 && markedRef.current !== unread && !read.isPending) {
      markedRef.current = unread;
      read.mutate();
    }
  }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useMutation({
    mutationFn: (body) => sendMessage(applicationId, body),
    onSuccess: () => {
      setDraft('');
      queryClient.invalidateQueries({ queryKey: ['messages', applicationId] });
      refreshOutside();
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không gửi được tin nhắn')),
  });

  const items = useMemo(() => {
    const latest = thread.data?.items ?? [];
    const seen = new Set(latest.map((m) => m.id));
    return [...older.filter((m) => !seen.has(m.id)), ...latest];
  }, [older, thread.data]);

  const messageCount = items.length;
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [messageCount]);

  const hasMore = olderHasMore ?? thread.data?.meta.hasMore ?? false;
  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      const page = await listMessages(applicationId, { limit: PAGE, before: items[0].id });
      setOlder((prev) => [...page.items, ...prev]);
      setOlderHasMore(page.meta.hasMore);
    } catch (err) {
      message.error(getErrorMessage(err, 'Không tải được tin cũ hơn'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const submit = () => {
    const body = draft.trim();
    if (body && !send.isPending) send.mutate(body);
  };

  if (thread.isLoading) {
    return (
      <div role="status" aria-label="Đang tải tin nhắn">
        <Bone h={14} w="60%" />
        <Bone h={14} w="40%" style={{ marginTop: 10 }} />
      </div>
    );
  }
  if (thread.isError) return <ErrorState error={thread.error} onRetry={thread.refetch} />;

  const { canSend } = thread.data.meta;
  const employerReplied = items.some((m) => m.senderRole === 'employer');
  const candidateLocked = role === 'candidate' && !employerReplied;
  const counterpart = role === 'employer' ? 'ứng viên' : 'nhà tuyển dụng';

  return (
    <div className="chat">
      <div className="chat__bar">
        <span className="muted">
          {thread.data.meta.total ? `${thread.data.meta.total} tin nhắn` : 'Chưa có tin nhắn'}
          {thread.dataUpdatedAt ? ` · cập nhật ${formatTime(thread.dataUpdatedAt)}` : ''}
        </span>
        <Button size="small" icon={<ReloadOutlined />} loading={thread.isFetching} onClick={() => thread.refetch()}>
          Làm mới
        </Button>
      </div>

      <div className="chat__list" role="log" aria-label="Tin nhắn trong hồ sơ">
        {hasMore && (
          <Button size="small" type="link" loading={loadingOlder} onClick={loadOlder} className="chat__older">
            Xem tin cũ hơn
          </Button>
        )}
        {items.length === 0 && (
          <p className="muted chat__empty">
            {role === 'employer'
              ? 'Chưa có trao đổi nào. Bạn có thể gửi lời chào hoặc dùng một mẫu có sẵn.'
              : 'Chưa có trao đổi nào. Bạn có thể nhắn cho nhà tuyển dụng về hồ sơ này.'}
          </p>
        )}
        {items.map((m) => (
          <div key={m.id} className={`chat__msg${m.mine ? ' chat__msg--mine' : ''}`}>
            <div className="chat__bubble">{m.body}</div>
            <span className="chat__meta">
              {m.mine ? 'Bạn' : role === 'employer' ? 'Ứng viên' : 'Nhà tuyển dụng'} · {timeText(m.createdAt)}
              {m.mine && (m.readAt ? ' · đã xem' : '')}
            </span>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {canSend ? (
        <div className="chat__composer">
          {candidateLocked && (
            <Alert
              type="info"
              showIcon={false}
              style={{ marginBottom: 8 }}
              message="Nhà tuyển dụng chưa trả lời. Tin nhắn chưa gửi được đường dẫn, email hoặc số điện thoại, và tối đa vài tin cho tới khi họ phản hồi."
            />
          )}
          <Input.TextArea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
            maxLength={MESSAGE_MAX}
            showCount
            placeholder={`Nhắn cho ${counterpart}`}
            aria-label={`Soạn tin nhắn cho ${counterpart}`}
            onPressEnter={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="chat__actions">
            {role === 'employer' ? (
              <TemplatePicker applicationId={applicationId} onPick={(body) => setDraft(body)} />
            ) : (
              <span />
            )}
            <Button type="primary" icon={<SendOutlined />} disabled={!draft.trim()} loading={send.isPending} onClick={submit}>
              Gửi
            </Button>
          </div>
        </div>
      ) : (
        <p className="muted chat__closed">Cuộc trao đổi đã đóng vì đơn đã bị từ chối hoặc đã được rút. Bạn vẫn xem lại được các tin cũ.</p>
      )}
    </div>
  );
}
