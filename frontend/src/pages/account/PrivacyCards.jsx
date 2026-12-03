import { DeleteOutlined, DownloadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Form, Input, Modal, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import { getMyProfile, updateMyProfile } from '../../api/candidates';
import { acceptTerms, deleteMyAccount, exportMyData } from '../../api/privacy';
import downloadBlob from '../../components/downloadBlob';
import { TERMS_VERSION, TERMS_VERSION_LABEL } from '../../constants';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../components/jobFormat';

const REAUTH_TEXT = 'Phiên đăng nhập của bạn đã cũ. Hãy đăng xuất, đăng nhập lại bằng Google rồi thử lại ngay.';

// Đồng ý Điều khoản và Quyền riêng tư: hiện phiên bản đã đồng ý, mời đồng ý bản mới nếu có
function ConsentCard({ account }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const { termsVersion, termsAcceptedAt } = account.user;
  const current = termsVersion === TERMS_VERSION;

  const accept = useMutation({
    mutationFn: acceptTerms,
    onSuccess: async () => {
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['account'] }), refreshUser()]);
      message.success('Đã ghi nhận bạn đồng ý với điều khoản hiện hành');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không ghi nhận được, vui lòng thử lại')),
  });

  return (
    <Card>
      <h2 className="account__section-title" id="quyen-rieng-tu">
        Quyền riêng tư
      </h2>
      <p className="account__section-sub">
        Xem <Link to="/privacy">Chính sách quyền riêng tư</Link> và <Link to="/terms">Điều khoản sử dụng</Link> để biết hệ thống lưu những gì, dùng vào việc gì
        và bạn có những quyền nào.
      </p>
      {current ? (
        <p className="privacy__line">
          Bạn đã đồng ý với điều khoản phiên bản {TERMS_VERSION_LABEL}
          {termsAcceptedAt ? `, lúc ${formatDateTime(termsAcceptedAt)}` : ''}.
        </p>
      ) : (
        <Alert
          type="warning"
          showIcon
          message={termsVersion ? 'Điều khoản đã được cập nhật' : 'Bạn chưa ghi nhận đồng ý điều khoản'}
          description={`Vui lòng đọc Điều khoản và Chính sách quyền riêng tư phiên bản ${TERMS_VERSION_LABEL} rồi xác nhận.`}
          action={
            <Button size="small" type="primary" loading={accept.isPending} onClick={() => accept.mutate()}>
              Tôi đồng ý
            </Button>
          }
        />
      )}
    </Card>
  );
}

// Ứng viên: công tắc cho phép nhà tuyển dụng tìm thấy hồ sơ (isPublic)
function VisibilityCard() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['profile'], queryFn: getMyProfile });
  const toggle = useMutation({
    mutationFn: (isPublic) => updateMyProfile({ isPublic }),
    onSuccess: (data) => {
      queryClient.setQueryData(['profile'], (old) => ({ ...old, isPublic: data.isPublic }));
      message.success(data.isPublic ? 'Nhà tuyển dụng có thể tìm thấy hồ sơ của bạn' : 'Hồ sơ của bạn đã được ẩn khỏi gợi ý ứng viên');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không đổi được cài đặt')),
  });

  return (
    <Card>
      <h2 className="account__section-title" id="ho-so-cong-khai">
        Hồ sơ của bạn với nhà tuyển dụng
      </h2>
      <ul className="switch-list">
        <li className="switch-list__row">
          <div>
            <span className="switch-list__label" id="sw-isPublic">
              Cho phép nhà tuyển dụng tìm thấy hồ sơ của tôi
            </span>
            <span className="switch-list__hint">
              Khi bật, nhà tuyển dụng thấy họ tên, tiêu đề, kỹ năng và kinh nghiệm của bạn trong gợi ý ứng viên. Email và số điện thoại chỉ hiện sau
              khi bạn ứng tuyển vào tin của họ. Tắt thì hồ sơ biến mất khỏi gợi ý ngay.
            </span>
          </div>
          <Switch
            aria-labelledby="sw-isPublic"
            checked={query.data?.isPublic === true}
            disabled={!query.data}
            loading={query.isLoading || toggle.isPending}
            onChange={(v) => toggle.mutate(v)}
          />
        </li>
      </ul>
    </Card>
  );
}

// Tài khoản có mật khẩu thì hỏi mật khẩu; tài khoản chỉ có Google thì cần vừa đăng nhập
function ReauthFields({ account }) {
  if (account.loginMethods.password) {
    return (
      <Form.Item label="Mật khẩu hiện tại" name="password" rules={[{ required: true, message: 'Vui lòng nhập mật khẩu để xác nhận' }]}>
        <Input.Password autoComplete="current-password" />
      </Form.Item>
    );
  }
  return (
    <Alert
      type={account.recentLogin ? 'info' : 'warning'}
      showIcon
      style={{ marginBottom: 16 }}
      message={account.recentLogin ? 'Bạn vừa đăng nhập bằng Google nên không cần nhập mật khẩu' : 'Cần đăng nhập lại để tiếp tục'}
      description={
        account.recentLogin
          ? undefined
          : `Vì lý do bảo mật, bạn chỉ thực hiện được trong ${account.recentLoginMinutes} phút sau khi đăng nhập. Hãy đăng xuất rồi đăng nhập lại bằng Google.`
      }
    />
  );
}

