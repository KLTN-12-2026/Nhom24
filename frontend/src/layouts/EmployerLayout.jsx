import DashboardShell from './DashboardShell';

const items = [
  { key: '/employer/dashboard', label: 'Tổng quan' },
  { key: '/employer/jobs', label: 'Tin tuyển dụng' },
  { key: '/employer/company', label: 'Hồ sơ công ty' },
  { key: '/employer/company/verification', label: 'Xác minh công ty' },
  { key: '/', label: 'Trang chủ' },
];

export default function EmployerLayout() {
  return <DashboardShell title="Nhà tuyển dụng" menuItems={items} />;
}
