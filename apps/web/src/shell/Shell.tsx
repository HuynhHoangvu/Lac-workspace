import { countOf, usePending } from "../lib/pending";
import { Suspense, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { SLIDE } from "../components/motion";
import { useWorkspaces } from "../lib/workspaces";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useAuth, useLogout } from "../lib/auth";
import {
  IconMessage,
  IconRadio,
  IconDocs,
  IconBase,
  IconMeetings,
  IconCopilot,
  IconMore,
  IconWorkflow,
	IconBell,
  IconShield,
  IconCalendar,
  IconClock,
  IconApproval,
  IconForms,
  IconMinutes,
  IconOkr,
  IconMeegle,
  IconRooms,
  IconApps,
  IconHome,
  IconLogout,
  IconChevronLeft,
  IconChevronRight,
  IconArrowRight,
  IconChart,
  IconSearch,
  IconUsers,
} from "../components/Icons";
import { isAdminRole, useFeatures, useMyRole, type ProductKey } from "../lib/admin";
import {
  useMarkAllNotificationsRead,
  useUnreadNotifications,
	useNotificationPreferences,
	useUpdateNotificationPreferences,
  enablePushHere,
} from "../lib/notifications";
import { toast } from "sonner";
import { MeetingAlert } from "./MeetingAlert";
import { useChatSocket } from "../lib/chatSocket";
import { useAutoClockIn } from "../lib/autoClock";
import { useMe } from "../lib/crm";
import { dutyOf } from "../lib/crmLogic";
import { Inbox } from "../components/Inbox";
import { QuickFind } from "../components/QuickFind";
import { CopilotBubble } from "../components/CopilotBubble";
import { Drawer } from "../components/motion";
import { PageSkeleton } from "../components/PageSkeleton";
import { startPreloading } from "../lib/preload";

type NavItem = { to: string; label: string; icon: typeof IconMessage; product?: ProductKey };

// The 5 tabs shown in the mobile bottom nav bar.
const mobileTabs: NavItem[] = [
  { to: "/", label: "Trang chủ", icon: IconHome },
  { to: "/messenger", label: "Tin nhắn", icon: IconMessage, product: "chat" },
  { to: "/docs", label: "Tài liệu", icon: IconDocs, product: "docs" },
  { to: "/attendance", label: "Chấm công", icon: IconClock, product: "attendance" },
  { to: "/approval", label: "Phê duyệt", icon: IconApproval, product: "approval" },
];

// People who sell reach their customers, and directors their decisions and figures, from the bottom bar.
const salesItem: NavItem = { to: "/crm", label: "Khách", icon: IconUsers, product: "crm" };
const dutyTabs: Record<"seller" | "lead" | "director", NavItem[]> = {
  seller: [mobileTabs[0], salesItem, mobileTabs[1], { to: "/calendar", label: "Lịch", icon: IconCalendar, product: "calendar" }],
  lead: [mobileTabs[0], salesItem, mobileTabs[1], { ...mobileTabs[4], label: "Duyệt" }],
  director: [mobileTabs[0], { ...mobileTabs[4], label: "Duyệt" }, { to: "/crm/report", label: "Số liệu", icon: IconChart, product: "crm" }, mobileTabs[1]],
};

// Core daily apps shown in the desktop sidebar
const coreDailyNav: NavItem[] = [
  { to: "/", label: "Bàn làm việc", icon: IconApps },
  { ...salesItem, label: "Khách hàng" },
  { to: "/messenger", label: "Tin nhắn", icon: IconMessage, product: "chat" },
  { to: "/announcements", label: "Thông báo chung", icon: IconRadio },
  { to: "/attendance", label: "Chấm công", icon: IconClock, product: "attendance" },
  { to: "/calendar", label: "Lịch & Cuộc họp", icon: IconCalendar, product: "calendar" },
  { to: "/docs", label: "Tài liệu", icon: IconDocs, product: "docs" },
  { to: "/approval", label: "Phê duyệt", icon: IconApproval, product: "approval" },
];

