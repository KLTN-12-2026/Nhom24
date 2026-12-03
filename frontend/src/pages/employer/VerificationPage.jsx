import { InboxOutlined } from '@ant-design/icons';
import { Alert, App, Button, Form, Input, Upload } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getErrorDetails, getErrorMessage } from '../../api/axios';
import { getMyCompany, submitCompanyVerification } from '../../api/companies';
import Chip from '../../components/Chip';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import VerifiedBadge from '../../components/VerifiedBadge';
import { formatBytes, formatDateTime } from '../../components/jobFormat';
import { COMPANY_VERIFICATION_LABEL } from '../../constants';
import { useAuth } from '../../context/AuthContext';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const LICENSE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const STATUS_TONE = { unverified: 'plain', pending: 'warn', verified: 'accent', rejected: 'danger' };

// Mã số thuế: 10 chữ số, hoặc 13 chữ số (đơn vị phụ thuộc, dạng 0123456789-001)
const taxCodeRule = {
  validator: (_, value) => {
    const digits = String(value || '').replace(/[\s-]/g, '');
    return !value || /^(\d{10}|\d{13})$/.test(digits)
      ? Promise.resolve()
      : Promise.reject(new Error('Mã số thuế gồm 10 hoặc 13 chữ số'));
  },
};

const STATUS_TEXT = {
  unverified: 'Công ty chưa gửi hồ sơ xác minh.',
  pending: 'Hồ sơ đã được gửi, quản trị viên sẽ xem xét. Bạn sẽ nhận thông báo khi có kết quả.',
  verified: 'Công ty đã được xác minh. Nhãn "Đã xác minh" hiển thị trên trang công ty, thẻ công ty và các tin tuyển dụng.',
  rejected: 'Hồ sơ chưa được duyệt. Hãy bổ sung theo lý do bên dưới rồi gửi lại.',
};

