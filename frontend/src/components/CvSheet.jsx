import '../cvExport.css';
import { mediaUrl } from '../api/media';
import { EDUCATION_LABEL } from '../constants';

const SKILL_TYPE_LABEL = { technical: 'Chuyên môn', soft: 'Kỹ năng mềm', language: 'Ngoại ngữ', tool: 'Công cụ' };
const SKILL_TYPE_ORDER = ['technical', 'tool', 'soft', 'language'];

// 'YYYY-MM' -> 'MM/YYYY'
const month = (s) => (/^\d{4}-\d{2}$/.test(s || '') ? `${s.slice(5)}/${s.slice(0, 4)}` : s || '');

function period(start, end, current) {
  const from = month(start);
  const to = current ? 'Hiện tại' : month(end);
  return [from, to].filter(Boolean).join(' - ');
}

const years = (a, b) => [a, b].filter(Boolean).join(' - ');

/** Gom dữ liệu hiển thị từ hồ sơ (GET /candidates/me) và tài khoản; bỏ mục rỗng để mẫu CV không có tiêu đề trơ trọi */
export function buildCvData(profile, user) {
  const skillGroups = SKILL_TYPE_ORDER.map((type) => ({
    title: SKILL_TYPE_LABEL[type],
    items: (profile.skills || []).filter((s) => s.type === type).map((s) => s.name),
  })).filter((g) => g.items.length);
  const untyped = (profile.skills || []).filter((s) => !SKILL_TYPE_ORDER.includes(s.type)).map((s) => s.name);
  if (untyped.length) skillGroups.push({ title: skillGroups.length ? 'Khác' : 'Kỹ năng', items: untyped });

  return {
    fullName: user?.fullName || '',
    headline: profile.headline || '',
    email: user?.email || '',
    phone: profile.phone || '',
    location: profile.location || '',
    about: profile.about || '',
    avatarPath: profile.avatarPath || null,
    skillGroups,
    experiences: (profile.experiences || []).filter((e) => e.title || e.company),
    educations: (profile.educations || []).filter((e) => e.school || e.major),
    certifications: (profile.certifications || []).filter((c) => c.name),
    languages: (profile.languages || []).filter((l) => l.name),
  };
}

export const isCvEmpty = (d) =>
  !d.headline && !d.about && !d.experiences.length && !d.educations.length && !d.skillGroups.length;

function Section({ title, children }) {
  return (
    <section className="cv-section">
      <h2 className="cv-section__title">{title}</h2>
      {children}
    </section>
  );
}

function Experiences({ items }) {
  return (
    <Section title="Kinh nghiệm làm việc">
      {items.map((e, i) => (
        <article className="cv-item" key={`${e.company}-${e.title}-${i}`}>
          <div className="cv-item__head">
            <strong>{e.title || e.company}</strong>
            <span className="cv-item__when">{period(e.startDate, e.endDate, e.isCurrent)}</span>
          </div>
          {e.title && e.company && <div className="cv-item__sub">{e.company}</div>}
          {e.description && <p className="cv-item__text">{e.description}</p>}
          {e.technologies?.length > 0 && <p className="cv-item__tech">Công nghệ: {e.technologies.join(', ')}</p>}
        </article>
      ))}
    </Section>
  );
}

function Educations({ items }) {
  return (
    <Section title="Học vấn">
      {items.map((e, i) => (
        <article className="cv-item" key={`${e.school}-${i}`}>
          <div className="cv-item__head">
            <strong>{e.school || e.major}</strong>
            <span className="cv-item__when">{years(e.startYear, e.endYear)}</span>
          </div>
          <div className="cv-item__sub">
            {[EDUCATION_LABEL[e.degree], e.school ? e.major : null, e.gpa ? `GPA ${e.gpa}` : null].filter(Boolean).join(' · ')}
          </div>
        </article>
      ))}
    </Section>
  );
}

function Skills({ groups }) {
  return (
    <Section title="Kỹ năng">
      {groups.map((g) => (
        <div className="cv-skills" key={g.title}>
          {groups.length > 1 && <div className="cv-skills__label">{g.title}</div>}
          <div className="cv-skills__list">{g.items.join(' · ')}</div>
        </div>
      ))}
    </Section>
  );
}

function Extras({ certifications, languages }) {
  return (
    <>
      {certifications.length > 0 && (
        <Section title="Chứng chỉ">
          <ul className="cv-list">
            {certifications.map((c, i) => (
              <li key={`${c.name}-${i}`}>
                {c.name}
                {(c.issuer || c.year) && <span className="cv-list__meta"> · {[c.issuer, c.year].filter(Boolean).join(', ')}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {languages.length > 0 && (
        <Section title="Ngôn ngữ">
          <ul className="cv-list">
            {languages.map((l, i) => (
              <li key={`${l.name}-${i}`}>
                {l.name}
                {l.level && <span className="cv-list__meta"> · {l.level}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

/**
 * Trang CV khổ A4. `template`: classic (một cột) | modern (hai cột). `show`: { email, phone, photo }.
 * Chỉ hiển thị dữ liệu được truyền vào: ẩn email / điện thoại thì không có chỗ nào khác lộ ra.
 */
export default function CvSheet({ data, template, show }) {
  const contact = [show.email && data.email, show.phone && data.phone, data.location].filter(Boolean);
  const photo = show.photo && data.avatarPath ? mediaUrl(data.avatarPath) : null;

  const head = (
    <header className="cv-head">
      {photo && <img className="cv-head__photo" src={photo} alt="" />}
      <div className="cv-head__text">
        <h2 className="cv-head__name">{data.fullName || 'Họ và tên'}</h2>
        {data.headline && <p className="cv-head__headline">{data.headline}</p>}
        {template === 'classic' && contact.length > 0 && <p className="cv-head__contact">{contact.join('  |  ')}</p>}
      </div>
    </header>
  );

  if (template === 'modern') {
    return (
      <article className="cv-sheet cv-sheet--modern">
        <aside className="cv-side">
          {photo && <img className="cv-side__photo" src={photo} alt="" />}
          {contact.length > 0 && (
            <Section title="Liên hệ">
              <ul className="cv-list cv-list--plain">
                {contact.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </Section>
          )}
          {data.skillGroups.length > 0 && <Skills groups={data.skillGroups} />}
          <Extras certifications={data.certifications} languages={data.languages} />
        </aside>
        <div className="cv-main">
          <header className="cv-head">
            <div className="cv-head__text">
              <h2 className="cv-head__name">{data.fullName || 'Họ và tên'}</h2>
              {data.headline && <p className="cv-head__headline">{data.headline}</p>}
            </div>
          </header>
          {data.about && (
            <Section title="Giới thiệu">
              <p className="cv-item__text">{data.about}</p>
            </Section>
          )}
          {data.experiences.length > 0 && <Experiences items={data.experiences} />}
          {data.educations.length > 0 && <Educations items={data.educations} />}
        </div>
      </article>
    );
  }

  return (
    <article className="cv-sheet cv-sheet--classic">
      {head}
      {data.about && (
        <Section title="Giới thiệu">
          <p className="cv-item__text">{data.about}</p>
        </Section>
      )}
      {data.experiences.length > 0 && <Experiences items={data.experiences} />}
      {data.educations.length > 0 && <Educations items={data.educations} />}
      {data.skillGroups.length > 0 && <Skills groups={data.skillGroups} />}
      <Extras certifications={data.certifications} languages={data.languages} />
    </article>
  );
}
