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
  IconRooms,
  IconMinutes,
  IconOkr,
  IconSlides,
  IconMeegle,
  IconApproval,
  IconForms,
  IconArchive,
  IconSearch,
  IconUsers,
} from "../../components/Icons";
import { toast } from "sonner";

type ProductItem = {
  key: ProductKey;
  name: string;
  desc: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  categoryLabel: string;
};

const allProducts: ProductItem[] = [
  { key: "crm", name: "Khách hàng", desc: "Khách, cơ hội bán, bảng kéo thả, việc tiếp theo và số liệu bán hàng", icon: IconUsers, categoryLabel: "Bán hàng" },
  { key: "chat", name: "Tin nhắn", desc: "Nhắn tin nhóm, luồng thảo luận, gửi tệp và phản ứng biểu cảm", icon: IconMessage, categoryLabel: "Giao tiếp" },
  { key: "meetings", name: "Cuộc họp Video", desc: "Họp trực tuyến, chia sẻ màn hình, phòng chờ, người chủ trì quản lý phòng", icon: IconMeetings, categoryLabel: "Hội họp" },
  { key: "rooms", name: "Đặt phòng họp", desc: "Quản lý phòng họp thông minh, trang thiết bị và lịch phòng trụ sở", icon: IconRooms, categoryLabel: "Hội họp" },
  { key: "calendar", name: "Lịch biểu", desc: "Lịch làm việc cá nhân & đội ngũ, mời họp, đồng bộ sự kiện", icon: IconCalendar, categoryLabel: "Lịch biểu" },
  { key: "docs", name: "Tài liệu & Wiki", desc: "Soạn thảo đồng thời thời gian thực, chế độ trang A4, xuất docx", icon: IconDocs, categoryLabel: "Văn phòng" },
  { key: "slides", name: "Trình chiếu", desc: "Biên tập thuyết trình, chế độ toàn màn hình có ghi chú diễn giả, xuất pptx", icon: IconSlides, categoryLabel: "Văn phòng" },
  { key: "minutes", name: "Biên bản họp AI", desc: "Tự động trích xuất tóm tắt điều hành và danh sách việc cần làm", icon: IconMinutes, categoryLabel: "Văn phòng" },
  { key: "forms", name: "Biểu mẫu & Khảo sát", desc: "Tạo khảo sát số, thu thập phản hồi khách hàng và nội bộ", icon: IconForms, categoryLabel: "Văn phòng" },
  { key: "base", name: "Bảng dữ liệu thông minh", desc: "CSDL quan hệ không cần mã nguồn, đa góc nhìn: Bảng biểu, Kanban, Biểu mẫu", icon: IconBase, categoryLabel: "Dữ liệu & Dự án" },
  { key: "meegle", name: "Quản lý dự án Agile", desc: "Bảng Kanban Sprint, quản lý tiến độ, người nhận việc và hạn chót", icon: IconMeegle, categoryLabel: "Dữ liệu & Dự án" },
  { key: "okr", name: "Mục tiêu OKR", desc: "Thiết lập mục tiêu và kết quả then chốt theo dõi tiến độ toàn công ty", icon: IconOkr, categoryLabel: "Chiến lược" },
  { key: "automations", name: "Tự động hoá", desc: "Quy trình kích hoạt theo sự kiện, thời gian hoặc webhook", icon: IconWorkflow, categoryLabel: "Tự động hoá" },
  { key: "attendance", name: "Chấm công GPS", desc: "Điểm danh theo vùng địa lý, bản đồ trạm và duyệt giải trình", icon: IconClock, categoryLabel: "Nhân sự" },
  { key: "approval", name: "Phê duyệt", desc: "Quy trình số hóa: Đơn xin nghỉ phép, tạm ứng, thanh toán chi phí", icon: IconApproval, categoryLabel: "Nhân sự" },
  { key: "copilot", name: "Trợ lý Toàn năng LẠC", desc: "Trợ lý AI đa năng hiểu sâu dữ liệu doanh nghiệp và chính sách RBAC", icon: IconCopilot, categoryLabel: "Trợ lý AI" },
  { key: "records", name: "Lưu trữ & Hồ sơ Văn phòng", desc: "Tủ hồ sơ số hóa, quản lý hồ sơ pháp lý, hợp đồng, chứng từ thuế theo thời hạn bảo quản và RBAC", icon: IconArchive, categoryLabel: "Văn phòng" },
];

export function ProductsPage() {
  const { data, isLoading, error } = useAdminSettings();
  const update = useUpdateProducts();
  const [err, setErr] = useState<string>();
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    return allProducts.filter((p) => {
      const term = search.trim().toLowerCase();
      return !term || p.name.toLowerCase().includes(term) || p.desc.toLowerCase().includes(term) || p.categoryLabel.toLowerCase().includes(term);
    });
  }, [search]);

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
    <div className="enter space-y-6">
      <PageHeader
        title="Cài đặt sản phẩm"
        description="Quản trị viên có thể bật hoặc tắt linh hoạt từng ứng dụng. Khi bật/tắt, danh mục ứng dụng, thanh bên, cổng ứng dụng Bàn làm việc và quyền truy cập sẽ tự động điều chỉnh tức thì cho toàn bộ nhân sự."
      />

      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {err && <p className="mb-2 text-xs text-red-600">{err}</p>}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wider block">Tổng phân hệ sẵn sàng</span>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{stats.total}</p>
          <span className="text-[10px] text-slate-400">Dùng được ngay cho cả công ty</span>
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

      {/* Search */}
      <div className="relative w-full sm:max-w-sm text-xs">
        <IconSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          placeholder="Tìm ứng dụng"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:border-black focus:outline-none"
        />
      </div>

      {isLoading && <SkeletonRows />}

      {data && (
        <div className="enter grid grid-cols-1 gap-3 lg:grid-cols-2">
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
