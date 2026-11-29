import { useLocation, Link } from 'react-router-dom';
import useStructuredData from '../hooks/useStructuredData';
import { buildBreadcrumbList } from '../seo/structuredData';
import { siteOrigin } from '../seo/site';

// Đường dẫn phân cấp: mục cuối là trang hiện tại (không có `to`). Đồng thời đặt BreadcrumbList JSON-LD cho công cụ tìm kiếm.
export default function Breadcrumb({ items }) {
  const { pathname } = useLocation();
  const origin = siteOrigin();
  useStructuredData('breadcrumb', buildBreadcrumbList(items, { origin, currentUrl: origin + pathname }));
  return (
    <nav className="crumbs" aria-label="Đường dẫn">
      <ol>
        {items.map((item, i) => (
          <li key={item.label + i}>
            {item.to ? <Link to={item.to}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}
