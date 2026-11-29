// Khung trang lỗi toàn trang (404, 500, bảo trì): mã lỗi nhỏ, tiêu đề, một câu giải thích, hành động.
// Không hình minh họa, không bóng đổ (hệ thiết kế T12). Dùng thẻ <a> thường ở nơi cần tải lại cả trang.
export default function ErrorPage({ code, title, description, children, role = 'alert', align = 'center' }) {
  return (
    <section className={`error-page error-page--${align}`} role={role} aria-labelledby="error-page-title">
      {code && <p className="error-page__code">{code}</p>}
      <h1 id="error-page-title" className="error-page__title">
        {title}
      </h1>
      {description && <p className="error-page__text">{description}</p>}
      {children && <div className="error-page__actions">{children}</div>}
    </section>
  );
}
