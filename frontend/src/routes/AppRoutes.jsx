import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Loading from '../components/Loading';
import ScrollToTop from '../components/ScrollToTop';
import PublicLayout from '../layouts/PublicLayout';
import AdminRoute from './AdminRoute';
import ProtectedRoute from './ProtectedRoute';

// Mỗi trang tách thành một chunk riêng, tải khi vào route
const AdminLoginPage = lazy(() => import('../pages/auth/AdminLoginPage'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout'));
const CandidateLayout = lazy(() => import('../layouts/CandidateLayout'));
const EmployerLayout = lazy(() => import('../layouts/EmployerLayout'));
const AccountPage = lazy(() => import('../pages/account/AccountPage'));
const ForgotPasswordPage = lazy(() => import('../pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/auth/ResetPasswordPage'));
const LoginPage = lazy(() => import('../pages/auth/LoginPage'));
const RegisterPage = lazy(() => import('../pages/auth/RegisterPage'));
const VerifyEmailPage = lazy(() => import('../pages/auth/VerifyEmailPage'));
const UnsubscribePage = lazy(() => import('../pages/auth/UnsubscribePage'));
const CandidateApplicationsPage = lazy(() => import('../pages/candidate/ApplicationsPage'));
const CandidateDashboardPage = lazy(() => import('../pages/candidate/DashboardPage'));
const CareerAdvicePage = lazy(() => import('../pages/candidate/CareerAdvicePage'));
const InterviewPracticePage = lazy(() => import('../pages/candidate/InterviewPracticePage'));
const CandidateProfilePage = lazy(() => import('../pages/candidate/ProfilePage'));
const CvExportPage = lazy(() => import('../pages/candidate/CvExportPage'));
const RecommendationsPage = lazy(() => import('../pages/candidate/RecommendationsPage'));
const SavedJobsPage = lazy(() => import('../pages/candidate/SavedJobsPage'));
const FollowingPage = lazy(() => import('../pages/candidate/FollowingPage'));
const SavedSearchesPage = lazy(() => import('../pages/candidate/SavedSearchesPage'));
const WalletPage = lazy(() => import('../pages/candidate/WalletPage'));
const WalletResultPage = lazy(() => import('../pages/candidate/WalletResultPage'));
const MockPayPage = lazy(() => import('../pages/candidate/MockPayPage'));
const AdminWalletPage = lazy(() => import('../pages/admin/WalletPage'));
const AdminAiMonitorPage = lazy(() => import('../pages/admin/AiMonitorPage'));
const AdminSettingsPage = lazy(() => import('../pages/admin/SettingsPage'));
const AdminCompaniesPage = lazy(() => import('../pages/admin/CompaniesPage'));
const AdminReportsPage = lazy(() => import('../pages/admin/ReportsPage'));
const AdminDashboardPage = lazy(() => import('../pages/admin/DashboardPage'));
const AdminJobsPage = lazy(() => import('../pages/admin/JobsPage'));
const AdminUsersPage = lazy(() => import('../pages/admin/UsersPage'));
const NotificationsPage = lazy(() => import('../pages/common/NotificationsPage'));
const EmployerApplicationDetailPage = lazy(() => import('../pages/employer/ApplicationDetailPage'));
const EmployerCompanyPage = lazy(() => import('../pages/employer/CompanyPage'));
const EmployerVerificationPage = lazy(() => import('../pages/employer/VerificationPage'));
const EmployerDashboardPage = lazy(() => import('../pages/employer/DashboardPage'));
const EmployerJobApplicationsPage = lazy(() => import('../pages/employer/JobApplicationsPage'));
const EmployerJobFormPage = lazy(() => import('../pages/employer/JobFormPage'));
const EmployerJobsPage = lazy(() => import('../pages/employer/JobsPage'));
const SuggestedCandidatesPage = lazy(() => import('../pages/employer/SuggestedCandidatesPage'));
const AboutPage = lazy(() => import('../pages/public/AboutPage'));
const CompaniesPage = lazy(() => import('../pages/public/CompaniesPage'));
const CompanyPage = lazy(() => import('../pages/public/CompanyPage'));
const ContactPage = lazy(() => import('../pages/public/ContactPage'));
const EmployersPage = lazy(() => import('../pages/public/EmployersPage'));
const FaqPage = lazy(() => import('../pages/public/FaqPage'));
const GuideDetailPage = lazy(() => import('../pages/public/GuideDetailPage'));
const GuidesPage = lazy(() => import('../pages/public/GuidesPage'));
const HomePage = lazy(() => import('../pages/public/HomePage'));
const JobDetailPage = lazy(() => import('../pages/public/JobDetailPage'));
const JobListPage = lazy(() => import('../pages/public/JobListPage'));
const NotFoundPage = lazy(() => import('../pages/public/NotFoundPage'));
const PrivacyPage = lazy(() => import('../pages/public/PrivacyPage'));
const TermsPage = lazy(() => import('../pages/public/TermsPage'));

// Bảng route theo CONTRACT mục 11. /notifications mở cho cả admin vì GET /notifications là `any` (xem báo cáo T4b)
export default function AppRoutes() {
  return (
    <Suspense fallback={<Loading fullPage />}>
      <ScrollToTop />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/jobs" element={<JobListPage />} />
          <Route path="/jobs/:id" element={<JobDetailPage />} />
          <Route path="/companies" element={<CompaniesPage />} />
          <Route path="/companies/:id" element={<CompanyPage />} />
          <Route path="/guides" element={<GuidesPage />} />
          <Route path="/guides/:slug" element={<GuideDetailPage />} />
          <Route path="/employers" element={<EmployersPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/unsubscribe" element={<UnsubscribePage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/password" element={<Navigate to="/account#mat-khau" replace />} />
          </Route>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<ProtectedRoute roles={['candidate']} />}>
          <Route element={<CandidateLayout />}>
            <Route path="/candidate/dashboard" element={<CandidateDashboardPage />} />
            <Route path="/candidate/profile" element={<CandidateProfilePage />} />
            <Route path="/candidate/cv-export" element={<CvExportPage />} />
            <Route path="/candidate/recommendations" element={<RecommendationsPage />} />
            <Route path="/candidate/applications" element={<CandidateApplicationsPage />} />
            <Route path="/candidate/saved" element={<SavedJobsPage />} />
            <Route path="/candidate/saved-searches" element={<SavedSearchesPage />} />
            <Route path="/candidate/following" element={<FollowingPage />} />
            <Route path="/candidate/career-advice" element={<CareerAdvicePage />} />
            <Route path="/candidate/interview-practice" element={<InterviewPracticePage />} />
            <Route path="/candidate/wallet" element={<WalletPage />} />
            <Route path="/candidate/wallet/result" element={<WalletResultPage />} />
            <Route path="/candidate/wallet/mock-pay" element={<MockPayPage />} />
          </Route>
        </Route>

        <Route element={<ProtectedRoute roles={['employer']} />}>
          <Route element={<EmployerLayout />}>
            <Route path="/employer/dashboard" element={<EmployerDashboardPage />} />
            <Route path="/employer/company" element={<EmployerCompanyPage />} />
            <Route path="/employer/company/verification" element={<EmployerVerificationPage />} />
            <Route path="/employer/jobs" element={<EmployerJobsPage />} />
            <Route path="/employer/jobs/new" element={<EmployerJobFormPage key="new" />} />
            <Route path="/employer/jobs/:id/edit" element={<EmployerJobFormPage key="edit" />} />
            <Route path="/employer/jobs/:id/applications" element={<EmployerJobApplicationsPage />} />
            <Route path="/employer/jobs/:id/suggested-candidates" element={<SuggestedCandidatesPage />} />
            <Route path="/employer/applications/:id" element={<EmployerApplicationDetailPage />} />
          </Route>
        </Route>

        {/* v1.18: cổng quản trị tách riêng. Chưa đăng nhập -> /admin/login; người dùng thường -> 404 */}
        <Route path="/admin/login" element={<AdminRoute login><AdminLoginPage /></AdminRoute>} />
        <Route element={<AdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/jobs" element={<AdminJobsPage />} />
            <Route path="/admin/companies" element={<AdminCompaniesPage />} />
            <Route path="/admin/reports" element={<AdminReportsPage />} />
            <Route path="/admin/ai" element={<AdminAiMonitorPage />} />
            <Route path="/admin/wallet" element={<AdminWalletPage />} />
            <Route path="/admin/settings" element={<AdminSettingsPage />} />
            <Route path="/admin/*" element={<NotFoundPage />} />
          </Route>
        </Route>

      </Routes>
    </Suspense>
  );
}
