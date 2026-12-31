import { Suspense, type ComponentType, type SVGProps } from "react";
import { PageSkeleton } from "../../components/PageSkeleton";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { SLIDE } from "../../components/motion";
import { isAdminRole, useMyRole } from "../../lib/admin";
import { useWorkspaces } from "../../lib/workspaces";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import {
  IconApps,
  IconBuilding,
  IconChart,
  IconChevronLeft,
  IconHome,
  IconSettings,
  IconShield,
  IconUsers,
} from "../../components/Icons";

type Item = { to: string; label: string; end?: boolean };
type Group = { label: string; icon: ComponentType<SVGProps<SVGSVGElement>>; items: Item[] };

// Mirrors the Lark Admin Console information architecture (docs/ADMIN_CONSOLE.md §2).
export const adminNav: Group[] = [
  { label: "Tổng quan", icon: IconHome, items: [{ to: "/admin", label: "Tổng quan", end: true }] },
  {
    label: "Tổ chức",
    icon: IconUsers,
    items: [
      { to: "/admin/members", label: "Thành viên" },
      { to: "/admin/departments", label: "Phòng ban" },
      { to: "/admin/roles", label: "Vai trò quản trị" },
    ],
  },
  { label: "Sản phẩm", icon: IconSettings, items: [{ to: "/admin/products", label: "Cài đặt sản phẩm" }] },
  {
    label: "Bảo mật",
    icon: IconShield,
    items: [
      { to: "/admin/security", label: "Chính sách" },
      { to: "/admin/sessions", label: "Phiên đăng nhập" },
      { to: "/admin/audit", label: "Nhật ký kiểm toán" },
    ],
  },
  {
    label: "Ứng dụng",
    icon: IconApps,
    items: [
      { to: "/admin/apps/sales", label: "Bán hàng" },
      { to: "/admin/apps/integrations", label: "Nền tảng mở & MCP" },
      { to: "/admin/apps/automations", label: "Tự động hoá" },
      { to: "/admin/apps/attendance", label: "Chấm công" },
    ],
  },
  { label: "Thống kê", icon: IconChart, items: [{ to: "/admin/analytics", label: "Báo cáo sử dụng" }] },
  {
    label: "Doanh nghiệp",
    icon: IconBuilding,
    items: [
      { to: "/admin/company", label: "Thông tin công ty" },
      { to: "/admin/billing", label: "Gói & thanh toán" },
    ],
  },
];

function NavList({ onMobile = false }: { onMobile?: boolean }) {
  return (
    <nav className={onMobile ? "space-y-4" : "space-y-4 px-3 py-4"}>
      {adminNav.map((g) => {
        const Icon = g.icon;
        return (
          <div key={g.label}>
            {g.items.length > 1 && (
              <div className="mb-1 flex items-center gap-2 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Icon className="h-3.5 w-3.5" />
                {g.label}
              </div>
            )}
            <div className={onMobile ? "overflow-hidden rounded-xl border border-slate-200 bg-white" : ""}>
              {g.items.map((it) => (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.end}
                  className={({ isActive }) =>
                    onMobile
                      ? "touch-target-row flex items-center justify-between border-b border-slate-100 px-4 py-3 text-sm text-slate-800 last:border-0 active:bg-slate-50"
                      : `relative block rounded-lg px-3 py-1.5 text-[13px] transition-colors motion-reduce:transition-none ${
                          isActive ? "font-medium text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      {!onMobile && isActive && (
                        <motion.span
                          layoutId="admin-nav-pill"
                          transition={SLIDE}
                          className="absolute inset-0 rounded-lg bg-slate-900"
                        />
                      )}
                      <span className="relative z-10">{it.label}</span>
                      {onMobile && <IconChevronLeft className="h-4 w-4 rotate-180 text-slate-300" />}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/** Mobile entry point (<768px): the admin menu as a drill-down list. */
export function AdminMenuPage() {
  return (
    <div className="p-4 safe-bottom-nav">
      <h1 className="mb-4 text-lg font-semibold text-slate-900">Quản trị</h1>
      <NavList onMobile />
    </div>
  );
}

export function AdminLayout() {
  const role = useMyRole();
  const { isLoading } = useWorkspaces();
  const wsId = useActiveWorkspace((s) => s.id);
  const { pathname } = useLocation();

  if (isLoading || (wsId && role === undefined)) {
    return <div className="p-6 text-sm text-slate-400">Đang tải…</div>;
  }
  if (!isAdminRole(role)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 sm:p-10 text-center">
        <IconShield className="h-11 w-11 text-slate-300" />
        <p className="text-sm font-semibold text-slate-700">403 — Không có quyền truy cập</p>
        <p className="max-w-xs text-xs text-slate-500">
          Trang quản trị chỉ dành cho Chủ sở hữu và Quản trị viên của không gian làm việc.
        </p>
        <Link to="/" className="touch-target-row mt-2 inline-flex items-center text-xs font-medium text-slate-900 underline md:min-h-0">
          Về trang chủ
        </Link>
      </div>
    );
  }

  const isMenu = pathname === "/admin/menu";
  return (
    <div className="flex h-full min-h-0">
      <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50/60 md:block">
        <div className="px-5 pt-4 text-sm font-semibold text-slate-900">Trang quản trị</div>
        <NavList />
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto bg-slate-50/40 safe-bottom-nav">
        {!isMenu && (
          <Link
            to="/admin/menu"
            className="touch-target-row flex items-center gap-1 border-b border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 md:hidden"
          >
            <IconChevronLeft className="h-4 w-4" />
            Danh mục quản trị
          </Link>
        )}
        <div className={isMenu ? "" : "mx-auto max-w-5xl p-4 md:p-6"}>
          <Suspense fallback={<PageSkeleton path={pathname} />}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
