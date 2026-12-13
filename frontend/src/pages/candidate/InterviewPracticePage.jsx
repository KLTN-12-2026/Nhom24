import { Button, Input, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { answerQuestion, createInterviewSet, getInterviewSet, listInterviewSets } from '../../api/aiTools';
import { getJob } from '../../api/jobs';
import AiErrorAlert from '../../components/AiErrorAlert';
import AiQuotaTag, { AI_USAGE_KEY } from '../../components/AiQuotaTag';
import { AiAction } from '../../components/AiPriceTag';
import { useConfirmCharge } from '../../hooks/useCharge';
import AiSourceTag from '../../components/AiSourceTag';
import Chip, { ChipList } from '../../components/Chip';
import EmptyState from '../../components/EmptyState';
import ErrorState from '../../components/ErrorState';
import { Bone } from '../../components/Loading';
import PageHeader from '../../components/PageHeader';
import { formatDateTime } from '../../components/jobFormat';
import { INTERVIEW_TYPE_LABEL } from '../../constants';
import usePageMeta from '../../hooks/usePageMeta';
import { scoreShade } from '../../theme';

const ANSWER_MIN = 10;
const ANSWER_MAX = 3000;

function Skeleton() {
  return (
    <div className="panel panel__body" role="status" aria-label="Đang tải">
      <Bone w="40%" h={20} />
      <Bone h={12} style={{ marginTop: 16 }} />
      <Bone w="80%" h={12} style={{ marginTop: 8 }} />
      <Bone h={60} style={{ marginTop: 20 }} />
    </div>
  );
}

function Feedback({ practice }) {
  const pct = Math.max(0, Math.min(5, practice.score)) * 20;
  return (
    <div className="ai-feedback">
      <div className="ai-feedback__head">
        <div className="score-big">
          <b className="num">{practice.score}</b>
          <span className="muted num">/5</span>
        </div>
        <ChipList>
          <AiSourceTag aiGenerated={practice.aiGenerated} reason={practice.aiFailureReason} />
          {practice.cached && <Chip>Dùng lại nhận xét đã lưu, không tốn lượt AI</Chip>}
        </ChipList>
      </div>
      <span className="bar" role="img" aria-label={`Điểm ${practice.score} trên 5`}>
        <i style={{ width: `${pct}%`, background: scoreShade.excellent }} />
      </span>
      <div className="grid-2 grid-2--flush" style={{ marginTop: 12 }}>
        <div>
          <span className="label">Điểm mạnh</span>
          <ul className="dotted-list">
            {practice.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div>
          <span className="label">Cần cải thiện</span>
          <ul className="dotted-list">
            {practice.improvements.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      </div>
      {practice.notes?.map((n) => (
        <p key={n} className="form-note">
          {n}
        </p>
      ))}
    </div>
  );
}

function QuestionCard({ index, question, practices, onSubmit, pending, error }) {
  const confirmCharge = useConfirmCharge('interview_answer');
  const [answer, setAnswer] = useState('');
  const latest = practices.find((p) => p.questionId === question.id);
  const trimmed = answer.trim();
  const tooShort = trimmed.length < ANSWER_MIN;
  return (
    <li className="ai-q">
      <div className="ai-q__head">
        <span className="ai-q__no num">Câu {index + 1}</span>
        <Chip tone={question.type === 'technical' ? 'accent' : 'plain'}>{INTERVIEW_TYPE_LABEL[question.type]}</Chip>
        {latest && <Chip>Đã luyện: {latest.score}/5</Chip>}
      </div>
      <p className="ai-q__text">{question.question}</p>
      <details className="ai-q__hints">
        <summary>Gợi ý cách trả lời và điểm cần tránh</summary>
        <p>
          <span className="label">Gợi ý</span>
          {question.tip}
        </p>
        <p>
          <span className="label">Cần tránh</span>
          {question.avoid}
        </p>
      </details>
      <Input.TextArea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        rows={4}
        maxLength={ANSWER_MAX}
        showCount
        placeholder="Gõ câu trả lời của bạn như khi nói với nhà tuyển dụng"
        aria-label={`Câu trả lời cho câu ${index + 1}`}
      />
      <div className="ai-q__actions">
        <AiAction tool="interview_answer">
          <Button
            type="primary"
            disabled={tooShort}
            loading={pending}
            onClick={() => confirmCharge(() => onSubmit(question.id, trimmed))}
          >
            Nhận xét câu trả lời
          </Button>
        </AiAction>
        {tooShort && trimmed.length > 0 && <span className="muted">Cần ít nhất {ANSWER_MIN} ký tự</span>}
      </div>
      <AiErrorAlert error={error} style={{ marginTop: 10 }} />
      {latest && <Feedback practice={latest} />}
    </li>
  );
}

function SetView({ setId }) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState(null); // { id, error } của lần gửi gần nhất
  const detail = useQuery({ queryKey: ['ai', 'set', setId], queryFn: () => getInterviewSet(setId), retry: false });

  const answer = useMutation({
    mutationFn: ({ questionId, text }) => answerQuestion(setId, { questionId, answer: text }),
    onMutate: ({ questionId }) => setTarget({ id: questionId, error: null }),
    onError: (error, { questionId }) => setTarget({ id: questionId, error }),
    onSuccess: () => {
      setTarget(null);
      queryClient.invalidateQueries({ queryKey: ['ai', 'set', setId] });
      queryClient.invalidateQueries({ queryKey: ['ai', 'sets'] });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY }),
  });

  if (detail.isLoading) return <Skeleton />;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={detail.refetch} />;
  const set = detail.data;
  const textOf = (qid) => set.questions.find((q) => q.id === qid)?.question ?? qid;

  return (
    <div className="col-stack">
      <div className="panel panel__body">
        <ChipList>
          <AiSourceTag aiGenerated={set.aiGenerated} reason={set.aiFailureReason} />
          <Chip>{set.questions.length} câu hỏi</Chip>
          <Chip>Tạo lúc {formatDateTime(set.generatedAt)}</Chip>
        </ChipList>
        {set.notes?.map((n) => (
          <p key={n} className="form-note">
            {n}
          </p>
        ))}
      </div>

      <ol className="ai-qlist">
        {set.questions.map((q, i) => (
          <QuestionCard
            key={q.id}
            index={i}
            question={q}
            practices={set.practices}
            pending={answer.isPending && target?.id === q.id}
            error={target?.id === q.id ? target.error : null}
            onSubmit={(questionId, text) => answer.mutate({ questionId, text })}
          />
        ))}
      </ol>

      <div className="panel panel__body">
        <span className="label">Lịch sử luyện tập</span>
        {set.practices.length ? (
          <ul className="ai-history">
            {set.practices.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{textOf(p.questionId)}</strong>
                  <span className="muted"> · {formatDateTime(p.createdAt)}</span>
                </div>
                <Chip tone={p.score >= 4 ? 'accent' : p.score <= 2 ? 'warn' : 'plain'}>{p.score}/5</Chip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ marginBottom: 0 }}>
            Chưa có lượt luyện tập nào. Trả lời một câu hỏi ở trên để bắt đầu.
          </p>
        )}
      </div>
    </div>
  );
}

