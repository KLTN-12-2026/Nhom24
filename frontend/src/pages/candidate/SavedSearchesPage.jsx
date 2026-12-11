import { App, Alert, Button, Form, Input, InputNumber, Modal, Popconfirm, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteSavedSearch, listSavedSearches, updateSavedSearch } from '../../api/alerts';
import { getErrorMessage } from '../../api/axios';
import Chip, { ChipList } from '../../components/Chip';
import CitySelect from '../../components/CitySelect';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDate } from '../../components/jobFormat';
import {
  EMPLOYMENT_TYPE,
  EMPLOYMENT_TYPE_LABEL,
  JOB_CATEGORY,
  JOB_CATEGORY_LABEL,
  LEVEL,
  LEVEL_LABEL,
  WORK_MODE,
  WORK_MODE_LABEL,
} from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';
import { FREQUENCY_LABEL, FREQUENCY_OPTIONS, filterLabels, filtersToSearch } from '../../utils/savedSearch';

const MAX_SEARCHES = 10;
const NAME_MAX = 80;
const M = 1e6;
const options = (values, labels) => values.map((v) => ({ value: v, label: labels[v] }));

// Giá trị của form (lương tính bằng triệu) -> bộ lọc gửi API, bỏ trường rỗng
function formToFilters(v) {
  return {
    ...(v.q?.trim() && { q: v.q.trim() }),
    ...(v.city && { city: v.city }),
    ...(v.category?.length && { category: v.category }),
    ...(v.level?.length && { level: v.level }),
    ...(v.employmentType?.length && { employmentType: v.employmentType }),
    ...(v.workMode?.length && { workMode: v.workMode }),
    ...(v.salaryMin != null && { salaryMin: Math.round(v.salaryMin * M) }),
    ...(v.salaryMax != null && { salaryMax: Math.round(v.salaryMax * M) }),
  };
}

const filtersToForm = (f = {}) => ({
  ...f,
  salaryMin: f.salaryMin != null ? f.salaryMin / M : undefined,
  salaryMax: f.salaryMax != null ? f.salaryMax / M : undefined,
});

