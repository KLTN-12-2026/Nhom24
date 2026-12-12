import { BankOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import {
  Alert,
  App,
  AutoComplete,
  Button,
  Card,
  Col,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getErrorDetails, getErrorMessage } from '../../api/axios';
import { deleteCover, deleteLogo, getCompany, getMyCompany, updateMyCompany, uploadCover, uploadLogo } from '../../api/companies';
import { getIndustries } from '../../api/meta';
import Chip from '../../components/Chip';
import CompanyProfileView from '../../components/CompanyProfileView';
import ErrorState from '../../components/ErrorState';
import ImageUploader from '../../components/ImageUploader';
import Loading from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import VerifiedBadge from '../../components/VerifiedBadge';
import { COMPANY_SIZE, COMPANY_VERIFICATION_LABEL } from '../../constants';
import CitySelect from '../../components/CitySelect';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const THIS_YEAR = new Date().getFullYear();
const cleanLines = (lines) => (lines || []).map((l) => (l || '').trim()).filter(Boolean);
const TABS = [
  { value: 'edit', label: 'Chỉnh sửa' },
  { value: 'preview', label: 'Xem trước trang công ty' },
];

export default function EmployerCompanyPage() {
  usePageMeta('Hồ sơ công ty');
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const watched = Form.useWatch([], form);
  const { limits } = useEnums();
  const [tab, setTab] = useState('edit');
  const [loaded, setLoaded] = useState(false);

  const { data: company, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['company', 'me'],
    queryFn: getMyCompany,
  });
  // Trang công khai thật (kèm tin đang tuyển) để xem trước
  const publicView = useQuery({
    queryKey: ['company', company?.id, 'preview'],
    queryFn: () => getCompany(company.id),
    enabled: !!company?.id,
  });
  const industries = useQuery({ queryKey: ['meta', 'industries'], queryFn: getIndustries, staleTime: 5 * 60 * 1000, retry: false });

  useEffect(() => {
    if (company && !loaded) {
      form.setFieldsValue({
        ...company,
        foundedYear: company.foundedYear ?? undefined,
        benefits: company.benefits || [],
        tags: company.tags || [],
      });
      setLoaded(true);
    }
  }, [company, loaded, form]);

  const save = useMutation({
    mutationFn: updateMyCompany,
    onSuccess: (data) => {
      queryClient.setQueryData(['company', 'me'], data);
      ['company', 'jobs', 'job'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
      message.success('Đã lưu thông tin công ty');
    },
    onError: (err) => {
      const details = getErrorDetails(err);
      if (details.length) {
        form.setFields(details.map((d) => ({ name: d.field, errors: [d.message] })));
        setTab('edit');
      }
      message.error(getErrorMessage(err, 'Không lưu được thông tin công ty'));
    },
  });

  // Ảnh lưu ngay khi xác nhận; kết quả là hồ sơ công ty mới nên đặt thẳng vào cache
  const useImageMutation = (fn, success) =>
    useMutation({
      mutationFn: fn,
      onSuccess: (data) => {
        queryClient.setQueryData(['company', 'me'], data);
        ['company', 'jobs', 'job'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
        if (success) message.success(success);
      },
    });
  const logoUp = useImageMutation(uploadLogo, 'Đã cập nhật logo');
  const logoDel = useImageMutation(deleteLogo, 'Đã xóa logo');
  const coverUp = useImageMutation(uploadCover, 'Đã cập nhật ảnh bìa');
  const coverDel = useImageMutation(deleteCover, 'Đã xóa ảnh bìa');

  const onFinish = (values) => {
    const trimmed = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
    );
    save.mutate({
      ...trimmed,
      foundedYear: values.foundedYear ?? null,
      benefits: cleanLines(values.benefits),
      tags: cleanLines(values.tags),
    });
  };

  if (isLoading) return <Loading />;
  if (isError) return <ErrorState error={error} onRetry={refetch} />;

  const typed = Object.fromEntries(Object.entries(watched || {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const previewCompany = {
    ...company,
    ...typed,
    openJobsCount: publicView.data?.openJobsCount ?? 0,
    benefits: cleanLines(watched?.benefits),
    tags: cleanLines(watched?.tags),
  };

  return (
    <div>
      <PageHeader
        title="Hồ sơ công ty"
        subtitle="Thông tin này hiển thị trên tin tuyển dụng và trang công ty của bạn"
        extra={<Segmented value={tab} onChange={setTab} options={TABS} />}
      />
      {company && (
        <div className="verify-strip">
          {company.verified ? (
            <VerifiedBadge />
          ) : (
            <Chip tone={{ pending: 'warn', rejected: 'danger' }[company.verificationStatus] || 'plain'}>
              {COMPANY_VERIFICATION_LABEL[company.verificationStatus || 'unverified']}
            </Chip>
          )}
          <span className="verify-strip__text">
            {company.verified
              ? 'Công ty đã được xác minh, nhãn hiển thị trên trang công ty và các tin tuyển dụng.'
              : company.verificationStatus === 'pending'
                ? 'Hồ sơ xác minh đang chờ quản trị viên duyệt.'
                : company.verificationStatus === 'rejected'
                  ? 'Hồ sơ xác minh chưa được duyệt, xem lý do và gửi lại.'
                  : 'Công ty chưa xác minh: tin phải qua quản trị viên duyệt và gửi duyệt tối đa 3 tin mỗi ngày.'}
          </span>
          {!company.verified && <Link to="/employer/company/verification">{company.verificationStatus === 'pending' ? 'Xem hồ sơ' : 'Xác minh công ty'}</Link>}
        </div>
      )}
      {tab === 'preview' && (
        <div className="preview-frame" style={{ marginBottom: 16 }}>
          <Alert
            style={{ marginBottom: 16 }}
            type="info"
            showIcon={false}
            message="Đây là trang công ty như ứng viên thấy. Thay đổi chưa lưu cũng được hiện ở đây."
          />
          <div className="company-preview">
            <CompanyProfileView company={previewCompany} jobs={publicView.data?.jobs || []} preview />
          </div>
        </div>
      )}
      <Row gutter={[16, 16]} style={tab === 'preview' ? { display: 'none' } : undefined}>
        <Col xs={24} lg={7} xl={6}>
          <Card title="Hình ảnh công ty">
            <div className="img-group">
              <div className="img-group__item">
                <h3>Logo</h3>
                <ImageUploader
                  kind="logo"
                  value={company.logoPath}
                  maxMb={limits.maxLogoSizeMb}
                  placeholder={<BankOutlined style={{ fontSize: 32 }} />}
                  onUpload={logoUp.mutateAsync}
                  onRemove={logoDel.mutateAsync}
                />
                <p className="form-note">Vuông, hiển thị trên thẻ công ty và tin tuyển dụng.</p>
              </div>
              <div className="img-group__item">
                <h3>Ảnh bìa</h3>
                <ImageUploader
                  kind="cover"
                  value={company.coverPath}
                  maxMb={limits.maxLogoSizeMb}
                  placeholder={<span>Chưa có ảnh bìa</span>}
                  onUpload={coverUp.mutateAsync}
                  onRemove={coverDel.mutateAsync}
                />
                <p className="form-note">Ảnh rộng tỉ lệ 3:1, hiển thị đầu trang công ty.</p>
              </div>
              <p className="form-note">
                JPG, PNG hoặc WEBP, tối đa {limits.maxLogoSizeMb}MB. Ảnh được lưu ngay khi bạn xác nhận.
                {company.verified && ' Công ty đã xác minh vẫn đổi được ảnh, các thay đổi được ghi nhận.'}
              </p>
            </div>
          </Card>
        </Col>
        <Col xs={24} lg={17} xl={18}>
          <Card title="Thông tin công ty">
            <Form form={form} layout="vertical" requiredMark="optional" onFinish={onFinish} scrollToFirstError>
              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Form.Item
                    name="name"
                    label="Tên công ty"
                    rules={[
                      { required: true, whitespace: true, message: 'Tên công ty là bắt buộc' },
                      { max: 200, message: 'Tên công ty tối đa 200 ký tự' },
                    ]}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="industry" label="Lĩnh vực" rules={[{ max: 100, message: 'Tối đa 100 ký tự' }]}>
                    <AutoComplete
                      options={(industries.data || []).map((i) => ({ value: i.name, label: i.name }))}
                      filterOption={(input, o) => o.label.toLowerCase().includes(input.toLowerCase())}
                      placeholder="Chọn gợi ý hoặc nhập tự do"
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="size" label="Quy mô">
                    <Select
                      allowClear
                      placeholder="Chọn quy mô"
                      options={COMPANY_SIZE.map((v) => ({ value: v, label: `${v} nhân sự` }))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    name="foundedYear"
                    label="Năm thành lập"
                    rules={[{ type: 'integer', min: 1800, max: THIS_YEAR, message: `Nhập năm từ 1800 đến ${THIS_YEAR}` }]}
                  >
                    <InputNumber precision={0} controls={false} style={{ width: '100%' }} placeholder="Ví dụ: 2015" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="website" label="Website" rules={[{ max: 200, message: 'Tối đa 200 ký tự' }]}>
                    <Input placeholder="https://" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    name="contactEmail"
                    label="Email liên hệ"
                    rules={[{ type: 'email', message: 'Email liên hệ không hợp lệ' }]}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="city" label="Thành phố">
                    <CitySelect mode="form" allowClear placeholder="Chọn tỉnh/thành" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="address" label="Địa chỉ" rules={[{ max: 300, message: 'Tối đa 300 ký tự' }]}>
                    <Input />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item
                    name="tags"
                    label="Công nghệ, lĩnh vực nổi bật"
                    rules={[{ type: 'array', max: 20, message: 'Tối đa 20 thẻ' }]}
                  >
                    <Select mode="tags" tokenSeparators={[',']} open={false} placeholder="Gõ rồi Enter, ví dụ: React, Fintech" />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item name="description" label="Giới thiệu công ty" rules={[{ max: 10000, message: 'Tối đa 10000 ký tự' }]}>
                    <Input.TextArea rows={6} showCount maxLength={10000} />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <label className="ant-form-item-label" style={{ display: 'block', paddingBottom: 8 }}>
                    Phúc lợi
                  </label>
                  <Form.List name="benefits">
                    {(fields, { add, remove }) => (
                      <div style={{ marginBottom: 16 }}>
                        {fields.length === 0 && (
                          <p className="form-note" style={{ margin: '0 0 8px' }}>
                            Chưa có phúc lợi nào. Mỗi dòng là một phúc lợi, ví dụ "Thưởng tháng 13".
                          </p>
                        )}
                        {fields.map((field) => (
                          <div className="benefit-row" key={field.key}>
                            <Form.Item name={field.name} rules={[{ max: 300, message: 'Mỗi phúc lợi tối đa 300 ký tự' }]}>
                              <Input aria-label={`Phúc lợi ${field.name + 1}`} placeholder="Ví dụ: Khám sức khỏe định kỳ" />
                            </Form.Item>
                            <Button aria-label={`Xóa phúc lợi ${field.name + 1}`} icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                          </div>
                        ))}
                        <Button icon={<PlusOutlined />} onClick={() => add('')} disabled={fields.length >= 30}>
                          Thêm phúc lợi
                        </Button>
                      </div>
                    )}
                  </Form.List>
                </Col>
              </Row>
              <Flex justify="flex-end" gap={8} className="savebar savebar--inline">
                <Button onClick={() => setTab('preview')}>Xem trước</Button>
                <Button type="primary" htmlType="submit" loading={save.isPending}>
                  Lưu thông tin
                </Button>
              </Flex>
            </Form>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
