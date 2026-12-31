import { Suspense, lazy, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { liftCurtain } from "./lib/curtain";
import { AuthProvider, useAuth } from "./lib/auth";
import { Shell } from "./shell/Shell";
import { HomePage } from "./pages/HomePage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
const MessengerPage = lazy(() => import("./pages/MessengerPage").then((m) => ({ default: m.MessengerPage })));
const DocsPage = lazy(() => import("./pages/DocsPage").then((m) => ({ default: m.DocsPage })));
const BasePage = lazy(() => import("./pages/BasePage").then((m) => ({ default: m.BasePage })));
const IntegrationsPage = lazy(() => import("./pages/IntegrationsPage").then((m) => ({ default: m.IntegrationsPage })));
const AutomationsPage = lazy(() => import("./pages/AutomationsPage").then((m) => ({ default: m.AutomationsPage })));
const MeetingsPage = lazy(() => import("./pages/MeetingsPage").then((m) => ({ default: m.MeetingsPage })));
const CopilotPage = lazy(() => import("./pages/CopilotPage").then((m) => ({ default: m.CopilotPage })));
const CalendarPage = lazy(() => import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const AttendancePage = lazy(() => import("./pages/AttendancePage").then((m) => ({ default: m.AttendancePage })));
const AnnouncementsPage = lazy(() => import("./pages/AnnouncementsPage").then((m) => ({ default: m.AnnouncementsPage })));
const ApprovalPage = lazy(() => import("./pages/ApprovalPage").then((m) => ({ default: m.ApprovalPage })));
const FormsPage = lazy(() => import("./pages/FormsPage").then((m) => ({ default: m.FormsPage })));
const MinutesPage = lazy(() => import("./pages/MinutesPage").then((m) => ({ default: m.MinutesPage })));
const OkrPage = lazy(() => import("./pages/OkrPage").then((m) => ({ default: m.OkrPage })));
const SlidesPage = lazy(() => import("./pages/SlidesPage").then((m) => ({ default: m.SlidesPage })));
const MeeglePage = lazy(() => import("./pages/MeeglePage").then((m) => ({ default: m.MeeglePage })));
const RoomsPage = lazy(() => import("./pages/RoomsPage").then((m) => ({ default: m.RoomsPage })));
const RecordsPage = lazy(() => import("./pages/RecordsPage").then((m) => ({ default: m.RecordsPage })));
const CrmPage = lazy(() => import("./pages/CrmPage").then((m) => ({ default: m.CrmPage })));
const CrmDealPage = lazy(() => import("./pages/CrmDealPage").then((m) => ({ default: m.CrmDealPage })));
const CrmReportPage = lazy(() => import("./pages/CrmReportPage").then((m) => ({ default: m.CrmReportPage })));
const SalesAdminPage = lazy(() => import("./pages/admin/SalesAdminPage").then((m) => ({ default: m.SalesAdminPage })));
const DocsHub = lazy(() => import("./pages/DocsHub").then((m) => ({ default: m.DocsHub })));
const WorkplacePage = lazy(() => import("./pages/WorkplacePage").then((m) => ({ default: m.WorkplacePage })));
const AttendanceZonesPage = lazy(() => import("./pages/admin/AttendanceZonesPage").then((m) => ({ default: m.AttendanceZonesPage })));
import { Toaster } from "sonner";
import { ConfirmHost } from "./components/confirm";
const AccountPage = lazy(() => import("./pages/AccountPage").then((m) => ({ default: m.AccountPage })));
import { useFeatures, type ProductKey } from "./lib/admin";
import { AdminLayout, AdminMenuPage } from "./pages/admin/AdminLayout";
const OverviewPage = lazy(() => import("./pages/admin/OverviewPage").then((m) => ({ default: m.OverviewPage })));
const AdminMembersPage = lazy(() => import("./pages/admin/MembersPage").then((m) => ({ default: m.AdminMembersPage })));
const AdminDepartmentsPage = lazy(() => import("./pages/admin/DepartmentsPage").then((m) => ({ default: m.AdminDepartmentsPage })));
const RolesPage = lazy(() => import("./pages/admin/RolesPage").then((m) => ({ default: m.RolesPage })));
const ProductsPage = lazy(() => import("./pages/admin/ProductsPage").then((m) => ({ default: m.ProductsPage })));
const SecurityPage = lazy(() => import("./pages/admin/SecurityPage").then((m) => ({ default: m.SecurityPage })));
const SessionsPage = lazy(() => import("./pages/admin/SessionsPage").then((m) => ({ default: m.SessionsPage })));
const AuditLogPage = lazy(() => import("./pages/admin/AuditLogPage").then((m) => ({ default: m.AuditLogPage })));
const AnalyticsPage = lazy(() => import("./pages/admin/AnalyticsPage").then((m) => ({ default: m.AnalyticsPage })));
const BillingPage = lazy(() => import("./pages/admin/CompanyPage").then((m) => ({ default: m.BillingPage })));
const CompanyPage = lazy(() => import("./pages/admin/CompanyPage").then((m) => ({ default: m.CompanyPage })));
const AcceptInvitationPage = lazy(() => import("./pages/AuthActionPages").then((m) => ({ default: m.AcceptInvitationPage })));
const ForgotPasswordPage = lazy(() => import("./pages/AuthActionPages").then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./pages/AuthActionPages").then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => import("./pages/AuthActionPages").then((m) => ({ default: m.VerifyEmailPage })));

function Splash() {
  return (
    <div role="status" aria-label="Đang tải" className="page-skeleton grid h-full place-items-center bg-[#f8f8f6]">
      <span className="pl-[.34em] text-2xl font-medium tracking-[.34em] text-slate-900">LẠC</span>
    </div>
  );
}

function RequireAuth({ children }: { children: JSX.Element }) {
  const { me, loading } = useAuth();
  const { pathname, search } = useLocation();
  if (loading) return <Splash />;
  if (me) return children;
  const here = pathname + search;
  return <Navigate to={here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`} replace />;
}

// Wraps a single routed page's element so it smoothly animates in whenever the
// pathname changes, without remounting persistent layout chrome (Shell).
// CSS, not JS, so it stays smooth while the new page is busy rendering.
function PageFade({ children }: { children: JSX.Element }) {
  const location = useLocation();
  useEffect(liftCurtain, []);
  return (
    <div key={location.pathname} className="page-in h-full">
      {children}
    </div>
  );
}

// Shows a notice instead of the page when an admin has switched the product
// off (the API would answer 403 PRODUCT_DISABLED anyway).
function Product({ name, children }: { name: ProductKey; children: JSX.Element }) {
  const { data } = useFeatures();
  if (data && data.products[name] === false) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-10 text-center">
        <p className="text-sm font-semibold text-slate-700">Sản phẩm này đã bị tắt</p>
        <p className="text-xs text-slate-500">Quản trị viên của không gian làm việc đã tắt sản phẩm này.</p>
      </div>
    );
  }
  return children;
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
        <AuthProvider>
          <ConfirmHost />
          <Toaster position="top-center" toastOptions={{ style: { background: "#000", color: "#fff", border: "none" }, classNames: { description: "!text-white/70", actionButton: "!bg-white !text-black" } }} />
      <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/login" element={<PageFade><LoginPage /></PageFade>} />
        <Route path="/register" element={<PageFade><RegisterPage /></PageFade>} />
        <Route path="/forgot-password" element={<PageFade><ForgotPasswordPage /></PageFade>} />
        <Route path="/reset-password" element={<PageFade><ResetPasswordPage /></PageFade>} />
        <Route path="/verify-email" element={<PageFade><VerifyEmailPage /></PageFade>} />
        <Route
          path="/invitations/:token/accept"
          element={
            <RequireAuth>
              <PageFade>
                <AcceptInvitationPage />
              </PageFade>
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth>
              <Shell />
            </RequireAuth>
          }
        >
          <Route index element={<PageFade><WorkplacePage /></PageFade>} />
          <Route path="workplace" element={<Navigate to="/" replace />} />
          <Route path="onboarding" element={<PageFade><HomePage /></PageFade>} />
          <Route path="members" element={<Navigate to="/admin/members" replace />} />
          <Route path="departments" element={<Navigate to="/admin/departments" replace />} />
          <Route path="integrations" element={<Navigate to="/admin/apps/integrations" replace />} />
          <Route path="messenger" element={<PageFade><Product name="chat"><MessengerPage /></Product></PageFade>} />
          {/* Documents, slide decks and records share one entry; Drive lives inside Documents. */}
          <Route element={<DocsHub />}>
            <Route path="docs" element={<PageFade><Product name="docs"><DocsPage /></Product></PageFade>} />
            <Route path="slides" element={<PageFade><Product name="slides"><SlidesPage /></Product></PageFade>} />
            <Route path="records" element={<PageFade><Product name="records"><RecordsPage /></Product></PageFade>} />
          </Route>
          <Route path="crm" element={<PageFade><Product name="crm"><CrmPage /></Product></PageFade>} />
          <Route path="crm/report" element={<PageFade><Product name="crm"><CrmReportPage /></Product></PageFade>} />
          <Route path="crm/deals/:id" element={<PageFade><Product name="crm"><CrmDealPage /></Product></PageFade>} />
          <Route path="base" element={<PageFade><Product name="base"><BasePage /></Product></PageFade>} />
          <Route path="automations" element={<PageFade><Product name="automations"><AutomationsPage /></Product></PageFade>} />
          <Route path="meetings" element={<PageFade><Product name="meetings"><MeetingsPage /></Product></PageFade>} />
          <Route path="calendar" element={<PageFade><Product name="calendar"><CalendarPage /></Product></PageFade>} />
          <Route path="attendance" element={<PageFade><Product name="attendance"><AttendancePage /></Product></PageFade>} />
          <Route path="announcements" element={<PageFade><AnnouncementsPage /></PageFade>} />
          <Route path="approval" element={<PageFade><Product name="approval"><ApprovalPage /></Product></PageFade>} />
          <Route path="forms" element={<PageFade><Product name="forms"><FormsPage /></Product></PageFade>} />
          <Route path="minutes" element={<PageFade><Product name="minutes"><MinutesPage /></Product></PageFade>} />
          <Route path="okr" element={<PageFade><Product name="okr"><OkrPage /></Product></PageFade>} />
          <Route path="meegle" element={<PageFade><Product name="meegle"><MeeglePage /></Product></PageFade>} />
          <Route path="rooms" element={<PageFade><Product name="rooms"><RoomsPage /></Product></PageFade>} />
          <Route path="drive" element={<Navigate to="/docs" replace />} />
          <Route path="copilot" element={<PageFade><Product name="copilot"><CopilotPage /></Product></PageFade>} />
          <Route path="settings" element={<PageFade><AccountPage /></PageFade>} />
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<PageFade><OverviewPage /></PageFade>} />
            <Route path="menu" element={<AdminMenuPage />} />
            <Route path="members" element={<PageFade><AdminMembersPage /></PageFade>} />
            <Route path="departments" element={<PageFade><AdminDepartmentsPage /></PageFade>} />
            <Route path="roles" element={<PageFade><RolesPage /></PageFade>} />
            <Route path="products" element={<PageFade><ProductsPage /></PageFade>} />
            <Route path="security" element={<PageFade><SecurityPage /></PageFade>} />
            <Route path="sessions" element={<PageFade><SessionsPage /></PageFade>} />
            <Route path="audit" element={<PageFade><AuditLogPage /></PageFade>} />
            <Route path="apps/integrations" element={<PageFade><IntegrationsPage /></PageFade>} />
            <Route path="apps/automations" element={<PageFade><Product name="automations"><AutomationsPage /></Product></PageFade>} />
            <Route path="apps/sales" element={<PageFade><Product name="crm"><SalesAdminPage /></Product></PageFade>} />
            <Route path="apps/attendance" element={<PageFade><Product name="attendance"><Suspense fallback={null}><AttendanceZonesPage /></Suspense></Product></PageFade>} />
            <Route path="analytics" element={<PageFade><AnalyticsPage /></PageFade>} />
            <Route path="company" element={<PageFade><CompanyPage /></PageFade>} />
            <Route path="billing" element={<PageFade><BillingPage /></PageFade>} />
          </Route>
          <Route
            path="*"
            element={
              <PageFade>
                <PlaceholderPage title="Not found" phase={0} />
              </PageFade>
            }
          />
        </Route>
      </Routes>
      </Suspense>
        </AuthProvider>
    </MotionConfig>
  );
}
