import { Link } from 'react-router-dom';

// Ô số liệu: số lớn + nhãn. `to` biến ô thành liên kết; tone: undefined | 'accent' | 'warn' làm nổi số.
export default function StatTile({ label, value, to, tone, hint }) {
  const body = (
    <>
      <span className="stat-tile__num num">{value ?? 0}</span>
      <span className="stat-tile__label">{label}</span>
      {hint && <span className="stat-tile__hint">{hint}</span>}
    </>
  );
  const className = `stat-tile${tone ? ` stat-tile--${tone}` : ''}`;
  return to ? (
    <Link to={to} className={`${className} stat-tile--link`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export function StatGrid({ children, min }) {
  return (
    <div className="stat-grid" style={min ? { '--stat-min': `${min}px` } : undefined}>
      {children}
    </div>
  );
}
