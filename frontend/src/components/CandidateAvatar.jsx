import { useEffect, useState } from 'react';
import { mediaUrl } from '../api/media';
import { TONES, hash, initial } from './CompanyLogo';

// Ảnh đại diện ứng viên, CHỈ dùng cho nhà tuyển dụng ở đơn ứng tuyển vào tin của họ (CONTRACT 8.14, v1.24).
// Kích thước cố định để ảnh tải trễ không làm nhảy bố cục; không có ảnh hoặc ảnh lỗi thì dùng chữ cái đầu của tên.
// Ảnh chỉ để nhận diện nên alt rỗng (tên ứng viên luôn nằm ngay cạnh bằng chữ).
export default function CandidateAvatar({ candidate, size = 40 }) {
  const path = candidate?.avatarPath;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [path]);
  const box = { width: size, height: size };

  if (path && !failed) {
    return (
      <span className="cand-avatar" style={box}>
        <img src={mediaUrl(path)} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      </span>
    );
  }
  const [bg, fg] = TONES[hash(candidate?.fullName || '') % TONES.length];
  return (
    <span className="cand-avatar" aria-hidden="true" style={{ ...box, background: bg, color: fg, fontSize: Math.round(size * 0.42) }}>
      {initial(candidate?.fullName)}
    </span>
  );
}
