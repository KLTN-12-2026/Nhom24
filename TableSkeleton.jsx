import { Bone } from './Loading';

// Khung chờ cho bảng (thay chữ "chưa có dữ liệu" nhấp nháy lúc đang tải): giữ chiều cao gần bằng bảng thật nên không nhảy bố cục
export default function TableSkeleton({ rows = 5 }) {
  return (
    <div className="table-skeleton" role="status" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }, (_, i) => (
        <div className="table-skeleton__row" key={i} aria-hidden="true">
          <Bone w="24%" h={14} />
          <Bone w="34%" h={14} />
          <Bone w="14%" h={14} />
          <Bone w="12%" h={14} />
        </div>
      ))}
    </div>
  );
}
