import { useEffect, useId, useState } from "react";
import {
  IconArchive,
  IconCheck,
  IconLock,
  IconSearch,
  IconTrash,
  IconPlus,
} from "../components/Icons";
import {
  Drawer,
  EmptyState,
  ListSkeleton,
  Modal,
  Tabs,
  type TabItem,
} from "../components/motion";
import { Attachment } from "../components/Attachment";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { uploadFile } from "../lib/files";
import { useMembers } from "../lib/workspaceAdmin";
import { isAdminRole, useMyRole } from "../lib/admin";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecord,
  useRecords,
  useSignRecord,
  type OfficeRecord,
  type RecordCategory,
  type RetentionPeriod,
  type SecurityLevel,
} from "../lib/records";
import { toast } from "sonner";

const CATEGORY_LABELS: Record<RecordCategory, string> = {
  phap_ly: "Pháp lý & Doanh nghiệp",
  hop_dong: "Hợp đồng & Đối tác",
  nhan_su: "Nhân sự & Lao động",
  tai_chinh: "Tài chính & Thuế",
  du_an: "Kỹ thuật & Dự án",
};

const CATEGORY_TABS: readonly TabItem<string>[] = [
  { id: "all", label: "Tất cả hồ sơ" },
  { id: "phap_ly", label: "Pháp lý & Thành lập" },
  { id: "hop_dong", label: "Hợp đồng & Đối tác" },
  { id: "nhan_su", label: "Nhân sự & Lương" },
  { id: "tai_chinh", label: "Tài chính & Thuế" },
  { id: "du_an", label: "Dự án & Kỹ thuật" },
];

const SECURITY_CONFIG: Record<
  SecurityLevel,
  { label: string; bg: string; text: string }
> = {
  public: {
    label: "Công khai nội bộ",
    bg: "bg-slate-100 border-slate-200",
    text: "text-slate-700",
  },
  internal: {
    label: "Nội bộ phòng ban",
    bg: "bg-slate-200 border-slate-300",
    text: "text-slate-800",
  },
  confidential: {
    label: "Tuyệt mật (RBAC)",
    bg: "bg-black border-black",
    text: "text-white",
  },
};

const RETENTION_LABELS: Record<RetentionPeriod, string> = {
  "1_year": "1 năm",
  "5_years": "5 năm",
  "10_years": "10 năm",
  permanent: "Vĩnh viễn",
};

function formatDate(value?: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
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

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Đã xảy ra lỗi không xác định";
}

