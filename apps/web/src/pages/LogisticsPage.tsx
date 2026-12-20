import { useEffect, useId, useState } from "react";
import {
  IconBox,
  IconCheck,
  IconClock,
  IconEdit,
  IconSearch,
  IconTruck,
  IconWarehouse,
  IconPlus,
  IconArrowRight,
} from "../components/Icons";
import {
  Drawer,
  EmptyState,
  ListSkeleton,
  Modal,
  Tabs,
  useToast,
  type TabItem,
} from "../components/motion";
import { ApiError } from "../lib/api";
import { isAdminRole, useMyRole } from "../lib/admin";
import {
  useAddShipmentEvent,
  useApproveIncident,
  useCreateHub,
  useCreateIncident,
  useCreateShipment,
  useCreateVehicle,
  useHubs,
  useIncidents,
  useResolveIncident,
  useShipment,
  useShipments,
  useUpdateHub,
  useUpdateVehicle,
  useVehicles,
  type IncidentReport,
  type IncidentStatus,
  type IssueType,
  type ShipmentStatus,
  type Vehicle,
  type VehicleStatus,
  type WarehouseHub,
} from "../lib/logistics";

type LogisticsTab = "shipments" | "fleet" | "hubs" | "incidents";

const STATUS_CONFIG: Record<
  ShipmentStatus,
  { label: string; bg: string; text: string }
> = {
  pending_pickup: {
    label: "Chờ lấy hàng",
    bg: "bg-slate-100 border-slate-200",
    text: "text-slate-700",
  },
  in_transit: {
    label: "Đang trung chuyển",
    bg: "bg-slate-800 border-slate-800",
    text: "text-white",
  },
  out_for_delivery: {
    label: "Đang phát hàng",
    bg: "bg-black border-black",
    text: "text-white",
  },
  delivered: {
    label: "Giao thành công",
    bg: "bg-slate-900 border-slate-900",
    text: "text-white",
  },
  incident: {
    label: "Sự cố / Khiếu nại",
    bg: "bg-slate-200 border-slate-300",
    text: "text-slate-900 font-bold",
  },
};

const VEHICLE_STATUS_CONFIG: Record<
  VehicleStatus,
  { label: string; badgeClass: string }
> = {
  active: {
    label: "Đang chạy tuyến",
    badgeClass: "bg-slate-900 text-white",
  },
  available: {
    label: "Sẵn sàng nhận lệnh",
    badgeClass: "bg-slate-100 text-slate-800 border border-slate-200",
  },
  maintenance: {
    label: "Bảo dưỡng",
    badgeClass: "bg-slate-200 text-slate-600",
  },
};

const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  hu_hong: "Hư hỏng",
  that_lac: "Thất lạc",
  khach_tu_choi: "Khách từ chối nhận",
  cham_giao_thoi_tiet: "Chậm giao do thời tiết",
};

const INCIDENT_STATUS_CONFIG: Record<
  IncidentStatus,
  { label: string; badgeClass: string }
> = {
  pending_approval: {
    label: "Chờ phê duyệt",
    badgeClass: "border-slate-200 bg-slate-100 text-slate-700",
  },
  approved: {
    label: "Đã phê duyệt",
    badgeClass: "border-slate-800 bg-slate-800 text-white",
  },
  resolved: {
    label: "Đã giải quyết",
    badgeClass: "border-black bg-black text-white",
  },
};

function formatDateTimeVN(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const hour = map.hour === "24" ? "00" : (map.hour ?? "00");
  return `${map.day}/${map.month}/${map.year} ${hour}:${map.minute}`;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Đã xảy ra lỗi không xác định";
}

