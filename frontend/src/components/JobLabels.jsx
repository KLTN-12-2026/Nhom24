import Chip from './Chip';
import { JOB_LABEL_TEXT, JOB_LABEL_TONE } from '../constants';

// Nhãn Hot / Gấp / Mới của tin (job.labels do API tính)
export default function JobLabels({ labels }) {
  if (!labels?.length) return null;
  return (
    <>
      {labels.map((l) => (
        <Chip key={l} tone={JOB_LABEL_TONE[l] || 'plain'}>
          {JOB_LABEL_TEXT[l] || l}
        </Chip>
      ))}
    </>
  );
}
