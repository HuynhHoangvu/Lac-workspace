import { useState, useMemo, type ComponentType, type SVGProps } from "react";
import { useAdminSettings, useUpdateProducts, type ProductKey } from "../../lib/admin";
import { Badge, PageHeader, SkeletonRows, Toggle, errMsg } from "../../components/admin/ui";
import {
  IconBase,
  IconCalendar,
  IconClock,
  IconCopilot,
  IconDocs,
  IconMeetings,
  IconMessage,
  IconWorkflow,
  IconEmail,
  IconRooms,
  IconWebinar,
  IconMinutes,
  IconOkr,
  IconSlides,
  IconMeegle,
  IconApproval,
  IconForms,
  IconTruck,
  IconShoppingBag,
  IconFactory,
  IconBuilding,
  IconGraduationCap,
  IconUtensils,
  IconHeartPulse,
  IconArchive,
  IconSearch,
} from "../../components/Icons";
import { toast } from "sonner";

type ProductItem = {
  key: ProductKey;
  name: string;
  desc: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  category: "core" | "industry";
  categoryLabel: string;
};

const allProducts: ProductItem[] = [
  // ── CORE WORKPLACE MODULES ──────────────────────────────────────────────────
  { key: "chat", name: "Tin nhắn", desc: "Nhắn tin nhóm, luồng thảo luận, gửi tệp và phản ứng biểu cảm", icon: IconMessage, category: "core", categoryLabel: "Giao tiếp" },
  { key: "email", name: "Thư nội bộ", desc: "Thư trong công ty: hộp thư đến, đã gửi và đính kèm tệp. Chưa gửi ra ngoài", icon: IconEmail, category: "core", categoryLabel: "Giao tiếp" },
  { key: "meetings", name: "Cuộc họp Video", desc: "Họp trực tuyến HD, chia sẻ màn hình, mã hóa đầu cuối LiveKit", icon: IconMeetings, category: "core", categoryLabel: "Hội họp" },
  { key: "rooms", name: "Đặt phòng họp", desc: "Quản lý phòng họp thông minh, trang thiết bị và lịch phòng trụ sở", icon: IconRooms, category: "core", categoryLabel: "Hội họp" },
  { key: "webinar", name: "Hội thảo trực tuyến", desc: "Sân khấu phát sóng quy mô lớn, bình chọn trực tiếp và hỏi đáp", icon: IconWebinar, category: "core", categoryLabel: "Hội họp" },
  { key: "calendar", name: "Lịch biểu", desc: "Lịch làm việc cá nhân & đội ngũ, mời họp, đồng bộ sự kiện", icon: IconCalendar, category: "core", categoryLabel: "Lịch biểu" },
  { key: "docs", name: "Tài liệu & Wiki", desc: "Soạn thảo đồng thời thời gian thực, chế độ trang A4, xuất docx", icon: IconDocs, category: "core", categoryLabel: "Văn phòng" },
  { key: "slides", name: "Trình chiếu", desc: "Biên tập thuyết trình, chế độ toàn màn hình có ghi chú diễn giả, xuất pptx", icon: IconSlides, category: "core", categoryLabel: "Văn phòng" },
  { key: "minutes", name: "Biên bản họp AI", desc: "Tự động trích xuất tóm tắt điều hành và danh sách việc cần làm", icon: IconMinutes, category: "core", categoryLabel: "Văn phòng" },
  { key: "forms", name: "Biểu mẫu & Khảo sát", desc: "Tạo khảo sát số, thu thập phản hồi khách hàng và nội bộ", icon: IconForms, category: "core", categoryLabel: "Văn phòng" },
  { key: "base", name: "Bảng dữ liệu thông minh", desc: "CSDL quan hệ không cần mã nguồn, đa góc nhìn: Bảng biểu, Kanban, Biểu mẫu", icon: IconBase, category: "core", categoryLabel: "Dữ liệu & Dự án" },
  { key: "meegle", name: "Quản lý dự án Agile", desc: "Bảng Kanban Sprint, quản lý tiến độ, người nhận việc và hạn chót", icon: IconMeegle, category: "core", categoryLabel: "Dữ liệu & Dự án" },
  { key: "okr", name: "Mục tiêu OKR", desc: "Thiết lập mục tiêu và kết quả then chốt theo dõi tiến độ toàn công ty", icon: IconOkr, category: "core", categoryLabel: "Chiến lược" },
  { key: "automations", name: "Tự động hoá", desc: "Quy trình kích hoạt theo sự kiện, thời gian hoặc webhook", icon: IconWorkflow, category: "core", categoryLabel: "Tự động hoá" },
  { key: "attendance", name: "Chấm công GPS", desc: "Điểm danh theo vùng địa lý, bản đồ trạm và duyệt giải trình", icon: IconClock, category: "core", categoryLabel: "Nhân sự" },
  { key: "approval", name: "Phê duyệt", desc: "Quy trình số hóa: Đơn xin nghỉ phép, tạm ứng, thanh toán chi phí", icon: IconApproval, category: "core", categoryLabel: "Nhân sự" },
  { key: "copilot", name: "Trợ lý Toàn năng LẠC", desc: "Trợ lý AI đa năng hiểu sâu dữ liệu doanh nghiệp và chính sách RBAC", icon: IconCopilot, category: "core", categoryLabel: "Trợ lý AI" },
  { key: "records", name: "Lưu trữ & Hồ sơ Văn phòng", desc: "Tủ hồ sơ số hóa, quản lý hồ sơ pháp lý, hợp đồng, chứng từ thuế theo thời hạn bảo quản và RBAC", icon: IconArchive, category: "core", categoryLabel: "Văn phòng" },

  // ── INDUSTRY VERTICAL SOLUTIONS ─────────────────────────────────────────────
  { key: "logistics", name: "Logistics & Chuỗi Cung Ứng", desc: "Quản lý vận đơn, điều phối đội xe GPS, mạng lưới kho bãi và chứng từ giao hàng e-POD", icon: IconTruck, category: "industry", categoryLabel: "Vận tải - Giao nhận" },
  { key: "retail", name: "Bán lẻ & Chuỗi Cửa Hàng", desc: "Quản lý điểm bán lẻ (POS), danh mục sản phẩm, tồn kho cửa hàng và doanh thu chuỗi", icon: IconShoppingBag, category: "industry", categoryLabel: "Bán lẻ & Tiêu dùng" },
  { key: "manufacturing", name: "Sản xuất & Nhà máy", desc: "Kế hoạch sản xuất phân xưởng, theo dõi tiến độ chuyền, bảo trì máy móc và an toàn lao động", icon: IconFactory, category: "industry", categoryLabel: "Sản xuất - Chế tạo" },
  { key: "real_estate", name: "Bất động sản & Xây dựng", desc: "Quản lý bảng hàng dự án căn hộ/đất nền, tiến độ thi công công trình và hoa hồng môi giới", icon: IconBuilding, category: "industry", categoryLabel: "Bất động sản" },
  { key: "education", name: "Giáo dục & Đào tạo", desc: "Quản lý lớp học, giảng viên, điểm danh học viên, lịch học và chứng nhận khóa học", icon: IconGraduationCap, category: "industry", categoryLabel: "Giáo dục - Đào tạo" },
  { key: "hospitality", name: "F&B & Nhà hàng - Khách sạn", desc: "Quản lý sơ đồ bàn/phòng, thực đơn điện tử, xuất nhập nguyên vật liệu bếp và ca phục vụ", icon: IconUtensils, category: "industry", categoryLabel: "Dịch vụ F&B" },
  { key: "healthcare", name: "Y tế & Phòng khám", desc: "Hồ sơ bệnh án điện tử, đặt lịch hẹn khám bác sĩ, quản lý nhà thuốc GPP và ca trực", icon: IconHeartPulse, category: "industry", categoryLabel: "Y tế - Dược phẩm" },
];

