import { HeartFilled, HeartOutlined } from '@ant-design/icons';
import { App, Button } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { saveJob, unsaveJob } from '../api/candidates';
import { getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';

// Nút Lưu tin. `saved` là trạng thái ban đầu (job.savedByMe hoặc tra từ hồ sơ). Employer/admin không thấy nút.
export default function SaveJobButton({ jobId, saved = false, showText = false, size = 'middle', type = 'text' }) {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [value, setValue] = useState(!!saved);

  useEffect(() => setValue(!!saved), [saved]);

  const mutation = useMutation({
    mutationFn: (next) => (next ? saveJob(jobId) : unsaveJob(jobId)),
    onSuccess: (_, next) => {
      setValue(next);
      message.success(next ? 'Đã lưu tin' : 'Đã bỏ lưu tin');
      ['jobs', 'job', 'saved', 'company', 'profile', 'recommendations'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không lưu được tin')),
  });

  if (isAuthenticated && role !== 'candidate') return null;

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      message.info('Vui lòng đăng nhập để lưu tin');
      navigate('/login', { state: { from: location } });
      return;
    }
    mutation.mutate(!value);
  };

  return (
    <Button
      type={type}
      size={size}
      loading={mutation.isPending}
      onClick={onClick}
      aria-label={value ? 'Bỏ lưu tin' : 'Lưu tin'}
      icon={value ? <HeartFilled style={{ color: 'var(--c-accent)' }} /> : <HeartOutlined />}
    >
      {showText ? (value ? 'Đã lưu' : 'Lưu tin') : null}
    </Button>
  );
}