type AppCategory = {
  title: string;
  items: NavItem[];
};

// Five groups, by what people come to do (plan 5c).
const extendedAppCategories: AppCategory[] = [
  {
    title: "Bán hàng",
    items: [
      { ...salesItem, label: "Khách hàng" },
      { to: "/crm/report", label: "Số liệu bán hàng", icon: IconChart, product: "crm" },
    ],
  },
  {
    title: "Giao tiếp",
    items: [
      { to: "/messenger", label: "Tin nhắn", icon: IconMessage, product: "chat" },
      { to: "/announcements", label: "Thông báo chung", icon: IconRadio },
      { to: "/copilot", label: "Trợ lý AI", icon: IconCopilot, product: "copilot" },
    ],
  },
  {
    title: "Lịch và họp",
    items: [
      { to: "/calendar", label: "Lịch", icon: IconCalendar, product: "calendar" },
      { to: "/meetings", label: "Họp video", icon: IconMeetings, product: "meetings" },
      { to: "/rooms", label: "Đặt phòng họp", icon: IconRooms, product: "rooms" },
      { to: "/minutes", label: "Biên bản họp", icon: IconMinutes, product: "minutes" },
    ],
  },
  {
    title: "Tài liệu",
    items: [
      // One entry: the tree holds files (old Kho tệp); slide decks and records are tabs inside it.
      { to: "/docs", label: "Tài liệu", icon: IconDocs, product: "docs" },
    ],
  },
  {
    title: "Công việc",
    items: [
      { to: "/meegle", label: "Dự án", icon: IconMeegle, product: "meegle" },
      { to: "/base", label: "Bảng dữ liệu", icon: IconBase, product: "base" },
      { to: "/forms", label: "Biểu mẫu", icon: IconForms, product: "forms" },
      { to: "/okr", label: "Mục tiêu OKR", icon: IconOkr, product: "okr" },
      { to: "/automations", label: "Tự động hóa", icon: IconWorkflow, product: "automations" },
    ],
  },
  {
    title: "Công ty",
    items: [
      { to: "/attendance", label: "Chấm công", icon: IconClock, product: "attendance" },
      { to: "/approval", label: "Phê duyệt", icon: IconApproval, product: "approval" },
    ],
  },
];

// Secondary admin link folded into the overflow / "more" launcher when role allows.
// Workspace administration lives under /admin (docs/ADMIN_CONSOLE.md).
const adminNavItem: NavItem = { to: "/admin", label: "Trang quản trị", icon: IconShield };


