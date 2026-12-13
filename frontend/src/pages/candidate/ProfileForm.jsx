import { DeleteOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import {
  Alert,
  App,
  AutoComplete,
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Switch,
  Tabs,
} from 'antd';
import dayjs from 'dayjs';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getErrorCode, getErrorDetails, getErrorMessage } from '../../api/axios';
import { updateMyProfile } from '../../api/candidates';
import OtpModal from '../../components/OtpModal';
import useSkillSuggestions from '../../components/useSkillSuggestions';
import {
  EDUCATION,
  EDUCATION_LABEL,
  JOB_CATEGORY,
  JOB_CATEGORY_LABEL,
  LEVEL,
  LEVEL_LABEL,
  SKILL_LEVEL,
  SKILL_TYPE,
} from '../../constants';
import { useAuth } from '../../context/AuthContext';
import { normalizePhone, phoneRule } from '../../utils/phone';
import { TAB_FIELDS, toFormValues, toTabFormValues, toTabPayload } from './profileMapper';

const SKILL_TYPE_LABEL = { technical: 'Chuyên môn', soft: 'Kỹ năng mềm', language: 'Ngoại ngữ', tool: 'Công cụ' };
const SKILL_LEVEL_LABEL = { beginner: 'Cơ bản', intermediate: 'Trung bình', advanced: 'Nâng cao', unknown: 'Chưa rõ' };

const opts = (values, labels) => values.map((v) => ({ value: v, label: labels[v] }));
const categoryOptions = opts(JOB_CATEGORY, JOB_CATEGORY_LABEL);
const monthPicker = { picker: 'month', format: 'MM/YYYY', style: { width: '100%' }, placeholder: 'Tháng/năm' };
const yearRules = [{ type: 'number', min: 1950, max: 2100, message: 'Năm không hợp lệ' }];

// Ô bắt buộc của tab "Thông tin chung"; `whitespace` chỉ dùng cho ô chữ
const mustEnter = (message) => ({ required: true, whitespace: true, message });
const mustHave = (message) => ({ required: true, message });

const youngestBirthDate = () => dayjs().subtract(15, 'year').endOf('day');
const oldestBirthDate = () => dayjs().subtract(81, 'year').add(1, 'day').startOf('day');
const isOutOfAgeRange = (d) => d.isAfter(youngestBirthDate()) || d.isBefore(oldestBirthDate());
const birthDateRule = {
  validator: (_, d) => {
    if (!d || !isOutOfAgeRange(d)) return Promise.resolve();
    return Promise.reject(new Error(d.isAfter(dayjs()) ? 'Ngày sinh không được ở tương lai' : 'Tuổi phải từ 15 đến 80'));
  },
};

function SkillRow({ field, remove }) {
  const { options, setTerm } = useSkillSuggestions();
  return (
    <div className="repeat-row" style={{ '--cols': 'minmax(0,1fr) 150px 150px 32px' }}>
      <Form.Item name={[field.name, 'name']} rules={[{ required: true, whitespace: true, message: 'Nhập tên kỹ năng' }, { max: 60, message: 'Tối đa 60 ký tự' }]}>
        <AutoComplete options={options} onSearch={setTerm} placeholder="Tên kỹ năng (VD: React, SQL)" filterOption={false} />
      </Form.Item>
      <Form.Item name={[field.name, 'type']}>
        <Select allowClear placeholder="Loại" options={opts(SKILL_TYPE, SKILL_TYPE_LABEL)} />
      </Form.Item>
      <Form.Item name={[field.name, 'level']}>
        <Select allowClear placeholder="Mức độ" options={opts(SKILL_LEVEL, SKILL_LEVEL_LABEL)} />
      </Form.Item>
      <Button type="text" danger aria-label="Xóa kỹ năng" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
    </div>
  );
}

function RepeatCard({ title, onRemove, children }) {
  return (
    <div className="repeat-box">
      <div className="repeat-box__head">
        <span>{title}</span>
        <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={onRemove}>
          Xóa
        </Button>
      </div>
      {children}
    </div>
  );
}

const AddButton = ({ onClick, children }) => (
  <Button type="dashed" icon={<PlusOutlined />} onClick={onClick} block>
    {children}
  </Button>
);

