import { Card } from 'antd';
import { useParams } from 'react-router-dom';
import EmptyState from '../components/EmptyState';
import PageHeader from '../components/PageHeader';

// Trang tạm cho các route do T4 làm. T4 thay `element` trong AppRoutes bằng trang thật.
export default function PlaceholderPage({ title }) {
  const params = useParams();
  const extra = Object.values(params)[0];
  return (
    <>
      <PageHeader title={title} subtitle={extra ? `Mã: ${extra}` : undefined} />
      <Card>
        <EmptyState description="Trang này đang được phát triển" />
      </Card>
    </>
  );
}