/** Unread messages on the Messenger entry. */
function ChatCount({ n, className }: { n: number; className: string }) {
  if (!n) return null;
  return (
    <span aria-label={`${n} tin chưa đọc`} className={`absolute z-20 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function Shell() {
  const { me } = useAuth();
  const { data: workspaces } = useWorkspaces();
  const { id, set } = useActiveWorkspace();
  const logout = useLogout();
  const location = useLocation();
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showMobileMoreDrawer, setShowMobileMoreDrawer] = useState(false);
  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
	const [showNotifications, setShowNotifications] = useState(false);
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);
	const { data: unread } = useUnreadNotifications();
	const { rows: pending, messages: unreadMessages } = usePending();
	const todo = (unread?.todo ?? 0) + countOf(pending);
	const markAllRead = useMarkAllNotificationsRead();
	const { data: notificationPreferences } = useNotificationPreferences(showNotifications);
	const updateNotificationPreferences = useUpdateNotificationPreferences();
	useChatSocket(); // one socket for the whole app: chat, live bell and online status
	const [showNotificationSettings, setShowNotificationSettings] = useState(false);
  const activeWorkspace = workspaces?.find((w) => w.id === id);
  const isAdmin = isAdminRole(useMyRole());
  const { data: features } = useFeatures();
  useAutoClockIn(!!features && features.products.attendance !== false);
  const { data: sales } = useMe();
  // The CRM shows only to people with a role in it; an admin the owner shut out still finds its settings.
  const enabled = (item: NavItem) =>
    !item.product || (features?.products[item.product] !== false && (item.product !== "crm" || !!sales?.role));
  const duty = dutyOf(sales);
  const visibleMobileTabs = (duty ? dutyTabs[duty] : mobileTabs).filter(enabled).slice(0, 5);
  const mobileTabPaths = new Set(visibleMobileTabs.map((item) => item.to));
  const inCategories = new Set(extendedAppCategories.flatMap((c) => c.items.map((i) => i.to)));
  const remainingCoreNav = coreDailyNav
    .filter(enabled)
    .filter((item) => !mobileTabPaths.has(item.to) && !inCategories.has(item.to));
  const remainingCategories = extendedAppCategories
    .map((cat) => ({
      ...cat,
      items: cat.items
        .filter(enabled)
        .filter((item) => !mobileTabPaths.has(item.to)),
    }))
    .filter((cat) => cat.items.length > 0);
  const hasMoreApps =
    remainingCoreNav.length > 0 || remainingCategories.length > 0 || isAdmin;
  const isMoreRouteActive =
    !visibleMobileTabs.some(
      (item) =>
        location.pathname === item.to ||
        location.pathname.startsWith(`${item.to}/`),
    ) && location.pathname !== "/settings";

  useEffect(() => {
    if (!workspaces?.length) return;
    if (!id || !workspaces.some((w) => w.id === id)) set(workspaces[0].id);
  }, [workspaces, id, set]);

  useEffect(startPreloading, []);

  const [finding, setFinding] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFinding((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close popup menus and mobile drawer on navigation
  useEffect(() => {
    setShowMoreMenu(false);
    setShowMobileMoreDrawer(false);
    setShowWorkspaceMenu(false);
		setShowNotifications(false);
		setShowNotificationSettings(false);
  }, [location.pathname]);

  // Auto-close mobile "Thêm" drawer when resizing up to desktop (md+)
  useEffect(() => {
    if (!showMobileMoreDrawer || typeof window === "undefined") return;
    const mql = window.matchMedia("(min-width: 768px)");
    const handleChange = () => {
      if (mql.matches) setShowMobileMoreDrawer(false);
    };
    handleChange();
    mql.addEventListener("change", handleChange);
    return () => mql.removeEventListener("change", handleChange);
  }, [showMobileMoreDrawer]);

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-x-clip bg-slate-50 font-sans text-slate-800 antialiased select-none md:select-auto">
      {/* Top Header - Compact mobile-first with safe-area top */}
      <header className="safe-top shrink-0 border-b border-slate-200 bg-white">
        <div className="flex h-12 items-center justify-between gap-2 px-2 sm:px-3 md:h-12 md:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2.5">
            <NavLink
              to="/"
              className="flex h-11 w-11 shrink-0 items-center justify-center md:h-7 md:w-7"
              title="Trang chủ Bàn làm việc"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-black text-xs font-bold tracking-wider text-white shadow-sm transition-transform hover:scale-105 active:scale-95 motion-reduce:transition-none md:h-7 md:w-7">
                LẠC
              </span>
            </NavLink>
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={() => setShowWorkspaceMenu((prev) => !prev)}
                disabled={!workspaces?.length}
                className={`flex min-h-[44px] w-full max-w-[140px] items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors max-md:border-transparent max-md:bg-transparent max-md:px-1 max-md:text-sm max-md:font-semibold sm:max-w-[200px] md:min-h-0 md:h-8 md:px-2 ${
                  showWorkspaceMenu
                    ? "border-slate-400 bg-slate-100 text-slate-900"
                    : "border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100"
                } ${!workspaces?.length ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className="truncate">{activeWorkspace?.name ?? "Chưa có không gian"}</span>
                {!!workspaces?.length && (
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-3 w-3 shrink-0 text-slate-400 transition-transform motion-reduce:transition-none ${showWorkspaceMenu ? "rotate-180" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                )}
              </button>

              {showWorkspaceMenu && !!workspaces?.length && (
                <div className="reveal absolute left-0 top-12 z-40 w-56 max-w-[calc(100vw-1rem)] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl md:top-10">
                  {workspaces.map((w) => (
                    <button
                      type="button"
                      key={w.id}
                      onClick={() => {
                        set(w.id);
                        setShowWorkspaceMenu(false);
                      }}
                      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors md:min-h-0 ${
                        w.id === id ? "bg-slate-100 text-slate-900" : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span className="truncate">{w.name}</span>
                      {w.id === id && (
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="relative flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setFinding(true)}
              aria-label="Tìm nhanh"
              className="flex h-11 w-11 items-center justify-center gap-2 rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 md:h-8 md:w-8 lg:w-64 lg:justify-start lg:border lg:border-slate-200 lg:bg-slate-50 lg:px-2.5"
            >
              <IconSearch className="h-5 w-5 lg:h-4 lg:w-4" />
              <span className="hidden flex-1 text-left text-xs lg:block">Tìm khách, trang</span>
              <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 text-[11px] font-medium lg:block">Ctrl K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setShowNotifications((value) => !value)}
              className="relative flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 md:h-8 md:w-8"
              title="Thông báo"
              aria-label={todo ? `Thông báo, ${todo} việc cần xử lý` : "Thông báo"}
            >
              <IconBell className="h-5 w-5" />
              {!todo && !!unread?.fyi && <span aria-hidden className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-slate-400 md:right-1 md:top-1" />}
              {todo > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white md:right-0 md:top-0">
                  {Math.min(todo, 99)}
                </span>
              )}
            </button>
            <NavLink
              to="/settings"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg px-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 md:h-8 md:min-h-0 md:min-w-0"
              title="Hồ sơ & thiết bị"
            >
              <span className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-slate-900 text-[10px] font-bold text-white">
                {me?.avatar_url ? <img src={me.avatar_url} alt="" className="h-full w-full object-cover" /> : (me?.display_name || me?.email || "L").slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden max-w-24 truncate sm:block">{me?.display_name || "Tài khoản"}</span>
            </NavLink>
            <button
              type="button"
              onClick={() => logout.mutate()}
              title="Đăng xuất"
              aria-label="Đăng xuất"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 md:h-8 md:w-8"
            >
              <IconLogout className="h-5 w-5" />
            </button>

            <AnimatePresence>
              {showNotifications && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="fixed inset-x-2 top-[calc(3.5rem+env(safe-area-inset-top,0px)+0.25rem)] z-50 flex max-h-[70dvh] w-auto origin-top flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl md:inset-x-auto md:absolute md:right-0 md:top-10 md:w-[22rem] md:origin-top-right"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                    <strong className="text-sm text-slate-900">Thông báo</strong>
                    <div className="flex items-center gap-1 sm:gap-3">
                      <button
                        type="button"
                        className="min-h-[44px] px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 md:min-h-0 md:px-0"
                        onClick={() => setShowNotificationSettings((value) => !value)}
                      >
                        Cài đặt
                      </button>
                      <button
                        type="button"
                        className="min-h-[44px] px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 md:min-h-0 md:px-0"
                        onClick={() => markAllRead.mutate()}
                      >
                        Đã đọc hết
                      </button>
                    </div>
                  </div>
                  {showNotificationSettings && notificationPreferences && (
                    <div className="space-y-2 border-b border-slate-100 bg-slate-50 px-3 py-3 text-xs text-slate-700">
                      <label className="flex min-h-[44px] items-center justify-between gap-3 md:min-h-0">
                        <span>Thông báo tin nhắn trong Lạc</span>
                        <input type="checkbox" checked={notificationPreferences.in_app_messages} onChange={(event) => updateNotificationPreferences.mutate({ ...notificationPreferences, in_app_messages: event.target.checked })} />
                      </label>
                      <label className="flex min-h-[44px] items-center justify-between gap-3 md:min-h-0">
                        <span>Cho phép thông báo đẩy trên thiết bị</span>
                        <input type="checkbox" checked={notificationPreferences.push_messages} onChange={(event) => updateNotificationPreferences.mutate({ ...notificationPreferences, push_messages: event.target.checked })} />
                      </label>
                      <button
                        type="button"
                        className="min-h-[44px] w-full rounded-md border border-slate-200 px-2 py-1 text-left hover:bg-slate-50 md:min-h-0"
                        onClick={() =>
                          enablePushHere()
                            .then((why) => (why ? toast.error(why) : toast.success("Thiết bị này sẽ nhận thông báo")))
                            .catch(() => toast.error("Chưa bật được thông báo trên thiết bị này"))
                        }
                      >
                        Nhận thông báo trên thiết bị này
                      </button>
                      <label className="flex min-h-[44px] items-center justify-between gap-3 md:min-h-0">
                        <span>Email tổng hợp</span>
                        <select className="min-h-[44px] rounded-md border border-slate-200 bg-white px-2 py-1 md:min-h-0" value={notificationPreferences.email_digest} onChange={(event) => updateNotificationPreferences.mutate({ ...notificationPreferences, email_digest: event.target.value as "none" | "daily" | "weekly" })}>
                          <option value="none">Tắt</option><option value="daily">Hàng ngày</option><option value="weekly">Hàng tuần</option>
                        </select>
                      </label>
                    </div>
                  )}
                  <Inbox onOpen={() => setShowNotifications(false)} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Main View Area with Desktop Sidebar & Mobile Bottom-Nav */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row overflow-hidden">
        {/* Desktop Sidebar (Left side, clean monochrome icons with optional text expand) */}
        <aside
          className={`hidden md:flex flex-col justify-between border-r border-slate-200 bg-white py-3 transition-all duration-300 motion-reduce:transition-none ${
            isSidebarExpanded ? "w-56 px-3" : "w-16 items-center px-1.5"
          }`}
        >
          <div className="flex flex-col gap-2">
            {/* Core Daily Nav Items */}
            <nav className="flex flex-col gap-1.5">
              {coreDailyNav.filter(enabled).map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    title={!isSidebarExpanded ? item.label : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center rounded-xl transition-colors ${
                        isSidebarExpanded
                          ? `h-10 w-full gap-3 px-3 ${
                              isActive
                                ? "text-white font-semibold"
                                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            }`
                          : `h-10 w-10 justify-center ${
                              isActive
                                ? "text-white"
                                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            }`
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <motion.span
                            layoutId="desktop-nav-pill"
                            transition={SLIDE}
                            className="absolute inset-0 rounded-xl bg-slate-900 shadow-sm"
                          />
                        )}
                        <Icon className="relative z-10 h-5 w-5 shrink-0" />
                        {item.to === "/messenger" && <ChatCount n={unreadMessages} className={isSidebarExpanded ? "right-3" : "right-0.5 top-0.5"} />}
                        {isSidebarExpanded && (
                          <span className="relative z-10 truncate text-xs tracking-tight">{item.label}</span>
                        )}

                        {/* Tooltip on Hover when collapsed */}
                        {!isSidebarExpanded && (
                          <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg bg-black px-2.5 py-1 text-xs font-medium text-white shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                            {item.label}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            {/* Divider */}
            <div className="my-1 h-[1px] w-full bg-slate-100" />

            {/* "Ứng dụng khác" (More Apps) Trigger */}
            <div className="relative">
              <button
                onClick={() => setShowMoreMenu((prev) => !prev)}
                className={`group relative flex items-center rounded-xl transition-all ${
                  isSidebarExpanded
                    ? `h-10 w-full gap-3 px-3 ${
                        showMoreMenu
                          ? "bg-slate-900 text-white font-semibold"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`
                    : `h-10 w-10 justify-center ${
                        showMoreMenu
                          ? "bg-slate-900 text-white"
                          : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      }`
                }`}
                title={!isSidebarExpanded ? "Tất cả ứng dụng khác" : undefined}
              >
                <IconMore className="h-5 w-5 shrink-0" />
                {isSidebarExpanded && (
                  <span className="truncate text-xs font-medium">Ứng dụng khác</span>
                )}

                {/* Tooltip on Hover when collapsed */}
                {!isSidebarExpanded && (
                  <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg bg-black px-2.5 py-1 text-xs font-medium text-white shadow-xl opacity-0 group-hover:opacity-100 transition-opacity">
                    Tất cả ứng dụng khác
                  </span>
                )}
              </button>

              {/* Categorized App Launcher Drawer / Popover */}
              <AnimatePresence>
                {showMoreMenu && (
                  <motion.div
                    initial={{ opacity: 0, x: -8, scale: 0.97 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, x: -8, scale: 0.97 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute top-0 left-14 z-50 w-80 origin-top-left rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl space-y-4 max-h-[85dvh] overflow-y-auto"
                  >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      Kho ứng dụng LẠC
                    </span>
                    <NavLink
                      to="/"
                      onClick={() => setShowMoreMenu(false)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-black"
                    >
                      Mở Bàn làm việc<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                    </NavLink>
                  </div>

                  {extendedAppCategories.filter((cat) => cat.items.some(enabled)).map((cat) => (
                    <div key={cat.title} className="space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {cat.title}
                      </p>
                      <div className="grid grid-cols-1 gap-1">
                        {cat.items.filter(enabled).map((item) => {
                          const Icon = item.icon;
                          return (
                            <NavLink
                              key={item.to}
                              to={item.to}
                              onClick={() => setShowMoreMenu(false)}
                              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-black transition-colors"
                            >
                              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                                <Icon className="h-4 w-4" />
                              </div>
                              <span className="truncate">{item.label}</span>
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {/* Admin link if role allows */}
                  {isAdmin && (
                    <div className="pt-2 border-t border-slate-100">
                      <NavLink
                        to="/admin"
                        onClick={() => setShowMoreMenu(false)}
                        className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-900 hover:text-white transition-colors"
                      >
                        <IconShield className="h-4 w-4" />
                        <span>Trang quản trị hệ thống</span>
                      </NavLink>
                    </div>
                  )}
                </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Bottom Expand/Collapse Sidebar Toggle */}
          <div className="pt-2 border-t border-slate-100">
            <button
              onClick={() => setIsSidebarExpanded(!isSidebarExpanded)}
              className={`flex items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-800 transition-colors ${
                isSidebarExpanded ? "h-9 w-full gap-2 px-3 text-xs font-medium" : "h-9 w-9 justify-center"
              }`}
              title={isSidebarExpanded ? "Thu gọn thanh bên" : "Mở rộng thanh bên"}
            >
              {isSidebarExpanded ? (
                <IconChevronLeft className="h-4 w-4" />
              ) : (
                <IconChevronRight className="h-4 w-4" />
              )}
              {isSidebarExpanded && <span>Thu gọn thanh bên</span>}
            </button>
          </div>
        </aside>

        {/* Content Outlet */}
        <main className="relative flex-1 min-w-0 overflow-hidden bg-white">
          <Suspense fallback={<PageSkeleton path={location.pathname} />}>
            <Outlet />
          </Suspense>
        </main>
        <MeetingAlert />
      </div>

      {/* Mobile Bottom Navigation Bar — up to 5 primary tabs + "Thêm" drawer trigger */}
      <nav
        aria-label="Điều hướng chính"
        className="safe-bottom relative z-30 flex shrink-0 items-stretch justify-around border-t border-slate-200 bg-white px-1 md:hidden"
      >
        {visibleMobileTabs.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                `relative flex h-14 min-w-[44px] flex-1 flex-col items-center justify-center px-0.5 transition-colors ${
                  isActive && !showMobileMoreDrawer
                    ? "font-semibold text-slate-950"
                    : "text-slate-400 hover:text-slate-600"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && !showMobileMoreDrawer && (
                    <motion.span
                      layoutId="mobile-tab-indicator"
                      transition={SLIDE}
                      className="absolute top-0 h-0.5 w-8 rounded-full bg-black"
                    />
                  )}
                  <Icon className="h-5 w-5 shrink-0 stroke-[1.8]" />
                  {item.to === "/messenger" && <ChatCount n={unreadMessages} className="left-1/2 top-1.5 ml-1" />}
                  <span className="mt-0.5 max-w-full truncate text-[10px] leading-tight tracking-tight">
                    {item.label}
                  </span>
                </>
              )}
            </NavLink>
          );
        })}

        {hasMoreApps && (
          <button
            type="button"
            onClick={() => setShowMobileMoreDrawer((prev) => !prev)}
            aria-expanded={showMobileMoreDrawer}
            aria-label="Mở danh sách ứng dụng khác"
            className={`relative flex h-14 min-w-[44px] flex-1 flex-col items-center justify-center px-0.5 transition-colors ${
              showMobileMoreDrawer || isMoreRouteActive
                ? "font-semibold text-slate-950"
                : "text-slate-400 hover:text-slate-600"
            }`}
          >
            {(showMobileMoreDrawer || isMoreRouteActive) && (
              <motion.span
                layoutId="mobile-tab-indicator"
                transition={SLIDE}
                className="absolute top-0 h-0.5 w-8 rounded-full bg-black"
              />
            )}
            <IconMore className="h-5 w-5 shrink-0 stroke-[1.8]" />
            <span className="mt-0.5 max-w-full truncate text-[10px] leading-tight tracking-tight">
              Thêm
            </span>
          </button>
        )}
      </nav>

      {/* Mobile "Thêm" App Launcher Drawer */}
      <Drawer
        open={showMobileMoreDrawer}
        onClose={() => setShowMobileMoreDrawer(false)}
        side="bottom"
        size="lg"
        title="Kho ứng dụng LẠC"
        description="Các phân hệ & công cụ khác trong không gian làm việc"
        className="md:hidden"
      >
        <div className="space-y-5">
          {remainingCoreNav.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                Không gian & Công việc
              </p>
              <div className="grid grid-cols-2 gap-2">
                {remainingCoreNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/"}
                      onClick={() => setShowMobileMoreDrawer(false)}
                      className={({ isActive }) =>
                        `flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                          isActive
                            ? "border-black bg-black text-white"
                            : "border-black/10 bg-neutral-50 text-neutral-800 hover:bg-neutral-100"
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? "text-white" : "text-neutral-700"
                            }`}
                          />
                          <span className="line-clamp-2 leading-snug">{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          )}

          {remainingCategories.map((cat) => (
            <div key={cat.title} className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                {cat.title}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {cat.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setShowMobileMoreDrawer(false)}
                      className={({ isActive }) =>
                        `flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                          isActive
                            ? "border-black bg-black text-white"
                            : "border-black/10 bg-neutral-50 text-neutral-800 hover:bg-neutral-100"
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? "text-white" : "text-neutral-700"
                            }`}
                          />
                          <span className="line-clamp-2 leading-snug">{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}

          {isAdmin && (
            <div className="border-t border-black/10 pt-3">
              <NavLink
                to={adminNavItem.to}
                onClick={() => setShowMobileMoreDrawer(false)}
                className={({ isActive }) =>
                  `flex min-h-[48px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? "border-black bg-black text-white"
                      : "border-black/10 bg-neutral-100 text-black hover:bg-neutral-200"
                  }`
                }
              >
                <IconShield className="h-4 w-4 shrink-0" />
                <span>Trang quản trị hệ thống</span>
              </NavLink>
            </div>
          )}
        </div>
      </Drawer>

      {/* Omniscient Floating AI Copilot Bubble with RBAC */}
      <div className={location.pathname.startsWith("/crm") ? "hidden md:contents" : "contents"}>
        <CopilotBubble />
      </div>
      <QuickFind
        open={finding}
        onClose={() => setFinding(false)}
        pages={[...coreDailyNav, ...extendedAppCategories.flatMap((c) => c.items)].filter(enabled).concat(isAdmin ? [adminNavItem, { to: "/admin/apps/sales", label: "Thiết lập Bán hàng", icon: IconShield, product: undefined }] : [])}
      />
    </div>
  );
}
