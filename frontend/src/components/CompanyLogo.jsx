import { useEffect, useState } from 'react';
import { mediaUrl } from '../api/media';

// Cặp nền nhạt / chữ đậm, chọn theo tên công ty để cùng một công ty luôn cùng màu
export const TONES = [
  ['#E5F1EF', '#0B5F58'],
  ['#F3EBDD', '#7A5A1E'],
  ['#F1E6E0', '#8A4B35'],
  ['#E8ECE0', '#46583A'],
  ['#E6EAEF', '#3D4F63'],
  ['#EEE9E2', '#5A4F44'],
];

export const hash = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

// Chữ cái đầu của từ cuối trong tên ("Công ty ABC" -> "A")
export function initial(name) {
  const words = (name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return words.length ? words[words.length - 1][0].toUpperCase() : '?';
}

// Có logoPath thì hiện ảnh thật (tên file ngẫu nhiên nên đổi logo là đổi URL, không bị cache cũ); chưa có hoặc lỗi tải ảnh thì dùng chữ cái đầu
export default function CompanyLogo({ company, size = 48 }) {
  const hasLogo = !!company?.logoPath;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [company?.logoPath]);

  const box = { width: size, height: size };
  if (hasLogo && !failed) {
    return (
      <span className="co-logo co-logo--img" style={box}>
        <img
          src={mediaUrl(company.logoPath)}
          alt="" // tên công ty luôn nằm ngay cạnh logo bằng chữ
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }
  const [bg, fg] = TONES[hash(company?.name || '') % TONES.length];
  return (
    <span
      className="co-logo"
      aria-hidden="true"
      style={{ ...box, background: bg, color: fg, fontSize: Math.round(size * 0.42) }}
    >
      {initial(company?.name)}
    </span>
  );
}
