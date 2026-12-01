import { BellFilled, BellOutlined } from '@ant-design/icons';
import { App, Button } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { followCompany, unfollowCompany } from '../api/alerts';
import { getErrorMessage } from '../api/axios';
import { useAuth } from '../context/AuthContext';

// Nút Theo dõi công ty. `followed` là trạng thái ban đầu (company.followedByMe). Khách bấm thì mời đăng nhập;
// nhà tuyển dụng và quản trị viên không thấy nút.
export default function FollowCompanyButton({ companyId, followed = false, size = 'middle', block = false }) {
  const { isAuthenticated, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [value, setValue] = useState(!!followed);

  useEffect(() => setValue(!!followed), [followed]);

  const mutation = useMutation({
    mutationFn: (next) => (next ? followCompany(companyId) : unfollowCompany(companyId)),
    onSuccess: (_, next) => {
      setValue(next);
      message.success(next ? 'Đã theo dõi công ty. Bạn sẽ nhận thông báo khi công ty có tin mới.' : 'Đã bỏ theo dõi công ty');
      ['company', 'companies', 'following'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không cập nhật được việc theo dõi')),
  });

  if (isAuthenticated && role !== 'candidate') return null;

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isAuthenticated) {
      message.info('Vui lòng đăng nhập để theo dõi công ty');
      navigate('/login', { state: { from: location } });
      return;
    }
    mutation.mutate(!value);
  };

  return (
    <Button
      size={size}
      block={block}
      loading={mutation.isPending}
      onClick={onClick}
      aria-pressed={value}
      icon={value ? <BellFilled style={{ color: 'var(--c-accent)' }} /> : <BellOutlined />}
    >
      {value ? 'Đang theo dõi' : 'Theo dõi'}
    </Button>
  );
}
