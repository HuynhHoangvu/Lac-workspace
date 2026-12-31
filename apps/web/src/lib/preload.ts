// Fetches a page's code when the user points at, touches or focuses a link to it, so it is usually
// ready before the click. Same import() paths as App.tsx, so nothing is downloaded twice.
const pages: Record<string, () => Promise<unknown>> = {
  "/": () => import("../pages/WorkplacePage"),
  "/messenger": () => import("../pages/MessengerPage"),
  "/docs": () => import("../pages/DocsPage"),
  "/crm": () => Promise.all([import("../pages/CrmPage"), window.matchMedia("(min-width: 768px)").matches && import("../components/crm/Board")]),
  "/crm/report": () => import("../pages/CrmReportPage"),
  "/base": () => import("../pages/BasePage"),
  "/automations": () => import("../pages/AutomationsPage"),
  "/meetings": () => import("../pages/MeetingsPage"),
  "/calendar": () => import("../pages/CalendarPage"),
  "/attendance": () => import("../pages/AttendancePage"),
  "/approval": () => import("../pages/ApprovalPage"),
  "/announcements": () => import("../pages/AnnouncementsPage"),
  "/forms": () => import("../pages/FormsPage"),
  "/minutes": () => import("../pages/MinutesPage"),
  "/okr": () => import("../pages/OkrPage"),
  "/slides": () => import("../pages/SlidesPage"),
  "/meegle": () => import("../pages/MeeglePage"),
  "/rooms": () => import("../pages/RoomsPage"),
  "/records": () => import("../pages/RecordsPage"),
  "/copilot": () => import("../pages/CopilotPage"),
  "/settings": () => import("../pages/AccountPage"),
  "/admin": () => import("../pages/admin/OverviewPage"),
  "/admin/members": () => import("../pages/admin/MembersPage"),
  "/admin/departments": () => import("../pages/admin/DepartmentsPage"),
};

export function preloadPage(path: string) {
  // A failed download is retried by the real navigation.
  (pages[path] ?? (path.startsWith("/crm/deals/") ? () => import("../pages/CrmDealPage") : undefined))?.().catch(() => undefined);
}

function onIntent(e: Event) {
  const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (link && link.origin === window.location.origin) preloadPage(link.pathname);
}

/** Starts listening, and fetches the bottom tabs once the browser is idle. Returns the cleanup. */
export function startPreloading(): () => void {
  const events = ["pointerover", "touchstart", "focusin"] as const;
  events.forEach((name) => document.addEventListener(name, onIntent, { passive: true }));
  const idle = window.setTimeout(() => {
    const net = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (!net?.saveData) ["/messenger", "/docs", "/attendance", "/approval"].forEach(preloadPage);
  }, 2500);
  return () => {
    events.forEach((name) => document.removeEventListener(name, onIntent));
    window.clearTimeout(idle);
  };
}
