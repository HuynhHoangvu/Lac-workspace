import { useMemo, useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router-dom";
import { motion, MotionConfig } from "framer-motion";
import { useFeatures, type ProductKey } from "../lib/admin";
import { useAuth } from "../lib/auth";
import { useToday } from "../lib/attendance";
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
  IconWebinar,
  IconEmail,
  IconRooms,
  IconCopilot,
  IconDocs,
  IconMeetings,
  IconMessage,
  IconSearch,
  IconWorkflow,
  IconTruck,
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

const apps: App[] = [
  { to: "/messenger", name: "Tin nhắn", desc: "Nhắn tin nhóm, luồng thảo luận", icon: IconMessage, product: "chat", group: "Giao tiếp" },
  { to: "/email", name: "Hộp thư Điện tử", desc: "Thư điện tử bảo mật & đính kèm tệp chuẩn LẠC", icon: IconEmail, product: "email", group: "Giao tiếp" },
  { to: "/meetings", name: "Cuộc họp", desc: "Họp video, chia sẻ màn hình", icon: IconMeetings, product: "meetings", group: "Giao tiếp" },
  { to: "/rooms", name: "Đặt Phòng Họp", desc: "Quản lý phòng họp, thiết bị & lịch phòng", icon: IconRooms, product: "rooms", group: "Giao tiếp" },
  { to: "/webinar", name: "Hội thảo Trực tuyến", desc: "Phát trực tiếp, Hỏi đáp & Bình chọn", icon: IconWebinar, product: "webinar", group: "Giao tiếp" },
  { to: "/minutes", name: "Biên bản AI", desc: "Ghi chép và tóm tắt cuộc họp", icon: IconMinutes, product: "minutes", group: "Giao tiếp" },
  { to: "/calendar", name: "Lịch", desc: "Lịch làm việc, mời họp", icon: IconCalendar, product: "calendar", group: "Giao tiếp" },
  { to: "/docs", name: "Tài liệu", desc: "Tài liệu và kho tri thức cộng tác", icon: IconDocs, product: "docs", group: "Làm việc" },
  { to: "/drive", name: "Kho Drive & Tệp", desc: "Tạo thư mục, kéo thả thư mục & tải tệp tới 1 GB", icon: IconFolder, group: "Làm việc" },
  { to: "/records", name: "Hồ sơ & Lưu trữ", desc: "Tủ hồ sơ số hóa, lưu trữ văn thư doanh nghiệp", icon: IconArchive, product: "records", group: "Làm việc" },
  { to: "/slides", name: "Trình chiếu Slides", desc: "Thuyết trình trực quan & diễn giả", icon: IconSlides, product: "slides", group: "Làm việc" },
  { to: "/meegle", name: "Dự án Agile", desc: "Quản lý tiến độ Kanban, sprint & nhiệm vụ", icon: IconMeegle, product: "meegle", group: "Làm việc" },
  { to: "/base", name: "Bảng Base", desc: "Bảng dữ liệu, Kanban, biểu mẫu", icon: IconBase, product: "base", group: "Làm việc" },
  { to: "/forms", name: "Biểu mẫu", desc: "Khảo sát, thu thập ý kiến", icon: IconForms, product: "forms", group: "Làm việc" },
  { to: "/okr", name: "Mục tiêu OKR", desc: "Quản lý mục tiêu & kết quả then chốt", icon: IconOkr, product: "okr", group: "Chiến lược" },
  { to: "/automations", name: "Tự động hoá", desc: "Quy trình theo sự kiện", icon: IconWorkflow, product: "automations", group: "Làm việc" },
  { to: "/attendance", name: "Chấm công", desc: "Chấm vào/ra theo khu vực GPS", icon: IconClock, product: "attendance", group: "Nhân sự" },
  { to: "/approval", name: "Phê duyệt", desc: "Đơn từ, nghỉ phép, tạm ứng", icon: IconApproval, product: "approval", group: "Nhân sự" },
  { to: "/logistics", name: "Logistics & Vận tải", desc: "Vận đơn, đội xe, kho bãi & e-POD", icon: IconTruck, product: "logistics", group: "Vận hành" },
  { to: "/copilot", name: "Trợ lý AI", desc: "Hỏi đáp và thao tác bằng AI", icon: IconCopilot, product: "copilot", group: "Trợ lý" },
];

export function WorkplacePage() {
  const { me } = useAuth();
  const { data: features } = useFeatures();
  const { data: today } = useToday();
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
          <p className="mt-1 text-sm text-white/60">Kết nối để cùng tiến xa.</p>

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

        <div className="mx-auto -mt-7 max-w-5xl px-4 pb-8 md:px-6 md:pb-16">
          <label className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm shadow-[0_8px_30px_rgba(0,0,0,0.08)] md:py-2.5">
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
