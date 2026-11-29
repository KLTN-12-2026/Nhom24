// Trạng thái rỗng: chữ hướng dẫn cụ thể + nút hành động (children). Không dùng hình minh hoạ.
export default function EmptyState({ title, description = 'Chưa có dữ liệu', children, boxed = false }) {
  return (
    <div className={`state${boxed ? ' state--boxed' : ''}`}>
      {title && <p className="state__title">{title}</p>}
      <p className="state__text" style={title ? undefined : { marginTop: 0 }}>
        {description}
      </p>
      {children && <div className="state__actions">{children}</div>}
    </div>
  );
}
