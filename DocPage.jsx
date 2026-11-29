import Breadcrumb from './Breadcrumb';

// Khung trang văn bản (giới thiệu, điều khoản, bảo mật...): tiêu đề, phần dẫn, các mục có tiêu đề
export default function DocPage({ title, lead, updated, sections, children }) {
  return (
    <div className="doc">
      <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: title }]} />
      <header>
        <h1>{title}</h1>
        {lead && <p className="doc__lead">{lead}</p>}
        {updated && <p className="muted">Cập nhật lần cuối: {updated}</p>}
      </header>
      {sections?.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.body.map((block, i) =>
            typeof block === 'string' ? (
              <p key={i}>{block}</p>
            ) : (
              <ul key={i} className="bullet-list">
                {block.ul.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ),
          )}
        </section>
      ))}
      {children}
    </div>
  );
}
