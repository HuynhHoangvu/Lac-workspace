import { useMemo, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { useFeatures, type ProductKey } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { useToday } from "../lib/attendance";
import { RoleHome } from "../components/home/RoleHome";
import { SalesHome, useSalesHero } from "../components/home/SalesHome";
import { useMe } from "../lib/crm";
import { dutyOf } from "../lib/crmLogic";
import { useHome } from "../lib/home";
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
  IconSearch,
  IconWorkflow,
  IconArrowRight,
  IconChevronRight,
  IconUsers,
} from "../components/Icons";

type App = {
  to: string;
  name: string;
  desc: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  product?: ProductKey;
  group: string;
};

// Same five groups as the app menu (plan 5c).
const apps: App[] = [
  { to: "/crm", name: "Khách hàng", desc: "Khách, cơ hội bán và việc tiếp theo", icon: IconUsers, product: "crm", group: "Bán hàng" },
  { to: "/messenger", name: "Tin nhắn", desc: "Nhắn tin nhóm, luồng thảo luận", icon: IconMessage, product: "chat", group: "Giao tiếp" },
  { to: "/copilot", name: "Trợ lý AI", desc: "Hỏi đáp và thao tác bằng AI", icon: IconCopilot, product: "copilot", group: "Giao tiếp" },
  { to: "/calendar", name: "Lịch", desc: "Lịch làm việc, mời họp", icon: IconCalendar, product: "calendar", group: "Lịch và họp" },
  { to: "/meetings", name: "Họp video", desc: "Họp video, chia sẻ màn hình", icon: IconMeetings, product: "meetings", group: "Lịch và họp" },
  { to: "/rooms", name: "Đặt phòng họp", desc: "Phòng họp, thiết bị và lịch phòng", icon: IconRooms, product: "rooms", group: "Lịch và họp" },
  { to: "/minutes", name: "Biên bản họp", desc: "Ghi chép và tóm tắt cuộc họp", icon: IconMinutes, product: "minutes", group: "Lịch và họp" },
  { to: "/docs", name: "Tài liệu", desc: "Tài liệu, tệp, trình chiếu và hồ sơ ở một nơi", icon: IconDocs, product: "docs", group: "Tài liệu" },
  { to: "/meegle", name: "Dự án", desc: "Kanban, sprint và nhiệm vụ", icon: IconMeegle, product: "meegle", group: "Công việc" },
  { to: "/base", name: "Bảng dữ liệu", desc: "Bảng, Kanban, biểu mẫu", icon: IconBase, product: "base", group: "Công việc" },
  { to: "/forms", name: "Biểu mẫu", desc: "Khảo sát, thu thập ý kiến", icon: IconForms, product: "forms", group: "Công việc" },
  { to: "/okr", name: "Mục tiêu OKR", desc: "Mục tiêu và kết quả then chốt", icon: IconOkr, product: "okr", group: "Công việc" },
  { to: "/automations", name: "Tự động hóa", desc: "Quy trình chạy theo sự kiện", icon: IconWorkflow, product: "automations", group: "Công việc" },
  { to: "/announcements", name: "Thông báo chung", desc: "Thông báo cả công ty, có xác nhận đã đọc", icon: IconRadio, group: "Công ty" },
  { to: "/attendance", name: "Chấm công", desc: "Chấm vào/ra theo khu vực GPS", icon: IconClock, product: "attendance", group: "Công ty" },
  { to: "/approval", name: "Phê duyệt", desc: "Đơn từ, nghỉ phép, tạm ứng", icon: IconApproval, product: "approval", group: "Công ty" },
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
  const [q, setQ] = useState("");
  const [showApps, setShowApps] = useState(false);

  const lastRecord = today?.records?.length ? today.records[today.records.length - 1] : null;

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const visible = apps.filter(
      (a) => (!a.product || features?.products[a.product] !== false) && (a.product !== "crm" || !!sales?.role) && (!term || `${a.name} ${a.desc}`.toLowerCase().includes(term)),
    );
    const m = new Map<string, App[]>();
    for (const a of visible) m.set(a.group, [...(m.get(a.group) ?? []), a]);
    return [...m.entries()];
  }, [features, q, sales?.role]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="enter h-full overflow-y-auto bg-slate-50 safe-bottom-nav">
        <div className="rounded-b-[22px] bg-black px-4 pb-3 pt-2.5 md:pb-5 md:pt-4 text-white md:px-6">
          <div className={`grid items-center gap-x-6 gap-y-1.5 md:gap-y-4 ${duty ? "lg:grid-cols-[minmax(230px,1fr)_2.6fr]" : ""}`}>
            <div className="min-w-0">
              <p className="hidden text-xs text-white/70 md:block">{title}, {new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit" }).toLowerCase()}</p>
              <h1 className="mt-0.5 break-words text-[17px] font-semibold leading-6 tracking-tight md:text-[21px] md:font-medium md:leading-normal">
                Chào {hero ? me?.display_name.trim().split(" ").pop() : me?.display_name}{hero && `, ${hero.line}`}
              </h1>
              {features?.products.attendance !== false && (
                <Link to="/attendance" className="relative inline-flex min-h-[28px] before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] md:mt-1 items-center gap-1.5 text-xs text-white/80 underline-offset-2 hover:text-white hover:underline md:min-h-[28px]">
                  <IconClock className="h-4 w-4 shrink-0" />
                  {lastRecord
                    ? `${lastRecord.kind === "in" ? "Đã vào ca" : "Đã ra ca"} lúc ${new Date(lastRecord.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
                    : "Chưa chấm công vào"}
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </div>
            {duty && <div className="grid min-h-[72px] grid-cols-2 gap-x-4 gap-y-2 md:gap-y-3 md:grid-cols-4 enter">{hero?.figures}</div>}
          </div>
        </div>

        <div className={`enter mx-auto space-y-2.5 px-3 pb-6 pt-2.5 md:space-y-3 md:px-4 md:pb-8 md:pt-4 ${duty ? "" : "max-w-5xl"}`}>
          {duty && sales && <SalesHome duty={duty} me={sales} />}
          <RoleHome sales={!!duty} approvalsShown={duty === "lead" || duty === "director"} />

          <button
            type="button"
            aria-expanded={showApps}
            onClick={() => setShowApps((v) => !v)}
            className="touch-target-row flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-50"
          >
            Tất cả ứng dụng
            <IconChevronRight className={`h-4 w-4 text-slate-500 transition-transform duration-200 motion-reduce:transition-none ${showApps ? "rotate-90" : ""}`} />
          </button>
          {showApps && (
          <div>
          <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm">
            <IconSearch className="h-4 w-4 shrink-0 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm ứng dụng" className="input-mobile-safe w-full bg-transparent outline-none" />
          </label>

          {groups.map(([group, list]) => (
            <section key={group} className="mt-4 sm:mt-8">
              <h2 className="mb-1.5 sm:mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{group}</h2>
              <div className="enter grid grid-cols-4 gap-1 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
                {list.map((a) => {
                  const Icon = a.icon;
                  return (
                    <div key={a.to}>
                      <Link to={a.to} className="press touch-target-row flex h-full flex-col items-center gap-1.5 rounded-2xl border-slate-200 px-1 py-2 text-center hover:border-black sm:items-start sm:gap-3 sm:border sm:bg-white sm:p-4 sm:text-left">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-white">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[11px] font-medium leading-4 text-slate-900 sm:text-sm sm:font-semibold">{a.name}</span>
                          <span className="mt-0.5 hidden text-xs leading-snug sm:block text-slate-500">{a.desc}</span>
                        </span>
                      </Link>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {!groups.length && <p className="py-16 text-center text-sm text-slate-400">Không tìm thấy ứng dụng.</p>}
          </div>
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
