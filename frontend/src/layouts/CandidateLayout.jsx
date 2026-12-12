import DashboardShell from './DashboardShell';

const items = [
  { key: '/candidate/dashboard', label: 'Tổng quan' },
  { key: '/candidate/profile', label: 'Hồ sơ & CV' },
  { key: '/candidate/cv-export', label: 'Xuất CV' },
  { key: '/candidate/recommendations', label: 'Việc làm gợi ý' },
  { key: '/jobs', label: 'Tìm việc' },
  { key: '/candidate/applications', label: 'Đơn ứng tuyển' },
  { key: '/candidate/saved', label: 'Tin đã lưu' },
  { key: '/candidate/saved-searches', label: 'Tìm kiếm đã lưu' },
  { key: '/candidate/following', label: 'Công ty theo dõi' },
  { key: '/candidate/wallet', label: 'Ví điểm' },
  { key: '/candidate/career-advice', label: 'Tư vấn nghề nghiệp' },
  { key: '/candidate/interview-practice', label: 'Luyện phỏng vấn' },
  { key: '/', label: 'Trang chủ' },
];

export default function CandidateLayout() {
  return <DashboardShell title="Ứng viên" menuItems={items} />;
}
