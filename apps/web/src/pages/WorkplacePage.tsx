import type { ComponentType, SVGProps } from "react";
import { Link } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { useFeatures, type ProductKey } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { useToday } from "../lib/attendance";
import { RoleHome } from "../components/home/RoleHome";
import { SalesHome, useSalesHero } from "../components/home/SalesHome";
import { NoWorkspace } from "../components/DemoEntry";
import { useMe } from "../lib/crm";
import { dutyOf } from "../lib/crmLogic";
import { useHome } from "../lib/home";
import { useWorkspaces } from "../lib/workspaces";
import {
  IconBase,
  IconCalendar,
  IconClock,
  IconApproval,
  IconForms,
  IconMinutes,
  IconOkr,
  IconMeegle,
  IconRadio,
  IconRooms,
  IconCopilot,
  IconDocs,
  IconMeetings,
  IconMessage,
  IconWorkflow,
  IconArrowRight,
  IconUsers,
} from "../components/Icons";

type App = {
  to: string;
  name: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  product?: ProductKey;
};

// Same order as the side rail.
const apps: App[] = [
  { to: "/crm", name: "Khách hàng", icon: IconUsers, product: "crm" },
  { to: "/messenger", name: "Tin nhắn", icon: IconMessage, product: "chat" },
  { to: "/copilot", name: "Trợ lý AI", icon: IconCopilot, product: "copilot" },
  { to: "/calendar", name: "Lịch", icon: IconCalendar, product: "calendar" },
  { to: "/meetings", name: "Họp video", icon: IconMeetings, product: "meetings" },
  { to: "/rooms", name: "Đặt phòng họp", icon: IconRooms, product: "rooms" },
  { to: "/minutes", name: "Biên bản họp", icon: IconMinutes, product: "minutes" },
  { to: "/docs", name: "Tài liệu", icon: IconDocs, product: "docs" },
  { to: "/meegle", name: "Dự án", icon: IconMeegle, product: "meegle" },
  { to: "/base", name: "Bảng dữ liệu", icon: IconBase, product: "base" },
  { to: "/forms", name: "Biểu mẫu", icon: IconForms, product: "forms" },
  { to: "/okr", name: "Mục tiêu OKR", icon: IconOkr, product: "okr" },
  { to: "/automations", name: "Tự động hóa", icon: IconWorkflow, product: "automations" },
  { to: "/announcements", name: "Thông báo chung", icon: IconRadio },
  { to: "/attendance", name: "Chấm công", icon: IconClock, product: "attendance" },
  { to: "/approval", name: "Phê duyệt", icon: IconApproval, product: "approval" },
];

export function WorkplacePage() {
  const { me } = useAuth();
  const { data: features } = useFeatures();
  const { data: today } = useToday();
  const { data: home } = useHome();
  const roleLine = [home?.role.admin && "Quản trị", home?.role.hr && "Nhân sự", home?.role.head && "Trưởng phòng"].filter(Boolean).join(", ") || "Nhân viên";
  const { data: sales } = useMe();
  const duty = dutyOf(sales);
  const hero = useSalesHero(duty, sales);
  const title = duty && sales ? { seller: "Nhân viên bán hàng", lead: "Trưởng nhóm bán hàng", director: sales.role === "owner" ? "Chủ công ty" : "Quản trị" }[duty] : roleLine;
  const { data: workspaces } = useWorkspaces();

  const lastRecord = today?.records?.length ? today.records[today.records.length - 1] : null;

  const visible = apps.filter((a) => (!a.product || features?.products[a.product] !== false) && (a.product !== "crm" || !!sales?.role));

  return (
    <MotionConfig reducedMotion="user">
      <div className="enter h-full overflow-y-auto bg-slate-50 safe-bottom-nav">
        <div className="rounded-b-[22px] bg-black px-4 pb-2.5 pt-2 text-white md:px-6 md:py-3">
          <div className={`grid items-center gap-x-6 gap-y-1.5 ${duty ? "lg:grid-cols-[minmax(230px,1fr)_2.6fr]" : ""}`}>
            <div className={`flex min-w-0 flex-wrap items-center justify-between gap-x-4 ${duty ? "lg:block" : ""}`}>
              <h1 className="min-w-0 break-words text-[17px] font-semibold leading-6 tracking-tight">
                Chào {hero ? me?.display_name.trim().split(" ").pop() : me?.display_name}{hero && `, ${hero.line}`}
              </h1>
              <div className="flex items-center gap-3 text-xs text-white/70">
                <span className="hidden md:inline">{title}, {new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit" }).toLowerCase()}</span>
                {features?.products.attendance !== false && (
                  <Link to="/attendance" className="relative inline-flex min-h-[28px] items-center gap-1.5 text-white/80 underline-offset-2 before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-[''] hover:text-white hover:underline">
                    <IconClock className="h-4 w-4 shrink-0" />
                    {lastRecord
                      ? `${lastRecord.kind === "in" ? "Đã vào ca" : "Đã ra ca"} lúc ${new Date(lastRecord.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
                      : "Chưa chấm công vào"}
                    <IconArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
            {duty && <div className="grid min-h-[72px] grid-cols-2 gap-x-4 gap-y-2 md:gap-y-3 md:grid-cols-4 enter">{hero?.figures}</div>}
          </div>
        </div>

        <div className="enter space-y-2.5 px-3 pb-6 pt-2.5 md:space-y-3 md:px-4 md:pb-8 md:pt-3">
          <nav aria-label="Ứng dụng" className={`grid grid-cols-6 md:grid-cols-[repeat(auto-fill,minmax(76px,1fr))] ${features || workspaces?.length === 0 ? "" : "invisible"}`}>
            {visible.map(({ to, name, icon: Icon }) => (
              <Link key={to} to={to} className="press flex flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 text-center hover:bg-slate-200/60">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black md:h-10 md:w-10 text-white">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-[11px] font-medium leading-[13px] text-slate-900 md:text-xs md:leading-4">{name}</span>
              </Link>
            ))}
          </nav>
          {workspaces?.length === 0 && <NoWorkspace />}
          {duty && sales && <SalesHome duty={duty} me={sales} />}
          <RoleHome sales={!!duty} approvalsShown={duty === "lead" || duty === "director"} />
        </div>
      </div>
    </MotionConfig>
  );
}
