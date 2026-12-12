import { Alert, App, Button, Card, Form, Input, Popconfirm, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getNotificationSettings, updateNotificationSettings } from '../../api/alerts';
import { changePassword, getAccount } from '../../api/auth';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import ErrorState from '../../components/ErrorState';
import OtpModal from '../../components/OtpModal';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import PasswordStrength from '../../components/PasswordStrength';
import { ROLE_LABEL } from '../../constants';
import { useAuth } from '../../context/AuthContext';
import usePageMeta from '../../hooks/usePageMeta';
import { confirmRule, passwordRules } from '../../utils/password';
import PrivacyCards from './PrivacyCards';

// tone: ok (teal) | warn (cần chú ý) | trung tính khi bỏ trống
const Tag = ({ tone, children }) => <span className={`account__tag${tone ? ` account__tag--${tone}` : ''}`}>{children}</span>;

function Row({ label, children }) {
  return (
    <div className="account__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Đổi mật khẩu (đã có mật khẩu) hoặc đặt mật khẩu lần đầu (tài khoản chỉ có Google)
function PasswordCard({ account }) {
  const { message } = App.useApp();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const newPassword = Form.useWatch('newPassword', form);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const hasPassword = account.loginMethods.password;
  const needReauth = !hasPassword && !account.recentLogin;

  const onFinish = async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      await changePassword({
        ...(hasPassword && { currentPassword: values.currentPassword }),
        newPassword: values.newPassword,
      });
      // Backend thu hồi mọi refresh token nên phải đăng nhập lại
      message.success(hasPassword ? 'Đổi mật khẩu thành công, vui lòng đăng nhập lại' : 'Đặt mật khẩu thành công, vui lòng đăng nhập lại');
      await logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(
        getErrorCode(err) === 'REAUTH_REQUIRED'
          ? 'Phiên đăng nhập của bạn đã cũ. Hãy đăng xuất, đăng nhập lại bằng Google rồi đặt mật khẩu ngay.'
          : getErrorMessage(err, hasPassword ? 'Đổi mật khẩu thất bại' : 'Đặt mật khẩu thất bại'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <h2 className="account__section-title" id="mat-khau">
        {hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu'}
      </h2>
      <p className="account__section-sub">
        {hasPassword
          ? 'Sau khi đổi, mọi thiết bị đang đăng nhập sẽ bị đăng xuất.'
          : 'Tài khoản của bạn đang đăng nhập bằng Google. Đặt mật khẩu để có thể đăng nhập bằng email và mật khẩu.'}
      </p>
      {needReauth && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Cần đăng nhập lại để đặt mật khẩu"
          description={
            <>
              Vì lý do bảo mật, bạn chỉ đặt được mật khẩu trong {account.recentLoginMinutes} phút sau khi đăng nhập. Hãy đăng xuất rồi
              đăng nhập lại bằng Google, hoặc <Link to="/forgot-password" state={{ email: account.user.email }}>nhận đường dẫn đặt mật khẩu qua email</Link>.
            </>
          }
        />
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" onFinish={onFinish} requiredMark={false} className="account__form">
        {hasPassword && (
          <Form.Item label="Mật khẩu hiện tại" name="currentPassword" rules={[{ required: true, message: 'Vui lòng nhập mật khẩu hiện tại' }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
        )}
        <Form.Item
          label={hasPassword ? 'Mật khẩu mới' : 'Mật khẩu'}
          name="newPassword"
          hasFeedback
          dependencies={hasPassword ? ['currentPassword'] : []}
          rules={[
            ...passwordRules,
            ({ getFieldValue }) => ({
              validator: (_, v) =>
                !v || !hasPassword || getFieldValue('currentPassword') !== v
                  ? Promise.resolve()
                  : Promise.reject(new Error('Mật khẩu mới phải khác mật khẩu hiện tại')),
            }),
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <PasswordStrength value={newPassword} />
        <Form.Item label="Nhập lại mật khẩu" name="confirm" dependencies={['newPassword']} hasFeedback rules={confirmRule('newPassword')}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <div className="account__actions">
          <Button type="primary" htmlType="submit" loading={submitting} disabled={needReauth}>
            {hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu'}
          </Button>
          {hasPassword && (
            <Link to="/forgot-password" state={{ email: account.user.email }}>
              Quên mật khẩu hiện tại?
            </Link>
          )}
        </div>
      </Form>
    </Card>
  );
}

// v1.19: bốn công tắc thông báo việc làm. Chỉ ứng viên có tìm kiếm đã lưu và công ty theo dõi nên chỉ hiện cho ứng viên.
const NOTIFICATION_SWITCHES = [
  { key: 'inApp', label: 'Thông báo trên chuông', hint: 'Hiện trong ứng dụng khi có tin mới khớp.' },
  { key: 'email', label: 'Email', hint: 'Gửi thư tới email của tài khoản. Thư gợi ý việc làm có liên kết hủy một chạm.' },
  { key: 'newJobs', label: 'Việc làm mới từ tìm kiếm đã lưu', hint: 'Tin mới khớp các tìm kiếm bạn đã lưu.' },
  { key: 'followedCompanies', label: 'Tin mới của công ty đang theo dõi', hint: 'Công ty bạn theo dõi vừa đăng tin được duyệt.' },
];

function NotificationsCard() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['notification-settings'], queryFn: getNotificationSettings });
  const mutation = useMutation({
    mutationFn: updateNotificationSettings,
    onSuccess: (data) => {
      queryClient.setQueryData(['notification-settings'], data);
      message.success('Đã lưu cài đặt thông báo');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không lưu được cài đặt thông báo')),
  });

  return (
    <Card>
      <h2 className="account__section-title" id="thong-bao">
        Thông báo
      </h2>
      <p className="account__section-sub">
        Chọn cách bạn nhận thông báo. Thông báo về đơn ứng tuyển luôn hiện trong ứng dụng. Nếu tắt Email, bạn không nhận thư kết quả đơn và thư báo tin đã đóng; thư mời phỏng vấn và thư bảo mật tài khoản vẫn được gửi.{' '}
        <Link to="/candidate/saved-searches">Quản lý tìm kiếm đã lưu</Link> · <Link to="/candidate/following">Công ty đang theo dõi</Link>
      </p>
      {query.isLoading ? (
        <p className="muted" role="status">
          Đang tải cài đặt...
        </p>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : (
        <ul className="switch-list">
          {NOTIFICATION_SWITCHES.map(({ key, label, hint }) => (
            <li key={key} className="switch-list__row">
              <div>
                <span className="switch-list__label" id={`sw-${key}`}>
                  {label}
                </span>
                <span className="switch-list__hint">{hint}</span>
              </div>
              <Switch
                aria-labelledby={`sw-${key}`}
                checked={query.data[key]}
                loading={mutation.isPending && mutation.variables && key in mutation.variables}
                onChange={(checked) => mutation.mutate({ [key]: checked })}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SessionsCard() {
  const { message } = App.useApp();
  const { logoutAll } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const onConfirm = async () => {
    setBusy(true);
    try {
      await logoutAll();
      message.success('Đã đăng xuất khỏi mọi thiết bị');
      navigate('/login', { replace: true });
    } catch (err) {
      message.error(getErrorMessage(err, 'Không đăng xuất được khỏi mọi thiết bị'));
      setBusy(false);
    }
  };

  return (
    <Card>
      <h2 className="account__section-title">Phiên đăng nhập</h2>
      <p className="account__section-sub">
        Nếu nghi ngờ có người khác dùng tài khoản của bạn, hãy đăng xuất khỏi mọi thiết bị, kể cả thiết bị này. Một phiên đang mở trên
        thiết bị khác có thể còn dùng được tối đa vài giờ cho tới khi phiên hết hạn.
      </p>
      <Popconfirm
        title="Đăng xuất khỏi mọi thiết bị?"
        description="Bạn sẽ cần đăng nhập lại ở tất cả thiết bị."
        okText="Đăng xuất"
        cancelText="Hủy"
        okButtonProps={{ danger: true }}
        onConfirm={onConfirm}
      >
        <Button danger loading={busy}>
          Đăng xuất khỏi mọi thiết bị
        </Button>
      </Popconfirm>
    </Card>
  );
}

// Số điện thoại và nút "Xác minh" khi chưa xác minh (OtpModal dùng chung PhoneVerifyBox)
function PhoneRow({ user }) {
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const [open, setOpen] = useState(false);
  const onVerified = () => {
    refreshUser().catch(() => {});
    queryClient.invalidateQueries({ queryKey: ['account'] });
    queryClient.invalidateQueries({ queryKey: ['profile'] });
  };
  return (
    <Row label="Số điện thoại">
      {user.phone || <span className="muted">Chưa có</span>}
      {user.phone && <Tag tone={user.phoneVerified ? 'ok' : 'warn'}>{user.phoneVerified ? 'Đã xác minh' : 'Chưa xác minh'}</Tag>}
      {user.phone && !user.phoneVerified && (
        <>
          <Button size="small" onClick={() => setOpen(true)}>
            Xác minh
          </Button>
          <OtpModal open={open} onClose={() => setOpen(false)} onVerified={onVerified} />
        </>
      )}
    </Row>
  );
}

export default function AccountPage() {
  usePageMeta('Tài khoản', 'Thông tin tài khoản, mật khẩu và phiên đăng nhập.', { noindex: true });
  const query = useQuery({ queryKey: ['account'], queryFn: getAccount });

  if (query.isLoading) return <Loading />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;

  const { user, loginMethods } = query.data;
  const isCandidate = user.role === 'candidate';
  return (
    <div className="account">
      <PageHeader title="Tài khoản" subtitle="Thông tin đăng nhập và bảo mật của bạn." />
      <Card>
        <h2 className="account__section-title">Thông tin</h2>
        <dl className="account__rows">
          <Row label="Email">
            {user.email}
            <Tag tone={user.emailVerified ? 'ok' : 'warn'}>{user.emailVerified ? 'Đã xác minh' : 'Chưa xác minh'}</Tag>
          </Row>
          <Row label="Họ tên">{user.fullName}</Row>
          <PhoneRow user={user} />
          <Row label="Vai trò">{ROLE_LABEL[user.role]}</Row>
        </dl>
      </Card>
      <Card>
        <h2 className="account__section-title">Cách đăng nhập</h2>
        <dl className="account__rows">
          <Row label="Mật khẩu">
            {loginMethods.password ? 'Đã thiết lập' : <span className="muted">Chưa thiết lập</span>}
            <Tag tone={loginMethods.password ? 'ok' : undefined}>{loginMethods.password ? 'Đang dùng' : 'Chưa dùng'}</Tag>
          </Row>
          <Row label="Google">
            {loginMethods.google ? 'Đã liên kết' : <span className="muted">Chưa liên kết</span>}
            <Tag tone={loginMethods.google ? 'ok' : undefined}>{loginMethods.google ? 'Đang dùng' : 'Chưa dùng'}</Tag>
          </Row>
        </dl>
      </Card>
      {isCandidate && <NotificationsCard />}
      <PasswordCard account={query.data} />
      <SessionsCard />
      <PrivacyCards account={query.data} />
    </div>
  );
}