export default function InterviewPracticePage() {
  usePageMeta('Luyện phỏng vấn');
  const queryClient = useQueryClient();
  const confirmCharge = useConfirmCharge('interview_set');
  const [params, setParams] = useSearchParams();
  const jobId = params.get('jobId');
  const pickedSet = params.get('set');

  const job = useQuery({ queryKey: ['job', jobId], queryFn: () => getJob(jobId), enabled: !!jobId, retry: false });
  const sets = useQuery({
    queryKey: ['ai', 'sets', jobId ?? 'all'],
    queryFn: () => listInterviewSets(jobId ? { jobId } : undefined),
    retry: false,
  });
  const create = useMutation({
    mutationFn: (refresh) => createInterviewSet({ jobId, ...(refresh && { refresh: true }) }),
    onSuccess: (set) => {
      queryClient.invalidateQueries({ queryKey: ['ai', 'sets'] });
      setParams({ jobId, set: set.id });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: AI_USAGE_KEY }),
  });

  const list = sets.data ?? [];
  const activeId = pickedSet ?? (jobId ? list[0]?.id : null) ?? null;
  const title = job.data?.title;

  return (
    <div>
      <PageHeader
        title="Luyện phỏng vấn"
        subtitle={
          title
            ? `Bộ câu hỏi cho vị trí ${title}. Trả lời từng câu để nhận nhận xét và điểm 1 đến 5.`
            : 'AI soạn bộ câu hỏi theo tin tuyển dụng và hồ sơ của bạn, rồi nhận xét câu trả lời của bạn.'
        }
        extra={<AiQuotaTag />}
      />

      {jobId && (
        <div className="panel panel__body" style={{ marginBottom: 16 }}>
          <div className="toolbar">
            {list.length > 1 && (
              <Select
                value={activeId}
                onChange={(id) => setParams({ jobId, set: id })}
                options={list.map((s) => ({
                  value: s.id,
                  label: `${formatDateTime(s.createdAt)} · ${s.practiceCount} lượt luyện${s.aiGenerated ? '' : ' · bản mẫu'}`,
                }))}
                style={{ flex: '1 1 260px' }}
                aria-label="Các bộ câu hỏi trước đây"
              />
            )}
            <AiAction tool="interview_set">
              <Button type="primary" onClick={() => confirmCharge(() => create.mutate(false))} loading={create.isPending}>
                {list.length ? 'Tạo hoặc mở lại bộ câu hỏi' : 'Tạo bộ câu hỏi'}
              </Button>
            </AiAction>
            {list.length > 0 && (
              <Button onClick={() => confirmCharge(() => create.mutate(true))} loading={create.isPending}>
                Tạo bộ mới
              </Button>
            )}
            <Link to={`/jobs/${jobId}`}>Xem tin tuyển dụng</Link>
          </div>
          <span className="form-note">Hồ sơ và tin không đổi thì mở lại bộ câu hỏi đã lưu, không tốn lượt hay điểm. AI lỗi thì điểm được hoàn.</span>
          <AiErrorAlert error={create.isError ? create.error : null} style={{ marginTop: 12 }} />
          {create.isPending && <p className="muted">AI đang soạn câu hỏi, có thể mất vài chục giây.</p>}
        </div>
      )}

      {sets.isLoading || (jobId && job.isLoading) ? (
        <Skeleton />
      ) : sets.isError ? (
        <ErrorState error={sets.error} onRetry={sets.refetch} />
      ) : activeId ? (
        <SetView key={activeId} setId={activeId} />
      ) : jobId ? (
        <EmptyState
          boxed
          title="Chưa có bộ câu hỏi cho tin này"
          description="Bấm Tạo bộ câu hỏi để AI soạn 8 đến 10 câu theo tin và hồ sơ của bạn."
        />
      ) : list.length ? (
        <div className="stack">
          {list.map((s) => (
            <div key={s.id} className="panel panel__body ai-set-row">
              <div>
                <strong>{s.jobTitle}</strong>
                <div className="muted">
                  {s.questionCount} câu · {s.practiceCount} lượt luyện · {formatDateTime(s.createdAt)}
                </div>
              </div>
              <div className="ai-set-row__actions">
                {s.aiGenerated ? <Chip tone="accent">Do AI viết</Chip> : <Chip tone="warn">Bản mẫu</Chip>}
                <Button type="primary" onClick={() => setParams({ jobId: s.jobId, set: s.id })}>
                  Luyện tập
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          boxed
          title="Bạn chưa có bộ câu hỏi nào"
          description="Mở một tin tuyển dụng, bấm Luyện phỏng vấn để AI soạn bộ câu hỏi theo tin và hồ sơ của bạn."
        >
          <Link to="/jobs">
            <Button type="primary">Xem việc làm</Button>
          </Link>
        </EmptyState>
      )}
    </div>
  );
}
