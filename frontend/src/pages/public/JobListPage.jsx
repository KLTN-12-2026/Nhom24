import { CloseOutlined, FilterOutlined } from '@ant-design/icons';
import { Button, Checkbox, Drawer, Input, Pagination, Radio, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listJobs } from '../../api/jobs';
import Chip from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import JobCard from '../../components/JobCard';
import { JobListSkeleton } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import useSkillSuggestions from '../../components/useSkillSuggestions';
import {
  EMPLOYMENT_TYPE,
  EMPLOYMENT_TYPE_LABEL,
  JOB_CATEGORY,
  JOB_CATEGORY_LABEL,
  LEVEL,
  LEVEL_LABEL,
  POSTED_WITHIN_LABEL,
  WORK_MODE,
  WORK_MODE_LABEL,
} from '../../constants';
import CitySelect from '../../components/CitySelect';
import SaveSearchButton from '../../components/SaveSearchButton';
import usePageMeta from '../../hooks/usePageMeta';
import { SALARY_RANGES, filterLabels } from '../../utils/savedSearch';

const SORT_OPTIONS = [
  { value: 'relevance', label: 'Liên quan nhất' },
  { value: 'newest', label: 'Mới nhất' },
  { value: 'salary', label: 'Lương cao nhất' },
  { value: 'deadline', label: 'Hạn nộp gần nhất' },
];

const EXPERIENCE_RANGES = {
  '0': { label: 'Không yêu cầu', params: { experienceMax: 0 } },
  '1-2': { label: '1 - 2 năm', params: { experienceMin: 1, experienceMax: 2 } },
  '3-5': { label: '3 - 5 năm', params: { experienceMin: 3, experienceMax: 5 } },
  '5+': { label: 'Từ 5 năm', params: { experienceMin: 5 } },
};

const MULTI_KEYS = ['category', 'level', 'employmentType', 'workMode', 'skill'];
const SINGLE_KEYS = ['q', 'city', 'salary', 'exp', 'posted'];
const PAGE_SIZES = [10, 20, 50];

const rangeOptions = (ranges) => Object.entries(ranges).map(([value, { label }]) => ({ value, label }));
const toOptions = (values, labels) => values.map((v) => ({ value: v, label: labels[v] }));

// Chọn từ danh sách mã hợp lệ, bỏ giá trị lạ trên URL
const only = (values, allowed) => values.filter((v) => allowed.includes(v));