export function RecordsPage() {
  const myRole = useMyRole();
  const canDelete = isAdminRole(myRole);

  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [securityFilter, setSecurityFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OfficeRecord | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const {
    data: records,
    isLoading,
    isError,
    error,
    refetch,
  } = useRecords({
    category: activeCategory === "all" ? "" : activeCategory,
    security_level: securityFilter === "all" ? "" : securityFilter,
    q: debouncedSearch,
  });

  const signRecord = useSignRecord();
  const deleteRecord = useDeleteRecord();

  const list = records ?? [];
  const totalCount = list.length;
  const confidentialCount = list.filter(
    (r) => r.security_level === "confidential",
  ).length;
  const signedCount = list.filter((r) => r.has_digital_signature).length;
  const signedRate =
    totalCount > 0 ? Math.round((signedCount / totalCount) * 100) : 0;
  const physicalBoxCount = list.filter(
    (r) => Boolean(r.box_number && r.box_number.trim()),
  ).length;

  const hasActiveFilter =
    activeCategory !== "all" ||
    securityFilter !== "all" ||
    debouncedSearch !== "";

  const categoryTabsWithCount: TabItem<string>[] = CATEGORY_TABS.map((tab) => {
    if (activeCategory === "all" && !isLoading && !isError) {
      const count =
        tab.id === "all"
          ? list.length
          : list.filter((r) => r.category === tab.id).length;
      return { ...tab, count };
    }
    if (tab.id === activeCategory && !isLoading && !isError) {
      return { ...tab, count: list.length };
    }
    return tab;
  });

  const handleSign = (record: OfficeRecord) => {
    signRecord.mutate(record.id, {
      onSuccess: (updated) => {
        toast.success("Đã xác nhận hồ sơ", { description: `Mã hồ sơ ${updated.record_code}` });
      },
      onError: (err) => {
        toast.error("Không thể xác nhận hồ sơ", { description: getErrorMessage(err) });
      },
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    deleteRecord.mutate(target.id, {
      onSuccess: () => {
        toast.success("Đã xóa hồ sơ khỏi lưu trữ", { description: `Mã hồ sơ ${target.record_code}` });
        if (selectedRecordId === target.id) {
          setSelectedRecordId(null);
        }
        setDeleteTarget(null);
      },
      onError: (err) => {
        toast.error("Không thể xóa hồ sơ", { description: getErrorMessage(err) });
      },
    });
  };

  return (
    <div className="enter flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav">
      {/* Signature Curved Black Header */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-md sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-6xl">
          <div className="hero-top flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="hero-more flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium tracking-wide uppercase text-white/80">
                  <IconArchive className="h-3.5 w-3.5 shrink-0" />
                  Văn phòng & Lưu trữ Số hóa
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-light tracking-tight text-white">
                <span className="sm:hidden">Hồ sơ</span><span className="hidden sm:inline">Lưu Trữ & Hồ Sơ Văn Phòng (Enterprise Archives)</span>
              </h1>
              <p className="hero-more mt-1 text-xs sm:text-sm text-white/60">
                Tủ hồ sơ số hóa doanh nghiệp: Quản lý hồ sơ pháp lý, hợp đồng,
                chứng từ thuế, hồ sơ nhân sự với tiêu chuẩn bảo mật RBAC và thời
                hạn lưu trữ.
              </p>
            </div>

            <div className="hero-act w-full sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition-all motion-reduce:transition-none hover:bg-slate-200 active:scale-95 shadow-sm sm:w-auto md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Tiếp nhận hồ sơ mới</span>
              </button>
            </div>
          </div>

          {/* Metric Highlights (Monochrome / Slate Style) */}
          <div className="hero-stats mt-7 grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                <span className="sm:hidden">Tổng</span><span className="hidden sm:inline">Tổng hồ sơ số hóa</span>
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {totalCount}{" "}
                <span className="hero-more text-xs text-white/40">hồ sơ</span>
              </p>
              <span className="text-[10px] text-white/40">
                Theo bộ lọc hiện tại
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                <span className="sm:hidden">Bản cứng</span><span className="hidden sm:inline">Hồ sơ có bản cứng</span>
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {physicalBoxCount}{" "}
                <span className="hero-more text-xs text-white/40">tủ/hộp</span>
              </p>
              <span className="text-[10px] text-white/40">
                Đối chiếu lưu kho vật lý
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                <span className="sm:hidden">Tuyệt mật</span><span className="hidden sm:inline">Hồ sơ Tuyệt mật</span>
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {confidentialCount}{" "}
                <span className="hero-more text-xs text-white/40">bản ghi</span>
              </p>
              <span className="text-[10px] text-white/40">
                Chỉ Admin & Ban Lãnh đạo
              </span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-xs">
              <span className="text-[11px] font-medium text-white/50 uppercase tracking-wider">
                Đã xác nhận
              </span>
              <p className="mt-1 text-2xl font-light text-white">
                {signedRate}%{" "}
                <span className="hero-more text-xs text-white/40">
                  ({signedCount}/{totalCount})
                </span>
              </p>
              <span className="text-[10px] text-white/40">
                Xác thực chứng thư số
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="mx-auto max-w-6xl w-full px-4 py-3 space-y-3 sm:px-6 sm:py-6 sm:space-y-6">
        {/* Navigation Categories */}
        <div className="overflow-x-auto no-scrollbar pb-1">
          <Tabs
            items={categoryTabsWithCount}
            value={activeCategory}
            onChange={setActiveCategory}
            layoutId="records-category-tabs"
            variant="pill"
            className="sm:flex-wrap"
          />
        </div>

        {/* Toolbar Filter & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 w-full sm:max-w-md text-xs">
            <IconSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Tra cứu mã hồ sơ (HS-PL-...), tiêu đề..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 py-2 text-slate-800 placeholder-slate-400 focus:border-black focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:pb-0">
            <span className="shrink-0 text-xs text-slate-400 mr-1">Bảo mật:</span>
            {[
              { key: "all", label: "Tất cả" },
              { key: "public", label: "Công khai" },
              { key: "internal", label: "Nội bộ" },
              { key: "confidential", label: "Tuyệt mật" },
            ].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSecurityFilter(f.key)}
                className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                  securityFilter === f.key
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Records Archive List */}
        {isLoading ? (
          <ListSkeleton rows={4} variant="card" showAvatar={false} lines={3} />
        ) : isError ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">
              Không thể tải danh sách hồ sơ
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {getErrorMessage(error)}
            </p>
            <div>
              <button
                type="button"
                onClick={() => void refetch()}
                className="touch-target-row inline-flex items-center justify-center rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors motion-reduce:transition-none md:min-h-0"
              >
                Thử lại
              </button>
            </div>
          </div>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white">
            <EmptyState
              icon={<IconArchive className="h-10 w-10 text-slate-300" />}
              title={
                hasActiveFilter
                  ? "Không tìm thấy hồ sơ phù hợp"
                  : "Chưa có hồ sơ nào được lưu trữ"
              }
              description={
                hasActiveFilter
                  ? "Thử thay đổi từ khóa tìm kiếm, nhóm hồ sơ hoặc mức độ bảo mật."
                  : "Bấm \"Tiếp nhận hồ sơ mới\" để tạo hồ sơ đầu tiên cho không gian làm việc."
              }
              action={
                hasActiveFilter
                  ? {
                      label: "Xóa bộ lọc",
                      onClick: () => {
                        setActiveCategory("all");
                        setSecurityFilter("all");
                        setSearch("");
                      },
                    }
                  : {
                      label: "Tiếp nhận hồ sơ mới",
                      onClick: () => setShowCreateModal(true),
                    }
              }
            />
          </div>
        ) : (
          <div className="enter space-y-3">
            {list.map((r) => {
              const sec =
                SECURITY_CONFIG[r.security_level] ?? SECURITY_CONFIG.internal;
              const retentionLabel =
                RETENTION_LABELS[r.retention_period] ?? r.retention_period;
              const isSigningThis =
                signRecord.isPending && signRecord.variables === r.id;

              return (
                <div
                  key={r.id}
                  onClick={() => setSelectedRecordId(r.id)}
                  className="group rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 transition-all motion-reduce:transition-none hover:border-slate-400 hover:shadow-xs cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 group-hover:text-black">
                        {r.record_code}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${sec.bg} ${sec.text}`}
                      >
                        {r.security_level === "confidential" && (
                          <IconLock className="w-2.5 h-2.5" />
                        )}
                        {sec.label}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        Bảo quản: {retentionLabel}
                      </span>
                      {r.has_digital_signature ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-700 font-medium">
                          <IconCheck className="w-3 h-3 text-slate-900" />
                          Đã xác nhận
                        </span>
                      ) : (
                        <span className="rounded-md border border-slate-200 px-2 py-0.5 text-[10px] text-slate-500">
                          Chưa xác nhận
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 group-hover:text-black break-words">
                      {r.title}
                    </h3>

                    {r.description && (
                      <p className="text-xs text-slate-500 line-clamp-1">
                        {r.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                      {r.department && (
                        <span>
                          Đơn vị lưu trữ:{" "}
                          <strong className="text-slate-700 font-normal">
                            {r.department}
                          </strong>
                        </span>
                      )}
                      {r.file_name && (
                        <span className="break-all">
                          Tệp:{" "}
                          <strong className="text-slate-700 font-mono font-normal">
                            {r.file_name}
                          </strong>
                        </span>
                      )}
                      {r.box_number && (
                        <span>
                          Vị trí bản cứng:{" "}
                          <strong className="text-slate-700 font-normal">
                            {r.box_number}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
                    <div className="text-left md:text-right">
                      <span className="text-[10px] text-slate-400 block">
                        Ngày lưu kho
                      </span>
                      <span className="text-xs font-medium text-slate-700">
                        {formatDate(r.created_at)}
                      </span>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!r.has_digital_signature && (
                        <button
                          type="button"
                          disabled={isSigningThis}
                          onClick={() => handleSign(r)}
                          className="touch-target-row rounded-xl bg-black px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none shadow-2xs md:min-h-0"
                        >
                          {isSigningThis ? "Đang xác nhận..." : "Xác nhận"}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setSelectedRecordId(r.id)}
                        className="touch-target-row rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors motion-reduce:transition-none shadow-2xs md:min-h-0"
                      >
                        Chi tiết
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
                          className="touch-target inline-flex items-center justify-center p-1.5 text-slate-400 hover:text-black rounded-lg hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0"
                          title="Xóa hồ sơ"
                          aria-label="Xóa hồ sơ"
                        >
                          <IconTrash className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── RECORD DETAIL DRAWER ─────────────────────────────────────── */}
      <RecordDetailDrawer
        recordId={selectedRecordId}
        canDelete={canDelete}
        onClose={() => setSelectedRecordId(null)}
        onSign={handleSign}
        isSigning={signRecord.isPending}
        onRequestDelete={(rec) => setDeleteTarget(rec)}
      />

      {/* ── CREATE RECORD MODAL ──────────────────────────────────────── */}
      <CreateRecordModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
      />

      {/* ── DELETE CONFIRM MODAL ─────────────────────────────────────── */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => {
          if (!deleteRecord.isPending) setDeleteTarget(null);
        }}
        size="sm"
        title="Xác nhận xóa hồ sơ"
        description="Thao tác này sẽ xóa vĩnh viễn bản ghi hồ sơ khỏi hệ thống lưu trữ."
        footer={
          <>
            <button
              type="button"
              disabled={deleteRecord.isPending}
              onClick={() => setDeleteTarget(null)}
              className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={deleteRecord.isPending}
              onClick={handleConfirmDelete}
              className="touch-target-row rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
            >
              {deleteRecord.isPending ? "Đang xóa..." : "Xóa hồ sơ"}
            </button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-1.5 text-xs text-slate-600">
            <p>
              Mã hồ sơ:{" "}
              <strong className="font-mono text-slate-900">
                {deleteTarget.record_code}
              </strong>
            </p>
            <p className="font-medium text-slate-900">{deleteTarget.title}</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

// ── Record Detail Drawer ─────────────────────────────────────────────────────

function RecordDetailDrawer({
  recordId,
  canDelete,
  onClose,
  onSign,
  isSigning,
  onRequestDelete,
}: {
  recordId: string | null;
  canDelete: boolean;
  onClose: () => void;
  onSign: (record: OfficeRecord) => void;
  isSigning: boolean;
  onRequestDelete: (record: OfficeRecord) => void;
}) {
  const {
    data: record,
    isLoading,
    isError,
    error,
    refetch,
  } = useRecord(recordId ?? undefined);
  const { data: members } = useMembers(useActiveWorkspace((s) => s.id) ?? "");
  const nameOf = (id?: string | null) => members?.find((m) => m.user_id === id)?.display_name ?? "Người đã rời công ty";

  const sec = record
    ? (SECURITY_CONFIG[record.security_level] ?? SECURITY_CONFIG.internal)
    : null;

  return (
    <Drawer
      open={recordId !== null}
      onClose={onClose}
      side="right"
      size="lg"
      title={
        record ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{record.record_code}</span>
            {sec && (
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${sec.bg} ${sec.text}`}
              >
                {record.security_level === "confidential" && (
                  <IconLock className="w-2.5 h-2.5" />
                )}
                {sec.label}
              </span>
            )}
          </span>
        ) : (
          "Chi tiết hồ sơ lưu trữ"
        )
      }
      description={record ? CATEGORY_LABELS[record.category] ?? record.category : undefined}
      footer={
        record ? (
          <>
            {canDelete && (
              <button
                type="button"
                onClick={() => onRequestDelete(record)}
                className="touch-target-row mr-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
              >
                <IconTrash className="h-3.5 w-3.5" />
                <span>Xóa hồ sơ</span>
              </button>
            )}
            {!record.has_digital_signature && (
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onSign(record)}
                className="touch-target-row rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
              >
                {isSigning ? "Đang xác nhận..." : "Xác nhận hồ sơ"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="touch-target-row rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
            >
              Đóng
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Đóng
          </button>
        )
      }
    >
      {isLoading ? (
        <ListSkeleton rows={4} variant="row" showAvatar={false} lines={2} />
      ) : isError ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-3">
          <p className="text-xs font-semibold text-slate-900">
            Không thể tải thông tin hồ sơ
          </p>
          <p className="text-xs text-slate-500">{getErrorMessage(error)}</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
          >
            Thử lại
          </button>
        </div>
      ) : record ? (
        <div className="space-y-5">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {record.title}
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed whitespace-pre-line">
              {record.description || "Không có mô tả bổ sung."}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
            <DetailRow
              label="Phân loại hồ sơ"
              value={CATEGORY_LABELS[record.category] ?? record.category}
            />
            <DetailRow
              label="Thời hạn bảo quản"
              value={
                RETENTION_LABELS[record.retention_period] ??
                record.retention_period
              }
            />
            <DetailRow
              label="Phòng ban quản lý"
              value={record.department || "—"}
            />
            <DetailRow
              label="Vị trí bản cứng lưu kho"
              value={record.box_number || "Chỉ lưu bản số"}
              mono
            />
            {!record.file_id && (
              <DetailRow
                label="Tệp tài liệu"
                value={record.file_name ? `${record.file_name} (chưa tải tệp lên)` : "Chưa có tệp"}
              />
            )}
            <DetailRow label="Người tạo hồ sơ" value={members ? nameOf(record.created_by) : "…"} />
            <DetailRow
              label="Ngày tiếp nhận"
              value={formatDateTime(record.created_at)}
            />
            <DetailRow
              label="Ngày hết hạn lưu trữ"
              value={
                record.retention_period === "permanent"
                  ? "Không thời hạn"
                  : formatDate(record.expires_at)
              }
            />
          </div>

          {record.file_id && (
            <div className="text-xs">
              <span className="font-semibold text-slate-900">Tệp tài liệu</span>
              <Attachment id={record.file_id} />
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900">
                Trạng thái xác nhận
              </span>
              {record.has_digital_signature ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-0.5 text-[10px] font-semibold text-white">
                  <IconCheck className="h-3 w-3" />
                  Đã xác nhận
                </span>
              ) : (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                  Chưa xác nhận
                </span>
              )}
            </div>
            {record.has_digital_signature ? (
              <div className="space-y-1 pt-1 text-[11px] text-slate-500">
                <div>
                  Người xác nhận:{" "}
                  <span className="text-slate-800">
                    {members ? nameOf(record.signed_by) : "…"}
                  </span>
                </div>
                <div>
                  Thời gian xác nhận:{" "}
                  <span className="text-slate-800">
                    {formatDateTime(record.signed_at)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">
                Hồ sơ chưa được xác nhận. Bấm &ldquo;Xác nhận hồ sơ&rdquo;
                để ghi nhận bạn đã duyệt nội dung (chưa phải chữ ký số).
              </p>
            )}
          </div>
        </div>
      ) : null}
    </Drawer>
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
        className={`text-right text-slate-900 break-all ${
          mono ? "font-mono" : "font-medium"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// ── Modal Create Record ──────────────────────────────────────────────────────

function CreateRecordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const createRecord = useCreateRecord();

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<RecordCategory>("phap_ly");
  const [department, setDepartment] = useState("Hành chính & Văn thư");
  const [securityLevel, setSecurityLevel] = useState<SecurityLevel>("internal");
  const [retentionPeriod, setRetentionPeriod] =
    useState<RetentionPeriod>("5_years");
  const [file, setFile] = useState<File>();
  const [uploading, setUploading] = useState(false);
  const busy = uploading || createRecord.isPending;
  const [boxNumber, setBoxNumber] = useState("");
  const [description, setDescription] = useState("");

  const categoryId = useId();
  const titleId = useId();
  const departmentId = useId();
  const retentionId = useId();
  const securityId = useId();
  const boxId = useId();
  const fileNameId = useId();
  const descId = useId();
  const formId = useId();

  const resetForm = () => {
    setTitle("");
    setCategory("phap_ly");
    setDepartment("Hành chính & Văn thư");
    setSecurityLevel("internal");
    setRetentionPeriod("5_years");
    setFile(undefined);
    setBoxNumber("");
    setDescription("");
  };

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề hồ sơ");
      return;
    }

    let fileId: string | undefined;
    if (file) {
      setUploading(true);
      try {
        fileId = (await uploadFile(file)).id;
      } catch (err) {
        toast.error("Không thể tải tệp lên", { description: getErrorMessage(err) });
        return;
      } finally {
        setUploading(false);
      }
    }

    createRecord.mutate(
      {
        title: title.trim(),
        category,
        department: department.trim(),
        security_level: securityLevel,
        retention_period: retentionPeriod,
        file_name: file?.name ?? "",
        file_id: fileId,
        box_number: boxNumber.trim(),
        description: description.trim(),
      },
      {
        onSuccess: (created) => {
          toast.success("Đã lưu trữ hồ sơ thành công", { description: `Mã hồ sơ được cấp: ${created.record_code}` });
          resetForm();
          onClose();
        },
        onError: (err) => {
          toast.error("Không thể lưu trữ hồ sơ", { description: getErrorMessage(err) });
        },
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="lg"
      title="Tiếp nhận & Số Hóa Hồ Sơ Mới"
      description="Mã hồ sơ (HS-...) sẽ được máy chủ tự động cấp phát khi lưu trữ."
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className="touch-target-row rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors motion-reduce:transition-none md:min-h-0"
          >
            {uploading ? "Đang tải tệp..." : createRecord.isPending ? "Đang lưu..." : "Lưu trữ hồ sơ"}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label
            htmlFor={categoryId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Nhóm hồ sơ *
          </label>
          <select
            id={categoryId}
            value={category}
            onChange={(e) => setCategory(e.target.value as RecordCategory)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
          >
            <option value="phap_ly">Pháp lý & Thành lập</option>
            <option value="hop_dong">Hợp đồng & Đối tác</option>
            <option value="nhan_su">Nhân sự & Lao động</option>
            <option value="tai_chinh">Tài chính & Thuế</option>
            <option value="du_an">Kỹ thuật & Dự án</option>
          </select>
        </div>

        <div>
          <label
            htmlFor={titleId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Tiêu đề / Trích yếu nội dung hồ sơ *
          </label>
          <input
            id={titleId}
            type="text"
            placeholder="VD: Hợp đồng mua sắm trang thiết bị văn phòng..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={departmentId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Phòng ban quản trị
            </label>
            <input
              id={departmentId}
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor={retentionId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Thời hạn lưu trữ
            </label>
            <select
              id={retentionId}
              value={retentionPeriod}
              onChange={(e) =>
                setRetentionPeriod(e.target.value as RetentionPeriod)
              }
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            >
              <option value="1_year">1 năm</option>
              <option value="5_years">5 năm</option>
              <option value="10_years">10 năm</option>
              <option value="permanent">Vĩnh viễn (Không thời hạn)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={securityId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Mức độ bảo mật
            </label>
            <select
              id={securityId}
              value={securityLevel}
              onChange={(e) =>
                setSecurityLevel(e.target.value as SecurityLevel)
              }
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            >
              <option value="public">Công khai nội bộ</option>
              <option value="internal">Nội bộ phòng ban</option>
              <option value="confidential">Tuyệt mật (Chỉ Admin/Owner)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor={boxId}
              className="text-[11px] font-semibold text-slate-600 block mb-1"
            >
              Vị trí tủ lưu bản cứng
            </label>
            <input
              id={boxId}
              type="text"
              value={boxNumber}
              onChange={(e) => setBoxNumber(e.target.value)}
              placeholder="VD: Tủ HC-01 / Hộp 12"
              className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-slate-800 focus:border-black focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={fileNameId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Tệp tài liệu scan / văn bản số
          </label>
          <input
            id={fileNameId}
            key={open ? "open" : "closed"}
            type="file"
            onChange={(e) => setFile(e.target.files?.[0])}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-800 focus:border-black focus:outline-none file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold"
          />
        </div>

        <div>
          <label
            htmlFor={descId}
            className="text-[11px] font-semibold text-slate-600 block mb-1"
          >
            Ghi chú tóm tắt
          </label>
          <textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ghi chú về hiệu lực, điều khoản cần lưu ý..."
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-800 focus:border-black focus:outline-none resize-none"
          />
        </div>
      </form>
    </Modal>
  );
}
