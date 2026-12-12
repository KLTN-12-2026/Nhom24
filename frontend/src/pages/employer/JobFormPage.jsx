import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import {
  App,
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getErrorCode, getErrorDetails, getErrorMessage } from '../../api/axios';
import { getMyCompany } from '../../api/companies';
import { createJob, getJob, updateJob, updateJobStatus } from '../../api/jobs';
import ErrorState from '../../components/ErrorState';
import JobDetailView from '../../components/JobDetailView';
import Loading from '../../components/Loading';
import OtpModal from '../../components/OtpModal';
import PageHeader from '../../components/PageHeader';
import SkillSelect from '../../components/SkillSelect';
import { JobStatusTag } from '../../components/StatusTag';
import {
  EDUCATION_LABEL,
  EMPLOYMENT_TYPE_LABEL,
  JOB_CATEGORY_LABEL,
  LEVEL_LABEL,
  WORK_MODE_LABEL,
} from '../../constants';
import { useAuth } from '../../context/AuthContext';
import CitySelect from '../../components/CitySelect';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const toOptions = (values, labels) => values.map((v) => ({ value: v, label: labels[v] || v }));
const moneyFormatter = (v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const moneyParser = (v) => v?.replace(/\./g, '');

const DEFAULT_DEADLINE_DAYS = 30;
const EXTEND_STEPS = [7, 14, 30];

const skillNamesValidator = (label, min, max) => (_, value) => {
  const list = value || [];
  if (list.length < min) return Promise.reject(new Error(`Cần ít nhất ${min} ${label}`));
  if (list.length > max) return Promise.reject(new Error(`Tối đa ${max} ${label}`));
  if (list.some((s) => s.length > 60)) return Promise.reject(new Error('Tên kỹ năng tối đa 60 ký tự'));
  return Promise.resolve();
};

const uniqueByLower = (names) => {
  const seen = new Set();
  return names.filter((n) => {
    const k = n.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

const cleanLines = (lines) => (lines || []).map((l) => (l || '').trim()).filter(Boolean);

function toFormValues(job, { copy = false } = {}) {
  return {
    title: job.title,
    category: job.category,
    level: job.level,
    employmentType: job.employmentType,
    workMode: job.workMode,
    city: job.city,
    address: job.address || undefined,
    negotiable: !!job.salary?.negotiable,
    salaryMin: job.salary?.min ?? undefined,
    salaryMax: job.salary?.max ?? undefined,
    requiredSkills: (job.requiredSkills || []).map((s) => s.name),
    niceToHaveSkills: (job.niceToHaveSkills || []).map((s) => s.name),
    minYearsExperience: job.minYearsExperience ?? 0,
    maxYearsExperience: job.maxYearsExperience ?? undefined,
    minEducation: job.minEducation || 'none',
    vacancies: job.vacancies ?? 1,
    // Bản sao: hạn nộp tính lại từ hôm nay, tin cũ có thể đã hết hạn
    deadline: copy || !job.deadline ? dayjs().add(DEFAULT_DEADLINE_DAYS, 'day') : dayjs(job.deadline),
    description: job.description,
    requirements: job.requirements,
    benefitList: job.benefitList?.length ? job.benefitList : [],
    howToApply: job.howToApply || undefined,
  };
}

function toPayload(v) {
  const required = uniqueByLower(v.requiredSkills || []);
  const requiredKeys = new Set(required.map((s) => s.toLowerCase()));
  const nice = uniqueByLower(v.niceToHaveSkills || []).filter((s) => !requiredKeys.has(s.toLowerCase()));
  const benefitList = cleanLines(v.benefitList);
  const negotiable = !!v.negotiable;
  return {
    title: v.title.trim(),
    description: v.description.trim(),
    requirements: v.requirements.trim(),
    benefitList,
    benefits: benefitList.join('\n'), // giữ trường văn bản cũ đồng bộ với danh sách
    howToApply: (v.howToApply || '').trim(),
    category: v.category,
    level: v.level,
    employmentType: v.employmentType,
    workMode: v.workMode,
    city: v.city.trim(),
    address: (v.address || '').trim(),
    salary: {
      min: negotiable ? null : (v.salaryMin ?? null),
      max: negotiable ? null : (v.salaryMax ?? null),
      currency: 'VND',
      negotiable,
    },
    requiredSkills: required.map((name) => ({ name })),
    niceToHaveSkills: nice.map((name) => ({ name })),
    minYearsExperience: v.minYearsExperience ?? 0,
    maxYearsExperience: v.maxYearsExperience ?? null,
    minEducation: v.minEducation || 'none',
    vacancies: v.vacancies ?? 1,
    deadline: v.deadline.endOf('day').toISOString(),
  };
}

// Dựng đối tượng tin giống `GET /jobs/:id` từ giá trị đang nhập, để xem trước bằng đúng giao diện trang chi tiết
function previewJob(v = {}, company, base) {
  const names = (list) => uniqueByLower(list || []).map((name) => ({ name, normalized: name.toLowerCase() }));
  const deadline = v.deadline ? v.deadline.endOf('day').toISOString() : dayjs().add(DEFAULT_DEADLINE_DAYS, 'day').toISOString();
  const postedAt = base?.postedAt || new Date().toISOString();
  return {
    id: base?.id || 'preview',
    title: v.title?.trim() || 'Chưa có tiêu đề',
    description: v.description?.trim() || 'Chưa có mô tả công việc.',
    requirements: v.requirements?.trim() || 'Chưa có yêu cầu ứng viên.',
    benefitList: cleanLines(v.benefitList),
    howToApply: v.howToApply?.trim() || undefined,
    category: v.category || 'other',
    level: v.level || 'junior',
    employmentType: v.employmentType || 'full-time',
    workMode: v.workMode || 'onsite',
    city: v.city?.trim() || '',
    address: v.address?.trim() || '',
    salary: {
      min: v.negotiable ? null : (v.salaryMin ?? null),
      max: v.negotiable ? null : (v.salaryMax ?? null),
      currency: 'VND',
      negotiable: !!v.negotiable,
    },
    requiredSkills: names(v.requiredSkills),
    niceToHaveSkills: names(v.niceToHaveSkills),
    minYearsExperience: v.minYearsExperience ?? 0,
    maxYearsExperience: v.maxYearsExperience ?? null,
    minEducation: v.minEducation || 'none',
    vacancies: v.vacancies ?? 1,
    deadline,
    status: 'published', // xem trước như khi đã đăng
    postedAt,
    viewsCount: base?.viewsCount ?? 0,
    applicationsCount: base?.applicationsCount ?? 0,
    labels: base?.labels ?? ['new'],
    company: company ? { ...company, openJobsCount: Math.max(company.openJobsCount ?? 0, 1) } : null,
  };
}

// Tên trường trong `details` của backend -> tên trường của biểu mẫu
const fieldName = (f = '') => {
  const root = f.split('.')[0];
  if (root === 'salary') return 'salaryMax';
  return root;
};

const EDIT_TABS = [
  { value: 'edit', label: 'Soạn tin' },
  { value: 'preview', label: 'Xem trước' },
];

export default function JobFormPage() {
  usePageMeta('Tin tuyển dụng');
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const copyFrom = !id ? searchParams.get('from') : null; // nhân bản tin: /employer/jobs/new?from=:id
  const isEdit = !!id;
  const { message } = App.useApp();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const enums = useEnums();
  const [form] = Form.useForm();
  const negotiable = Form.useWatch('negotiable', form);
  const watched = Form.useWatch([], form);
  const mode = useRef('save');
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState(searchParams.get('tab') === 'preview' ? 'preview' : 'edit');
  const [otpOpen, setOtpOpen] = useState(false);

  const sourceId = id || copyFrom;
  const { data: job, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['job', 'edit', sourceId],
    queryFn: () => getJob(sourceId),
    enabled: !!sourceId,
    staleTime: 0,
    gcTime: 0,
  });
  const { data: company } = useQuery({ queryKey: ['company', 'me'], queryFn: getMyCompany });

  useEffect(() => {
    if (job && !loaded) {
      form.setFieldsValue(toFormValues(job, { copy: !!copyFrom }));
      setLoaded(true);
    }
  }, [job, loaded, form, copyFrom]);

  const onSaveError = (err) => {
    const details = getErrorDetails(err);
    if (details.length) {
      form.setFields(details.map((d) => ({ name: fieldName(d.field), errors: [d.message] })));
      setTab('edit');
    }
    if (['PHONE_NOT_VERIFIED', 'PHONE_REQUIRED'].includes(getErrorCode(err))) setOtpOpen(true);
    message.error(getErrorMessage(err, 'Không lưu được tin tuyển dụng'));
  };

  const refresh = () => {
    ['jobs', 'job', 'employer-dashboard'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  };

  const save = useMutation({
    mutationFn: async (values) => {
      const payload = toPayload(values);
      const saved = isEdit ? await updateJob(id, payload) : await createJob(payload);
      const next = { save: null, submit: 'pending', draft: 'draft' }[mode.current];
      if (!next) return { saved, statusError: null };
      try {
        const updated = await updateJobStatus(saved.id, next);
        return { saved: updated, statusError: null, next };
      } catch (statusError) {
        return { saved, statusError, next };
      }
    },
    onSuccess: ({ saved, statusError, next }) => {
      refresh();
      if (statusError) {
        if (['PHONE_NOT_VERIFIED', 'PHONE_REQUIRED'].includes(getErrorCode(statusError))) setOtpOpen(true);
        message.warning(`Đã lưu tin nhưng chưa ${next === 'pending' ? 'gửi duyệt' : 'chuyển về nháp'} được: ${getErrorMessage(statusError)}`);
        navigate(`/employer/jobs/${saved.id}/edit`, { replace: true });
        return;
      }
      if (next === 'pending') {
        // v1.27: công ty đã xác minh có thể được đăng ngay; chỉ nói kết quả, không nêu lý do chi tiết
        if (saved.status === 'published') message.success('Tin đã được đăng, ứng viên có thể thấy ngay');
        else message.info(`Tin đang chờ duyệt. ${saved.reviewInfo?.message ?? ''}`.trim(), 6);
      } else if (next === 'draft') message.success('Đã lưu, tin được chuyển về bản nháp');
      else if (isEdit && job?.status === 'published' && saved.status === 'pending') {
        message.warning('Đã lưu. Tin đang chờ duyệt lại và tạm ẩn với ứng viên cho tới khi được duyệt.', 6);
      } else message.success(isEdit ? 'Đã lưu thay đổi' : 'Đã lưu tin ở dạng bản nháp');
      navigate('/employer/jobs');
    },
    onError: onSaveError,
  });

  const submit = (m) => {
    mode.current = m;
    form.submit();
  };

  if (sourceId && isLoading) return <Loading />;
  if (sourceId && isError) return <ErrorState error={error} onRetry={refetch} />;
  if (job && String(job.employerId) !== String(user?.id)) {
    return <ErrorState message="Bạn không phải chủ của tin tuyển dụng này" />;
  }

  const original = isEdit && job?.deadline ? dayjs(job.deadline) : null;
  const status = isEdit ? job.status : 'draft';
  const extendDeadline = (days) => {
    const current = form.getFieldValue('deadline');
    const from = current && current.isAfter(dayjs()) ? current : dayjs();
    form.setFieldValue('deadline', from.add(days, 'day'));
    form.validateFields(['deadline']).catch(() => {});
  };

  return (
    <div>
      <PageHeader
        title={isEdit ? 'Sửa tin tuyển dụng' : copyFrom ? 'Đăng tin từ bản sao' : 'Đăng tin tuyển dụng'}
        subtitle={
          isEdit ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              Trạng thái hiện tại: <JobStatusTag status={job.status} />
            </span>
          ) : copyFrom ? (
            'Nội dung được sao chép từ tin cũ. Hãy kiểm tra lại tiêu đề, hạn nộp rồi lưu như một tin mới.'
          ) : (
            'Tin được lưu ở dạng nháp, gửi duyệt khi đã sẵn sàng'
          )
        }
        extra={<Segmented value={tab} onChange={setTab} options={EDIT_TABS} />}
      />
      {isEdit && job.status === 'rejected' && (
        <Alert
          type="error"
          style={{ marginBottom: 16 }}
          message="Tin bị từ chối"
          description={`${job.reviewNote ? `Lý do: ${job.reviewNote}. ` : ''}Hãy chỉnh sửa rồi chọn "Lưu và chuyển về nháp", sau đó gửi duyệt lại.`}
        />
      )}
      {isEdit && job.status === 'published' && (
        <Alert
          type="info"
          style={{ marginBottom: 16 }}
          message="Tin đang hiển thị công khai. Thay đổi sẽ có hiệu lực ngay và hệ thống tính lại độ phù hợp bằng AI."
          description="Sửa tiêu đề, mô tả, yêu cầu, quyền lợi, mức lương hoặc địa điểm có thể khiến tin cần được duyệt lại."
        />
      )}
      {isEdit && job.status === 'pending' && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Tin đang chờ duyệt" description={job.reviewInfo?.message} />
      )}
      {isEdit && job.status === 'closed' && (
        <Alert type="info" style={{ marginBottom: 16 }} message="Tin đã đóng. Muốn tuyển tiếp, hãy gia hạn hạn nộp rồi bấm Mở lại ở danh sách tin." />
      )}
      {tab === 'preview' && (
        <div className="preview-frame" style={{ marginBottom: 16 }}>
          <Alert
            style={{ marginBottom: 16 }}
            type="info"
            showIcon={false}
            message="Đây là cách ứng viên nhìn thấy tin của bạn. Bấm Soạn tin để chỉnh sửa."
          />
          <div className="job-page">
            <JobDetailView
              job={previewJob(watched, company, isEdit ? job : undefined)}
              actions={
                <>
                  <Button type="primary" size="large" tabIndex={-1}>
                    Ứng tuyển
                  </Button>
                  <Button size="large" tabIndex={-1}>
                    Lưu tin
                  </Button>
                  <Button size="large" tabIndex={-1}>
                    Sao chép liên kết
                  </Button>
                </>
              }
            />
          </div>
        </div>
      )}
      <Form
        form={form}
        layout="vertical"
        requiredMark="optional"
        scrollToFirstError
        onFinish={(v) => save.mutate(v)}
        onFinishFailed={() => setTab('edit')}
        style={tab === 'preview' ? { display: 'none' } : undefined}
        initialValues={{
          negotiable: false,
          minYearsExperience: 0,
          minEducation: 'none',
          vacancies: 1,
          requiredSkills: [],
          niceToHaveSkills: [],
          benefitList: [],
          deadline: dayjs().add(DEFAULT_DEADLINE_DAYS, 'day'),
        }}
      >
        <Flex vertical gap={16}>
          <Card title="Thông tin chung">
            <Row gutter={16}>
              <Col span={24}>
                <Form.Item
                  name="title"
                  label="Tiêu đề"
                  rules={[
                    { required: true, whitespace: true, message: 'Tiêu đề là bắt buộc' },
                    { max: 200, message: 'Tiêu đề tối đa 200 ký tự' },
                  ]}
                >
                  <Input showCount maxLength={200} placeholder="Ví dụ: Kế toán tổng hợp" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item name="category" label="Ngành nghề" rules={[{ required: true, message: 'Chọn ngành nghề' }]}>
                  <Select showSearch optionFilterProp="label" options={toOptions(enums.JOB_CATEGORY, JOB_CATEGORY_LABEL)} placeholder="Chọn" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item name="level" label="Cấp bậc" rules={[{ required: true, message: 'Chọn cấp bậc' }]}>
                  <Select options={toOptions(enums.LEVEL, LEVEL_LABEL)} placeholder="Chọn" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item name="employmentType" label="Hình thức hợp đồng" rules={[{ required: true, message: 'Chọn hình thức hợp đồng' }]}>
                  <Select options={toOptions(enums.EMPLOYMENT_TYPE, EMPLOYMENT_TYPE_LABEL)} placeholder="Chọn" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12} xl={6}>
                <Form.Item name="workMode" label="Hình thức làm việc" rules={[{ required: true, message: 'Chọn hình thức làm việc' }]}>
                  <Select options={toOptions(enums.WORK_MODE, WORK_MODE_LABEL)} placeholder="Chọn" />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  name="city"
                  label="Thành phố"
                  rules={[{ required: true, whitespace: true, message: 'Chọn tỉnh/thành' }]}
                  extra="Tin làm việc từ xa chọn “Làm việc từ xa / Toàn quốc”"
                >
                  <CitySelect mode="form" placeholder="Chọn tỉnh/thành" />
                </Form.Item>
              </Col>
              <Col xs={24} md={16}>
                <Form.Item name="address" label="Địa chỉ làm việc" rules={[{ max: 300, message: 'Tối đa 300 ký tự' }]}>
                  <Input placeholder="Số nhà, đường, quận/huyện" />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          <Card title="Mức lương">
            <Row gutter={16} align="bottom">
              <Col xs={24} md={8}>
                <Form.Item name="negotiable" label="Cách trả lương">
                  <Segmented
                    block
                    options={[
                      { value: false, label: 'Khoảng lương' },
                      { value: true, label: 'Thỏa thuận' },
                    ]}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item
                  name="salaryMin"
                  label="Từ (VND/tháng)"
                  dependencies={['negotiable']}
                  rules={[
                    { type: 'number', min: 0, message: 'Lương không được âm' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        if (getFieldValue('negotiable') || value != null || getFieldValue('salaryMax') != null) return Promise.resolve();
                        return Promise.reject(new Error('Nhập mức lương hoặc chọn Thỏa thuận'));
                      },
                    }),
                  ]}
                >
                  <InputNumber min={0} step={1000000} style={{ width: '100%' }} formatter={moneyFormatter} parser={moneyParser} disabled={!!negotiable} placeholder={negotiable ? 'Thỏa thuận' : '15.000.000'} />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item
                  name="salaryMax"
                  label="Đến (VND/tháng)"
                  dependencies={['salaryMin', 'negotiable']}
                  rules={[
                    { type: 'number', min: 0, message: 'Lương không được âm' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        const min = getFieldValue('salaryMin');
                        if (getFieldValue('negotiable') || value == null || min == null || min <= value) return Promise.resolve();
                        return Promise.reject(new Error('Mức "Từ" không được lớn hơn mức "Đến"'));
                      },
                    }),
                  ]}
                >
                  <InputNumber min={0} step={1000000} style={{ width: '100%' }} formatter={moneyFormatter} parser={moneyParser} disabled={!!negotiable} placeholder={negotiable ? 'Thỏa thuận' : '25.000.000'} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          <Card title="Kỹ năng và yêu cầu">
            <Row gutter={16}>
              <Col xs={24} xl={12}>
                <Form.Item
                  name="requiredSkills"
                  label="Kỹ năng bắt buộc"
                  required
                  rules={[{ validator: skillNamesValidator('kỹ năng bắt buộc', 1, 30) }]}
                  extra="AI dùng danh sách này để chấm điểm phù hợp, hãy nhập chính xác"
                >
                  <SkillSelect />
                </Form.Item>
              </Col>
              <Col xs={24} xl={12}>
                <Form.Item name="niceToHaveSkills" label="Kỹ năng nên có" rules={[{ validator: skillNamesValidator('kỹ năng nên có', 0, 30) }]} extra="Không bắt buộc, ứng viên có thì được cộng điểm">
                  <SkillSelect />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item name="minYearsExperience" label="Kinh nghiệm tối thiểu (năm)" rules={[{ type: 'number', min: 0, max: 50, message: 'Từ 0 đến 50 năm' }]}>
                  <InputNumber min={0} max={50} step={0.5} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={12} md={6}>
                <Form.Item
                  name="maxYearsExperience"
                  label="Kinh nghiệm tối đa (năm)"
                  dependencies={['minYearsExperience']}
                  rules={[
                    { type: 'number', min: 0, max: 50, message: 'Từ 0 đến 50 năm' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        const min = getFieldValue('minYearsExperience');
                        if (value == null || min == null || value >= min) return Promise.resolve();
                        return Promise.reject(new Error('Không được nhỏ hơn mức tối thiểu'));
                      },
                    }),
                  ]}
                >
                  <InputNumber min={0} max={50} step={0.5} style={{ width: '100%' }} placeholder="Không giới hạn" />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item name="minEducation" label="Học vấn tối thiểu">
                  <Select options={toOptions(enums.EDUCATION, EDUCATION_LABEL)} />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item
                  name="vacancies"
                  label="Số lượng tuyển"
                  rules={[{ type: 'integer', min: 1, max: 10000, message: 'Số nguyên từ 1 đến 10000' }]}
                >
                  <InputNumber min={1} max={10000} precision={0} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
          </Card>

          <Card title="Nội dung tin">
            <Form.Item
              name="description"
              label="Mô tả công việc"
              rules={[
                { required: true, whitespace: true, message: 'Mô tả công việc là bắt buộc' },
                { max: 10000, message: 'Tối đa 10000 ký tự' },
              ]}
            >
              <Input.TextArea rows={7} showCount maxLength={10000} />
            </Form.Item>
            <Form.Item
              name="requirements"
              label="Yêu cầu ứng viên"
              rules={[
                { required: true, whitespace: true, message: 'Yêu cầu ứng viên là bắt buộc' },
                { max: 10000, message: 'Tối đa 10000 ký tự' },
              ]}
            >
              <Input.TextArea rows={6} showCount maxLength={10000} />
            </Form.Item>

            <label className="ant-form-item-label" style={{ display: 'block', paddingBottom: 8 }}>
              Quyền lợi
            </label>
            <Form.List name="benefitList">
              {(fields, { add, remove }) => (
                <div>
                  {fields.length === 0 && (
                    <p className="form-note" style={{ margin: '0 0 8px' }}>
                      Chưa có quyền lợi nào. Mỗi dòng là một quyền lợi, ví dụ "Thưởng tháng 13".
                    </p>
                  )}
                  {fields.map((field) => (
                    <div className="benefit-row" key={field.key}>
                      <Form.Item
                        name={field.name}
                        rules={[{ max: 300, message: 'Mỗi quyền lợi tối đa 300 ký tự' }]}
                      >
                        <Input placeholder="Ví dụ: Bảo hiểm sức khỏe cao cấp" aria-label={`Quyền lợi ${field.name + 1}`} />
                      </Form.Item>
                      <Button aria-label={`Xóa quyền lợi ${field.name + 1}`} icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
                    </div>
                  ))}
                  <Button icon={<PlusOutlined />} onClick={() => add('')} disabled={fields.length >= 30}>
                    Thêm quyền lợi
                  </Button>
                </div>
              )}
            </Form.List>

            <Form.Item
              name="howToApply"
              label="Cách thức ứng tuyển"
              style={{ marginTop: 20 }}
              rules={[{ max: 2000, message: 'Tối đa 2000 ký tự' }]}
              extra="Bỏ trống để dùng hướng dẫn mặc định: ứng viên bấm Ứng tuyển trên trang tin"
            >
              <Input.TextArea rows={3} showCount maxLength={2000} />
            </Form.Item>
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="deadline"
                  label="Hạn nộp hồ sơ"
                  extra={
                    <span>
                      Gia hạn nhanh:{' '}
                      {EXTEND_STEPS.map((d) => (
                        <Button key={d} type="link" size="small" onClick={() => extendDeadline(d)} style={{ padding: '0 6px' }}>
                          +{d} ngày
                        </Button>
                      ))}
                    </span>
                  }
                  rules={[
                    { required: true, message: 'Chọn hạn nộp hồ sơ' },
                    {
                      validator: (_, value) => {
                        if (!value) return Promise.resolve();
                        if (original && value.isSame(original, 'day')) return Promise.resolve();
                        return value.endOf('day').isAfter(dayjs()) ? Promise.resolve() : Promise.reject(new Error('Hạn nộp phải ở tương lai'));
                      },
                    },
                  ]}
                >
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} disabledDate={(d) => d.endOf('day').isBefore(dayjs()) && !(original && d.isSame(original, 'day'))} />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Flex>
      </Form>

      <div className="savebar">
        <Button onClick={() => navigate('/employer/jobs')} disabled={save.isPending}>
          Hủy
        </Button>
        <Button onClick={() => setTab(tab === 'edit' ? 'preview' : 'edit')} disabled={save.isPending}>
          {tab === 'edit' ? 'Xem trước' : 'Quay lại soạn tin'}
        </Button>
        {status === 'rejected' ? (
          <Button type="primary" loading={save.isPending} onClick={() => submit('draft')}>
            Lưu và chuyển về nháp
          </Button>
        ) : (
          <>
            <Button loading={save.isPending && mode.current === 'save'} disabled={save.isPending} onClick={() => submit('save')}>
              {isEdit && status !== 'draft' ? 'Lưu thay đổi' : 'Lưu nháp'}
            </Button>
            {status === 'draft' && (
              <Button type="primary" loading={save.isPending && mode.current === 'submit'} disabled={save.isPending} onClick={() => submit('submit')}>
                Lưu và gửi duyệt
              </Button>
            )}
          </>
        )}
      </div>
      <OtpModal
        open={otpOpen}
        onClose={() => setOtpOpen(false)}
        onVerified={() => message.success('Số điện thoại đã xác minh, hãy thử lưu hoặc gửi duyệt lại')}
        reason="Cần xác minh số điện thoại bằng mã OTP trước khi đăng hoặc gửi duyệt tin."
      />
    </div>
  );
}
