import { useEffect, useState, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  IconApproval,
  IconDocs,
  IconSearch,
  IconPlus,
  IconArrowRight,
} from "../components/Icons";
import { Modal } from "../components/motion";
import {
  useApprovalDefinitions,
  useApprovalRequests,
  useApprovalRequest,
  useCreateApprovalRequest,
  useApprovalAction,
  useChangeLeave,
  type ApprovalDefinition,
  type ApprovalRequest,
  type FormField,
} from "../lib/approval";
import { useAuth } from "../lib/auth";
import { useMyAccess } from "../lib/admin";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useMembers } from "../lib/workspaceAdmin";
import { TemplateEditor } from "../components/approval/TemplateEditor";
import { DelegationDialog } from "../components/approval/DelegationDialog";
import { ApprovalReport } from "../components/approval/ApprovalReport";

type TabType = "to_review" | "mine" | "templates" | "all" | "report";

export function ApprovalPage() {
  const { me } = useAuth();
  const [tab, setTab] = useState<TabType>("to_review");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals state
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const linked = useSearchParams()[0].get("request"); // a notification opened this request
  useEffect(() => {
    if (linked) setSelectedRequestId(linked);
  }, [linked]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedDefId, setSelectedDefId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ApprovalDefinition | "new" | null>(null);
  const [delegating, setDelegating] = useState(false);
  const { admin, reviewer } = useMyAccess();

  // Queries
  const { data: rawDefs, isLoading: defsLoading } = useApprovalDefinitions();
  const { data: rawReqs, isLoading: reqsLoading } = useApprovalRequests(
    tab === "templates" || tab === "report" ? "mine" : tab,
    statusFilter || undefined
  );
  const definitions = useMemo(() => rawDefs ?? [], [rawDefs]);
  const requests = useMemo(() => rawReqs ?? [], [rawReqs]);
  const { data: activeRequest, isLoading: activeReqLoading } = useApprovalRequest(selectedRequestId);

  // Action mutation
  const actionMutation = useApprovalAction();

  // Filter requests by search query
  const filteredRequests = useMemo(() => {
    if (!searchQuery.trim()) return requests;
    const q = searchQuery.toLowerCase();
    return requests.filter(
      (r) =>
        (r?.title || "").toLowerCase().includes(q) ||
        (r?.definition_name || "").toLowerCase().includes(q) ||
        (r?.applicant_name || "").toLowerCase().includes(q)
    );
  }, [requests, searchQuery]);

  // Counts
  const pendingToReviewCount = useMemo(() => {
    if (tab === "to_review") {
      return requests.filter((r) => r?.status === "pending").length;
    }
    return 0;
  }, [requests, tab]);

  const handleAction = async (id: string, action: "approve" | "reject" | "cancel", comment?: string) => {
    try {
      await actionMutation.mutateAsync({ id, action, comment });
      toast.success(
        action === "approve"
          ? "Đã phê duyệt yêu cầu thành công!"
          : action === "reject"
          ? "Đã từ chối yêu cầu."
          : "Đã hủy yêu cầu."
      );
      if (selectedRequestId === id && action !== "approve" && action !== "reject") {
        setSelectedRequestId(null);
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Có lỗi xảy ra khi xử lý yêu cầu.");
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav">
      {/* Hero Header */}
      <div className="rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-md sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-5xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase text-white/70">
                  <IconApproval className="h-3.5 w-3.5 shrink-0" />
                  Quy trình làm việc
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-light tracking-tight text-white">
                Quy trình Phê duyệt
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-white/60">
                Tạo đơn nghỉ phép, công tác, tạm ứng thanh toán và theo dõi tiến độ phê duyệt tức thì.
              </p>
            </div>

            <div className="w-full sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setDelegating(true)}
                className="touch-target-row mb-2 inline-flex w-full items-center justify-center rounded-full border border-white/30 px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/10 sm:mb-0 sm:mr-2 sm:w-auto md:min-h-0"
              >
                Nhờ duyệt thay
              </button>
              <button
                type="button"
                onClick={() => {
                  if (definitions.length > 0 && !selectedDefId) {
                    setSelectedDefId(definitions[0].id);
                  }
                  setIsCreateOpen(true);
                }}
                className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black shadow-sm transition-all motion-reduce:transition-none hover:bg-slate-200 active:scale-95 sm:w-auto md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Tạo yêu cầu mới</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="mx-auto -mt-4 w-full max-w-5xl px-4 pb-10 sm:px-6 sm:pb-20">
        {/* Navigation Tabs Bar */}
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setTab("to_review");
                setStatusFilter("");
              }}
              className={`touch-target-row relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                tab === "to_review"
                  ? "bg-black text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>Cần tôi duyệt</span>
              {pendingToReviewCount > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {pendingToReviewCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setTab("mine");
                setStatusFilter("");
              }}
              className={`touch-target-row flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                tab === "mine"
                  ? "bg-black text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>Đơn của tôi</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTab("templates");
              }}
              className={`touch-target-row flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                tab === "templates"
                  ? "bg-black text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>Mẫu quy trình</span>
            </button>

            {admin && <button
              type="button"
              onClick={() => {
                setTab("all");
                setStatusFilter("");
              }}
              className={`touch-target-row flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                tab === "all"
                  ? "bg-black text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>Tất cả</span>
            </button>}

            {reviewer && <button
              type="button"
              onClick={() => setTab("report")}
              className={`touch-target-row flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                tab === "report"
                  ? "bg-black text-white"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <span>Báo cáo</span>
            </button>}
          </div>

          {/* Search box */}
          {tab !== "templates" && tab !== "report" && (
            <div className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 transition-all motion-reduce:transition-none focus-within:border-black focus-within:bg-white sm:w-auto">
              <IconSearch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="text"
                placeholder="Tìm kiếm yêu cầu..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-mobile-safe min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400 sm:w-48 md:h-7"
              />
            </div>
          )}
        </div>

        {/* Status Filter Pills (when viewing requests) */}
        {tab !== "templates" && tab !== "report" && (
          <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:pb-0">
            {[
              { id: "", label: "Tất cả trạng thái" },
              { id: "pending", label: "Chờ duyệt" },
              { id: "approved", label: "Đã duyệt" },
              { id: "rejected", label: "Đã từ chối" },
              { id: "cancelled", label: "Đã hủy" },
            ].map((st) => (
              <button
                type="button"
                key={st.id}
                onClick={() => setStatusFilter(st.id)}
                className={`touch-target-row shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-all motion-reduce:transition-none md:min-h-0 ${
                  statusFilter === st.id
                    ? "bg-slate-900 text-white shadow-xs"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        )}

        {/* Tab 1, 2, 4: Requests List */}
        {tab === "report" ? (
          <ApprovalReport />
        ) : tab !== "templates" ? (
          <div className="mt-4">
            {reqsLoading ? (
              <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-400">
                Đang tải danh sách yêu cầu...
              </div>
            ) : filteredRequests.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                  <IconApproval className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-medium text-slate-700">
                  {tab === "to_review"
                    ? "Không có yêu cầu nào cần bạn duyệt"
                    : "Chưa có yêu cầu nào"}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {tab === "to_review"
                    ? "Các đơn từ các thành viên khác chuyển đến bạn sẽ xuất hiện tại đây."
                    : "Bấm nút \"Tạo yêu cầu mới\" để bắt đầu gửi đơn."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRequests.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => setSelectedRequestId(r.id)}
                    className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition-all hover:border-slate-300 hover:shadow-sm cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-800 group-hover:bg-black group-hover:text-white transition-colors">
                        <IconDocs className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {r.definition_name}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(r.created_at).toLocaleDateString("vi-VN", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-slate-900 group-hover:text-black">
                          {r.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Người tạo: <span className="font-medium text-slate-700">{r.applicant_name}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <StatusBadge status={r.status} />
                      {r.overdue && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">Quá hạn</span>}

                      {tab === "to_review" && r.can_act && (
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleAction(r.id, "approve")}
                            className="touch-target-row rounded-lg bg-black px-3 py-1.5 text-xs font-semibold text-white transition-all motion-reduce:transition-none hover:bg-slate-800 active:scale-95 md:min-h-0"
                          >
                            Duyệt
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction(r.id, "reject")}
                            className="touch-target-row rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 transition-all motion-reduce:transition-none hover:bg-red-50 active:scale-95 md:min-h-0"
                          >
                            Từ chối
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Tab 3: Templates Grid */
          <div className="mt-4">
            {admin && (
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="touch-target-row mb-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-black sm:w-auto md:min-h-0"
              >
                <IconPlus className="h-4 w-4" /> Tạo mẫu đơn
              </button>
            )}
            {defsLoading ? (
              <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-400">
                Đang tải danh sách mẫu quy trình...
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                {definitions.map((def) => (
                  <div
                    key={def.id}
                    onClick={() => {
                      setSelectedDefId(def.id);
                      setIsCreateOpen(true);
                    }}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-black hover:shadow-md cursor-pointer group"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800 group-hover:bg-black group-hover:text-white transition-colors">
                          <IconApproval className="h-5 w-5" />
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {def.group_name}
                          </span>
                          {admin && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setEditing(def); }}
                              className="touch-target rounded-full px-2 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-black md:min-h-0"
                            >
                              Sửa
                            </button>
                          )}
                        </span>
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-slate-900 group-hover:text-black">
                        {def.name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 line-clamp-2">
                        {def.description}
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between pt-3 border-t border-slate-100">
                      <span className="text-[11px] text-slate-400">
                        {def.form_schema?.length ?? 0} trường thông tin
                      </span>
                      <span className="text-xs font-semibold text-black group-hover:translate-x-0.5 transition-transform">
                        Tạo đơn<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: Create Approval Request */}
      {isCreateOpen && (
        <CreateRequestModal
          definitions={definitions}
          selectedDefId={selectedDefId}
          onSelectDef={setSelectedDefId}
          onClose={() => setIsCreateOpen(false)}
          onSuccess={(newReq) => {
            setIsCreateOpen(false);
            setSelectedRequestId(newReq.id);
          }}
        />
      )}

      {editing && <TemplateEditor template={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {delegating && <DelegationDialog onClose={() => setDelegating(false)} />}

      {/* Modal: Request Detail & Timeline */}
      {selectedRequestId && (
        <RequestDetailModal
          request={activeRequest}
          isLoading={activeReqLoading}
          currentUserId={me?.id}
          definition={definitions.find((d) => d.id === activeRequest?.definition_id)}
          onClose={() => setSelectedRequestId(null)}
          onAction={handleAction}
        />
      )}
    </div>
  );
}

// ── Components ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "approved":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Đã duyệt
        </span>
      );
    case "rejected":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
          Đã từ chối
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          Đã hủy
        </span>
      );
    case "pending":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
          Chờ duyệt
        </span>
      );
  }
}

// Modal: Create Request with Dynamic Schema Form
function CreateRequestModal({
  definitions,
  selectedDefId,
  onSelectDef,
  onClose,
  onSuccess,
}: {
  definitions: ApprovalDefinition[];
  selectedDefId: string | null;
  onSelectDef: (id: string) => void;
  onClose: () => void;
  onSuccess: (req: ApprovalRequest) => void;
}) {
  const currentDef = definitions.find((d) => d.id === selectedDefId) || definitions[0];
  const [title, setTitle] = useState(currentDef?.name || "");
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const createMutation = useCreateApprovalRequest();

  const handleDefChange = (id: string) => {
    onSelectDef(id);
    const def = definitions.find((d) => d.id === id);
    if (def) {
      setTitle(def.name);
      setFormData({});
    }
  };

  const handleFieldChange = (fieldId: string, val: unknown) => {
    setFormData((prev) => ({ ...prev, [fieldId]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentDef) return;

    // Validate required fields
    for (const f of currentDef.form_schema || []) {
      if (f.required && (formData[f.id] === undefined || formData[f.id] === "")) {
        toast.error(`Vui lòng điền trường "${f.label}"`);
        return;
      }
    }

    try {
      const res = await createMutation.mutateAsync({
        definition_id: currentDef.id,
        title: title.trim() || currentDef.name,
        form_data: formData,
      });
      toast.success("Đã gửi đơn phê duyệt thành công!");
      onSuccess(res);
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể tạo yêu cầu phê duyệt.");
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Khởi tạo yêu cầu phê duyệt"
      description="Điền thông tin chi tiết vào mẫu quy trình"
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Template Selector */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Chọn mẫu quy trình
          </label>
          <select
            value={currentDef?.id || ""}
            onChange={(e) => handleDefChange(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-800 outline-none focus:border-black focus:bg-white transition-all motion-reduce:transition-none md:h-10"
          >
            {definitions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.group_name})
              </option>
            ))}
          </select>
          {currentDef?.description && (
            <p className="mt-1 text-xs text-slate-500">{currentDef.description}</p>
          )}
        </div>

        {/* Title */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Tiêu đề đơn / Lý do chính *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Nghỉ phép năm 2 ngày..."
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
          />
        </div>

        {/* Dynamic Form Schema */}
        {currentDef?.form_schema && currentDef.form_schema.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Thông tin quy trình
            </p>
            {currentDef.form_schema.map((field) => (
              <FormFieldRenderer
                key={field.id}
                field={field}
                value={formData[field.id]}
                onChange={(val) => handleFieldChange(field.id, val)}
              />
            ))}
          </div>
        )}

        {/* Footer Submit */}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 transition-colors motion-reduce:transition-none hover:bg-slate-50 sm:w-auto md:min-h-0"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={createMutation.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createMutation.isPending ? "Đang gửi..." : "Gửi phê duyệt"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FormFieldRenderer({
  field,
  value,
  onChange,
}: {
  field: FormField;
  value: unknown;
  onChange: (val: unknown) => void;
}) {
  const strVal = String(value ?? "");

  return (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">
        {field.label} {field.required && <span className="text-red-500">*</span>}
      </label>

      {field.type === "textarea" ? (
        <textarea
          rows={3}
          required={field.required}
          placeholder={field.placeholder || ""}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none"
        />
      ) : field.type === "select" ? (
        <select
          required={field.required}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black focus:bg-white transition-all motion-reduce:transition-none md:h-10"
        >
          <option value="">-- Chọn một mục --</option>
          {field.options?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : field.type === "number" ? (
        <input
          type="number"
          required={field.required}
          placeholder={field.placeholder || ""}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
        />
      ) : field.type === "date" ? (
        <input
          type="date"
          required={field.required}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
        />
      ) : (
        <input
          type="text"
          required={field.required}
          placeholder={field.placeholder || ""}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
        />
      )}
    </div>
  );
}

/** Who decides each step, and where the request stands now. */
function StepProgress({ request }: { request: ApprovalRequest }) {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: members } = useMembers(wsId);
  const steps = request.step_approvers ?? [];
  if (!steps.length) return null;
  const nameOf = (id: string) => members?.find((m) => m.user_id === id)?.display_name ?? "…";
  return (
    <div>
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Các bước duyệt</h3>
      <ol className="space-y-1.5">
        {steps.map((people, i) => {
          const n = i + 1;
          const done = request.status === "approved" || n < request.current_step;
          const now = request.status === "pending" && n === request.current_step;
          return (
            <li key={i} className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs ${now ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-600"}`}>
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${done ? "bg-emerald-600 text-white" : now ? "bg-amber-500 text-white" : "bg-slate-200 text-slate-600"}`}>
                {done ? "✓" : n}
              </span>
              <span className="min-w-0 truncate">{people.map(nameOf).join(", ")}{request.step_modes?.[i] === "all" && " · tất cả cùng duyệt"}</span>
              {now && <span className="ml-auto shrink-0 font-semibold">Đang chờ</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Modal: Request Detail & Timeline
function RequestDetailModal({
  request,
  isLoading,
  currentUserId,
  definition,
  onClose,
  onAction,
}: {
  request?: ApprovalRequest;
  isLoading: boolean;
  currentUserId?: string;
  definition?: ApprovalDefinition;
  onClose: () => void;
  onAction: (id: string, action: "approve" | "reject" | "cancel", comment?: string) => void;
}) {
  const [comment, setComment] = useState("");
  const [changing, setChanging] = useState(false);

  if (isLoading || !request) {
    return (
      <Modal open onClose={onClose} title="Chi tiết yêu cầu" size="lg">
        <div className="py-8 text-center text-xs text-slate-500">
          Đang tải thông tin chi tiết...
        </div>
      </Modal>
    );
  }

  const isApplicant = request.applicant_id === currentUserId;
  const isPending = request.status === "pending";
  const today = new Date().toISOString().slice(0, 10);
  const leaveLive = definition?.kind === "leave" && isApplicant && request.status === "approved" && String(request.form_data.end_date ?? "") >= today;

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
            {request.definition_name}
          </span>
          <StatusBadge status={request.status} />
        </span>
      }
      description={
        <span>
          <span className="block font-semibold text-slate-900">{request.title}</span>
          <span>
            Người đề xuất: <span className="font-medium text-slate-800">{request.applicant_name}</span> •{" "}
            {new Date(request.created_at).toLocaleString("vi-VN")}
          </span>
        </span>
      }
      footer={
        leaveLive ? (
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => onAction(request.id, "cancel", comment)}
              className="touch-target-row w-full rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-100 sm:w-auto md:min-h-0"
            >
              Hủy đơn nghỉ đã duyệt
            </button>
            <button
              type="button"
              onClick={() => setChanging(true)}
              className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 sm:w-auto md:min-h-0"
            >
              Đổi ngày nghỉ
            </button>
          </div>
        ) : isPending ? (
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              {isApplicant && (
                <button
                  type="button"
                  onClick={() => onAction(request.id, "cancel", comment)}
                  className="touch-target-row w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors motion-reduce:transition-none hover:bg-white sm:w-auto md:min-h-0"
                >
                  Hủy đơn này
                </button>
              )}
            </div>

            {request.can_act && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => onAction(request.id, "reject", comment)}
                className="touch-target-row w-full rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-600 transition-colors motion-reduce:transition-none hover:bg-red-100 active:scale-95 sm:w-auto md:min-h-0"
              >
                Từ chối
              </button>
              <button
                type="button"
                onClick={() => onAction(request.id, "approve", comment)}
                className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 active:scale-95 sm:w-auto md:min-h-0"
              >
                Phê duyệt
              </button>
            </div>}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Form Data Fields */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Chi tiết biểu mẫu
          </h3>
          {request.form_data && Object.keys(request.form_data).length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-4 border border-slate-100">
              {Object.entries(request.form_data).map(([k, v]) => (
                <div key={k} className="p-2">
                  <p className="text-[11px] font-medium text-slate-400">
                    {definition?.form_schema.find((f) => f.id === k)?.label ?? k.replace(/_/g, " ")}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-800 break-words">
                    {String(v ?? "—")}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic">Không có dữ liệu bổ sung</p>
          )}
        </div>

        {isPending && request.due_at && (
          <p className={`rounded-xl px-3 py-2 text-xs ${request.overdue ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-600"}`}>
            {request.overdue ? "Đã quá hạn xử lý từ " : "Hạn xử lý bước này: "}
            {new Date(request.due_at).toLocaleString("vi-VN")}
          </p>
        )}

        <StepProgress request={request} />

        {/* Timeline */}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Lịch sử phê duyệt & Trao đổi
          </h3>
          <div className="space-y-4 relative before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
            {request.timeline && request.timeline.length > 0 ? (
              request.timeline.map((item) => (
                <div key={item.id} className="relative flex items-start gap-4 pl-1">
                  <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white border-2 border-black z-10">
                    <span className="h-1.5 w-1.5 rounded-full bg-black" />
                  </div>
                  <div className="min-w-0 flex-1 rounded-xl bg-slate-50 p-3 border border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                      <span className="font-semibold text-slate-800">
                        {item.action === "remind" || item.action === "escalate" ? "Hệ thống" : item.actor_name || item.actor_id}
                      </span>
                      <span className="text-slate-400">
                        {new Date(item.created_at).toLocaleString("vi-VN")}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 break-words">
                      {item.action === "submit"
                        ? "Đã nộp đơn phê duyệt"
                        : item.action === "approve"
                        ? "Đã phê duyệt đơn"
                        : item.action === "reject"
                        ? "Đã từ chối đơn"
                        : item.action === "cancel"
                        ? "Đã hủy đơn"
                        : item.action === "remind"
                        ? "Nhắc quá hạn xử lý"
                        : item.action === "escalate"
                        ? "Chuyển lên cấp trên của người duyệt"
                        : item.action === "change"
                        ? "Đổi ngày nghỉ"
                        : item.action}
                      {item.comment && ` • "${item.comment}"`}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="pl-6 text-xs text-slate-400">Chưa có lịch sử thao tác.</div>
            )}
          </div>
        </div>

        {/* Comment / Note Box (if pending) */}
        {isPending && (
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
              Ý kiến phản hồi / Lý do (tuỳ chọn)
            </label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Nhập ghi chú cho quyết định phê duyệt hoặc từ chối..."
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
            />
          </div>
        )}
      </div>
      {changing && <ChangeLeaveDialog request={request} onClose={() => setChanging(false)} />}
    </Modal>
  );
}

function ChangeLeaveDialog({ request, onClose }: { request: ApprovalRequest; onClose: () => void }) {
  const change = useChangeLeave();
  const [from, setFrom] = useState(String(request.form_data.start_date ?? ""));
  const [to, setTo] = useState(String(request.form_data.end_date ?? ""));
  const bad = !from || !to || to < from;
  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Đổi ngày nghỉ"
      description="Ngày mới cần được duyệt lại. Đơn cũ chỉ bị hủy khi đơn mới đã gửi được."
      footer={
        <>
          <button type="button" className="touch-target-row rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 md:min-h-0" onClick={onClose}>
            Đóng
          </button>
          <button
            type="button"
            disabled={bad || change.isPending}
            className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 md:min-h-0"
            onClick={() =>
              change.mutate(
                { id: request.id, start_date: from, end_date: to },
                {
                  onSuccess: () => { toast.success("Đã gửi đơn ngày mới, chờ duyệt."); onClose(); },
                  onError: (e) => toast.error((e as { message?: string }).message || "Không đổi được ngày nghỉ."),
                },
              )
            }
          >
            {change.isPending ? "Đang gửi…" : "Gửi đơn ngày mới"}
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-slate-600">
          Từ ngày
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-black" />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Đến ngày
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-black" />
        </label>
      </div>
    </Modal>
  );
}
