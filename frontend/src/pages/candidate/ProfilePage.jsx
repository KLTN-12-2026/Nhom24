import { FilePdfOutlined, UserOutlined } from '@ant-design/icons';
import { App, Button, Flex, Form, Switch } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getErrorMessage } from '../../api/axios';
import { Link } from 'react-router-dom';
import { deleteAvatar, getMyProfile, updateMyProfile, uploadAvatar } from '../../api/candidates';
import ErrorState from '../../components/ErrorState';
import ImageUploader from '../../components/ImageUploader';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import CvSection from './CvSection';
import ProfileForm from './ProfileForm';
import { toFormValues, toPayload } from './profileMapper';
import { useAuth } from '../../context/AuthContext';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

function PublicToggle({ profile }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  // Lưu ngay khi bật/tắt, không đụng tới các chỉnh sửa chưa lưu trong biểu mẫu
  const toggle = useMutation({
    mutationFn: (isPublic) => updateMyProfile({ isPublic }),
    onSuccess: (data) => {
      queryClient.setQueryData(['profile'], (old) => ({ ...old, isPublic: data.isPublic }));
      message.success(data.isPublic ? 'Nhà tuyển dụng có thể tìm thấy hồ sơ của bạn' : 'Hồ sơ của bạn đã được ẩn khỏi gợi ý ứng viên');
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không đổi được chế độ công khai')),
  });

  return (
    <div className="panel panel--pad">
      <Flex justify="space-between" align="center" gap={12} wrap="wrap">
        <div style={{ flex: 1, minWidth: 220 }}>
          <strong>Cho phép nhà tuyển dụng tìm thấy hồ sơ của tôi</strong>
          <div className="muted" style={{ fontSize: 13 }}>
            Khi bật, nhà tuyển dụng thấy họ tên, kỹ năng và kinh nghiệm của bạn trong gợi ý ứng viên. Email và số điện thoại chỉ
            hiển thị sau khi bạn ứng tuyển. Tắt thì hồ sơ biến mất khỏi gợi ý ngay.
          </div>
        </div>
        <Switch
          checked={!!profile.isPublic}
          loading={toggle.isPending}
          checkedChildren="Công khai"
          unCheckedChildren="Riêng tư"
          onChange={(v) => toggle.mutate(v)}
        />
      </Flex>
    </div>
  );
}

function AvatarSection({ profile }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const { limits } = useEnums();

  // Cập nhật cả hồ sơ lẫn thông tin tài khoản để menu hiện ảnh mới ngay
  const apply = (avatarPath, text) => {
    queryClient.setQueryData(['profile'], (old) => ({ ...old, avatarPath }));
    refreshUser().catch(() => {});
    message.success(text);
  };
  const up = useMutation({ mutationFn: uploadAvatar, onSuccess: (d) => apply(d.avatarPath, 'Đã cập nhật ảnh đại diện') });
  const del = useMutation({ mutationFn: deleteAvatar, onSuccess: () => apply(null, 'Đã xóa ảnh đại diện') });

  return (
    <div className="panel panel--pad">
      <Flex gap={20} wrap="wrap" align="flex-start">
        <ImageUploader
          kind="avatar"
          value={profile.avatarPath}
          maxMb={limits.maxLogoSizeMb}
          placeholder={<UserOutlined style={{ fontSize: 36 }} />}
          onUpload={up.mutateAsync}
          onRemove={del.mutateAsync}
        />
        <div style={{ flex: 1, minWidth: 220 }}>
          <strong>Ảnh đại diện</strong>
          <div className="muted" style={{ fontSize: 13 }}>
            JPG, PNG hoặc WEBP, tối đa {limits.maxLogoSizeMb}MB. Ảnh chỉ hiển thị với bạn và dùng được trong CV xuất ra; nhà
            tuyển dụng không thấy ảnh này.
          </div>
        </div>
      </Flex>
    </div>
  );
}

export default function ProfilePage() {
  usePageMeta('Hồ sơ của tôi');
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();

  const { data: profile, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['profile'],
    queryFn: getMyProfile,
    // Đang phân tích ở server (vd. tải lại trang giữa chừng) thì tự hỏi lại cho tới khi xong
    refetchInterval: (query) => (query.state.data?.cv?.parseStatus === 'processing' ? 4000 : false),
  });

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  // Biểu mẫu có thay đổi chưa lưu so với hồ sơ trên server?
  const isFormDirty = () => {
    try {
      return JSON.stringify(toPayload(form.getFieldsValue(true))) !== JSON.stringify(toPayload(toFormValues(profile)));
    } catch {
      return false;
    }
  };

  // Sau thao tác CV: lấy hồ sơ mới từ server (đã điền thêm từ AI) và nạp vào biểu mẫu; điểm/gợi ý cũ hết hiệu lực
  const onProfileChanged = async () => {
    const { data } = await refetch();
    if (data) form.setFieldsValue(toFormValues(data));
    refreshUser().catch(() => {}); // CV có thể vừa điền số điện thoại vào tài khoản
    ['match', 'recommendations'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  };

  // Chỉ điền vào biểu mẫu, người dùng bấm Lưu hồ sơ mới đổi tên tài khoản. Kiểm tra ngay để tên quá dài báo lỗi tại ô, không cắt
  const fillNameFromCv = async (name) => {
    form.setFieldValue('fullName', name);
    try {
      await form.validateFields(['fullName']);
      message.success('Đã điền vào ô Họ và tên, bấm Lưu hồ sơ để lưu');
    } catch {
      message.error('Tên từ CV chưa hợp lệ, hãy sửa ở ô Họ và tên (tab Thông tin chung)');
    }
  };

  return (
    <div>
      <PageHeader
        title="Hồ sơ & CV"
        subtitle="Hồ sơ càng đầy đủ, AI càng gợi ý việc làm sát với bạn"
        extra={
          <Link to="/candidate/cv-export">
            <Button icon={<FilePdfOutlined />}>Xuất CV</Button>
          </Link>
        }
      />
      <Flex vertical gap={16}>
        <CvSection profile={profile} onProfileChanged={onProfileChanged} isFormDirty={isFormDirty} onUseName={fillNameFromCv} />
        <AvatarSection profile={profile} />
        <PublicToggle profile={profile} />
        <ProfileForm form={form} profile={profile} />
      </Flex>
    </div>
  );
}
