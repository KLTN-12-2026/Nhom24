import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Collapse, InputNumber, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCandidatesForJob } from '../../api/ai';
import { getJob } from '../../api/jobs';
import Chip, { ChipList } from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { JobListSkeleton } from '../../components/Loading';
import MatchPanel from '../../components/MatchPanel';
import PageHeader from '../../components/PageHeader';
import ScoreTag from '../../components/ScoreTag';
import { JobStatusTag } from '../../components/StatusTag';
import { skillLabeler } from '../../components/jobFormat';
import usePageMeta from '../../hooks/usePageMeta';

const LIMIT_OPTIONS = [10, 20, 30].map((n) => ({ value: n, label: `Hiển thị ${n} ứng viên` }));
const MAX_SKILLS = 8;

function CandidateCard({ item }) {
  const { result } = item;
  const label = skillLabeler(result);
  const skills = item.skills || [];

  return (
    <article className="cand-card">
      <div className="cand-card__top">
        <div style={{ minWidth: 0 }}>
          <span className="cand-card__name">{item.fullName}</span>
          <span className="cell-sub">
            {[item.headline, item.location, item.totalYearsExperience != null && `${item.totalYearsExperience} năm kinh nghiệm`]
              .filter(Boolean)
              .join(' · ') || 'Chưa cập nhật thông tin'}
          </span>
        </div>
        <ScoreTag score={result.totalScore} label={result.label} />
      </div>

      {skills.length > 0 && (
        <ChipList>
          {skills.slice(0, MAX_SKILLS).map((s) => (
            <Chip key={s.normalized || s.name}>{s.name}</Chip>
          ))}
          {skills.length > MAX_SKILLS && <Chip>+{skills.length - MAX_SKILLS}</Chip>}
        </ChipList>
      )}

      {result.explanation && <p className="cand-card__expl">{result.explanation}</p>}

      <ChipList>
        {(result.matchedSkills || []).map((s) => (
          <Chip key={`m-${s}`} tone="accent">
            {label(s)}
          </Chip>
        ))}
        {(result.missingRequiredSkills || []).map((s) => (
          <Chip key={`x-${s}`} tone="danger">
            Thiếu {label(s)}
          </Chip>
        ))}
      </ChipList>

      <Collapse
        ghost
        size="small"
        style={{ marginTop: 4, marginLeft: -12 }}
        items={[{ key: 'detail', label: 'Xem điểm chi tiết', children: <MatchPanel result={result} perspective="employer" /> }]}
      />
    </article>
  );
}

export default function SuggestedCandidatesPage() {
  usePageMeta('Gợi ý ứng viên');
  const { id } = useParams();
  const [minScore, setMinScore] = useState(0);
  const [limit, setLimit] = useState(10);
  const [appliedMin, setAppliedMin] = useState(0);

  const job = useQuery({ queryKey: ['job', 'header', id], queryFn: () => getJob(id) });
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['suggested-candidates', id, { limit, minScore: appliedMin }],
    queryFn: () => getCandidatesForJob(id, { limit, minScore: appliedMin }),
    retry: false,
    staleTime: 5 * 60 * 1000,
    placeholderData: (prev) => prev,
  });

  return (
    <div>
      <PageHeader
        title={job.data ? `Gợi ý ứng viên: ${job.data.title}` : 'Gợi ý ứng viên'}
        subtitle={
          job.data ? (
            <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <JobStatusTag status={job.data.status} />
              <span>AI so khớp tin này với hồ sơ ứng viên đã bật chế độ công khai</span>
            </span>
          ) : undefined
        }
        extra={
          <div className="head-row__actions">
            <Link to={`/employer/jobs/${id}/applications`}>
              <Button>Đơn đã nhận</Button>
            </Link>
            <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching && !isLoading}>
              Làm mới
            </Button>
          </div>
        }
      />
      <Alert
        type="info"
        style={{ marginBottom: 16 }}
        message="Chỉ hiển thị ứng viên bật chế độ công khai hồ sơ và chưa ứng tuyển tin này. Email và số điện thoại được ẩn cho đến khi ứng viên ứng tuyển."
      />
      <div className="toolbar toolbar--panel">
        <label className="toolbar__field">
          Điểm tối thiểu
          <InputNumber min={0} max={100} value={minScore} onChange={(v) => setMinScore(v ?? 0)} onPressEnter={() => setAppliedMin(minScore)} style={{ width: 80 }} />
        </label>
        <Button onClick={() => setAppliedMin(minScore)} disabled={minScore === appliedMin}>
          Áp dụng
        </Button>
        <Select value={limit} onChange={setLimit} options={LIMIT_OPTIONS} style={{ width: 190 }} />
      </div>

      {isLoading ? (
        <>
          <p className="muted">AI đang so khớp tin với kho hồ sơ, có thể mất vài giây.</p>
          <JobListSkeleton count={3} />
        </>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.length === 0 ? (
        <EmptyState
          boxed
          title="Chưa có ứng viên phù hợp"
          description={
            appliedMin > 0
              ? 'Không có ứng viên nào đạt điểm tối thiểu này. Thử hạ mức điểm.'
              : 'Chưa có ứng viên công khai nào phù hợp với tin này.'
          }
        />
      ) : (
        <div className="stack" style={{ opacity: isFetching ? 0.6 : 1 }}>
          {data.map((item) => (
            <CandidateCard key={item.profileId} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
