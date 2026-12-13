import { BulbOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Input, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createAdvice, getAdvice, listAdvice } from '../../api/ai';
import { getErrorCode, getErrorMessage } from '../../api/axios';
import Chip, { ChipList } from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import ScoreTag from '../../components/ScoreTag';
import { JOB_CATEGORY_LABEL } from '../../constants';
import useEnums from '../../hooks/useEnums';
import { formatDateTime } from '../../components/jobFormat';
import { scoreShade } from '../../theme';
import usePageMeta from '../../hooks/usePageMeta';

const IMPORTANCE = {
  high: { text: 'Rất cần', tone: 'danger' },
  medium: { text: 'Nên có', tone: 'warn' },
  low: { text: 'Bổ trợ', tone: 'plain' },
};

// Thông báo thân thiện theo mã lỗi; chỉ hiện ở khu vực tạo tư vấn, không chặn phần còn lại của trang
function friendlyError(error) {
  const code = getErrorCode(error);
  const status = error?.response?.status;
  if (code === 'RATE_LIMITED' || status === 429) {
    return {
      type: 'warning',
      message: 'Hệ thống AI đang quá tải hoặc bạn đã dùng hết lượt trong giờ này',
      description: 'Vui lòng thử lại sau ít phút. Các bản tư vấn đã tạo trước đó vẫn xem được bên dưới.',
    };
  }
  if (code === 'AI_UNAVAILABLE') {
    return {
      type: 'warning',
      message: 'Dịch vụ AI tạm thời không khả dụng',
      description: getErrorMessage(error), // backend phân biệt: hết hạn mức / quá tải / lỗi cấu hình
    };
  }
  return { type: 'error', message: getErrorMessage(error) };
}

const AI_FAILURE_REASON = {
  quota: 'hết hạn mức AI',
  overloaded: 'dịch vụ AI đang quá tải',
  config: 'lỗi cấu hình AI',
  invalid_output: 'AI trả kết quả không dùng được',
  no_market: 'chưa có tin tuyển dụng để phân tích',
};

/** Nhãn nguồn nội dung: do AI viết hay bản mẫu (kèm lý do ngắn) */
function SourceTag({ advice }) {
  if (advice.aiGenerated) return <Chip tone="accent">Do AI viết</Chip>;
  const reason = AI_FAILURE_REASON[advice.aiFailureReason] ?? 'AI chưa sẵn sàng';
  return <Chip tone="warn">Bản mẫu (AI tạm thời không dùng được): {reason}</Chip>;
}

function AdviceSkeleton() {
  return (
    <div className="panel panel__body" role="status" aria-label="Đang tải bản tư vấn">
      <Bone w="35%" h={20} />
      <Bone h={12} style={{ marginTop: 16 }} />
      <Bone w="85%" h={12} style={{ marginTop: 8 }} />
      <Bone w="60%" h={12} style={{ marginTop: 8 }} />
      <Bone h={40} style={{ marginTop: 24 }} />
      <Bone h={40} style={{ marginTop: 12 }} />
    </div>
  );
}

