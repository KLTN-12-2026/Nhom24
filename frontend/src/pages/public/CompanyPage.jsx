import { Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getErrorCode } from '../../api/axios';
import { getCompany } from '../../api/companies';
import Breadcrumb from '../../components/Breadcrumb';
import CompanyProfileView from '../../components/CompanyProfileView';
import ErrorState from '../../components/ErrorState';
import Loading from '../../components/Loading';
import { mediaUrl } from '../../api/media';
import usePageMeta from '../../hooks/usePageMeta';
import useStructuredData from '../../hooks/useStructuredData';
import { siteOrigin } from '../../seo/site';
import { buildOrganization } from '../../seo/structuredData';

export default function CompanyPage() {
  const { id } = useParams();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['company', id],
    queryFn: () => getCompany(id),
    retry: (count, err) => !err?.response && count < 1,
  });

  usePageMeta(
    data?.name || (isError ? 'Không tìm thấy công ty' : 'Công ty'),
    data ? `${data.name}${data.industry ? `, ${data.industry}` : ''}. ${data.openJobsCount ?? 0} vị trí đang tuyển.` : undefined,
    { noindex: isError },
  );
  useStructuredData('organization', data ? buildOrganization(data, { origin: siteOrigin(), logoUrl: mediaUrl(data.logoPath) }) : null);

  if (isLoading) return <Loading />;
  if (isError) {
    if (getErrorCode(error) === 'NOT_FOUND' || error?.response?.status === 400) {
      return (
        <ErrorState headingLevel={1} title="Không tìm thấy công ty" message="Công ty có thể đã bị xóa hoặc đường dẫn không đúng.">
          <Link to="/companies">
            <Button type="primary">Xem danh sách công ty</Button>
          </Link>
        </ErrorState>
      );
    }
    return <ErrorState error={error} onRetry={refetch} />;
  }

  const { jobs = [], ...company } = data;
  return (
    <div>
      <Breadcrumb items={[{ label: 'Trang chủ', to: '/' }, { label: 'Công ty', to: '/companies' }, { label: company.name }]} />
      <CompanyProfileView company={company} jobs={jobs} />
    </div>
  );
}
