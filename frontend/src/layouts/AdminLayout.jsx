import DashboardShell from './DashboardShell';

const items = [
  { key: '/admin/dashboard', label: 'Tổng quan' },
  { key: '/admin/users', label: 'Người dùng' },
  { key: '/admin/jobs', label: 'Duyệt tin' },
  { key: '/admin/companies', label: 'Duyệt công ty' },
  { key: '/admin/reports', label: 'Báo cáo tin' },
  { key: '/admin/ai', label: 'Theo dõi AI' },
  { key: '/admin/wallet', label: 'Ví và doanh thu' },
  { key: '/admin/settings', label: 'Cài đặt đăng tin' },
];

export default function AdminLayout() {
  return <DashboardShell title="Quản trị viên" menuItems={items} />;
}