function GapList({ advice, nameOf }) {
  const total = advice.marketJobCount;
  if (!advice.skillGaps.length) {
    return <EmptyState description="Bạn đã có đủ các kỹ năng thị trường đang cần cho vị trí này." />;
  }
  return (
    <div>
      {advice.skillGaps.map((gap) => {
        const level = IMPORTANCE[gap.importance] ? gap.importance : 'low';
        const meta = IMPORTANCE[level];
        return (
          <div key={gap.skill} className="gap-row">
            <div className="gap-row__head">
              <span className="gap-row__name">
                {nameOf(gap.skill)}
                <Chip tone={meta.tone}>{meta.text}</Chip>
              </span>
              <span className="muted num">
                Thiếu ở {gap.demandCount}/{total} tin ({gap.demandPercent}%)
              </span>
            </div>
            <span className="bar" role="img" aria-label={`${nameOf(gap.skill)}: ${gap.demandPercent}% tin yêu cầu`}>
              <i className={`bar-fill--${level}`} style={{ width: `${Math.max(0, Math.min(100, gap.demandPercent))}%` }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Roadmap({ advice, nameOf }) {
  if (!advice.learningRoadmap.length) {
    return <EmptyState description="Chưa có lộ trình học cho bản tư vấn này." />;
  }
  return (
    <ol className="roadmap">
      {advice.learningRoadmap.map((p) => (
        <li key={p.phase}>
          <div className="roadmap__goal">
            <span>
              Bước {p.phase}: {p.goal}
            </span>
            <Chip tone="outline">{p.durationWeeks} tuần</Chip>
          </div>
          {p.skills.length > 0 && (
            <ChipList>
              {p.skills.map((s) => (
                <Chip key={s} tone="accent">
                  {nameOf(s)}
                </Chip>
              ))}
            </ChipList>
          )}
          {p.actions.length > 0 && (
            <ul>
              {p.actions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          {p.resources.length > 0 && (
            <div className="roadmap__res">
              Tài liệu gợi ý:{' '}
              {p.resources.map((r, i) => (
                <span key={`${r.title}-${i}`}>
                  {i > 0 && ' · '}
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener noreferrer">
                      {r.title}
                    </a>
                  ) : (
                    r.title
                  )}
                </span>
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function AdviceView({ advice }) {
  const nameOf = (k) => advice.skillLabels?.[k] ?? k;
  const score = Math.max(0, Math.min(100, advice.readinessScore ?? 0));
  return (
    <div className="col-stack">
      {(advice.notes || []).length > 0 && (
        <Alert
          type={advice.aiGenerated ? 'info' : 'warning'}
          message={advice.notes.map((n) => (
            <div key={n}>{n}</div>
          ))}
        />
      )}

      <div className="panel panel__body readiness">
        <div>
          <div className="readiness__score">
            <b className="num">{advice.readinessScore}</b>
            <span>/100</span>
          </div>
          <span className="bar" role="img" aria-label={`Điểm sẵn sàng ${score} trên 100`}>
            <i style={{ width: `${score}%`, background: scoreShade.excellent }} />
          </span>
        </div>
        <div>
          <h2>Mức sẵn sàng cho vị trí {advice.targetRole}</h2>
          <ChipList>
            <SourceTag advice={advice} />
            <Chip>{JOB_CATEGORY_LABEL[advice.targetCategory] || advice.targetCategory}</Chip>
            <Chip>Dựa trên {advice.marketJobCount} tin đang tuyển</Chip>
            {advice.currentLevel && <Chip>Cấp độ hiện tại: {advice.currentLevel}</Chip>}
          </ChipList>
          <p>{advice.summary}</p>
        </div>
      </div>

      <div className="grid-split">
        <Card title="Kỹ năng còn thiếu">
          <GapList advice={advice} nameOf={nameOf} />
        </Card>
        <Card title="Điểm mạnh">
          {advice.strengths.length ? (
            <ul className="dotted-list">
              {advice.strengths.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          ) : (
            <EmptyState description="Chưa xác định được điểm mạnh nổi bật." />
          )}
        </Card>
      </div>

      <Card title="Lộ trình học">
        <Roadmap advice={advice} nameOf={nameOf} />
      </Card>

      <div className="grid-2 grid-2--flush">
        <Card title="Hướng nghề nghiệp phù hợp">
          {advice.recommendedRoles.length ? (
            <ul className="plain-list">
              {advice.recommendedRoles.map((r) => (
                <li key={r.title}>
                  <div>
                    <span className="plain-list__title">{r.title}</span>
                    {r.reason && <span className="plain-list__desc">{r.reason}</span>}
                  </div>
                  <ScoreTag score={r.matchPercent} showText={false} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState description="Chưa có hướng nghề nghiệp gợi ý." />
          )}
        </Card>
        <Card title="Tin tuyển dụng gần với hồ sơ nhất">
          {(advice.suggestedJobs || []).length ? (
            <ul className="plain-list">
              {advice.suggestedJobs.map((j) => (
                <li key={j.id}>
                  <Link to={`/jobs/${j.id}`} className="plain-list__title">
                    {j.title}
                  </Link>
                  <ScoreTag score={j.matchPercent} showText={false} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState description="Chưa có tin phù hợp để gợi ý." />
          )}
        </Card>
      </div>
    </div>
  );
}

export default function CareerAdvicePage() {
  usePageMeta('Tư vấn định hướng nghề nghiệp');
  const queryClient = useQueryClient();
  const enums = useEnums();
  const [targetRole, setTargetRole] = useState('');
  const [targetCategory, setTargetCategory] = useState();
  const [pickedId, setPickedId] = useState(null);

  const history = useQuery({ queryKey: ['advice', 'history'], queryFn: listAdvice, retry: false });
  const currentId = pickedId ?? history.data?.[0]?.id ?? null;
  const detail = useQuery({
    queryKey: ['advice', currentId],
    queryFn: () => getAdvice(currentId),
    enabled: !!currentId,
    retry: false,
    staleTime: Infinity,
  });

  const create = useMutation({
    mutationFn: createAdvice,
    onSuccess: (advice) => {
      queryClient.setQueryData(['advice', advice.id], advice);
      queryClient.invalidateQueries({ queryKey: ['advice', 'history'] });
      setPickedId(advice.id);
    },
  });

  const run = (refresh) =>
    create.mutate({
      targetRole: targetRole.trim() || undefined,
      targetCategory: targetCategory || undefined,
      refresh: refresh || undefined,
    });

  const createCode = create.isError ? getErrorCode(create.error) : null;
  const advice = detail.data;
  const historyOptions = (history.data || []).map((h) => ({
    value: h.id,
    label: `${h.targetRole} · ${h.readinessScore ?? '—'}/100 · ${formatDateTime(h.createdAt)}`,
  }));

  return (
    <div>
      <PageHeader
        title="Tư vấn nghề nghiệp"
        subtitle="AI so hồ sơ của bạn với thị trường, chỉ ra kỹ năng còn thiếu và gợi ý lộ trình học"
        extra={
          advice && (
            <Button icon={<ReloadOutlined />} onClick={() => run(true)} loading={create.isPending}>
              Làm mới
            </Button>
          )
        }
      />

      <div className="panel panel__body" style={{ marginBottom: 16 }}>
        <div className="toolbar" style={{ marginBottom: 6 }}>
          <Input
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            onPressEnter={() => run(false)}
            maxLength={100}
            placeholder="Vị trí mục tiêu, ví dụ Backend Developer"
            style={{ flex: '2 1 240px' }}
          />
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Ngành nghề"
            value={targetCategory}
            onChange={setTargetCategory}
            options={enums.JOB_CATEGORY.map((c) => ({ value: c, label: JOB_CATEGORY_LABEL[c] }))}
            style={{ flex: '1 1 200px', minWidth: 180 }}
          />
          <Button type="primary" icon={<BulbOutlined />} onClick={() => run(false)} loading={create.isPending}>
            Phân tích
          </Button>
        </div>
        <span className="form-note">Bỏ trống để dùng mục tiêu nghề nghiệp trong hồ sơ.</span>
        {historyOptions.length > 1 && (
          <Select
            value={currentId}
            onChange={setPickedId}
            options={historyOptions}
            style={{ width: '100%', marginTop: 12 }}
            aria-label="Các bản tư vấn trước đây"
          />
        )}
      </div>

      {create.isError &&
        (createCode === 'CV_REQUIRED' ? (
          <Alert
            style={{ marginBottom: 16 }}
            type="info"
            message="Hãy tải lên CV hoặc hoàn thiện hồ sơ để nhận tư vấn"
            action={
              <Link to="/candidate/profile">
                <Button size="small">Cập nhật hồ sơ</Button>
              </Link>
            }
          />
        ) : (
          <Alert style={{ marginBottom: 16 }} closable {...friendlyError(create.error)} />
        ))}

      {create.isPending ? (
        <>
          <p className="muted">AI đang phân tích thị trường và hồ sơ của bạn, có thể mất vài chục giây.</p>
          <AdviceSkeleton />
        </>
      ) : history.isLoading || (currentId && detail.isLoading) ? (
        <AdviceSkeleton />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={history.refetch} />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={detail.refetch} />
      ) : advice ? (
        <AdviceView advice={advice} />
      ) : (
        <EmptyState
          boxed
          title="Chưa có bản tư vấn nào"
          description="Nhập vị trí mục tiêu rồi bấm Phân tích để AI lập bản tư vấn đầu tiên."
        />
      )}
    </div>
  );
}
