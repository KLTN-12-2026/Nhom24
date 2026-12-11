import { ReloadOutlined } from '@ant-design/icons';
import { Button, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { getRecommendations } from '../../api/ai';
import { getErrorCode } from '../../api/axios';
import Chip, { ChipList } from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import JobCard from '../../components/JobCard';
import { JobListSkeleton } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { skillLabeler, skillNameMap } from '../../components/jobFormat';
import { JOB_CATEGORY_LABEL } from '../../constants';
import CitySelect from '../../components/CitySelect';
import useEnums from '../../hooks/useEnums';
import usePageMeta from '../../hooks/usePageMeta';

const LIMIT_OPTIONS = [10, 20, 30].map((n) => ({ value: n, label: `Hiển thị ${n} tin` }));

function ResultDetails({ job, result }) {
  const nameOf = skillLabeler(result, skillNameMap(job.requiredSkills, job.niceToHaveSkills));
  const matched = result.matchedSkills || [];
  const missing = result.missingRequiredSkills || [];

  return (
    <div className="match-more">
      {result.explanation && <p>{result.explanation}</p>}
      <ChipList>
        {matched.map((s) => (
          <Chip key={`m-${s}`} tone="accent">
            {nameOf(s)}
          </Chip>
        ))}
        {missing.map((s) => (
          <Chip key={`x-${s}`} tone="danger">
            Thiếu {nameOf(s)}
          </Chip>
        ))}
      </ChipList>
    </div>
  );
}

export default function RecommendationsPage() {
  usePageMeta('Việc làm gợi ý');
  const [category, setCategory] = useState();
  const [city, setCity] = useState();
  const [limit, setLimit] = useState(10);
  const enums = useEnums();

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['recommendations', { category, city, limit }],
    queryFn: () => getRecommendations({ category, city, limit }),
    retry: false,
    staleTime: 5 * 60 * 1000,
    placeholderData: (prev) => prev,
  });

  const code = isError ? getErrorCode(error) : null;

  return (
    <div>
      <PageHeader
        title="Việc làm gợi ý"
        subtitle="AI so khớp hồ sơ của bạn với các tin đang tuyển, xếp theo điểm phù hợp từ cao xuống thấp"
        extra={
          <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching && !isLoading}>
            Làm mới
          </Button>
        }
      />
      <div className="toolbar toolbar--panel">
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder="Ngành nghề"
          value={category}
          onChange={setCategory}
          options={enums.JOB_CATEGORY.map((c) => ({ value: c, label: JOB_CATEGORY_LABEL[c] }))}
          style={{ minWidth: 200, flex: '1 1 200px' }}
        />
        <CitySelect
          placeholder="Thành phố"
          value={city}
          onChange={setCity}
          style={{ minWidth: 160, flex: '1 1 160px' }}
        />
        <Select value={limit} onChange={setLimit} options={LIMIT_OPTIONS} style={{ width: 150 }} />
      </div>

      {isLoading ? (
        <>
          <p className="muted">AI đang so khớp hồ sơ với các tin tuyển dụng, lần đầu có thể mất vài giây.</p>
          <JobListSkeleton count={3} />
        </>
      ) : isError && code === 'CV_REQUIRED' ? (
        <EmptyState boxed title="Chưa có hồ sơ để so khớp" description="Hãy tải lên CV hoặc hoàn thiện hồ sơ để nhận gợi ý việc làm.">
          <Link to="/candidate/profile">
            <Button type="primary">Cập nhật hồ sơ và CV</Button>
          </Link>
        </EmptyState>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.length === 0 ? (
        <EmptyState
          boxed
          title="Chưa có tin phù hợp"
          description="Thử bỏ bớt bộ lọc hoặc quay lại sau. Tin bạn đã ứng tuyển không hiển thị ở đây."
        />
      ) : (
        <div className="stack" style={{ opacity: isFetching ? 0.6 : 1 }}>
          {data.map(({ job, result }) => (
            <JobCard key={job.id} job={job} score={result} saved={job.savedByMe}>
              <ResultDetails job={job} result={result} />
            </JobCard>
          ))}
        </div>
      )}
    </div>
  );
}
