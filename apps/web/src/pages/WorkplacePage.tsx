import { useMemo, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router-dom";
import { motion, MotionConfig } from "framer-motion";
import { useFeatures, type ProductKey } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { useToday } from "../lib/attendance";
import { useHome } from "../lib/home";
import { RoleHome } from "../components/home/RoleHome";
import {
  IconBase,
  IconCalendar,
  IconClock,
  IconApproval,
  IconForms,
  IconMinutes,
  IconOkr,
  IconSlides,
  IconMeegle,
  IconRadio,
  IconRooms,
  IconCopilot,
  IconDocs,
  IconMeetings,
  IconMessage,
  IconSearch,
  IconWorkflow,
  IconArchive,
  IconFolder,
  IconArrowRight,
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
  { to: "/messenger", name: "Tin nhắn", desc: "Nhắn tin nhóm, luồng thảo luận", icon: IconMessage, product: "chat", group: "Giao tiếp" },
  { to: "/copilot", name: "Trợ lý AI", desc: "Hỏi đáp và thao tác bằng AI", icon: IconCopilot, product: "copilot", group: "Giao tiếp" },
  { to: "/calendar", name: "Lịch", desc: "Lịch làm việc, mời họp", icon: IconCalendar, product: "calendar", group: "Lịch và họp" },
  { to: "/meetings", name: "Họp video", desc: "Họp video, chia sẻ màn hình", icon: IconMeetings, product: "meetings", group: "Lịch và họp" },
  { to: "/rooms", name: "Đặt phòng họp", desc: "Phòng họp, thiết bị và lịch phòng", icon: IconRooms, product: "rooms", group: "Lịch và họp" },
  { to: "/minutes", name: "Biên bản họp", desc: "Ghi chép và tóm tắt cuộc họp", icon: IconMinutes, product: "minutes", group: "Lịch và họp" },
  { to: "/docs", name: "Tài liệu", desc: "Tài liệu và kho tri thức cộng tác", icon: IconDocs, product: "docs", group: "Tài liệu" },
  { to: "/drive", name: "Kho tệp", desc: "Thư mục và tệp tới 1 GB", icon: IconFolder, group: "Tài liệu" },
  { to: "/slides", name: "Trình chiếu", desc: "Thuyết trình trực quan", icon: IconSlides, product: "slides", group: "Tài liệu" },
  { to: "/records", name: "Hồ sơ văn phòng", desc: "Tủ hồ sơ số, lưu trữ văn thư", icon: IconArchive, product: "records", group: "Tài liệu" },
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
  const roleLine = [home?.role.admin && "Quản trị", home?.role.hr && "Nhân sự", home?.role.head && "Trưởng phòng"].filter(Boolean).join(" · ") || "Nhân viên";
  const [q, setQ] = useState("");

  const lastRecord = today?.records?.length ? today.records[today.records.length - 1] : null;

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const visible = apps.filter(
      (a) => (!a.product || features?.products[a.product] !== false) && (!term || `${a.name} ${a.desc}`.toLowerCase().includes(term)),
    );
    const m = new Map<string, App[]>();
    for (const a of visible) m.set(a.group, [...(m.get(a.group) ?? []), a]);
    return [...m.entries()];
  }, [features, q]);

  let n = 0;
  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full overflow-y-auto bg-white safe-bottom-nav">
        <div className="rounded-b-[2rem] bg-black px-4 pb-12 pt-6 text-white sm:rounded-b-[2.5rem] sm:px-6 sm:pb-14 sm:pt-8">
          <p className="text-xs uppercase tracking-[0.25em] text-white/50">Bàn làm việc</p>
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="mt-2 break-words text-2xl font-light tracking-tight sm:text-3xl">
            Xin chào{me ? `, ${me.display_name}` : ""}
          </motion.h1>
          <p className="mt-1 text-sm text-white/60">{roleLine}</p>

          {features?.products.attendance !== false && (
            <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-black shadow-sm">
                  <IconClock className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-white/70">Chấm công hôm nay</p>
                  <p className="text-xs font-semibold text-white">
                    {lastRecord
                      ? `${lastRecord.kind === "in" ? "Đã vào ca" : "Đã ra ca"} lúc ${new Date(lastRecord.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}`
                      : "Chưa ghi nhận ca làm việc"}
                  </p>
                </div>
              </div>
              <Link
                to="/attendance"
                className="touch-target-row inline-flex w-full items-center justify-center rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-black transition-all motion-reduce:transition-none hover:bg-slate-100 active:scale-95 sm:w-auto sm:py-1.5 md:min-h-0"
              >
                {lastRecord?.kind === "in" ? "Chấm công ra" : "Chấm công vào"}<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
              </Link>
            </div>
          )}
        </div>

        <div className="mx-auto max-w-5xl px-4 pb-8 pt-6 md:px-6 md:pb-16">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Hôm nay của bạn</h2>
          <RoleHome />

          <h2 className="mb-3 mt-10 text-xs font-semibold uppercase tracking-wider text-slate-400">Tất cả ứng dụng</h2>
          <label className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm md:py-2.5">
            <IconSearch className="h-4 w-4 shrink-0 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm ứng dụng" className="input-mobile-safe w-full bg-transparent outline-none" />
          </label>

          {groups.map(([group, list]) => (
            <section key={group} className="mt-8">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">{group}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {list.map((a) => {
                  const Icon = a.icon;
                  const i = n++;
                  return (
                    <motion.div
                      key={a.to}
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.05 + i * 0.04, duration: 0.35, ease: "easeOut" }}
                      whileHover={{ y: -3 }}
                      whileTap={{ scale: 0.97 }}
                    >
                      <Link to={a.to} className="touch-target-row flex h-full items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 transition-colors motion-reduce:transition-none hover:border-black sm:flex-col sm:items-start sm:gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black text-white">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-900">{a.name}</span>
                          <span className="mt-0.5 block text-xs leading-snug text-slate-500">{a.desc}</span>
                        </span>
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </section>
          ))}
          {!groups.length && <p className="py-16 text-center text-sm text-slate-400">Không tìm thấy ứng dụng.</p>}
        </div>
      </div>
    </MotionConfig>
  );
}
