import { CloseOutlined } from '@ant-design/icons';
import { Button, Input, Pagination, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { listCompanies } from '../../api/companies';
import { getIndustries } from '../../api/meta';
import Chip from '../../components/Chip';
import CompanyCard from '../../components/CompanyCard';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import CitySelect from '../../components/CitySelect';
import usePageMeta from '../../hooks/usePageMeta';

const PAGE_SIZE = 12;

export default function CompaniesPage() {
  usePageMeta('Công ty đang tuyển', 'Danh sách công ty đang có tin tuyển dụng, lọc theo ngành nghề và thành phố.');
  const [searchParams, setSearchParams] = useSearchParams();
  const industries = useQuery({ queryKey: ['meta', 'industries'], queryFn: getIndustries, staleTime: 60_000 });

  const params = {
    q: searchParams.get('q') || undefined,
    industry: searchParams.get('industry') || undefined,
    city: searchParams.get('city') || undefined,
    page: Math.max(1, Number(searchParams.get('page')) || 1),
    limit: PAGE_SIZE,
  };

  const update = (patch, { keepPage = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      next.delete(key);
      if (value) next.set(key, value);
    });
    if (!keepPage) next.delete('page');
    setSearchParams(next);
  };

  const chips = [
    params.q && { id: 'q', label: `Từ khóa: ${params.q}`, remove: () => update({ q: undefined }) },
    params.industry && { id: 'industry', label: params.industry, remove: () => update({ industry: undefined }) },
    params.city && { id: 'city', label: params.city, remove: () => update({ city: undefined }) },
  ].filter(Boolean);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['companies', 'list', params],
    queryFn: () => listCompanies(params),
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <PageHeader title="Công ty đang tuyển" subtitle="Xem những công ty đang có tin tuyển dụng, sắp theo số vị trí đang mở." />

      <div className="filter-row">
        <Input.Search
          key={params.q ?? ''}
          allowClear
          placeholder="Tên công ty hoặc từ khóa"
          defaultValue={params.q}
          onSearch={(v) => update({ q: v.trim() })}
          aria-label="Tìm công ty"
        />
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Tất cả ngành"
          aria-label="Ngành"
          value={params.industry}
          options={(industries.data || []).map((i) => ({ value: i.name, label: i.name }))}
          onChange={(v) => update({ industry: v })}
        />
        <CitySelect
          placeholder="Tất cả thành phố"
          aria-label="Thành phố"
          value={params.city}
          onChange={(v) => update({ city: v })}
        />
      </div>

      <div className="result-bar" style={{ marginTop: 16 }}>
        <span>
          {data ? (
            <>
              <strong className="num">{data.meta.total}</strong> công ty{chips.length ? ' phù hợp bộ lọc' : ' đang tuyển'}
            </>
          ) : (
            'Đang tải...'
          )}
        </span>
        <span className="muted">Sắp theo số tin đang tuyển</span>
      </div>

      {chips.length > 0 && (
        <div className="active-filters">
          {chips.map((c) => (
            <Chip key={c.id} tone="accent" className="chip-removable">
              {c.label}
              <button type="button" onClick={c.remove} aria-label={`Bỏ lọc ${c.label}`}>
                <CloseOutlined />
              </button>
            </Chip>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="company-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <Bone key={i} h={132} />
          ))}
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.items.length === 0 ? (
        <EmptyState
          boxed
          title="Không có công ty nào khớp"
          description="Thử từ khóa ngắn hơn hoặc bỏ bớt điều kiện lọc."
        >
          {chips.length > 0 && <Button onClick={() => setSearchParams(new URLSearchParams())}>Xóa bộ lọc</Button>}
        </EmptyState>
      ) : (
        <>
          <div className="company-grid" style={{ opacity: isFetching ? 0.6 : 1 }}>
            {data.items.map((c) => (
              <CompanyCard key={c.id} company={c} />
            ))}
          </div>
          <Pagination
            style={{ marginTop: 24, textAlign: 'center' }}
            current={data.meta.page}
            pageSize={data.meta.limit}
            total={data.meta.total}
            showSizeChanger={false}
            hideOnSinglePage
            onChange={(p) => {
              update({ page: p > 1 ? String(p) : undefined }, { keepPage: true });
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </>
      )}
    </div>
  );
}
