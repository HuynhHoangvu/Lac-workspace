import { useState } from "react";
import {
  IconReceipt,
  IconUsers,
  IconCheck,
  IconBuilding,
  IconShield,
  IconPlus,
  IconArrowRight,
} from "../../components/Icons";
import { PageHeader, Badge, Button, errMsg } from "../../components/admin/ui";
import {
  EmptyState,
  ListSkeleton,
  Modal,
  useToast,
} from "../../components/motion";
import { ApiError } from "../../lib/api";
import {
  useBilling,
  useCancelBillingOrder,
  useCreateBillingOrder,
  type BillingOrder,
  type BillingOrderStatus,
} from "../../lib/billing";

type LicenseItem = {
  id: string;
  name: string;
  category: "core" | "vertical" | "addon";
  status: "included" | "trial" | "upgrade_required";
  trialDaysLeft?: number;
  adminToggleControl: "full" | "locked";
  desc: string;
};

const initialLicenses: LicenseItem[] = [
  {
    id: "core_suite",
    name: "Bộ Ứng Dụng Làm Việc Cốt Lõi (Chat, Docs, Meetings, Calendar, Base, OKR)",
    category: "core",
    status: "included",
    adminToggleControl: "full",
    desc: "14 phân hệ văn phòng cơ bản không giới hạn số lượng tài liệu và dự án.",
  },
  {
    id: "logistics",
    name: "LẠC Logistics & Quản Lý Đội Xe GPS",
    category: "vertical",
    status: "included",
    adminToggleControl: "full",
    desc: "Vận đơn điện tử, điều phối tài xế, trạm trung chuyển và e-POD.",
  },
  {
    id: "records",
    name: "Lưu Trữ & Hồ Sơ Văn Phòng Số Hóa (Archives)",
    category: "vertical",
    status: "included",
    adminToggleControl: "full",
    desc: "Tủ hồ sơ pháp lý, hợp đồng, thuế với bảo mật RBAC và định vị hộp cứng.",
  },
  {
    id: "retail",
    name: "Bán Lẻ & Chuỗi Cửa Hàng (Retail POS)",
    category: "vertical",
    status: "trial",
    trialDaysLeft: 14,
    adminToggleControl: "full",
    desc: "Quản lý tồn kho chuỗi điểm bán lẻ, doanh thu ca và danh mục SKU.",
  },
  {
    id: "manufacturing",
    name: "Sản Xuất & Phân Xưởng Nhà Máy",
    category: "vertical",
    status: "trial",
    trialDaysLeft: 14,
    adminToggleControl: "full",
    desc: "Lập lịch ca chuyền, định mức nguyên phụ liệu và bảo trì thiết bị.",
  },
  {
    id: "real_estate",
    name: "Bất Động Sản & Bảng Hàng Dự Án",
    category: "vertical",
    status: "upgrade_required",
    adminToggleControl: "locked",
    desc: "Quản lý giỏ hàng căn hộ, tiến độ thanh toán đợt và hoa hồng môi giới.",
  },
  {
    id: "healthcare",
    name: "Y Tế & Phòng Khám Điện Tử",
    category: "vertical",
    status: "upgrade_required",
    adminToggleControl: "locked",
    desc: "Bệnh án điện tử EMR, kê đơn thuốc GPP và lịch hẹn khám bác sĩ.",
  },
];

const PLAN_LABELS: Record<string, string> = {
  free: "LẠC Miễn phí",
  starter: "LẠC Khởi đầu",
  pro: "LẠC Chuyên nghiệp",
  enterprise: "LẠC Doanh nghiệp",
};

const ORDER_STATUS_CONFIG: Record<
  BillingOrderStatus,
  { label: string; className: string }
> = {
  pending_payment: {
    label: "Chờ thanh toán",
    className: "border border-slate-300 bg-slate-100 text-slate-800",
  },
  paid: {
    label: "Đã thanh toán",
    className: "bg-slate-900 text-white",
  },
  cancelled: {
    label: "Đã hủy",
    className: "border border-slate-200 bg-white text-slate-500",
  },
};

