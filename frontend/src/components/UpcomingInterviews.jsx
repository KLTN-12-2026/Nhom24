import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Link } from 'react-router-dom';
import { listUpcomingInterviews } from '../api/hiring';
import {
  INTERVIEW_CONFIRMATION_LABEL,
  INTERVIEW_CONFIRMATION_LABEL_CANDIDATE,
  INTERVIEW_MODE_LABEL,
} from '../constants';
import Chip from './Chip';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { Bone } from './Loading';

const TONE = { pending: 'warn', confirmed: 'accent', reschedule_requested: 'warn' };

/** Khối "Lịch phỏng vấn sắp tới" ở trang tổng quan của ứng viên và nhà tuyển dụng (CONTRACT 8.12) */
export default function UpcomingInterviews({ role, limit = 5 }) {
  const employer = role === 'employer';
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['interviews', 'upcoming', role, limit],
    queryFn: () => listUpcomingInterviews({ limit }),
  });
  const labels = employer ? INTERVIEW_CONFIRMATION_LABEL : INTERVIEW_CONFIRMATION_LABEL_CANDIDATE;

  return (
    <section className="panel" aria-labelledby={`upcoming-${role}`}>
      <div className="panel__head">
        <span id={`upcoming-${role}`} className="label">
          Lịch phỏng vấn sắp tới
        </span>
      </div>
      {isLoading ? (
        <div className="panel__body" role="status" aria-label="Đang tải lịch phỏng vấn">
          <Bone h={14} w="70%" />
          <Bone h={12} w="40%" style={{ marginTop: 10 }} />
        </div>
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data.length === 0 ? (
        <EmptyState
          title="Chưa có lịch phỏng vấn"
          description={employer ? 'Khi bạn hẹn phỏng vấn một ứng viên, lịch sẽ hiện ở đây.' : 'Khi nhà tuyển dụng mời phỏng vấn, lịch sẽ hiện ở đây.'}
        />
      ) : (
        <ul className="agenda">
          {data.map((i) => {
            const when = dayjs(i.scheduledAt);
            return (
              <li key={i.applicationId}>
                <div className="agenda__date" aria-hidden="true">
                  <strong>{when.format('DD')}</strong>
                  <span>Th{when.format('MM')}</span>
                </div>
                <div className="agenda__main">
                  <Link to={employer ? `/employer/applications/${i.applicationId}` : `/candidate/applications?app=${i.applicationId}`}>
                    {employer ? i.candidateName || 'Ứng viên' : i.jobTitle}
                  </Link>
                  <span className="cell-sub">
                    {employer ? i.jobTitle : i.companyName} · {when.format('dddd HH:mm')} · {INTERVIEW_MODE_LABEL[i.mode]}
                  </span>
                </div>
                <Chip tone={TONE[i.confirmation] || 'plain'}>{labels[i.confirmation]}</Chip>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
