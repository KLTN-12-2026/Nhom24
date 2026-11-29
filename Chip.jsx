import { Tag } from 'antd';

// Nhãn nhỏ dùng 4 sắc: plain (trung tính), accent (teal), warn (nâu vàng), danger (đỏ). Thay cho <Tag color="...">.
export default function Chip({ tone = 'plain', className = '', children, ...rest }) {
  return (
    <Tag className={`chip-${tone} ${className}`.trim()} style={{ margin: 0 }} {...rest}>
      {children}
    </Tag>
  );
}

// Danh sách chip có khoảng cách đều, tự xuống dòng
export function ChipList({ children }) {
  return <div className="chip-list">{children}</div>;
}