function EditModal({ search, onClose }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [error, setError] = useState(null);

  const mutation = useMutation({
    mutationFn: (body) => updateSavedSearch(search.id, body),
    onSuccess: () => {
      message.success('Đã cập nhật tìm kiếm');
      queryClient.invalidateQueries({ queryKey: ['saved-searches'] });
      onClose();
    },
    onError: (err) => setError(getErrorMessage(err, 'Không cập nhật được tìm kiếm')),
  });

  const onFinish = (v) => {
    const filters = formToFilters(v);
    if (!Object.keys(filters).length) {
      setError('Cần ít nhất một bộ lọc.');
      return;
    }
    setError(null);
    mutation.mutate({ name: v.name.trim(), frequency: v.frequency, filters });
  };

  return (
    <Modal
      title="Sửa tìm kiếm"
      open
      onCancel={onClose}
      okText="Lưu thay đổi"
      cancelText="Hủy"
      okButtonProps={{ loading: mutation.isPending }}
      onOk={() => form.submit()}
      destroyOnHidden
      width="min(520px, calc(100vw - 32px))"
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={{ name: search.name, frequency: search.frequency, ...filtersToForm(search.filters) }}
        onFinish={onFinish}
      >
        <Form.Item
          label="Tên tìm kiếm"
          name="name"
          rules={[{ required: true, whitespace: true, message: 'Vui lòng đặt tên' }, { max: NAME_MAX, message: `Tối đa ${NAME_MAX} ký tự` }]}
        >
          <Input maxLength={NAME_MAX} />
        </Form.Item>
        <Form.Item label="Tần suất thông báo" name="frequency">
          <Select options={FREQUENCY_OPTIONS} />
        </Form.Item>
        <Form.Item label="Từ khóa" name="q">
          <Input allowClear maxLength={100} placeholder="Vị trí, kỹ năng, công ty" />
        </Form.Item>
        <Form.Item label="Thành phố" name="city">
          <CitySelect placeholder="Tất cả thành phố" aria-label="Thành phố" />
        </Form.Item>
        <Form.Item label="Ngành nghề" name="category">
          <Select mode="multiple" allowClear optionFilterProp="label" placeholder="Tất cả ngành" options={options(JOB_CATEGORY, JOB_CATEGORY_LABEL)} />
        </Form.Item>
        <Form.Item label="Cấp bậc" name="level">
          <Select mode="multiple" allowClear placeholder="Mọi cấp bậc" options={options(LEVEL, LEVEL_LABEL)} />
        </Form.Item>
        <Form.Item label="Hợp đồng" name="employmentType">
          <Select mode="multiple" allowClear placeholder="Mọi loại hợp đồng" options={options(EMPLOYMENT_TYPE, EMPLOYMENT_TYPE_LABEL)} />
        </Form.Item>
        <Form.Item label="Hình thức làm việc" name="workMode">
          <Select mode="multiple" allowClear placeholder="Mọi hình thức" options={options(WORK_MODE, WORK_MODE_LABEL)} />
        </Form.Item>
        <div className="ss-salary">
          <Form.Item label="Lương từ (triệu)" name="salaryMin">
            <InputNumber min={0} step={1} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="Lương đến (triệu)" name="salaryMax">
            <InputNumber min={0} step={1} style={{ width: '100%' }} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}

function SearchCard({ search, onEdit }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['saved-searches'] });

  const setFrequency = useMutation({
    mutationFn: (frequency) => updateSavedSearch(search.id, { frequency }),
    onSuccess: (_, frequency) => {
      message.success(frequency === 'off' ? 'Đã tắt thông báo cho tìm kiếm này' : 'Đã cập nhật tần suất thông báo');
      refresh();
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không cập nhật được tần suất')),
  });
  const remove = useMutation({
    mutationFn: () => deleteSavedSearch(search.id),
    onSuccess: () => {
      message.success('Đã xóa tìm kiếm');
      refresh();
    },
    onError: (err) => message.error(getErrorMessage(err, 'Không xóa được tìm kiếm')),
  });

  const labels = filterLabels(search.filters);
  const off = search.frequency === 'off';
  const query = filtersToSearch(search.filters);

  return (
    <article className={`panel ss-card${off ? ' ss-card--off' : ''}`}>
      <div className="panel__body">
        <div className="ss-card__top">
          <div style={{ minWidth: 0 }}>
            <h2 className="ss-card__name">{search.name}</h2>
            <p className="ss-card__meta">
              <strong className="num">{search.openMatchCount}</strong> tin đang khớp
              {search.lastAlertAt && <> · Báo gần nhất {formatDate(search.lastAlertAt)}</>}
            </p>
          </div>
          <Select
            size="middle"
            value={search.frequency}
            options={FREQUENCY_OPTIONS}
            loading={setFrequency.isPending}
            onChange={(v) => setFrequency.mutate(v)}
            aria-label={`Tần suất thông báo cho ${search.name}`}
            className="ss-card__freq"
          />
        </div>
        <ChipList>
          {labels.map((l) => (
            <Chip key={l}>{l}</Chip>
          ))}
        </ChipList>
        <div className="ss-card__actions">
          <Link to={`/jobs${query ? `?${query}` : ''}`}>
            <Button type="primary">Xem việc làm</Button>
          </Link>
          <Button onClick={() => onEdit(search)}>Sửa</Button>
          {!off && (
            <Button loading={setFrequency.isPending} onClick={() => setFrequency.mutate('off')}>
              Tắt thông báo
            </Button>
          )}
          <Popconfirm
            title="Xóa tìm kiếm này?"
            description="Bạn sẽ không nhận thông báo cho tìm kiếm này nữa."
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => remove.mutate()}
          >
            <Button danger loading={remove.isPending}>
              Xóa
            </Button>
          </Popconfirm>
        </div>
      </div>
    </article>
  );
}

export default function SavedSearchesPage() {
  usePageMeta('Tìm kiếm đã lưu');
  const [editing, setEditing] = useState(null);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['saved-searches', 'list'],
    queryFn: () => listSavedSearches({ limit: MAX_SEARCHES }),
  });

  return (
    <div>
      <PageHeader
        title="Tìm kiếm đã lưu"
        subtitle={
          data
            ? `${data.meta.total}/${MAX_SEARCHES} tìm kiếm. Khi có tin mới khớp, bạn nhận thông báo ở chuông và qua email.`
            : 'Khi có tin mới khớp, bạn nhận thông báo ở chuông và qua email.'
        }
        extra={
          <Link to="/account#thong-bao">
            <Button>Cài đặt thông báo</Button>
          </Link>
        }
      />
      {isLoading ? (
        <div className="stack" role="status" aria-label="Đang tải tìm kiếm đã lưu">
          {[0, 1].map((i) => (
            <div key={i} className="panel panel__body" aria-hidden="true">
              <Bone w="40%" h={18} />
              <Bone w="25%" h={13} style={{ marginTop: 10 }} />
              <Bone w="70%" h={22} style={{ marginTop: 16 }} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.items.length === 0 ? (
        <EmptyState
          boxed
          title="Bạn chưa lưu tìm kiếm nào"
          description="Chọn bộ lọc ở trang việc làm (từ khóa, thành phố, ngành, cấp bậc, mức lương) rồi bấm Lưu tìm kiếm. Hệ thống sẽ báo khi có tin mới khớp, bạn không cần quay lại tìm."
        >
          <Link to="/jobs">
            <Button type="primary">Đi tới danh sách việc làm</Button>
          </Link>
        </EmptyState>
      ) : (
        <div className="stack">
          {data.items.map((search) => (
            <SearchCard key={search.id} search={search} onEdit={setEditing} />
          ))}
        </div>
      )}
      {editing && <EditModal key={editing.id} search={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