const BYTES_PER_MB = 1024 * 1024;
const BYTES_PER_GB = 1024 * 1024 * 1024;

function formatVnd(amount: number): string {
  return `${amount.toLocaleString("vi-VN")} VNĐ`;
}

function formatStorageParts(bytes: number): { value: string; unit: "MB" | "GB"; full: string } {
  const safeBytes = Math.max(0, bytes);
  if (safeBytes >= BYTES_PER_GB) {
    const gb = safeBytes / BYTES_PER_GB;
    const value = Number(gb.toFixed(gb >= 100 ? 1 : 2)).toLocaleString("vi-VN");
    return { value, unit: "GB", full: `${value} GB` };
  }
  const mb = safeBytes / BYTES_PER_MB;
  const value =
    safeBytes === 0
      ? "0"
      : Number(mb.toFixed(mb >= 10 ? 1 : 2)).toLocaleString("vi-VN");
  return { value, unit: "MB", full: `${value} MB` };
}

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function BillingPage() {
  const toast = useToast();
  const { data, isLoading, isError, error, refetch } = useBilling();
  const createOrder = useCreateBillingOrder();
  const cancelOrder = useCancelBillingOrder();

  const [licenses, setLicenses] = useState<LicenseItem[]>(initialLicenses);
  const [showAddSeatsModal, setShowAddSeatsModal] = useState(false);
  const [showDeliveryGuideModal, setShowDeliveryGuideModal] = useState(false);
  const [seatsInput, setSeatsInput] = useState("10");
  const [createdOrder, setCreatedOrder] = useState<BillingOrder | null>(null);
  const [orderFormError, setOrderFormError] = useState<string | null>(null);

  const isForbidden = isError && error instanceof ApiError && error.status === 403;

  const parsedSeats = Number(seatsInput);
  const isSeatsValid =
    seatsInput.trim() !== "" &&
    Number.isInteger(parsedSeats) &&
    parsedSeats >= 1 &&
    parsedSeats <= 1000;

  const openAddSeatsModal = () => {
    setSeatsInput("10");
    setCreatedOrder(null);
    setOrderFormError(null);
    setShowAddSeatsModal(true);
  };

  const closeAddSeatsModal = () => {
    setShowAddSeatsModal(false);
    setCreatedOrder(null);
    setOrderFormError(null);
  };

  const activateTrial = (id: string, name: string) => {
    setLicenses((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: "included", adminToggleControl: "full" } : item
      )
    );
    toast.success(
      "Đã kích hoạt dùng thử 14 ngày",
      `Phân hệ ${name} đã sẵn sàng. Bạn có thể vào Cài đặt sản phẩm để bật hoặc tắt.`
    );
  };

  const handleCreateOrder = () => {
    if (!isSeatsValid || createOrder.isPending) return;
    setOrderFormError(null);
    createOrder.mutate(
      { seats: parsedSeats },
      {
        onSuccess: (order) => {
          setCreatedOrder(order);
          toast.success(
            "Đã tạo đơn, chờ thanh toán",
            `Mã đơn ${order.id} • ${formatVnd(order.amount_vnd)}`
          );
        },
        onError: (err) => {
          const msg = errMsg(err);
          setOrderFormError(msg);
          toast.error("Không thể tạo đơn hàng", msg);
        },
      }
    );
  };

  const handleCancelOrder = (order: BillingOrder) => {
    if (order.status !== "pending_payment") return;
    cancelOrder.mutate(order.id, {
      onSuccess: () => {
        toast.success("Đã hủy đơn hàng", `Mã đơn ${order.id}`);
      },
      onError: (err) => {
        toast.error("Không thể hủy đơn hàng", errMsg(err));
      },
    });
  };

  if (isForbidden) {
    return (
      <div className="space-y-6">
        <PageHeader title="Gói cước, Bản quyền & Thanh toán" />
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <EmptyState
            icon={<IconShield className="h-10 w-10 text-slate-400" />}
            title="Chỉ quản trị viên được xem trang này"
            description="Bạn cần vai trò Chủ sở hữu hoặc Quản trị viên để xem thông tin gói cước, hạn ngạch sử dụng và lịch sử đơn hàng."
          />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Gói cước, Bản quyền & Thanh toán" />
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3 shadow-xs">
          <p className="text-sm font-semibold text-slate-900">
            Không thể tải thông tin gói cước và thanh toán
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {errMsg(error)}
          </p>
          <div>
            <Button variant="primary" onClick={() => void refetch()}>
              Thử lại
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Gói cước, Bản quyền & Thanh toán" />
        <ListSkeleton rows={5} variant="card" showAvatar={false} lines={2} />
      </div>
    );
  }

  const totalSeats = data.seats_purchased;
  const usedSeats = data.seats_used;
  const seatsPercentage =
    totalSeats > 0 ? Math.min(100, Math.round((usedSeats / totalSeats) * 100)) : 0;
  const remainingSeats = Math.max(0, totalSeats - usedSeats);

  const storageUsed = formatStorageParts(data.storage_used_bytes);
  const storageLimit = formatStorageParts(data.storage_limit_bytes);
  const storagePercentage =
    data.storage_limit_bytes > 0
      ? Math.min(100, Math.round((data.storage_used_bytes / data.storage_limit_bytes) * 100))
      : 0;

  const planLabel =
    PLAN_LABELS[data.plan_code.toLowerCase()] ?? `Gói ${data.plan_code}`;
  const estimatedAmount = isSeatsValid ? parsedSeats * data.price_per_seat_vnd : 0;
  const orders = data.orders ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gói cước, Bản quyền & Thanh toán"
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              variant="secondary"
              onClick={() => setShowDeliveryGuideModal(true)}
              className="flex-1 sm:flex-initial border-slate-200 text-xs font-medium"
            >
              Quy trình bàn giao khách hàng
            </Button>
            <Button
              variant="primary"
              onClick={openAddSeatsModal}
              className="flex-1 sm:flex-initial bg-black text-white text-xs font-semibold"
            >
              <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
              Mua thêm ghế
            </Button>
          </div>
        }
      />

      {/* ── TOP KPI / SUBSCRIPTION SUMMARY ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Gói hiện tại */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Gói bản quyền hiện tại
              </span>
              <Badge tone="dark">Đang hoạt động</Badge>
            </div>
            <h2 className="mt-2 text-xl font-bold text-slate-900">{planLabel}</h2>
            <p className="mt-1 text-xs text-slate-500">
              Mã gói: <span className="font-mono font-medium text-slate-700">{data.plan_code}</span>
            </p>
          </div>
          <div className="mt-5 border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Đơn giá mỗi ghế:</span>
            <span className="font-semibold text-slate-900">
              {formatVnd(data.price_per_seat_vnd)}
            </span>
          </div>
        </div>

        {/* Card 2: Hạn ngạch Ghế người dùng */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Giấy phép thành viên
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  seatsPercentage >= 90
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {seatsPercentage >= 90 ? `Sắp đầy (${seatsPercentage}%)` : `Đã dùng ${seatsPercentage}%`}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900">{usedSeats}</span>
              <span className="text-xs text-slate-400 font-medium">
                / {totalSeats} ghế đã mua
              </span>
            </div>
            <div className="mt-3 w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-black h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
                style={{ width: `${seatsPercentage}%` }}
              />
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">
              Còn trống: <strong className="text-slate-900">{remainingSeats} ghế</strong>
            </span>
            <button
              type="button"
              onClick={openAddSeatsModal}
              className="inline-flex min-h-[44px] items-center text-xs font-semibold text-slate-900 underline hover:text-black md:min-h-0"
            >
              Mở rộng ngay<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            </button>
          </div>
        </div>

        {/* Card 3: Dung lượng lưu trữ */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Dung lượng lưu trữ
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                  storagePercentage >= 90
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {storagePercentage >= 90 ? `Gần đầy (${storagePercentage}%)` : `Đã dùng ${storagePercentage}%`}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-slate-900">
                {storageUsed.full}
              </span>
              <span className="text-xs text-slate-400 font-medium">
                / {storageLimit.full}
              </span>
            </div>
            <div className="mt-3 w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-slate-800 h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
                style={{ width: `${storagePercentage}%` }}
              />
            </div>
          </div>
          <div className="mt-4 border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Còn khả dụng:</span>
            <span className="font-medium text-slate-900">
              {formatStorageParts(Math.max(0, data.storage_limit_bytes - data.storage_used_bytes)).full}
            </span>
          </div>
        </div>
      </div>

      {/* ── EXPLANATION BANNER: HOW IT WORKS ────────────────────────────────────── */}
      <div className="rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-900 to-black p-4 sm:p-6 text-white shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium tracking-wide uppercase text-white/80">
              <IconShield className="h-3 w-3 shrink-0" />
              Mô hình Phân quyền & Giấy phép chuẩn LẠC
            </span>
            <h3 className="text-base font-semibold text-white">
              Cơ chế Quản lý 2 Tầng: Quyền Hạn Gói & Bật/Tắt Tự Phục Vụ
            </h3>
            <p className="text-xs text-white/70 max-w-2xl leading-relaxed">
              • <strong>Tầng 1 (Nhà cung cấp LẠC)</strong>: Cấp quyền theo hợp đồng mua/thuê: số ghế, dung lượng lưu trữ và danh mục phân hệ được phép dùng.
              <br />
              • <strong>Tầng 2 (Quản trị viên Doanh nghiệp)</strong>: Tự do vào{" "}
              <a href="/admin/products" className="underline text-white font-medium hover:text-white/90">
                Cài đặt sản phẩm
              </a>{" "}
              để <strong>bật hoặc tắt</strong> bất kỳ phân hệ nào đã mua mà không cần gọi kỹ thuật, hoặc giới hạn phạm vi cho từng phòng ban.
            </p>
          </div>
          <div className="shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowDeliveryGuideModal(true)}
              className="touch-target-row w-full sm:w-auto rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-slate-100 transition-colors motion-reduce:transition-none shadow-xs md:min-h-0"
            >
              Xem chi tiết luồng bàn giao
            </button>
          </div>
        </div>
      </div>

      {/* ── LICENSE ENTITLEMENTS TABLE ─────────────────────────────────────────── */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="px-4 py-4 sm:px-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Danh mục Giấy phép Phân hệ & Add-on</h3>
            <p className="text-xs text-slate-500">Các tính năng được cấp phép theo gói cước hiện tại của doanh nghiệp.</p>
          </div>
          <span className="text-xs text-slate-400 font-medium">
            {licenses.filter((l) => l.status === "included").length} / {licenses.length} phân hệ kích hoạt
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {licenses.map((lic) => (
            <div
              key={lic.id}
              className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors motion-reduce:transition-none"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">{lic.name}</span>
                  {lic.status === "included" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-[10px] font-medium text-white">
                      <IconCheck className="w-3 h-3 text-white" />
                      Đã bao gồm trong gói
                    </span>
                  )}
                  {lic.status === "trial" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-300 px-2.5 py-0.5 text-[10px] font-medium text-slate-800">
                      Dùng thử 14 ngày (Chưa bật)
                    </span>
                  )}
                  {lic.status === "upgrade_required" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                      Cần nâng cấp gói
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">{lic.desc}</p>
                <div className="text-[11px] text-slate-400">
                  Quyền tự bật/tắt của Quản trị viên:{" "}
                  {lic.adminToggleControl === "full" ? (
                    <span className="text-slate-800 font-medium">Toàn quyền bật/tắt tại Cài đặt sản phẩm</span>
                  ) : (
                    <span className="text-slate-400 italic">Khóa (Yêu cầu kích hoạt giấy phép)</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full md:w-auto">
                {lic.status === "included" && (
                  <a
                    href="/admin/products"
                    className="touch-target-row inline-flex w-full sm:w-auto items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
                  >
                    Cấu hình bật/tắt<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                  </a>
                )}
                {lic.status === "trial" && (
                  <button
                    type="button"
                    onClick={() => activateTrial(lic.id, lic.name)}
                    className="touch-target-row w-full sm:w-auto rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-black transition-colors motion-reduce:transition-none md:min-h-0"
                  >
                    Kích hoạt dùng thử 14 ngày
                  </button>
                )}
                {lic.status === "upgrade_required" && (
                  <button
                    type="button"
                    onClick={() =>
                      toast.info(
                        "Đã gửi yêu cầu tư vấn nâng cấp",
                        `Bộ phận kinh doanh LẠC sẽ liên hệ tư vấn phân hệ ${lic.name}.`
                      )
                    }
                    className="touch-target-row w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
                  >
                    Liên hệ nâng cấp gói
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── ORDERS & BILLING HISTORY ────────────────────────────────────────────── */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900">Lịch sử Đơn hàng & Thanh toán</h3>
            <p className="text-xs text-slate-500">
              Theo dõi các đơn mua thêm ghế và trạng thái thanh toán của không gian làm việc.
            </p>
          </div>
          <IconReceipt className="w-5 h-5 shrink-0 text-slate-400" />
        </div>

        {orders.length === 0 ? (
          <EmptyState
            icon={<IconReceipt className="h-10 w-10 text-slate-300" />}
            title="Chưa có đơn hàng nào"
            description="Khi bạn tạo đơn mua thêm ghế thành viên, thông tin đơn hàng và số tiền sẽ hiển thị tại đây."
            action={{
              label: "Mua thêm ghế",
              onClick: openAddSeatsModal,
            }}
            compact
          />
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {orders.map((order) => {
              const statusMeta =
                ORDER_STATUS_CONFIG[order.status] ?? {
                  label: order.status,
                  className: "border border-slate-200 bg-slate-100 text-slate-700",
                };
              const isCancellingThis =
                cancelOrder.isPending && cancelOrder.variables === order.id;

              return (
                <div
                  key={order.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{order.id}</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${statusMeta.className}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-500">
                      Mua thêm <strong className="text-slate-800">+{order.seats} ghế</strong> • Tạo lúc{" "}
                      {formatDateTime(order.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-4">
                    <div className="sm:text-right">
                      <span className="font-bold text-slate-900 text-sm tabular-nums block">
                        {formatVnd(order.amount_vnd)}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {order.status === "pending_payment"
                          ? "Chưa nối cổng thanh toán"
                          : statusMeta.label}
                      </span>
                    </div>
                    {order.status === "pending_payment" && (
                      <Button
                        variant="secondary"
                        disabled={isCancellingThis}
                        onClick={() => handleCancelOrder(order)}
                        className="border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        {isCancellingThis ? "Đang hủy..." : "Hủy đơn"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── MODAL: MUA THÊM GHẾ ─────────────────────────────────────────────────── */}
      <Modal
        open={showAddSeatsModal}
        onClose={closeAddSeatsModal}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <IconUsers className="h-4 w-4 text-slate-900" />
            <span>Mua thêm ghế thành viên</span>
          </span>
        }
        description={
          createdOrder
            ? "Đơn hàng đã được ghi nhận trên hệ thống với số tiền do máy chủ tính."
            : `Hiện đang sử dụng ${usedSeats}/${totalSeats} ghế. Chọn hoặc nhập số ghế cần mua thêm (1–1.000).`
        }
        footer={
          createdOrder ? (
            <Button variant="primary" onClick={closeAddSeatsModal}>
              Đóng
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                onClick={closeAddSeatsModal}
                disabled={createOrder.isPending}
              >
                Hủy bỏ
              </Button>
              <Button
                variant="primary"
                onClick={handleCreateOrder}
                disabled={!isSeatsValid || createOrder.isPending}
                className="bg-black text-white hover:bg-slate-800"
              >
                {createOrder.isPending ? "Đang tạo đơn..." : "Tạo đơn mua thêm ghế"}
              </Button>
            </>
          )
        }
      >
        {createdOrder ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  Đã tạo đơn, chờ thanh toán
                </span>
                <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[10px] font-medium text-slate-800">
                  Chờ thanh toán
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cổng thanh toán trực tuyến chưa được kết nối. Đơn hàng đang ở trạng thái{" "}
                <strong>Chờ thanh toán</strong> và số ghế sẽ chỉ được cộng sau khi hoàn tất thanh toán.
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap justify-between gap-2 text-slate-600">
                <span>Mã đơn hàng:</span>
                <span className="font-mono font-bold text-slate-900 break-all">{createdOrder.id}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-slate-600">
                <span>Số ghế bổ sung:</span>
                <span className="font-semibold text-slate-900">+{createdOrder.seats} ghế</span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-slate-600">
                <span>Thời gian tạo:</span>
                <span className="font-medium text-slate-900">
                  {formatDateTime(createdOrder.created_at)}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-2.5 text-sm font-bold text-slate-900">
                <span>Tổng tiền (máy chủ xác nhận):</span>
                <span className="text-base tabular-nums">
                  {formatVnd(createdOrder.amount_vnd)}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-800 block">
                Chọn nhanh số lượng ghế cần bổ sung:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {[5, 10, 20, 50].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setSeatsInput(String(num));
                      setOrderFormError(null);
                    }}
                    className={`touch-target-row rounded-xl border py-2 text-xs font-bold transition-all motion-reduce:transition-none md:min-h-0 ${
                      isSeatsValid && parsedSeats === num
                        ? "border-black bg-black text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    +{num} ghế
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-sm">
              <label
                htmlFor="billing-seats-input"
                className="text-xs font-semibold text-slate-800 block"
              >
                Hoặc nhập số ghế tùy chỉnh (1 – 1.000):
              </label>
              <input
                id="billing-seats-input"
                type="number"
                min={1}
                max={1000}
                step={1}
                value={seatsInput}
                onChange={(e) => {
                  setSeatsInput(e.target.value);
                  setOrderFormError(null);
                }}
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none transition motion-reduce:transition-none focus:border-black focus:ring-2 focus:ring-slate-200 md:h-9"
              />
              {!isSeatsValid && (
                <p className="text-[11px] text-slate-700">
                  Vui lòng nhập số nguyên từ 1 đến 1.000 ghế.
                </p>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-2 text-slate-600">
                <span>Đơn giá tham chiếu ({data.plan_code}):</span>
                <span className="font-medium text-slate-900">
                  {formatVnd(data.price_per_seat_vnd)} / ghế
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-slate-600">
                <span>Số lượng dự kiến:</span>
                <span className="font-medium text-slate-900">
                  {isSeatsValid ? `+${parsedSeats} ghế` : "—"}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                <span>Chi phí ước tính:</span>
                <span className="text-base tabular-nums">
                  {isSeatsValid ? formatVnd(estimatedAmount) : "—"}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Số tiền chính thức sẽ do máy chủ tính và trả về ngay sau khi tạo đơn.
              </p>
            </div>

            {orderFormError && (
              <div className="rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs text-slate-800">
                {orderFormError}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ── MODAL: HƯỚNG DẪN BÀN GIAO & QUẢN LÝ KHÁCH HÀNG ──────────────────────── */}
      <Modal
        open={showDeliveryGuideModal}
        onClose={() => setShowDeliveryGuideModal(false)}
        size="xl"
        title={
          <span className="inline-flex items-center gap-2">
            <IconBuilding className="h-4 w-4 text-slate-900" />
            <span>Quy Trình Bàn Giao & Quản Lý Khách Hàng Thuê LẠC</span>
          </span>
        }
        footer={
          <Button
            variant="primary"
            onClick={() => setShowDeliveryGuideModal(false)}
            className="bg-black text-white hover:bg-slate-800"
          >
            Đã hiểu
          </Button>
        }
      >
        <div className="space-y-4 text-xs text-slate-700 leading-relaxed">
          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-2">
            <h4 className="font-bold text-slate-900 text-sm">
              1. Khi khách mua hoặc thuê, quy trình bàn giao như thế nào?
            </h4>
            <p>
              Tương tự mô hình các nền tảng văn phòng số doanh nghiệp hiện đại:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>
                <strong>Tự động tạo không gian làm việc độc lập</strong>: Mỗi doanh nghiệp sở hữu một không gian riêng biệt, có mã định danh và tên miền riêng. Dữ liệu được cách ly an toàn giữa các doanh nghiệp.
              </li>
              <li>
                <strong>Cấp tài khoản Chủ sở hữu</strong>: Hệ thống gửi thư kích hoạt mật khẩu cho người đại diện (Giám đốc hoặc Trưởng phòng Công nghệ thông tin).
              </li>
              <li>
                <strong>Bàn giao hồ sơ triển khai</strong>: Bao gồm hợp đồng dịch vụ, mã giấy phép, tài liệu hướng dẫn đăng nhập và đường dẫn tải ứng dụng trên trình duyệt, máy tính và điện thoại.
              </li>
            </ul>
          </div>

          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-2">
            <h4 className="font-bold text-slate-900 text-sm">
              2. Quản trị viên doanh nghiệp tự bật tắt phân hệ ra sao?
            </h4>
            <p>
              Hệ thống giải quyết bài toán này qua <strong>2 tầng phân quyền</strong>:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>
                <strong>Quyền hạn gói (Do LẠC kiểm soát)</strong>: Doanh nghiệp chỉ được phép bật những phân hệ đã đăng ký. Với phân hệ chưa đăng ký, hệ thống hiển thị nút <em>&ldquo;Kích hoạt dùng thử 14 ngày&rdquo;</em> hoặc <em>&ldquo;Liên hệ nâng cấp gói&rdquo;</em>.
              </li>
              <li>
                <strong>Tự do bật/tắt nội bộ (Do Quản trị viên kiểm soát)</strong>: Trong phạm vi gói đã mua, Quản trị viên có toàn quyền tự bật/tắt tại trang{" "}
                <code className="break-all bg-white px-1.5 py-0.5 rounded border border-slate-200">/admin/products</code> mà không cần hỗ trợ kỹ thuật.
              </li>
              <li>
                <strong>Phân vùng phạm vi</strong>: Quản trị viên có thể cấu hình phân hệ mở cho toàn công ty hoặc chỉ phòng ban liên quan.
              </li>
            </ul>
          </div>

          <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-2">
            <h4 className="font-bold text-slate-900 text-sm">
              3. Kiểm soát hạn ngạch & gia hạn định kỳ
            </h4>
            <ul className="list-disc pl-5 space-y-1 text-slate-600">
              <li>
                <strong>Kiểm soát số ghế</strong>: Khi số thành viên đạt giới hạn ghế đã mua, quản trị viên có thể tạo đơn mua thêm ghế ngay tại trang{" "}
                <code className="break-all bg-white px-1.5 py-0.5 rounded border border-slate-200">/admin/billing</code>.
              </li>
              <li>
                <strong>Nhắc hạn hợp đồng</strong>: Hệ thống gửi thông báo trước khi hết hạn thuê để doanh nghiệp chủ động gia hạn dịch vụ liên tục.
              </li>
            </ul>
          </div>
        </div>
      </Modal>
    </div>
  );
}