export function ProductsPage() {
  const { data, isLoading, error } = useAdminSettings();
  const update = useUpdateProducts();
  const [err, setErr] = useState<string>();
  const [filterCategory, setFilterCategory] = useState<"all" | "core" | "industry">("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    return allProducts.filter((p) => {
      const matchCat = filterCategory === "all" || p.category === filterCategory;
      const term = search.trim().toLowerCase();
      const matchSearch = !term || p.name.toLowerCase().includes(term) || p.desc.toLowerCase().includes(term) || p.categoryLabel.toLowerCase().includes(term);
      return matchCat && matchSearch;
    });
  }, [filterCategory, search]);

  const stats = useMemo(() => {
    if (!data) return { total: allProducts.length, enabled: 0, disabled: 0 };
    let enabled = 0;
    for (const p of allProducts) {
      if (data.products[p.key] !== false) enabled++;
    }
    return {
      total: allProducts.length,
      enabled,
      disabled: allProducts.length - enabled,
    };
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bảng điều khiển Sản phẩm & Giải pháp Ngành nghề"
        description="Quản trị viên có thể bật hoặc tắt linh hoạt từng ứng dụng hoặc bộ giải pháp chuyên biệt theo ngành nghề. Khi bật/tắt, danh mục ứng dụng, thanh bên, cổng ứng dụng Bàn làm việc và quyền truy cập sẽ tự động điều chỉnh tức thì cho toàn bộ nhân sự."
      />

      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {err && <p className="mb-2 text-xs text-red-600">{err}</p>}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">Tổng phân hệ sẵn sàng</span>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{stats.total}</p>
          <span className="text-[10px] text-slate-400">17 cốt lõi + 7 ngành nghề</span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">Đang hoạt động</span>
          <p className="mt-1 text-2xl font-semibold text-black">{stats.enabled}</p>
          <span className="text-[10px] text-slate-500">Hiển thị trên toàn không gian làm việc</span>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">Đã tắt</span>
          <p className="mt-1 text-2xl font-semibold text-slate-400">{stats.disabled}</p>
          <span className="text-[10px] text-slate-400">Ẩn khỏi danh mục & chặn API</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <div className="relative flex-1 w-full sm:max-w-sm text-xs">
          <IconSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm ứng dụng hoặc ngành nghề (Logistics, Bán lẻ, Y tế...)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:border-black focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
          {[
            { id: "all", label: "Tất cả" },
            { id: "core", label: "Ứng dụng cốt lõi (17)" },
            { id: "industry", label: "Giải pháp ngành nghề (7)" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterCategory(tab.id as "all" | "core" | "industry")}
              className={`touch-target-row shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                filterCategory === tab.id
                  ? "bg-black text-white shadow-xs"
                  : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <SkeletonRows />}

      {data && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {filtered.map((p) => {
            const Icon = p.icon;
            const on = data.products[p.key] !== false;
            return (
              <div
                key={p.key}
                className={`flex items-start gap-3.5 rounded-2xl border p-4 transition-all motion-reduce:transition-none ${
                  on ? "border-slate-200 bg-white shadow-xs" : "border-slate-200/60 bg-slate-50/60 opacity-60"
                }`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors motion-reduce:transition-none ${
                    on ? "bg-black text-white" : "bg-slate-200 text-slate-500"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                    <Badge tone={on ? "good" : "neutral"}>{on ? "Đang bật" : "Đã tắt"}</Badge>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600 font-medium">
                      {p.categoryLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">{p.desc}</p>
                </div>

                <Toggle
                  label={`Bật ${p.name}`}
                  checked={on}
                  disabled={update.isPending}
                  onChange={(v) => {
                    update.mutate(
                      { products: { [p.key]: v } },
                      {
                        onError: (e) => setErr(errMsg(e)),
                        onSuccess: () => {
                          setErr(undefined);
                          toast.success(`${v ? "Đã bật" : "Đã tắt"} phân hệ ${p.name}`);
                        },
                      }
                    );
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
