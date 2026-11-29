import { formatDate, formatDayMonth } from './jobFormat';

// Biểu đồ cột đơn giản theo ngày ([{ date, count }]); mỗi cột có tooltip gốc của trình duyệt (<title>)
export default function MiniBarChart({ data, color = 'var(--c-accent)', unit = '', height = 120 }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const W = 600;
  const gap = 2;
  const barW = (W - gap * (data.length - 1)) / data.length;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" height={height} role="img" aria-label={`Tổng ${total} ${unit} trong ${data.length} ngày`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={height - 0.5} y2={height - 0.5} stroke="var(--c-line-strong)" />
        {data.map((d, i) => {
          const h = d.count === 0 ? 0 : Math.max(3, (d.count / max) * (height - 8));
          return (
            <rect key={d.date} x={i * (barW + gap)} y={height - h} width={barW} height={h} rx="1.5" fill={color}>
              <title>{`${formatDate(d.date)}: ${d.count} ${unit}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="chart-axis">
        <span>{data.length ? formatDayMonth(data[0].date) : ''}</span>
        <span>
          Tổng {total} {unit} · cao nhất {max}/ngày
        </span>
        <span>{data.length ? formatDayMonth(data[data.length - 1].date) : ''}</span>
      </div>
    </div>
  );
}