function ExportCard({ account }) {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [error, setError] = useState(null);
  const needReauth = !account.loginMethods.password && !account.recentLogin;

  const mutation = useMutation({
    mutationFn: ({ password }) => exportMyData(password),
    onSuccess: ({ blob, filename }) => {
      downloadBlob(blob, filename);
      form.resetFields();
      setError(null);
      message.success('Đã tải dữ liệu của bạn');
    },
    onError: async (err) => {
      // responseType blob: thông báo lỗi nằm trong blob, đọc ra để hiện đúng
      let shaped = err;
      try {
        const body = err?.response?.data instanceof Blob ? JSON.parse(await err.response.data.text()) : null;
        if (body) shaped = { response: { ...err.response, data: body } };
      } catch {
        /* giữ lỗi gốc */
      }
      setError(getErrorCode(shaped) === 'REAUTH_REQUIRED' ? REAUTH_TEXT : getErrorMessage(shaped, 'Không tải được dữ liệu, vui lòng thử lại'));
    },
  });

  return (
    <Card>
      <h2 className="account__section-title" id="tai-du-lieu">
        Tải dữ liệu của tôi
      </h2>
      <p className="account__section-sub">
        Tải về một tệp JSON gồm dữ liệu cá nhân của bạn trong hệ thống: tài khoản, hồ sơ, đơn ứng tuyển, tìm kiếm đã lưu, kết quả AI và tin nhắn bạn đã gửi. Mỗi giờ tải tối đa 3 lần.
      </p>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" requiredMark={false} className="account__form" onFinish={(v) => mutation.mutate(v)}>
        <ReauthFields account={account} />
        <div className="account__actions">
          <Button htmlType="submit" icon={<DownloadOutlined />} loading={mutation.isPending} disabled={needReauth}>
            Tải dữ liệu (JSON)
          </Button>
        </div>
      </Form>
    </Card>
  );
}

const CONSEQUENCES = {
  candidate: [
    'Hồ sơ, CV, ảnh đại diện, tìm kiếm đã lưu, công ty theo dõi và mọi kết quả AI của bạn bị xóa.',
    'Số điểm còn lại trong ví điểm bị xóa cùng tài khoản, không quy đổi ra tiền và không hoàn tiền.',
    'Các đơn ứng tuyển đang xử lý được rút. Nhà tuyển dụng chỉ còn thấy "Ứng viên đã xóa tài khoản" ở đơn cũ, không còn email, số điện thoại hay CV.',
  ],
  employer: [
    'Mọi tin tuyển dụng của bạn được đóng. Các đơn ứng tuyển đang xử lý chuyển sang "Từ chối" với lý do nhà tuyển dụng đã đóng tài khoản và ứng viên được báo.',
    'Logo, ảnh bìa, giấy phép kinh doanh, email liên hệ và mã số thuế của công ty bị xóa; công ty trở về trạng thái chưa xác minh.',
  ],
  admin: ['Hệ thống phải còn ít nhất một quản trị viên: bạn không xóa được tài khoản admin cuối cùng.'],
};

function DeleteCard({ account }) {
  const { message } = App.useApp();
  const { clearLocalSession } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const confirmEmail = Form.useWatch('confirmEmail', form);
  const [error, setError] = useState(null);
  const { user } = account;
  const needReauth = !account.loginMethods.password && !account.recentLogin;
  const emailMatches = (confirmEmail || '').trim().toLowerCase() === user.email.toLowerCase();

  const mutation = useMutation({
    mutationFn: deleteMyAccount,
    onSuccess: () => {
      setOpen(false);
      clearLocalSession();
      message.success('Tài khoản và dữ liệu cá nhân của bạn đã được xóa');
      navigate('/', { replace: true });
    },
    onError: (err) =>
      setError(getErrorCode(err) === 'REAUTH_REQUIRED' ? REAUTH_TEXT : getErrorMessage(err, 'Không xóa được tài khoản, vui lòng thử lại')),
  });

  const close = () => {
    setOpen(false);
    setError(null);
    form.resetFields();
  };

  return (
    <Card className="privacy-danger">
      <h2 className="account__section-title" id="xoa-tai-khoan">
        Xóa tài khoản
      </h2>
      <p className="account__section-sub">Xóa vĩnh viễn tài khoản và dữ liệu cá nhân của bạn. Việc này không hoàn tác được.</p>
      <Button danger icon={<DeleteOutlined />} onClick={() => setOpen(true)}>
        Xóa tài khoản của tôi
      </Button>
      <Modal
        title="Xóa tài khoản?"
        open={open}
        onCancel={close}
        destroyOnHidden
        okText="Xóa vĩnh viễn"
        cancelText="Hủy"
        okButtonProps={{ danger: true, disabled: !emailMatches || needReauth, loading: mutation.isPending }}
        onOk={() => form.submit()}
        className="privacy-modal"
      >
        <p>Điều gì sẽ xảy ra:</p>
        <ul className="bullet-list">
          {(CONSEQUENCES[user.role] || []).map((t) => (
            <li key={t}>{t}</li>
          ))}
          <li>Bạn bị đăng xuất khỏi mọi thiết bị và không đăng nhập lại bằng tài khoản này được nữa.</li>
        </ul>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form form={form} layout="vertical" requiredMark={false} onFinish={(v) => mutation.mutate({ confirmEmail: v.confirmEmail.trim(), password: v.password })}>
          <Form.Item
            label={
              <span>
                Gõ lại email <strong>{user.email}</strong> để xác nhận
              </span>
            }
            name="confirmEmail"
            rules={[{ required: true, message: 'Vui lòng gõ lại email của bạn' }]}
          >
            <Input autoComplete="off" inputMode="email" />
          </Form.Item>
          <ReauthFields account={account} />
        </Form>
      </Modal>
    </Card>
  );
}

export default function PrivacyCards({ account }) {
  const isCandidate = account.user.role === 'candidate';
  return (
    <>
      <ConsentCard account={account} />
      {isCandidate && <VisibilityCard />}
      <ExportCard account={account} />
      <DeleteCard account={account} />
    </>
  );
}
