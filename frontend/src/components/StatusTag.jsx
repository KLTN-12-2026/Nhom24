import { Tag } from 'antd';
import { APPLICATION_STATUS_LABEL, EMPLOYER_STATUS_LABEL, JOB_STATUS_LABEL, USER_STATUS_LABEL } from '../constants';
import { palette } from '../theme';

// Trạng thái dùng ít sắc độ: trung tính, xanh ngọc (tiến triển tốt), nâu vàng (chờ), đỏ (dừng)
const TONES = {
  neutral: { bg: palette.paper2, fg: palette.ink2, bd: palette.line },
  muted: { bg: palette.surface, fg: palette.ink3, bd: palette.line },
  accent: { bg: palette.accentSoft, fg: palette.accentHover, bd: palette.accentLine },
  solid: { bg: palette.accent, fg: palette.surface, bd: palette.accent },
  warn: { bg: palette.warnSoft, fg: palette.warn, bd: palette.warnLine },
  danger: { bg: palette.dangerSoft, fg: palette.danger, bd: palette.dangerLine },
};

function Badge({ tone, children }) {
  const t = TONES[tone] || TONES.neutral;
  return (
    <Tag style={{ background: t.bg, color: t.fg, borderColor: t.bd, margin: 0, fontWeight: 500 }}>{children}</Tag>
  );
}

export const APPLICATION_STATUS_COLOR = {
  submitted: 'neutral',
  viewed: 'neutral',
  shortlisted: 'accent',
  interview: 'accent',
  offered: 'accent',
  hired: 'solid',
  rejected: 'danger',
  withdrawn: 'muted',
};

/** `audience="employer"` dùng tên cột của nhà tuyển dụng (Mới, Đang xem, Hẹn phỏng vấn...) thay cho nhãn của ứng viên */
export default function ApplicationStatusTag({ status, audience = 'candidate' }) {
  const labels = audience === 'employer' ? EMPLOYER_STATUS_LABEL : APPLICATION_STATUS_LABEL;
  return <Badge tone={APPLICATION_STATUS_COLOR[status]}>{labels[status] || status}</Badge>;
}

export const JOB_STATUS_COLOR = {
  draft: 'muted',
  pending: 'warn',
  published: 'accent',
  closed: 'neutral',
  rejected: 'danger',
};

export function JobStatusTag({ status }) {
  return <Badge tone={JOB_STATUS_COLOR[status]}>{JOB_STATUS_LABEL[status] || status}</Badge>;
}

export function UserStatusTag({ status }) {
  return <Badge tone={status === 'locked' ? 'danger' : 'accent'}>{USER_STATUS_LABEL[status] || status}</Badge>;
}