export default function JobListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { options: skillOptions, setTerm } = useSkillSuggestions();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const resultsRef = useRef(null);

  const salary = searchParams.get('salary');
  const exp = searchParams.get('exp');
  const posted = searchParams.get('posted');
  const filters = {
    q: searchParams.get('q') || undefined,
    category: only(searchParams.getAll('category'), JOB_CATEGORY),
    city: searchParams.get('city') || undefined,
    level: only(searchParams.getAll('level'), LEVEL),
    employmentType: only(searchParams.getAll('employmentType'), EMPLOYMENT_TYPE),
    workMode: only(searchParams.getAll('workMode'), WORK_MODE),
    salary: SALARY_RANGES[salary] ? salary : undefined,
    exp: EXPERIENCE_RANGES[exp] ? exp : undefined,
    posted: POSTED_WITHIN_LABEL[posted] ? posted : undefined,
    skill: searchParams.getAll('skill'),
  };
  // Tiêu đề theo bộ lọc chính (từ khóa, ngành, thành phố) để mỗi trang kết quả có tiêu đề riêng; canonical luôn về /jobs
  const topic = [filters.q, filters.category.length === 1 ? JOB_CATEGORY_LABEL[filters.category[0]] : null].filter(Boolean).join(' ');
  const where = filters.city ? ` tại ${filters.city}` : '';
  usePageMeta(
    topic || where ? `Việc làm ${topic}${where}`.replace(/\s+/g, ' ') : 'Việc làm',
    topic || where
      ? `Tin tuyển dụng ${topic}${where}: xem mức lương, yêu cầu kỹ năng và hạn nộp hồ sơ.`.replace(/\s+/g, ' ')
      : 'Tìm tin tuyển dụng theo ngành, thành phố, mức lương, kinh nghiệm, cấp bậc và hình thức làm việc.',
    { path: '/jobs' },
  );
  // Có từ khóa thì mặc định xếp theo độ liên quan; không có thì "liên quan" không có nghĩa nên về mới nhất
  const sortOptions = filters.q ? SORT_OPTIONS : SORT_OPTIONS.filter((o) => o.value !== 'relevance');
  const sort = sortOptions.some((o) => o.value === searchParams.get('sort'))
    ? searchParams.get('sort')
    : filters.q
      ? 'relevance'
      : 'newest';
  const limit = PAGE_SIZES.includes(Number(searchParams.get('limit'))) ? Number(searchParams.get('limit')) : 10;
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const apiParams = {
    q: filters.q,
    category: filters.category,
    city: filters.city,
    level: filters.level,
    employmentType: filters.employmentType,
    workMode: filters.workMode,
    postedWithin: filters.posted,
    skill: filters.skill,
    ...(filters.salary ? SALARY_RANGES[filters.salary].params : {}),
    ...(filters.exp ? EXPERIENCE_RANGES[filters.exp].params : {}),
    sort,
    page,
    limit,
  };

  // Ghi bộ lọc lên URL (chia sẻ / quay lại được); đổi bộ lọc thì về trang 1
  const update = (patch, { keepPage = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      next.delete(key);
      if (Array.isArray(value)) value.forEach((v) => next.append(key, v));
      else if (value !== undefined && value !== null && value !== '') next.set(key, value);
    });
    if (!keepPage) next.delete('page');
    setSearchParams(next);
  };

  // Chip bộ lọc đang chọn, mỗi chip xóa được riêng
  const chips = [
    filters.q && { id: 'q', label: `Từ khóa: ${filters.q}`, remove: () => update({ q: undefined }) },
    ...filters.category.map((v) => ({
      id: `category-${v}`,
      label: JOB_CATEGORY_LABEL[v],
      remove: () => update({ category: filters.category.filter((x) => x !== v) }),
    })),
    filters.city && { id: 'city', label: filters.city, remove: () => update({ city: undefined }) },
    filters.salary && { id: 'salary', label: `Lương: ${SALARY_RANGES[filters.salary].label}`, remove: () => update({ salary: undefined }) },
    filters.exp && { id: 'exp', label: `Kinh nghiệm: ${EXPERIENCE_RANGES[filters.exp].label}`, remove: () => update({ exp: undefined }) },
    ...filters.level.map((v) => ({
      id: `level-${v}`,
      label: LEVEL_LABEL[v],
      remove: () => update({ level: filters.level.filter((x) => x !== v) }),
    })),
    ...filters.employmentType.map((v) => ({
      id: `employmentType-${v}`,
      label: EMPLOYMENT_TYPE_LABEL[v],
      remove: () => update({ employmentType: filters.employmentType.filter((x) => x !== v) }),
    })),
    ...filters.workMode.map((v) => ({
      id: `workMode-${v}`,
      label: WORK_MODE_LABEL[v],
      remove: () => update({ workMode: filters.workMode.filter((x) => x !== v) }),
    })),
    filters.posted && { id: 'posted', label: `Đăng trong ${POSTED_WITHIN_LABEL[filters.posted]}`, remove: () => update({ posted: undefined }) },
    ...filters.skill.map((v) => ({
      id: `skill-${v}`,
      label: `Kỹ năng: ${v}`,
      remove: () => update({ skill: filters.skill.filter((x) => x !== v) }),
    })),
  ].filter(Boolean);

  // Bộ lọc lưu được thành "tìm kiếm đã lưu"; kỹ năng, kinh nghiệm, ngày đăng chưa lưu được
  const savedFilters = {
    ...(filters.q && { q: filters.q }),
    ...(filters.city && { city: filters.city }),
    ...(filters.category.length && { category: filters.category }),
    ...(filters.level.length && { level: filters.level }),
    ...(filters.employmentType.length && { employmentType: filters.employmentType }),
    ...(filters.workMode.length && { workMode: filters.workMode }),
    ...(filters.salary ? SALARY_RANGES[filters.salary].params : {}),
  };
  const ignoredLabels = [
    filters.exp && `Kinh nghiệm: ${EXPERIENCE_RANGES[filters.exp].label}`,
    filters.posted && `Đăng trong ${POSTED_WITHIN_LABEL[filters.posted]}`,
    ...filters.skill.map((v) => `Kỹ năng: ${v}`),
  ].filter(Boolean);
  const saveSearch = (
    <SaveSearchButton filters={savedFilters} labels={filterLabels(savedFilters)} ignored={ignoredLabels} />
  );

  const clearAll = () => {
    const next = new URLSearchParams();
    if (sort !== 'newest' && sort !== 'relevance') next.set('sort', sort);
    setSearchParams(next);
  };

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['jobs', 'list', apiParams],
    queryFn: () => listJobs(apiParams),
    placeholderData: (prev) => prev,
  });

  const scrollToResults = () => {
    const top = resultsRef.current?.getBoundingClientRect().top;
    if (top != null) window.scrollTo({ top: window.scrollY + top - 80, behavior: 'smooth' });
  };

  const field = (label, control) => (
    <div className="filter-field">
      <span className="label">{label}</span>
      {control}
    </div>
  );

  const checkGroup = (key, label, values, labels) =>
    field(
      label,
      <Checkbox.Group
        className="check-stack"
        value={filters[key]}
        options={toOptions(values, labels)}
        onChange={(v) => update({ [key]: v })}
      />,
    );

  const filterForm = (
    <div>
      {field(
        'Từ khóa',
        <Input.Search
          key={filters.q ?? ''}
          allowClear
          placeholder="Vị trí, kỹ năng, công ty"
          defaultValue={filters.q}
          onSearch={(v) => update({ q: v.trim() })}
        />,
      )}
      {field(
        'Ngành nghề',
        <Select
          mode="multiple"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Tất cả ngành"
          value={filters.category}
          options={toOptions(JOB_CATEGORY, JOB_CATEGORY_LABEL)}
          onChange={(v) => update({ category: v })}
          maxTagCount="responsive"
          style={{ width: '100%' }}
        />,
      )}
      {field(
        'Thành phố',
        <CitySelect
          placeholder="Tất cả thành phố"
          aria-label="Thành phố"
          value={filters.city}
          onChange={(v) => update({ city: v })}
          style={{ width: '100%' }}
        />,
      )}
      {field(
        'Mức lương',
        <Radio.Group
          className="check-stack"
          value={filters.salary}
          options={rangeOptions(SALARY_RANGES)}
          onChange={(e) => update({ salary: e.target.value })}
        />,
      )}
      {field(
        'Kinh nghiệm',
        <Radio.Group
          className="check-stack"
          value={filters.exp}
          options={rangeOptions(EXPERIENCE_RANGES)}
          onChange={(e) => update({ exp: e.target.value })}
        />,
      )}
      {checkGroup('level', 'Cấp bậc', LEVEL, LEVEL_LABEL)}
      {checkGroup('employmentType', 'Hợp đồng', EMPLOYMENT_TYPE, EMPLOYMENT_TYPE_LABEL)}
      {checkGroup('workMode', 'Hình thức làm việc', WORK_MODE, WORK_MODE_LABEL)}
      {field(
        'Ngày đăng',
        <Select
          allowClear
          placeholder="Bất kỳ lúc nào"
          value={filters.posted}
          options={Object.entries(POSTED_WITHIN_LABEL).map(([value, label]) => ({ value, label: `Trong ${label}` }))}
          onChange={(v) => update({ posted: v })}
          style={{ width: '100%' }}
        />,
      )}
      {field(
        'Kỹ năng (khớp một trong các kỹ năng)',
        <Select
          mode="tags"
          allowClear
          placeholder="Ví dụ: React, SQL"
          value={filters.skill}
          options={skillOptions}
          onSearch={setTerm}
          onChange={(v) => update({ skill: v })}
          tokenSeparators={[',']}
          maxCount={10}
          filterOption={false}
          style={{ width: '100%' }}
        />,
      )}
      <Button block disabled={!chips.length} onClick={clearAll}>
        Xóa bộ lọc{chips.length ? ` (${chips.length})` : ''}
      </Button>
    </div>
  );

  const total = data?.meta.total;

  return (
    <div>
      <PageHeader title="Việc làm" subtitle="Lọc theo ngành, thành phố, mức lương, kinh nghiệm, cấp bậc và hình thức làm việc." />
      <div className="list-layout">
        <aside className="filters-aside" aria-label="Bộ lọc">
          <div className="panel">
            <div className="panel__head">
              <span className="label">Bộ lọc</span>
            </div>
            <div className="panel__body">{filterForm}</div>
          </div>
        </aside>

        <div ref={resultsRef}>
          <div className="result-bar">
            <span>
              {total != null ? (
                <>
                  <strong className="num">{total}</strong> việc làm
                  {chips.length > 0 ? ' phù hợp bộ lọc' : ' đang tuyển'}
                </>
              ) : (
                'Đang tải...'
              )}
            </span>
            <span className="result-bar__tools">
              <Button className="only-mobile" icon={<FilterOutlined />} onClick={() => setDrawerOpen(true)}>
                Bộ lọc{chips.length ? ` (${chips.length})` : ''}
              </Button>
              {chips.length > 0 && saveSearch}
              <span className="muted hide-xs">Sắp xếp</span>
              <Select value={sort} options={sortOptions} onChange={(v) => update({ sort: v })} style={{ width: 160 }} aria-label="Sắp xếp" />
            </span>
          </div>

          {chips.length > 0 && (
            <div className="active-filters" aria-label="Bộ lọc đang chọn">
              {chips.map((c) => (
                <Chip key={c.id} tone="accent" className="chip-removable">
                  {c.label}
                  <button type="button" onClick={c.remove} aria-label={`Bỏ lọc ${c.label}`}>
                    <CloseOutlined />
                  </button>
                </Chip>
              ))}
              <button type="button" className="link-button" onClick={clearAll}>
                Xóa tất cả
              </button>
            </div>
          )}

          {isLoading ? (
            <JobListSkeleton count={5} />
          ) : isError ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : data.items.length === 0 ? (
            <EmptyState
              boxed
              title="Không có tin nào khớp"
              description={
                chips.length > 0
                  ? 'Thử bỏ bớt điều kiện lọc, dùng từ khóa ngắn hơn hoặc chọn thêm ngành nghề, thành phố khác. Bạn cũng có thể lưu tìm kiếm này để được báo ngay khi có tin mới khớp.'
                  : 'Hiện chưa có tin tuyển dụng nào đang mở. Quay lại sau hoặc tạo tài khoản để nhận gợi ý khi có tin mới.'
              }
            >
              {chips.slice(0, 3).map((c) => (
                <Button key={c.id} onClick={c.remove}>
                  Bỏ: {c.label}
                </Button>
              ))}
              {chips.length > 0 && (
                <Button type="primary" onClick={clearAll}>
                  Xóa tất cả bộ lọc
                </Button>
              )}
              {chips.length > 0 && saveSearch}
            </EmptyState>
          ) : (
            <>
              <div className="stack" style={{ opacity: isFetching ? 0.6 : 1 }}>
                {data.items.map((job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
              <Pagination
                style={{ marginTop: 20, textAlign: 'center' }}
                current={data.meta.page}
                pageSize={data.meta.limit}
                total={data.meta.total}
                showSizeChanger
                pageSizeOptions={PAGE_SIZES}
                hideOnSinglePage={data.meta.total <= 10}
                onChange={(p, pageSize) => {
                  if (pageSize !== limit) update({ limit: pageSize });
                  else update({ page: p }, { keepPage: true });
                  scrollToResults();
                }}
              />
            </>
          )}
        </div>
      </div>

      <Drawer
        title="Bộ lọc"
        placement="left"
        width={340}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        footer={
          <Button type="primary" block onClick={() => setDrawerOpen(false)}>
            {total != null ? `Xem ${total} việc làm` : 'Xem kết quả'}
          </Button>
        }
      >
        {filterForm}
      </Drawer>
    </div>
  );
}