export function LogisticsPage() {
  const toast = useToast();
  const myRole = useMyRole();
  const canApprove = isAdminRole(myRole);

  const [activeTab, setActiveTab] = useState<LogisticsTab>("shipments");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [selectedShipmentId, setSelectedShipmentId] = useState<string | null>(
    null,
  );
  const [showCreateShipment, setShowCreateShipment] = useState(false);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [showCreateHub, setShowCreateHub] = useState(false);
  const [editingHub, setEditingHub] = useState<WarehouseHub | null>(null);
  const [showCreateIncident, setShowCreateIncident] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const shipmentsQuery = useShipments({
    status: statusFilter === "all" ? "" : statusFilter,
    q: debouncedSearch,
  });
  const vehiclesQuery = useVehicles();
  const hubsQuery = useHubs();
  const incidentsQuery = useIncidents();

  const approveIncident = useApproveIncident();
  const resolveIncident = useResolveIncident();

  const shipments = shipmentsQuery.data ?? [];
  const vehicles = vehiclesQuery.data ?? [];
  const hubs = hubsQuery.data ?? [];
  const incidents = incidentsQuery.data ?? [];

  const inTransitCount = shipments.filter(
    (s) => s.status === "in_transit" || s.status === "out_for_delivery",
  ).length;
  const deliveredCount = shipments.filter(
    (s) => s.status === "delivered",
  ).length;
  const activeVehiclesCount = vehicles.filter(
    (v) => v.status === "active",
  ).length;
  const readyVehiclesCount = vehicles.filter(
    (v) => v.status === "active" || v.status === "available",
  ).length;
  const readyRate =
    vehicles.length > 0
      ? Math.round((readyVehiclesCount / vehicles.length) * 100)
      : 0;
  const deliveredRate =
    shipments.length > 0
      ? Math.round((deliveredCount / shipments.length) * 100)
      : 0;

  const hasShipmentFilter = statusFilter !== "all" || debouncedSearch !== "";

  const mainTabs: TabItem<LogisticsTab>[] = [
    {
      id: "shipments",
      label: "Vận đơn & Theo dõi",
      icon: <IconBox className="h-4 w-4" />,
      count: shipmentsQuery.data ? shipments.length : undefined,
    },
    {
      id: "fleet",
      label: "Đội xe & Tài xế",
      icon: <IconTruck className="h-4 w-4" />,
      count: vehiclesQuery.data ? vehicles.length : undefined,
    },
    {
      id: "hubs",
      label: "Kho bãi & Trạm trung chuyển",
      icon: <IconWarehouse className="h-4 w-4" />,
      count: hubsQuery.data ? hubs.length : undefined,
    },
    {
      id: "incidents",
      label: "Sự cố & Đền bù",
      icon: <IconClock className="h-4 w-4" />,
      count: incidentsQuery.data ? incidents.length : undefined,
    },
  ];

  const handleApproveIncident = (inc: IncidentReport) => {
    approveIncident.mutate(inc.id, {
      onSuccess: () => {
        toast.success(
          "Đã phê duyệt bồi thường sự cố",
          `Mã vận đơn ${inc.tracking_code}`,
        );
      },
      onError: (err) => {
        toast.error("Không thể phê duyệt sự cố", getErrorMessage(err));
      },
    });
  };

  const handleResolveIncident = (inc: IncidentReport) => {
    resolveIncident.mutate(inc.id, {
      onSuccess: () => {
        toast.success(
          "Đã xác nhận giải quyết sự cố",
          `Mã vận đơn ${inc.tracking_code}`,
        );
      },
      onError: (err) => {
        toast.error("Không thể hoàn tất sự cố", getErrorMessage(err));
      },
    });
  };

  return (
    <div className="flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav">
      {/* Signature Curved Black Header */}
      <div className="rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-md sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium tracking-wide uppercase text-white/80">
                  Phân hệ Vận hành & Chuỗi Cung ứng
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-light tracking-tight text-white">
                LẠC Logistics & Vận tải Doanh nghiệp
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-white/60">
                Điều phối vận đơn, quản lý đội xe thời gian thực, kiểm soát mạng
                lưới kho bãi và xử lý sự cố giao nhận.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setShowCreateShipment(true)}
                className="touch-target-row inline-flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition-all motion-reduce:transition-none hover:bg-slate-200 active:scale-95 shadow-sm md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Tạo vận đơn mới</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddVehicle(true)}
                className="touch-target-row inline-flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition-all motion-reduce:transition-none hover:bg-white/20 active:scale-95 md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Thêm xe</span>
              </button>
            </div>
          </div>

          {/* Metric Highlights (Monochrome / Slate Style) */}
          <div className="mt-7 grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                Tổng vận đơn
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {shipments.length}{" "}
                <span className="text-xs text-white/40">đơn</span>
              </p>
              <span className="text-[10px] text-white/40">
                {hasShipmentFilter
                  ? "Theo bộ lọc hiện tại"
                  : "Trên hệ thống vận hành"}
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                Đang vận chuyển
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {inTransitCount}{" "}
                <span className="text-xs text-white/40">chuyến</span>
              </p>
              <span className="text-[10px] text-white/40">
                Trung chuyển & đang phát hàng
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                Đội xe hoạt động
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {activeVehiclesCount} / {vehicles.length}{" "}
                <span className="text-xs text-white/40">xe</span>
              </p>
              <span className="text-[10px] text-white/40">
                Tỷ lệ sẵn sàng: {readyRate}%
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                Giao thành công
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {deliveredRate}%{" "}
                <span className="text-xs text-white/40">
                  ({deliveredCount}/{shipments.length})
                </span>
              </p>
              <span className="text-[10px] text-white/40">
                {hubs.length} kho bãi · {incidents.length} sự cố
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="mx-auto max-w-6xl w-full px-4 py-5 space-y-5 sm:px-6 sm:py-6 sm:space-y-6">
        {/* Navigation Tabs */}
        <div className="overflow-x-auto no-scrollbar pb-1">
          <Tabs
            items={mainTabs}
            value={activeTab}
            onChange={setActiveTab}
            layoutId="logistics-main-tabs"
            variant="pill"
            className="sm:flex-wrap"
          />
        </div>

        {/* ── TAB 1: SHIPMENTS ────────────────────────────────────────── */}
        {activeTab === "shipments" && (
          <div className="space-y-4">
            {/* Filter Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 w-full sm:max-w-md text-xs">
                <IconSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Tra cứu mã vận đơn, người nhận, điểm đến..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:border-black focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
                {[
                  { key: "all", label: "Tất cả" },
                  { key: "pending_pickup", label: "Chờ lấy hàng" },
                  { key: "in_transit", label: "Đang trung chuyển" },
                  { key: "out_for_delivery", label: "Đang giao" },
                  { key: "delivered", label: "Đã giao" },
                  { key: "incident", label: "Sự cố" },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setStatusFilter(f.key)}
                    className={`touch-target-row shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors motion-reduce:transition-none md:min-h-0 ${
                      statusFilter === f.key
                        ? "bg-slate-900 text-white"
                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Shipments List */}
            {shipmentsQuery.isLoading ? (
              <ListSkeleton
                rows={4}
                variant="card"
                showAvatar={false}
                lines={3}
              />
            ) : shipmentsQuery.isError ? (
              <ErrorBanner
                title="Không thể tải danh sách vận đơn"
                message={getErrorMessage(shipmentsQuery.error)}
                onRetry={() => void shipmentsQuery.refetch()}
              />
            ) : shipments.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white">
                <EmptyState
                  icon={<IconBox className="h-10 w-10 text-slate-300" />}
                  title={
                    hasShipmentFilter
                      ? "Không tìm thấy vận đơn phù hợp"
                      : "Chưa có vận đơn nào"
                  }
                  description={
                    hasShipmentFilter
                      ? "Thử thay đổi từ khóa tìm kiếm hoặc trạng thái lọc vận đơn."
                      : 'Bấm "Tạo vận đơn mới" để khởi tạo vận đơn đầu tiên.'
                  }
                  action={
                    hasShipmentFilter
                      ? {
                          label: "Xóa bộ lọc",
                          onClick: () => {
                            setStatusFilter("all");
                            setSearch("");
                          },
                        }
                      : {
                          label: "Tạo vận đơn mới",
                          onClick: () => setShowCreateShipment(true),
                        }
                  }
                />
              </div>
            ) : (
              <div className="space-y-3">
                {shipments.map((s) => {
                  const conf =
                    STATUS_CONFIG[s.status] ?? STATUS_CONFIG.pending_pickup;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedShipmentId(s.id)}
                      className="group rounded-2xl border border-slate-200 bg-white p-4 transition-all hover:border-slate-400 hover:shadow-xs cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-xs font-bold text-slate-900 group-hover:text-black">
                            {s.tracking_code}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium ${conf.bg} ${conf.text}`}
                          >
                            {conf.label}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {formatDateTimeVN(s.created_at)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                          <span className="font-medium text-slate-900">
                            {s.origin}
                          </span>
                          <IconArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-medium text-slate-900">
                            {s.destination}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                          <span>
                            Hàng:{" "}
                            <strong className="text-slate-700 font-normal">
                              {s.package_type || "Hàng hóa thông thường"}
                            </strong>{" "}
                            ({s.weight_kg} kg)
                          </span>
                          <span>
                            Người nhận:{" "}
                            <strong className="text-slate-700 font-normal">
                              {s.receiver_name}
                            </strong>
                            {s.receiver_phone ? ` - ${s.receiver_phone}` : ""}
                          </span>
                          {s.current_hub && (
                            <span>
                              Trạm hiện tại:{" "}
                              <strong className="text-slate-700 font-normal">
                                {s.current_hub}
                              </strong>
                            </span>
                          )}
                          {s.cod_amount > 0 && (
                            <span className="text-slate-900 font-semibold">
                              Thu hộ: {s.cod_amount.toLocaleString("vi-VN")} đ
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-3 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
                        <div className="text-left md:text-right">
                          <span className="text-[10px] text-slate-400 uppercase tracking-wide block">
                            Dự kiến giao
                          </span>
                          <span className="text-xs font-medium text-slate-800">
                            {formatDateTimeVN(s.eta)}
                          </span>
                        </div>
                        <span className="touch-target-row inline-flex items-center text-xs font-semibold text-slate-900 group-hover:translate-x-0.5 transition-transform motion-reduce:transition-none md:min-h-0">
                          Chi tiết<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── TAB 2: FLEET ────────────────────────────────────────────── */}
        {activeTab === "fleet" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  Danh sách phương tiện & Tài xế điều phối
                </h2>
                <p className="text-xs text-slate-500">
                  Theo dõi trạng thái vận hành, mức nhiên liệu và cập nhật lộ
                  trình xe tải.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddVehicle(true)}
                className="touch-target-row w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors motion-reduce:transition-none md:min-h-0"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Thêm xe mới
              </button>
            </div>

            {vehiclesQuery.isLoading ? (
              <ListSkeleton
                rows={3}
                variant="card"
                showAvatar={false}
                lines={3}
              />
            ) : vehiclesQuery.isError ? (
              <ErrorBanner
                title="Không thể tải danh sách đội xe"
                message={getErrorMessage(vehiclesQuery.error)}
                onRetry={() => void vehiclesQuery.refetch()}
              />
            ) : vehicles.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white">
                <EmptyState
                  icon={<IconTruck className="h-10 w-10 text-slate-300" />}
                  title="Chưa có phương tiện nào trong đội xe"
                  description='Bấm "Thêm xe mới" để đăng ký xe vận tải và tài xế vào hệ thống.'
                  action={{
                    label: "Thêm xe mới",
                    onClick: () => setShowAddVehicle(true),
                  }}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {vehicles.map((v) => {
                  const stConf =
                    VEHICLE_STATUS_CONFIG[v.status] ??
                    VEHICLE_STATUS_CONFIG.available;
                  return (
                    <div
                      key={v.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono text-base font-bold text-slate-900">
                              {v.plate_number}
                            </span>
                            <p className="text-xs text-slate-500">
                              {v.vehicle_type} (Tải trọng {v.capacity_tons} tấn)
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${stConf.badgeClass}`}
                          >
                            {stConf.label}
                          </span>
                        </div>

                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2 text-slate-600">
                            <span>Tài xế phụ trách:</span>
                            <strong className="text-slate-900 font-semibold text-right">
                              {v.driver_name || "—"}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-slate-600">
                            <span>Số điện thoại:</span>
                            <span className="text-slate-700 font-mono">
                              {v.driver_phone || "—"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-slate-600">
                            <span className="shrink-0">Lộ trình hiện tại:</span>
                            <span
                              className="text-slate-900 font-medium truncate min-w-0 flex-1 text-right"
                              title={v.current_route}
                            >
                              {v.current_route || "Chưa phân tuyến"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
                          <span>Nhiên liệu: {v.fuel_percent}%</span>
                          <span>
                            Cập nhật: {formatDateTimeVN(v.last_check_in)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingVehicle(v)}
                          className="touch-target-row w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
                        >
                          <IconEdit className="h-3.5 w-3.5" />
                          <span>Cập nhật trạng thái & lộ trình</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── TAB 3: HUBS ─────────────────────────────────────────────── */}
        {activeTab === "hubs" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900">
                  Mạng lưới kho bãi & Trạm trung chuyển
                </h2>
                <p className="text-xs text-slate-500">
                  Giám sát công suất chứa hàng, số lượng pallet sử dụng và xe
                  đang đỗ tại bãi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateHub(true)}
                className="touch-target-row w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors motion-reduce:transition-none md:min-h-0"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Thêm kho mới
              </button>
            </div>

            {hubsQuery.isLoading ? (
              <ListSkeleton
                rows={3}
                variant="card"
                showAvatar={false}
                lines={3}
              />
            ) : hubsQuery.isError ? (
              <ErrorBanner
                title="Không thể tải danh sách kho bãi"
                message={getErrorMessage(hubsQuery.error)}
                onRetry={() => void hubsQuery.refetch()}
              />
            ) : hubs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white">
                <EmptyState
                  icon={<IconWarehouse className="h-10 w-10 text-slate-300" />}
                  title="Chưa có kho bãi hoặc trạm trung chuyển nào"
                  description='Bấm "Thêm kho mới" để thiết lập trạm trung chuyển hàng hóa.'
                  action={{
                    label: "Thêm kho mới",
                    onClick: () => setShowCreateHub(true),
                  }}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {hubs.map((h) => {
                  const utilPercent =
                    h.capacity_pallets > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (h.used_pallets / h.capacity_pallets) * 100,
                          ),
                        )
                      : 0;
                  return (
                    <div
                      key={h.id}
                      className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono text-[10px] text-slate-400 uppercase font-semibold">
                            {h.code} · {h.province || "Toàn quốc"}
                          </span>
                          <h3 className="text-base font-semibold text-slate-900">
                            {h.name}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {h.address || "—"}
                          </p>
                        </div>
                        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 shrink-0">
                          {h.active_trucks} xe tại bãi
                        </span>
                      </div>

                      {/* Warehouse capacity bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-600">
                            Công suất chứa hàng (
                            {h.used_pallets.toLocaleString("vi-VN")} /{" "}
                            {h.capacity_pallets.toLocaleString("vi-VN")} pallet)
                          </span>
                          <strong className="text-slate-900">
                            {utilPercent}%
                          </strong>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-slate-900 rounded-full transition-all"
                            style={{ width: `${utilPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>
                            Diện tích:{" "}
                            <strong className="text-slate-800">
                              {h.area_sqm.toLocaleString("vi-VN")} m²
                            </strong>
                          </span>
                          <span>
                            Quản lý:{" "}
                            <strong className="text-slate-800">
                              {h.manager_name || "—"}
                            </strong>
                            {h.phone ? ` (${h.phone})` : ""}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingHub(h)}
                          className="touch-target-row w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
                        >
                          <IconEdit className="h-3.5 w-3.5" />
                          <span>Cập nhật sức chứa</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── TAB 4: INCIDENTS ────────────────────────────────────────── */}
        {activeTab === "incidents" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Báo cáo sự cố vận chuyển & Bồi thường khách hàng
                  </h3>
                  <p className="text-xs text-slate-500">
                    Quản lý biên bản sự cố, phê duyệt bồi thường (Chủ sở hữu /
                    Quản trị viên) và xác nhận giải quyết.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateIncident(true)}
                  className="touch-target-row inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors motion-reduce:transition-none md:min-h-0"
                >
                  <IconPlus className="h-4 w-4" />
                  <span>Báo cáo sự cố</span>
                </button>
              </div>

              {incidentsQuery.isLoading ? (
                <ListSkeleton
                  rows={3}
                  variant="card"
                  showAvatar={false}
                  lines={2}
                />
              ) : incidentsQuery.isError ? (
                <ErrorBanner
                  title="Không thể tải danh sách sự cố"
                  message={getErrorMessage(incidentsQuery.error)}
                  onRetry={() => void incidentsQuery.refetch()}
                />
              ) : incidents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200">
                  <EmptyState
                    icon={<IconClock className="h-10 w-10 text-slate-300" />}
                    title="Chưa có báo cáo sự cố nào"
                    description='Mọi vận đơn đang vận hành bình thường. Bấm "Báo cáo sự cố" nếu phát sinh vấn đề.'
                    action={{
                      label: "Báo cáo sự cố",
                      onClick: () => setShowCreateIncident(true),
                    }}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  {incidents.map((inc) => {
                    const stConf =
                      INCIDENT_STATUS_CONFIG[inc.status] ??
                      INCIDENT_STATUS_CONFIG.pending_approval;
                    const issueLabel =
                      ISSUE_TYPE_LABELS[inc.issue_type] ?? inc.issue_type;
                    const isApprovingThis =
                      approveIncident.isPending &&
                      approveIncident.variables === inc.id;
                    const isResolvingThis =
                      resolveIncident.isPending &&
                      resolveIncident.variables === inc.id;

                    return (
                      <div
                        key={inc.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {inc.tracking_code}
                            </span>
                            <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-800">
                              Sự cố: {issueLabel}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${stConf.badgeClass}`}
                            >
                              {stConf.label}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {formatDateTimeVN(inc.reported_at)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700">
                            {inc.description || "Không có mô tả chi tiết."}
                          </p>
                          <p className="text-xs text-slate-900 font-semibold">
                            Số tiền đề xuất bồi hoàn:{" "}
                            {inc.compensation_vnd.toLocaleString("vi-VN")} VNĐ
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {inc.status === "pending_approval" && canApprove && (
                            <button
                              type="button"
                              disabled={isApprovingThis}
                              onClick={() => handleApproveIncident(inc)}
                              className="touch-target-row w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
                            >
                              {isApprovingThis
                                ? "Đang phê duyệt..."
                                : "Phê duyệt bồi thường"}
                            </button>
                          )}

                          {inc.status === "pending_approval" && !canApprove && (
                            <span className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium text-slate-500">
                              Đang chờ Quản trị viên duyệt
                            </span>
                          )}

                          {inc.status === "approved" && (
                            <button
                              type="button"
                              disabled={isResolvingThis}
                              onClick={() => handleResolveIncident(inc)}
                              className="touch-target-row w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
                            >
                              {isResolvingThis
                                ? "Đang xử lý..."
                                : "Xác nhận đã giải quyết"}
                            </button>
                          )}

                          {inc.status === "resolved" && (
                            <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800">
                              <IconCheck className="h-3.5 w-3.5" />
                              Đã hoàn tất
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── SHIPMENT DETAIL DRAWER ───────────────────────────────────── */}
      <ShipmentDetailDrawer
        shipmentId={selectedShipmentId}
        onClose={() => setSelectedShipmentId(null)}
      />

      {/* ── CREATE SHIPMENT MODAL ────────────────────────────────────── */}
      <CreateShipmentModal
        open={showCreateShipment}
        onClose={() => setShowCreateShipment(false)}
      />

      {/* ── ADD VEHICLE MODAL ────────────────────────────────────────── */}
      <AddVehicleModal
        open={showAddVehicle}
        onClose={() => setShowAddVehicle(false)}
      />

      {/* ── UPDATE VEHICLE MODAL ─────────────────────────────────────── */}
      <UpdateVehicleModal
        vehicle={editingVehicle}
        onClose={() => setEditingVehicle(null)}
      />

      {/* ── CREATE HUB MODAL ─────────────────────────────────────────── */}
      <CreateHubModal
        open={showCreateHub}
        onClose={() => setShowCreateHub(false)}
      />

      {/* ── UPDATE HUB MODAL ─────────────────────────────────────────── */}
      <UpdateHubModal
        hub={editingHub}
        onClose={() => setEditingHub(null)}
      />

      {/* ── CREATE INCIDENT MODAL ────────────────────────────────────── */}
      <CreateIncidentModal
        open={showCreateIncident}
        onClose={() => setShowCreateIncident(false)}
        trackingCodes={shipments.map((s) => s.tracking_code)}
      />
    </div>
  );
}

// ── Shared Error Banner ──────────────────────────────────────────────────────

function ErrorBanner({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      <p className="text-xs text-slate-500 max-w-md mx-auto">{message}</p>
      <div>
        <button
          type="button"
          onClick={onRetry}
          className="touch-target-row inline-flex items-center justify-center rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors motion-reduce:transition-none md:min-h-0"
        >
          Thử lại
        </button>
      </div>
    </div>
  );
}

function DetailRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 text-slate-600">
      <span className="shrink-0">{label}:</span>
      <span
        className={`text-right text-slate-900 break-words ${
          mono ? "font-mono" : "font-medium"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// ── Shipment Detail Drawer ───────────────────────────────────────────────────

function ShipmentDetailDrawer({
  shipmentId,
  onClose,
}: {
  shipmentId: string | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const {
    data: shipment,
    isLoading,
    isError,
    error,
    refetch,
  } = useShipment(shipmentId ?? undefined);
  const addEvent = useAddShipmentEvent();

  const [eventStatus, setEventStatus] = useState<ShipmentStatus>("in_transit");
  const [eventLocation, setEventLocation] = useState("");
  const [eventNote, setEventNote] = useState("");

  const statusFieldId = useId();
  const locationFieldId = useId();
  const noteFieldId = useId();
  const eventFormId = useId();

  useEffect(() => {
    if (!shipment) return;
    setEventStatus(
      shipment.status === "pending_pickup"
        ? "in_transit"
        : shipment.status === "in_transit"
          ? "out_for_delivery"
          : shipment.status === "out_for_delivery"
            ? "delivered"
            : shipment.status,
    );
    setEventLocation(shipment.current_hub || "");
    setEventNote("");
  }, [shipment?.id, shipment?.status, shipment?.current_hub, shipment]);

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipment) return;

    addEvent.mutate(
      {
        id: shipment.id,
        status: eventStatus,
        location: eventLocation.trim(),
        note: eventNote.trim(),
      },
      {
        onSuccess: (updated) => {
          toast.success(
            `Đã cập nhật trạng thái đơn ${updated.tracking_code}`,
            STATUS_CONFIG[updated.status]?.label,
          );
          setEventNote("");
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 422) {
            toast.error("Đơn đã giao, không thể cập nhật");
            return;
          }
          toast.error("Không thể cập nhật vận đơn", getErrorMessage(err));
        },
      },
    );
  };

  const conf = shipment
    ? (STATUS_CONFIG[shipment.status] ?? STATUS_CONFIG.pending_pickup)
    : null;

  return (
    <Drawer
      open={shipmentId !== null}
      onClose={onClose}
      side="right"
      size="lg"
      title={
        shipment ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{shipment.tracking_code}</span>
            {conf && (
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium ${conf.bg} ${conf.text}`}
              >
                {conf.label}
              </span>
            )}
          </span>
        ) : (
          "Chi tiết vận đơn"
        )
      }
      description={
        shipment
          ? `Lộ trình: ${shipment.origin} đến ${shipment.destination}`
          : undefined
      }
      footer={
        <button
          type="button"
          onClick={onClose}
          className="touch-target-row rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
        >
          Đóng
        </button>
      }
    >
      {isLoading ? (
        <ListSkeleton rows={4} variant="row" showAvatar={false} lines={2} />
      ) : isError ? (
        <ErrorBanner
          title="Không thể tải chi tiết vận đơn"
          message={getErrorMessage(error)}
          onRetry={() => void refetch()}
        />
      ) : shipment ? (
        <div className="space-y-5">
          {/* Shipment Summary */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
            <DetailRow
              label="Người gửi"
              value={shipment.sender_name || "—"}
            />
            <DetailRow
              label="Người nhận"
              value={`${shipment.receiver_name}${shipment.receiver_phone ? ` (${shipment.receiver_phone})` : ""}`}
            />
            <DetailRow
              label="Loại hàng hóa"
              value={`${shipment.package_type || "—"} (${shipment.weight_kg} kg)`}
            />
            <DetailRow
              label="Tiền thu hộ (COD)"
              value={`${shipment.cod_amount.toLocaleString("vi-VN")} VNĐ`}
            />
            <DetailRow
              label="Kho / Trạm hiện tại"
              value={shipment.current_hub || "—"}
            />
            <DetailRow
              label="Tài xế phụ trách"
              value={
                shipment.driver_name
                  ? `${shipment.driver_name}${shipment.driver_phone ? ` (${shipment.driver_phone})` : ""}`
                  : "Chưa phân công"
              }
            />
            <DetailRow
              label="Dự kiến giao hàng"
              value={formatDateTimeVN(shipment.eta)}
            />
            <DetailRow
              label="Thời gian tạo đơn"
              value={formatDateTimeVN(shipment.created_at)}
            />
          </div>

          {/* Update Event Form */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Cập nhật hành trình vận đơn
              </h4>
              {shipment.status === "delivered" && (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  Đã giao thành công
                </span>
              )}
            </div>

            <form
              id={eventFormId}
              onSubmit={handleAddEvent}
              className="space-y-2.5 text-xs"
            >
              <div>
                <label
                  htmlFor={statusFieldId}
                  className="text-[11px] font-semibold text-slate-600 block mb-1"
                >
                  Trạng thái mới
                </label>
                <select
                  id={statusFieldId}
                  value={eventStatus}
                  onChange={(e) =>
                    setEventStatus(e.target.value as ShipmentStatus)
                  }
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
                >
                  <option value="pending_pickup">Chờ lấy hàng</option>
                  <option value="in_transit">Đang trung chuyển</option>
                  <option value="out_for_delivery">Đang phát hàng</option>
                  <option value="delivered">Giao thành công</option>
                  <option value="incident">Sự cố / Khiếu nại</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor={locationFieldId}
                  className="text-[11px] font-semibold text-slate-600 block mb-1"
                >
                  Vị trí / Kho hiện tại
                </label>
                <input
                  id={locationFieldId}
                  type="text"
                  placeholder="VD: Hub Đà Nẵng (Hòa Cầm)"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={noteFieldId}
                  className="text-[11px] font-semibold text-slate-600 block mb-1"
                >
                  Ghi chú cập nhật
                </label>
                <input
                  id={noteFieldId}
                  type="text"
                  placeholder="VD: Đã bàn giao bưu tá giao chặng cuối"
                  value={eventNote}
                  onChange={(e) => setEventNote(e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
                />
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={addEvent.isPending}
                  className="touch-target-row w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
                >
                  {addEvent.isPending
                    ? "Đang cập nhật..."
                    : "Ghi nhận trạng thái"}
                </button>
              </div>
            </form>
          </div>

          {/* Tracking Timeline */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Hành trình chi tiết
            </h4>
            {shipment.history && shipment.history.length > 0 ? (
              <div className="relative pl-6 space-y-4 border-l-2 border-slate-200">
                {shipment.history.map((h) => {
                  const evtConf =
                    STATUS_CONFIG[h.status] ?? STATUS_CONFIG.pending_pickup;
                  return (
                    <div key={h.id} className="relative">
                      <div className="absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-black" />
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-400">
                          {formatDateTimeVN(h.timestamp)}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${evtConf.bg} ${evtConf.text}`}
                        >
                          {evtConf.label}
                        </span>
                      </div>
                      <h5 className="text-xs font-semibold text-slate-900 mt-0.5">
                        {h.location || "Hệ thống LẠC Logistics"}
                      </h5>
                      {h.note && (
                        <p className="text-xs text-slate-600 mt-0.5">{h.note}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Chưa có nhật ký hành trình cho vận đơn này.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}

// ── Modal Create Shipment ────────────────────────────────────────────────────

function CreateShipmentModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const createShipment = useCreateShipment();

  const [origin, setOrigin] = useState("TP. Hồ Chí Minh (Kho Sóng Thần)");
  const [destination, setDestination] = useState("Hà Nội (KCN Tiên Sơn)");
  const [senderName, setSenderName] = useState("LẠC Logistics Dispatch");
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [packageType, setPackageType] = useState("Hàng tiêu dùng đóng gói");
  const [weightKg, setWeightKg] = useState("15");
  const [codAmount, setCodAmount] = useState("0");
  const [currentHub, setCurrentHub] = useState("Kho Tổng Sóng Thần");
  const [etaInput, setEtaInput] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");

  const formId = useId();
  const originId = useId();
  const destId = useId();
  const senderId = useId();
  const hubId = useId();
  const receiverNameId = useId();
  const receiverPhoneId = useId();
  const packageId = useId();
  const weightId = useId();
  const codId = useId();
  const etaId = useId();
  const driverNameId = useId();
  const driverPhoneId = useId();

  const resetForm = () => {
    setOrigin("TP. Hồ Chí Minh (Kho Sóng Thần)");
    setDestination("Hà Nội (KCN Tiên Sơn)");
    setSenderName("LẠC Logistics Dispatch");
    setReceiverName("");
    setReceiverPhone("");
    setPackageType("Hàng tiêu dùng đóng gói");
    setWeightKg("15");
    setCodAmount("0");
    setCurrentHub("Kho Tổng Sóng Thần");
    setEtaInput("");
    setDriverName("");
    setDriverPhone("");
  };

  const handleClose = () => {
    if (createShipment.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin.trim() || !destination.trim() || !receiverName.trim()) {
      toast.error("Vui lòng điền đầy đủ điểm xuất phát, điểm đến và người nhận");
      return;
    }

    let etaIso: string | undefined;
    if (etaInput.trim()) {
      const parsed = new Date(etaInput);
      if (Number.isNaN(parsed.getTime())) {
        toast.error("Thời gian dự kiến giao hàng không hợp lệ");
        return;
      }
      etaIso = parsed.toISOString();
    }

    createShipment.mutate(
      {
        origin: origin.trim(),
        destination: destination.trim(),
        sender_name: senderName.trim(),
        receiver_name: receiverName.trim(),
        receiver_phone: receiverPhone.trim(),
        package_type: packageType.trim(),
        weight_kg: Math.max(0, Number(weightKg) || 0),
        cod_amount: Math.max(0, Math.round(Number(codAmount) || 0)),
        current_hub: currentHub.trim() || origin.trim(),
        ...(etaIso ? { eta: etaIso } : {}),
        driver_name: driverName.trim(),
        driver_phone: driverPhone.trim(),
      },
      {
        onSuccess: (created) => {
          toast.success(
            "Đã tạo vận đơn mới thành công",
            `Mã vận đơn được cấp: ${created.tracking_code}`,
          );
          resetForm();
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể tạo vận đơn", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="lg"
      title="Khởi tạo Vận đơn Mới"
      description="Mã vận đơn (LAC-...) sẽ được máy chủ tự động cấp phát khi lưu."
      footer={
        <>
          <button
            type="button"
            disabled={createShipment.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={createShipment.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {createShipment.isPending ? "Đang tạo..." : "Tạo vận đơn"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="space-y-3 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={originId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Điểm xuất phát (Kho xuất) *
            </label>
            <input
              id={originId}
              type="text"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
              required
            />
          </div>
          <div>
            <label
              htmlFor={destId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Điểm đến (Giao hàng) *
            </label>
            <input
              id={destId}
              type="text"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={senderId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Người gửi / Đơn vị gửi
            </label>
            <input
              id={senderId}
              type="text"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={hubId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Kho / Trạm hiện tại
            </label>
            <input
              id={hubId}
              type="text"
              value={currentHub}
              onChange={(e) => setCurrentHub(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={receiverNameId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Tên người nhận *
            </label>
            <input
              id={receiverNameId}
              type="text"
              placeholder="Nguyễn Văn A"
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
              required
            />
          </div>
          <div>
            <label
              htmlFor={receiverPhoneId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Số điện thoại người nhận
            </label>
            <input
              id={receiverPhoneId}
              type="text"
              placeholder="0912 345 678"
              value={receiverPhone}
              onChange={(e) => setReceiverPhone(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={packageId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Loại hàng hóa
          </label>
          <input
            id={packageId}
            type="text"
            value={packageType}
            onChange={(e) => setPackageType(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor={weightId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Trọng lượng (kg)
            </label>
            <input
              id={weightId}
              type="number"
              min="0"
              step="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={codId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Thu hộ COD (VNĐ)
            </label>
            <input
              id={codId}
              type="number"
              min="0"
              step="1000"
              value={codAmount}
              onChange={(e) => setCodAmount(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={etaId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Dự kiến giao (tùy chọn)
            </label>
            <input
              id={etaId}
              type="datetime-local"
              value={etaInput}
              onChange={(e) => setEtaInput(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={driverNameId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Tài xế phụ trách
            </label>
            <input
              id={driverNameId}
              type="text"
              placeholder="VD: Lê Văn Hùng"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={driverPhoneId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Số điện thoại tài xế
            </label>
            <input
              id={driverPhoneId}
              type="text"
              placeholder="0908 123 456"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ── Modal Add Vehicle ────────────────────────────────────────────────────────

function AddVehicleModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const createVehicle = useCreateVehicle();

  const [plate, setPlate] = useState("");
  const [type, setType] = useState("Xe tải 2.5T");
  const [capacity, setCapacity] = useState("2.5");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [route, setRoute] = useState("Nội thành TP.HCM");
  const [status, setStatus] = useState<VehicleStatus>("available");
  const [fuelPercent, setFuelPercent] = useState("100");

  const formId = useId();
  const plateId = useId();
  const typeId = useId();
  const capacityId = useId();
  const driverNameId = useId();
  const driverPhoneId = useId();
  const routeId = useId();
  const statusId = useId();
  const fuelId = useId();

  const resetForm = () => {
    setPlate("");
    setType("Xe tải 2.5T");
    setCapacity("2.5");
    setDriverName("");
    setDriverPhone("");
    setRoute("Nội thành TP.HCM");
    setStatus("available");
    setFuelPercent("100");
  };

  const handleClose = () => {
    if (createVehicle.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!plate.trim() || !driverName.trim()) {
      toast.error("Vui lòng điền biển số xe và họ tên tài xế");
      return;
    }

    createVehicle.mutate(
      {
        plate_number: plate.trim().toUpperCase(),
        vehicle_type: type,
        capacity_tons: Math.max(0, Number(capacity) || 0),
        driver_name: driverName.trim(),
        driver_phone: driverPhone.trim(),
        current_route: route.trim(),
        status,
        fuel_percent: Math.min(100, Math.max(0, Number(fuelPercent) || 0)),
      },
      {
        onSuccess: (created) => {
          toast.success(
            "Đã thêm xe mới vào đội vận tải",
            `Biển số ${created.plate_number}`,
          );
          resetForm();
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể thêm phương tiện", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="md"
      title="Đăng ký Xe & Tài xế Vận tải"
      description="Bổ sung phương tiện mới vào danh sách điều phối đội xe."
      footer={
        <>
          <button
            type="button"
            disabled={createVehicle.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={createVehicle.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {createVehicle.isPending ? "Đang đăng ký..." : "Đăng ký xe"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label
            htmlFor={plateId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Biển số xe *
          </label>
          <input
            id={plateId}
            type="text"
            placeholder="51D-123.45"
            value={plate}
            onChange={(e) => setPlate(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none uppercase font-mono"
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={typeId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Loại xe
            </label>
            <select
              id={typeId}
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            >
              <option value="Xe Van nội đô">Xe Van nội đô (1.2T)</option>
              <option value="Xe tải 2.5T">Xe tải 2.5T</option>
              <option value="Xe tải 5T">Xe tải 5T</option>
              <option value="Xe tải lạnh 3.5T">Xe tải lạnh 3.5T</option>
              <option value="Container 40ft">Container 40ft</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={capacityId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Tải trọng (Tấn)
            </label>
            <input
              id={capacityId}
              type="number"
              min="0"
              step="0.1"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={driverNameId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Họ tên tài xế *
            </label>
            <input
              id={driverNameId}
              type="text"
              placeholder="Nguyễn Văn Tài"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
              required
            />
          </div>
          <div>
            <label
              htmlFor={driverPhoneId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Số điện thoại
            </label>
            <input
              id={driverPhoneId}
              type="text"
              placeholder="0901 234 567"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={statusId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Trạng thái ban đầu
            </label>
            <select
              id={statusId}
              value={status}
              onChange={(e) => setStatus(e.target.value as VehicleStatus)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            >
              <option value="available">Sẵn sàng nhận lệnh</option>
              <option value="active">Đang chạy tuyến</option>
              <option value="maintenance">Bảo dưỡng</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={fuelId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Mức nhiên liệu (%)
            </label>
            <input
              id={fuelId}
              type="number"
              min="0"
              max="100"
              value={fuelPercent}
              onChange={(e) => setFuelPercent(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={routeId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Tuyến đường phân công
          </label>
          <input
            id={routeId}
            type="text"
            value={route}
            onChange={(e) => setRoute(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>
      </form>
    </Modal>
  );
}

// ── Modal Update Vehicle ─────────────────────────────────────────────────────

function UpdateVehicleModal({
  vehicle,
  onClose,
}: {
  vehicle: Vehicle | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const updateVehicle = useUpdateVehicle();

  const [status, setStatus] = useState<VehicleStatus>("available");
  const [fuelPercent, setFuelPercent] = useState("100");
  const [currentRoute, setCurrentRoute] = useState("");

  const formId = useId();
  const statusId = useId();
  const fuelId = useId();
  const routeId = useId();

  useEffect(() => {
    if (!vehicle) return;
    setStatus(vehicle.status);
    setFuelPercent(String(vehicle.fuel_percent));
    setCurrentRoute(vehicle.current_route);
  }, [vehicle]);

  const handleClose = () => {
    if (updateVehicle.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vehicle) return;

    const fuel = Number(fuelPercent);
    if (Number.isNaN(fuel) || fuel < 0 || fuel > 100) {
      toast.error("Mức nhiên liệu phải nằm trong khoảng 0 đến 100%");
      return;
    }

    updateVehicle.mutate(
      {
        id: vehicle.id,
        status,
        fuel_percent: Math.round(fuel),
        current_route: currentRoute.trim(),
      },
      {
        onSuccess: (updated) => {
          toast.success(
            "Đã cập nhật thông tin xe",
            `Biển số ${updated.plate_number}`,
          );
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể cập nhật thông tin xe", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={vehicle !== null}
      onClose={handleClose}
      size="sm"
      title={
        vehicle ? `Cập nhật xe ${vehicle.plate_number}` : "Cập nhật thông tin xe"
      }
      description={
        vehicle ? `${vehicle.vehicle_type} · Tài xế: ${vehicle.driver_name}` : undefined
      }
      footer={
        <>
          <button
            type="button"
            disabled={updateVehicle.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={updateVehicle.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {updateVehicle.isPending ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label
            htmlFor={statusId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Trạng thái vận hành
          </label>
          <select
            id={statusId}
            value={status}
            onChange={(e) => setStatus(e.target.value as VehicleStatus)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          >
            <option value="available">Sẵn sàng nhận lệnh</option>
            <option value="active">Đang chạy tuyến</option>
            <option value="maintenance">Bảo dưỡng</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={fuelId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Mức nhiên liệu (%)
          </label>
          <input
            id={fuelId}
            type="number"
            min="0"
            max="100"
            value={fuelPercent}
            onChange={(e) => setFuelPercent(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={routeId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Lộ trình hiện tại
          </label>
          <input
            id={routeId}
            type="text"
            value={currentRoute}
            onChange={(e) => setCurrentRoute(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>
      </form>
    </Modal>
  );
}

// ── Modal Create Hub ─────────────────────────────────────────────────────────

function CreateHubModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const createHub = useCreateHub();

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [province, setProvince] = useState("");
  const [address, setAddress] = useState("");
  const [areaSqm, setAreaSqm] = useState("5000");
  const [capacityPallets, setCapacityPallets] = useState("3000");
  const [managerName, setManagerName] = useState("");
  const [phone, setPhone] = useState("");

  const formId = useId();
  const nameId = useId();
  const codeId = useId();
  const provinceId = useId();
  const addressId = useId();
  const areaId = useId();
  const capacityId = useId();
  const managerId = useId();
  const phoneId = useId();

  const resetForm = () => {
    setName("");
    setCode("");
    setProvince("");
    setAddress("");
    setAreaSqm("5000");
    setCapacityPallets("3000");
    setManagerName("");
    setPhone("");
  };

  const handleClose = () => {
    if (createHub.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      toast.error("Vui lòng nhập tên kho và mã kho");
      return;
    }

    createHub.mutate(
      {
        name: name.trim(),
        code: code.trim().toUpperCase(),
        province: province.trim(),
        address: address.trim(),
        area_sqm: Math.max(0, Math.round(Number(areaSqm) || 0)),
        capacity_pallets: Math.max(0, Math.round(Number(capacityPallets) || 0)),
        manager_name: managerName.trim(),
        phone: phone.trim(),
      },
      {
        onSuccess: (created) => {
          toast.success(
            "Đã thêm kho bãi mới thành công",
            `Mã kho ${created.code}`,
          );
          resetForm();
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể tạo kho bãi", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="lg"
      title="Thêm Kho Bãi & Trạm Trung Chuyển"
      description="Đăng ký điểm kho trung chuyển mới vào mạng lưới vận hành."
      footer={
        <>
          <button
            type="button"
            disabled={createHub.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={createHub.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {createHub.isPending ? "Đang lưu..." : "Thêm kho"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label
              htmlFor={nameId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Tên kho / Trạm trung chuyển *
            </label>
            <input
              id={nameId}
              type="text"
              placeholder="VD: Kho Trung Chuyển Bình Dương"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
              required
            />
          </div>
          <div>
            <label
              htmlFor={codeId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Mã kho *
            </label>
            <input
              id={codeId}
              type="text"
              placeholder="SGN-HUB-02"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none uppercase font-mono"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={provinceId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Tỉnh / Thành phố
            </label>
            <input
              id={provinceId}
              type="text"
              placeholder="VD: Bình Dương / TP.HCM"
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={addressId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Địa chỉ chi tiết
            </label>
            <input
              id={addressId}
              type="text"
              placeholder="VD: KCN Sóng Thần 1, Dĩ An"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={areaId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Diện tích (m²)
            </label>
            <input
              id={areaId}
              type="number"
              min="0"
              value={areaSqm}
              onChange={(e) => setAreaSqm(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={capacityId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Sức chứa tối đa (pallet)
            </label>
            <input
              id={capacityId}
              type="number"
              min="0"
              value={capacityPallets}
              onChange={(e) => setCapacityPallets(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={managerId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Người quản lý kho
            </label>
            <input
              id={managerId}
              type="text"
              placeholder="VD: Nguyễn Văn Hưởng"
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={phoneId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Số điện thoại liên hệ
            </label>
            <input
              id={phoneId}
              type="text"
              placeholder="0274 379 8888"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ── Modal Update Hub ─────────────────────────────────────────────────────────

function UpdateHubModal({
  hub,
  onClose,
}: {
  hub: WarehouseHub | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const updateHub = useUpdateHub();

  const [usedPallets, setUsedPallets] = useState("0");
  const [activeTrucks, setActiveTrucks] = useState("0");

  const formId = useId();
  const palletsId = useId();
  const trucksId = useId();

  useEffect(() => {
    if (!hub) return;
    setUsedPallets(String(hub.used_pallets));
    setActiveTrucks(String(hub.active_trucks));
  }, [hub]);

  const handleClose = () => {
    if (updateHub.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hub) return;

    const pallets = Math.round(Number(usedPallets));
    const trucks = Math.round(Number(activeTrucks));
    if (Number.isNaN(pallets) || pallets < 0 || Number.isNaN(trucks) || trucks < 0) {
      toast.error("Số lượng pallet và số xe phải là số không âm");
      return;
    }

    updateHub.mutate(
      {
        id: hub.id,
        used_pallets: pallets,
        active_trucks: trucks,
      },
      {
        onSuccess: (updated) => {
          toast.success(
            "Đã cập nhật công suất kho bãi",
            `${updated.code}: ${updated.used_pallets.toLocaleString("vi-VN")}/${updated.capacity_pallets.toLocaleString("vi-VN")} pallet`,
          );
          onClose();
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 404) {
            toast.error("Vượt sức chứa kho");
            return;
          }
          toast.error("Không thể cập nhật kho bãi", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={hub !== null}
      onClose={handleClose}
      size="sm"
      title={hub ? `Cập nhật ${hub.code}` : "Cập nhật sức chứa kho"}
      description={
        hub
          ? `${hub.name} · Sức chứa tối đa: ${hub.capacity_pallets.toLocaleString("vi-VN")} pallet`
          : undefined
      }
      footer={
        <>
          <button
            type="button"
            disabled={updateHub.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={updateHub.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {updateHub.isPending ? "Đang lưu..." : "Lưu cập nhật"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label
            htmlFor={palletsId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Số pallet đang sử dụng
          </label>
          <input
            id={palletsId}
            type="number"
            min="0"
            value={usedPallets}
            onChange={(e) => setUsedPallets(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={trucksId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Số xe đang hoạt động tại bãi
          </label>
          <input
            id={trucksId}
            type="number"
            min="0"
            value={activeTrucks}
            onChange={(e) => setActiveTrucks(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          />
        </div>
      </form>
    </Modal>
  );
}

// ── Modal Create Incident ────────────────────────────────────────────────────

function CreateIncidentModal({
  open,
  onClose,
  trackingCodes,
}: {
  open: boolean;
  onClose: () => void;
  trackingCodes: string[];
}) {
  const toast = useToast();
  const createIncident = useCreateIncident();

  const [trackingCode, setTrackingCode] = useState("");
  const [issueType, setIssueType] = useState<IssueType>("hu_hong");
  const [compensationVnd, setCompensationVnd] = useState("0");
  const [description, setDescription] = useState("");

  const formId = useId();
  const trackingId = useId();
  const datalistId = useId();
  const issueTypeId = useId();
  const compensationId = useId();
  const descId = useId();

  const resetForm = () => {
    setTrackingCode("");
    setIssueType("hu_hong");
    setCompensationVnd("0");
    setDescription("");
  };

  const handleClose = () => {
    if (createIncident.isPending) return;
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackingCode.trim()) {
      toast.error("Vui lòng nhập mã vận đơn gặp sự cố");
      return;
    }

    createIncident.mutate(
      {
        tracking_code: trackingCode.trim().toUpperCase(),
        issue_type: issueType,
        compensation_vnd: Math.max(0, Math.round(Number(compensationVnd) || 0)),
        description: description.trim(),
      },
      {
        onSuccess: (created) => {
          toast.success(
            "Đã lập biên bản sự cố vận chuyển",
            `Mã vận đơn ${created.tracking_code}`,
          );
          resetForm();
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể báo cáo sự cố", getErrorMessage(err));
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="md"
      title="Báo Cáo Sự Cố Vận Chuyển"
      description="Lập biên bản sự cố và đề xuất mức bồi thường để quản trị viên xem xét."
      footer={
        <>
          <button
            type="button"
            disabled={createIncident.isPending}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={createIncident.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {createIncident.isPending ? "Đang gửi..." : "Gửi báo cáo"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label
            htmlFor={trackingId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Mã vận đơn *
          </label>
          <input
            id={trackingId}
            list={datalistId}
            type="text"
            placeholder="VD: LAC-00001"
            value={trackingCode}
            onChange={(e) => setTrackingCode(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none uppercase font-mono"
            required
          />
          <datalist id={datalistId}>
            {trackingCodes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={issueTypeId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Loại sự cố *
            </label>
            <select
              id={issueTypeId}
              value={issueType}
              onChange={(e) => setIssueType(e.target.value as IssueType)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            >
              <option value="hu_hong">Hư hỏng</option>
              <option value="that_lac">Thất lạc</option>
              <option value="khach_tu_choi">Khách từ chối nhận</option>
              <option value="cham_giao_thoi_tiet">
                Chậm giao do thời tiết
              </option>
            </select>
          </div>
          <div>
            <label
              htmlFor={compensationId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Đề xuất bồi thường (VNĐ)
            </label>
            <input
              id={compensationId}
              type="number"
              min="0"
              step="1000"
              value={compensationVnd}
              onChange={(e) => setCompensationVnd(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={descId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Mô tả chi tiết sự cố
          </label>
          <textarea
            id={descId}
            rows={3}
            placeholder="Mô tả nguyên nhân, tình trạng kiện hàng và phương án đề xuất..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-800 focus:border-black focus:outline-none resize-none"
          />
        </div>
      </form>
    </Modal>
  );
}