// Ô số điện thoại kèm trạng thái xác minh. Nút "Xác minh" dùng chung PhoneVerifyBox (qua OtpModal).
function PhoneStatus({ profile }) {
  const form = Form.useFormInstance();
  const phoneValue = Form.useWatch('phone', form);
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const [open, setOpen] = useState(false);

  const saved = Boolean(profile.phone) && normalizePhone(phoneValue) === profile.phone;
  if (!profile.phone) return <span className="muted">Lưu hồ sơ để có thể xác minh số điện thoại.</span>;
  if (!saved) return <span className="muted">Số mới cần được lưu rồi xác minh lại.</span>;
  if (profile.phoneVerified) return <span className="account__tag account__tag--ok">Đã xác minh</span>;

  const onVerified = async () => {
    const account = await refreshUser().catch(() => null);
    queryClient.setQueryData(['profile'], (old) => ({ ...old, phoneVerified: true, ...(account && { phone: account.phone }) }));
    queryClient.invalidateQueries({ queryKey: ['account'] });
  };
  return (
    <>
      <span className="account__tag account__tag--warn">Chưa xác minh</span>{' '}
      <Button size="small" onClick={() => setOpen(true)}>
        Xác minh
      </Button>
      <OtpModal open={open} onClose={() => setOpen(false)} onVerified={onVerified} />
    </>
  );
}

function GeneralTab({ profile }) {
  return (
    <Row gutter={16}>
      <Col xs={24}>
        <Form.Item
          label="Họ và tên"
          name="fullName"
          rules={[mustEnter('Vui lòng nhập họ và tên'), { max: 100, message: 'Họ tên tối đa 100 ký tự' }]}
        >
          <Input autoComplete="name" placeholder="VD: Nguyễn Văn An" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Chức danh / tiêu đề hồ sơ" name="headline" rules={[mustEnter('Vui lòng nhập chức danh / tiêu đề hồ sơ'), { max: 150, message: 'Tối đa 150 ký tự' }]}>
          <Input placeholder="VD: Lập trình viên React" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Nơi ở (tỉnh/thành)" name="location" rules={[mustEnter('Vui lòng nhập nơi ở'), { max: 100, message: 'Tối đa 100 ký tự' }]}>
          <Input placeholder="VD: Hà Nội" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item
          label="Số điện thoại"
          name="phone"
          rules={[mustEnter('Vui lòng nhập số điện thoại hợp lệ'), phoneRule]}
          extra={
            <>
              Bắt buộc khi ứng tuyển. Chỉ nhà tuyển dụng của tin bạn đã nộp đơn mới thấy số này. <PhoneStatus profile={profile} />
            </>
          }
        >
          <Input inputMode="tel" autoComplete="tel" placeholder="VD: 0912 345 678" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Ngày sinh" name="dateOfBirth" rules={[mustHave('Vui lòng chọn ngày sinh'), birthDateRule]}>
          <DatePicker
            format="DD/MM/YYYY"
            style={{ width: '100%' }}
            placeholder="Chọn ngày"
            defaultPickerValue={dayjs().subtract(22, 'year')}
            disabledDate={(d) => d && isOutOfAgeRange(d)}
          />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Số năm kinh nghiệm" name="totalYearsExperience" rules={[mustHave('Vui lòng nhập số năm kinh nghiệm (chưa có thì nhập 0)')]}>
          <InputNumber min={0} max={60} step={0.5} style={{ width: '100%' }} placeholder="VD: 2.5" />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="Trình độ học vấn cao nhất" name="highestEducation" rules={[mustHave('Vui lòng chọn trình độ học vấn cao nhất')]}>
          <Select allowClear placeholder="Chọn" options={opts(EDUCATION, EDUCATION_LABEL)} />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="Lĩnh vực chính" name="primaryField" rules={[mustHave('Vui lòng chọn lĩnh vực chính')]}>
          <Select allowClear showSearch optionFilterProp="label" placeholder="Chọn" options={categoryOptions} />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="Cấp bậc hiện tại" name="seniority" rules={[mustHave('Vui lòng chọn cấp bậc hiện tại')]}>
          <Select allowClear placeholder="Chọn" options={opts(LEVEL, LEVEL_LABEL)} />
        </Form.Item>
      </Col>
      <Col xs={24}>
        <Form.Item label="Giới thiệu bản thân" name="about" rules={[mustEnter('Vui lòng nhập giới thiệu bản thân'), { max: 5000, message: 'Tối đa 5000 ký tự' }]}>
          <Input.TextArea rows={5} showCount maxLength={5000} placeholder="Tóm tắt kinh nghiệm, thế mạnh và định hướng của bạn" />
        </Form.Item>
      </Col>
    </Row>
  );
}