export default function EmployerVerificationPage() {
  usePageMeta('Xác minh công ty');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { limits } = useEnums();
  const [form] = Form.useForm();
  const [fileList, setFileList] = useState([]);

  const { data: company, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['company', 'me'],
    queryFn: getMyCompany,
  });

  const submit = useMutation({
    mutationFn: ({ taxCode, file }) => submitCompanyVerification({ taxCode, file }),
    onSuccess: () => {
      message.success('Đã gửi hồ sơ xác minh. Quản trị viên sẽ xem xét sớm.');
      setFileList([]);
      queryClient.invalidateQueries({ queryKey: ['company'] });
    },
    onError: (err) => {
      const details = getErrorDetails(err);
      if (details.length) form.setFields(details.map((d) => ({ name: d.field === 'license' ? 'license' : d.field, errors: [d.message] })));
      message.error(getErrorMessage(err, 'Không gửi được hồ sơ xác minh'));
    },
  });

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const status = company.verificationStatus || 'unverified';
  const license = company.businessLicense;
  const locked = status === 'verified';
  const emailBlocked = !user?.emailVerified;

  const beforeUpload = (file) => {
    if (!LICENSE_TYPES.includes(file.type)) {
      message.error('Giấy phép chỉ nhận file PDF, PNG, JPG hoặc WEBP');
      return Upload.LIST_IGNORE;
    }
    if (file.size > limits.maxLicenseSizeMb * 1024 * 1024) {
      message.error(`File tối đa ${limits.maxLicenseSizeMb}MB`);
      return Upload.LIST_IGNORE;
    }
    setFileList([file]);
    form.setFields([{ name: 'license', errors: [] }]);
    return false; // không tải lên ngay, gửi cùng biểu mẫu
  };

  const onFinish = (values) => {
    const file = fileList[0];
    if (!file && !license) {
      form.setFields([{ name: 'license', errors: ['Vui lòng tải lên giấy phép kinh doanh'] }]);
      return;
    }
    submit.mutate({ taxCode: values.taxCode.trim(), file });
  };

  return (
    <div>
      <PageHeader
        title="Xác minh công ty"
        subtitle="Gửi mã số thuế và giấy phép kinh doanh để nhận nhãn Đã xác minh và bỏ giới hạn đăng tin"
        extra={<Link to="/employer/company">Hồ sơ công ty</Link>}
      />

      <div className="verify-grid">
        <section className="panel">
          <div className="panel__head">
            <span className="label">Trạng thái</span>
          </div>
          <div className="panel__body">
            <div className="verify-status">
              {status === 'verified' ? <VerifiedBadge /> : <Chip tone={STATUS_TONE[status]}>{COMPANY_VERIFICATION_LABEL[status]}</Chip>}
              {company.verificationSubmittedAt && status !== 'verified' && (
                <span className="muted">Gửi lúc {formatDateTime(company.verificationSubmittedAt)}</span>
              )}
            </div>
            <p style={{ margin: '12px 0 0' }}>{STATUS_TEXT[status]}</p>
            {status === 'rejected' && company.verificationNote && (
              <Alert
                style={{ marginTop: 12 }}
                type="error"
                showIcon={false}
                message="Lý do từ chối"
                description={company.verificationNote}
              />
            )}
            {company.taxCode && (
              <dl className="dl" style={{ marginTop: 12 }}>
                <div>
                  <dt>Mã số thuế</dt>
                  <dd className="num">{company.taxCode}</dd>
                </div>
                {license && (
                  <div>
                    <dt>Giấy phép đã tải</dt>
                    <dd>
                      {license.originalName}
                      {license.size ? <span className="muted"> · {formatBytes(license.size)}</span> : null}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <span className="label">Quy tắc đăng tin</span>
          </div>
          <div className="panel__body">
            <ul className="plain-list">
              <li>Công ty chưa xác minh: mọi tin phải qua quản trị viên duyệt và gửi duyệt tối đa {limits.unverifiedJobSubmissionsPerDay} tin mỗi ngày.</li>
              <li>Công ty đã xác minh: không bị giới hạn số tin gửi duyệt, có nhãn Đã xác minh với ứng viên.</li>
              <li>Giấy phép chỉ quản trị viên xem được, không hiển thị công khai.</li>
            </ul>
          </div>
        </section>
      </div>

      {!locked && (
        <section className="panel verify-form">
          <div className="panel__head">
            <span className="label">{status === 'unverified' ? 'Gửi hồ sơ xác minh' : 'Gửi lại hồ sơ'}</span>
          </div>
          <div className="panel__body">
            {emailBlocked && (
              <Alert
                style={{ marginBottom: 16 }}
                type="warning"
                showIcon={false}
                message="Hãy xác minh email của tài khoản trước khi gửi hồ sơ công ty."
              />
            )}
            <Form
              form={form}
              layout="vertical"
              requiredMark={false}
              onFinish={onFinish}
              initialValues={{ taxCode: company.taxCode || '' }}
              disabled={submit.isPending}
            >
              <Form.Item
                name="taxCode"
                label="Mã số thuế"
                extra="10 chữ số, hoặc 13 chữ số với đơn vị phụ thuộc (ví dụ 0312345678-001)"
                rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập mã số thuế' }, taxCodeRule]}
              >
                <Input inputMode="numeric" maxLength={14} placeholder="0312345678" />
              </Form.Item>
              <Form.Item
                name="license"
                label="Giấy phép kinh doanh"
                extra={`PDF, PNG, JPG hoặc WEBP, tối đa ${limits.maxLicenseSizeMb}MB${license ? '. Để trống nếu muốn dùng lại file đã tải.' : ''}`}
              >
                <Upload.Dragger
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  maxCount={1}
                  fileList={fileList}
                  beforeUpload={beforeUpload}
                  onRemove={() => setFileList([])}
                >
                  <p className="verify-drop">
                    <InboxOutlined aria-hidden="true" /> Kéo thả file vào đây hoặc bấm để chọn
                  </p>
                </Upload.Dragger>
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={submit.isPending} disabled={emailBlocked}>
                {status === 'unverified' ? 'Gửi hồ sơ xác minh' : 'Gửi lại hồ sơ'}
              </Button>
            </Form>
          </div>
        </section>
      )}
    </div>
  );
}
