// Skeleton đúng hình khối. `tip` được giữ cho tương thích và dùng làm nhãn đọc màn hình.
export function Bone({ w = '100%', h = 14, r, style }) {
  return <span className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

// Một thẻ tin tuyển dụng: logo vuông + tiêu đề + dòng meta + dòng kỹ năng
export function JobCardSkeleton() {
  return (
    <div className="job-card" aria-hidden="true">
      <Bone w={48} h={48} r={6} style={{ flex: 'none' }} />
      <div className="job-card__body">
        <Bone w="55%" h={18} />
        <Bone w="30%" h={13} style={{ marginTop: 8 }} />
        <Bone w="75%" h={13} style={{ marginTop: 14 }} />
        <Bone w="45%" h={20} style={{ marginTop: 12 }} />
      </div>
    </div>
  );
}

export function JobListSkeleton({ count = 4 }) {
  return (
    <div className="stack" role="status" aria-label="Đang tải danh sách">
      {Array.from({ length: count }, (_, i) => (
        <JobCardSkeleton key={i} />
      ))}
    </div>
  );
}

// Skeleton cả trang: tiêu đề + hai khối nội dung
export default function Loading({ tip = 'Đang tải...', fullPage = false }) {
  return (
    <div role="status" aria-label={tip} style={{ padding: '8px 0', minHeight: fullPage ? '60vh' : undefined }}>
      <Bone w={260} h={26} />
      <Bone w={380} h={14} style={{ marginTop: 10, maxWidth: '100%' }} />
      <div className="panel panel__body" style={{ marginTop: 24 }}>
        <Bone w="40%" h={16} />
        <Bone h={12} style={{ marginTop: 14 }} />
        <Bone w="92%" h={12} style={{ marginTop: 8 }} />
        <Bone w="70%" h={12} style={{ marginTop: 8 }} />
      </div>
      <div className="panel panel__body" style={{ marginTop: 16 }}>
        <Bone w="30%" h={16} />
        <Bone h={12} style={{ marginTop: 14 }} />
        <Bone w="85%" h={12} style={{ marginTop: 8 }} />
      </div>
    </div>
  );
}