function GoalTab() {
  return (
    <Row gutter={16}>
      <Col xs={24} md={12}>
        <Form.Item label="Vị trí mục tiêu" name="targetRole" rules={[{ max: 150, message: 'Tối đa 150 ký tự' }]} extra="Dùng cho gợi ý và tư vấn nghề nghiệp">
          <Input placeholder="VD: Backend Developer" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Ngành nghề mục tiêu" name="targetCategory">
          <Select allowClear showSearch optionFilterProp="label" placeholder="Chọn ngành nghề" options={categoryOptions} />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Lương mong muốn tối thiểu (VND)" name="expectedMin">
          <InputNumber min={0} step={1000000} style={{ width: '100%' }} formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '')} parser={(v) => v?.replace(/\./g, '')} />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item
          label="Lương mong muốn tối đa (VND)"
          name="expectedMax"
          dependencies={['expectedMin']}
          rules={[
            ({ getFieldValue }) => ({
              validator(_, value) {
                const min = getFieldValue('expectedMin');
                if (value == null || min == null || min <= value) return Promise.resolve();
                return Promise.reject(new Error('Lương tối đa phải lớn hơn hoặc bằng lương tối thiểu'));
              },
            }),
          ]}
        >
          <InputNumber min={0} step={1000000} style={{ width: '100%' }} formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '')} parser={(v) => v?.replace(/\./g, '')} />
        </Form.Item>
      </Col>
    </Row>
  );
}

function SkillsTab() {
  return (
    <Form.List name="skills">
      {(fields, { add, remove }) => (
        <>
          {fields.length === 0 && <p className="form-group-hint">Chưa có kỹ năng nào. Thêm kỹ năng để AI so khớp với tin tuyển dụng.</p>}
          {fields.map((field) => (
            <SkillRow key={field.key} field={field} remove={remove} />
          ))}
          <AddButton onClick={() => add({ level: 'intermediate' })}>Thêm kỹ năng</AddButton>
        </>
      )}
    </Form.List>
  );
}

function ExperienceTab() {
  return (
    <Form.List name="experiences">
      {(fields, { add, remove }) => (
        <>
          {fields.length === 0 && <p className="form-group-hint">Chưa có kinh nghiệm làm việc nào.</p>}
          {fields.map((field, index) => (
            <RepeatCard key={field.key} title={`Kinh nghiệm ${index + 1}`} onRemove={() => remove(field.name)}>
              <Row gutter={12}>
                <Col xs={24} md={12}>
                  <Form.Item label="Công ty" name={[field.name, 'company']} rules={[{ max: 200, message: 'Tối đa 200 ký tự' }]}>
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item label="Chức danh" name={[field.name, 'title']} rules={[{ max: 200, message: 'Tối đa 200 ký tự' }]}>
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={12} md={7}>
                  <Form.Item label="Từ tháng" name={[field.name, 'startDate']}>
                    <DatePicker {...monthPicker} />
                  </Form.Item>
                </Col>
                <Col xs={12} md={7}>
                  <Form.Item noStyle shouldUpdate={(a, b) => a.experiences?.[field.name]?.isCurrent !== b.experiences?.[field.name]?.isCurrent}>
                    {({ getFieldValue }) => (
                      <Form.Item label="Đến tháng" name={[field.name, 'endDate']}>
                        <DatePicker {...monthPicker} disabled={!!getFieldValue(['experiences', field.name, 'isCurrent'])} />
                      </Form.Item>
                    )}
                  </Form.Item>
                </Col>
                <Col xs={24} md={10}>
                  <Form.Item label="Đang làm việc tại đây" name={[field.name, 'isCurrent']} valuePropName="checked">
                    <Switch />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item label="Mô tả công việc" name={[field.name, 'description']} rules={[{ max: 5000, message: 'Tối đa 5000 ký tự' }]}>
                    <Input.TextArea rows={3} />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item label="Công nghệ sử dụng" name={[field.name, 'technologies']}>
                    <Select mode="tags" tokenSeparators={[',']} open={false} placeholder="Nhập rồi nhấn Enter" />
                  </Form.Item>
                </Col>
              </Row>
            </RepeatCard>
          ))}
          <AddButton onClick={() => add({ isCurrent: false, technologies: [] })}>Thêm kinh nghiệm</AddButton>
        </>
      )}
    </Form.List>
  );
}

function EducationTab() {
  return (
    <>
      <Form.List name="educations">
        {(fields, { add, remove }) => (
          <>
            {fields.length === 0 && <p className="form-group-hint">Chưa có học vấn nào.</p>}
            {fields.map((field, index) => (
              <RepeatCard key={field.key} title={`Học vấn ${index + 1}`} onRemove={() => remove(field.name)}>
                <Row gutter={12}>
                  <Col xs={24} md={12}>
                    <Form.Item label="Trường" name={[field.name, 'school']} rules={[{ max: 200, message: 'Tối đa 200 ký tự' }]}>
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item label="Bằng cấp" name={[field.name, 'degree']}>
                      <Select allowClear options={opts(EDUCATION, EDUCATION_LABEL)} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item label="Chuyên ngành" name={[field.name, 'major']} rules={[{ max: 200, message: 'Tối đa 200 ký tự' }]}>
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={8} md={4}>
                    <Form.Item label="Từ năm" name={[field.name, 'startYear']} rules={yearRules}>
                      <InputNumber style={{ width: '100%' }} controls={false} />
                    </Form.Item>
                  </Col>
                  <Col xs={8} md={4}>
                    <Form.Item label="Đến năm" name={[field.name, 'endYear']} rules={yearRules}>
                      <InputNumber style={{ width: '100%' }} controls={false} />
                    </Form.Item>
                  </Col>
                  <Col xs={8} md={4}>
                    <Form.Item label="GPA" name={[field.name, 'gpa']} rules={[{ max: 20, message: 'Tối đa 20 ký tự' }]}>
                      <Input />
                    </Form.Item>
                  </Col>
                </Row>
              </RepeatCard>
            ))}
            <AddButton onClick={() => add({})}>Thêm học vấn</AddButton>
          </>
        )}
      </Form.List>

      <h3 className="form-group-title" style={{ marginTop: 24 }}>
        Chứng chỉ
      </h3>
      <Form.List name="certifications">
        {(fields, { add, remove }) => (
          <>
            {fields.map((field) => (
              <div className="repeat-row" key={field.key} style={{ '--cols': 'minmax(0,1fr) minmax(0,1fr) 110px 32px' }}>
                <Form.Item name={[field.name, 'name']} rules={[{ required: true, whitespace: true, message: 'Nhập tên chứng chỉ' }]}>
                  <Input placeholder="Tên chứng chỉ" />
                </Form.Item>
                <Form.Item name={[field.name, 'issuer']}>
                  <Input placeholder="Đơn vị cấp" />
                </Form.Item>
                <Form.Item name={[field.name, 'year']} rules={yearRules}>
                  <InputNumber placeholder="Năm" style={{ width: '100%' }} controls={false} />
                </Form.Item>
                <Button type="text" danger aria-label="Xóa chứng chỉ" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
              </div>
            ))}
            <AddButton onClick={() => add({})}>Thêm chứng chỉ</AddButton>
          </>
        )}
      </Form.List>

      <h3 className="form-group-title" style={{ marginTop: 24 }}>
        Ngoại ngữ
      </h3>
      <Form.List name="languages">
        {(fields, { add, remove }) => (
          <>
            {fields.map((field) => (
              <div className="repeat-row" key={field.key} style={{ '--cols': 'minmax(0,1fr) minmax(0,1fr) 32px' }}>
                <Form.Item name={[field.name, 'name']} rules={[{ required: true, whitespace: true, message: 'Nhập ngôn ngữ' }]}>
                  <Input placeholder="Ngôn ngữ (VD: English)" />
                </Form.Item>
                <Form.Item name={[field.name, 'level']}>
                  <Input placeholder="Trình độ (VD: IELTS 6.5)" />
                </Form.Item>
                <Button type="text" danger aria-label="Xóa ngoại ngữ" icon={<DeleteOutlined />} onClick={() => remove(field.name)} />
              </div>
            ))}
            <AddButton onClick={() => add({})}>Thêm ngoại ngữ</AddButton>
          </>
        )}
      </Form.List>
    </>
  );
}

const TAB_LABEL = {
  general: 'Thông tin chung',
  goal: 'Mục tiêu nghề nghiệp',
  skills: 'Kỹ năng',
  experience: 'Kinh nghiệm',
  education: 'Học vấn & chứng chỉ',
};

export default function ProfileForm({ form, profile, onSaved }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('general');
  const [serverError, setServerError] = useState(null);

  const save = useMutation({
    mutationFn: ({ payload }) => updateMyProfile(payload),
    onSuccess: (data, { tab }) => {
      setServerError(null);
      queryClient.setQueryData(['profile'], data);
      // Chỉ nạp lại tab vừa lưu, thay đổi chưa lưu ở tab khác được giữ nguyên
      form.setFieldsValue(toTabFormValues(data, tab));
      onSaved?.(data);
      refreshUser().catch(() => {}); // họ tên và số điện thoại nằm ở tài khoản
      queryClient.invalidateQueries({ queryKey: ['account'] });
      message.success(`Đã lưu mục ${TAB_LABEL[tab]}`);
      const values = form.getFieldsValue(true);
      const saved = toFormValues(data);
      const unsaved = Object.keys(TAB_FIELDS).filter(
        (t) => t !== tab && JSON.stringify(toTabPayload(values, t)) !== JSON.stringify(toTabPayload(saved, t)),
      );
      if (unsaved.length) message.warning(`${unsaved.map((t) => TAB_LABEL[t]).join(', ')} có thay đổi chưa lưu`, 5);
      // Hồ sơ đổi thì điểm phù hợp và gợi ý cũ không còn đúng
      ['match', 'recommendations'].forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
    },
    onError: (err) => {
      const details = getErrorDetails(err);
      setServerError({
        message: getErrorMessage(err, 'Không lưu được hồ sơ'),
        details: getErrorCode(err) === 'VALIDATION_ERROR' ? details : [],
      });
    },
  });

  // Chỉ kiểm tra và gửi phần của tab đang mở; "Thông tin chung" chỉ bắt buộc khi lưu từ chính tab đó
  const submit = async () => {
    const tab = activeTab;
    setServerError(null);
    try {
      await form.validateFields(TAB_FIELDS[tab], { recursive: true });
    } catch ({ errorFields }) {
      const name = errorFields?.[0]?.name;
      if (!name) return;
      message.error('Vui lòng kiểm tra lại các trường báo lỗi');
      form.scrollToField(name, { block: 'center' });
      return;
    }
    save.mutate({ tab, payload: toTabPayload(form.getFieldsValue(true), tab) });
  };

  const tabs = [
    { key: 'general', children: <GeneralTab profile={profile} /> },
    { key: 'goal', children: <GoalTab /> },
    { key: 'skills', children: <SkillsTab /> },
    { key: 'experience', children: <ExperienceTab /> },
    { key: 'education', children: <EducationTab /> },
  ].map((t) => ({ ...t, label: TAB_LABEL[t.key], forceRender: true }));

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={toFormValues(profile)}
      // Chặn cách gửi mặc định (luôn kiểm tra mọi ô) để dùng submit ở trên
      onSubmitCapture={(e) => {
        e.preventDefault();
        e.stopPropagation();
        submit();
      }}
    >
      <Card title="Thông tin hồ sơ" styles={{ body: { paddingTop: 8 } }}>
        {serverError && (
          <Alert
            type="error"
            style={{ marginBottom: 16 }}
            message={serverError.message}
            description={
              serverError.details.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {serverError.details.map((d, i) => (
                    <li key={i}>
                      {d.field ? `${d.field}: ` : ''}
                      {d.message}
                    </li>
                  ))}
                </ul>
              )
            }
          />
        )}
        <Tabs
          activeKey={activeTab}
          onChange={(key) => {
            setServerError(null); // lỗi lưu của tab này không hiện ở tab khác
            setActiveTab(key);
          }}
          items={tabs}
        />
      </Card>
      <div className="savebar">
        <Button onClick={() => form.setFieldsValue(toFormValues(profile))} disabled={save.isPending}>
          Hoàn tác thay đổi
        </Button>
        <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={save.isPending}>
          Lưu hồ sơ
        </Button>
      </div>
    </Form>
  );
}
