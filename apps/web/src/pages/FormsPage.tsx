import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import {
  IconForms,
  IconSearch,
  IconLink,
  IconEdit,
  IconTrash,
  IconX,
  IconStarFilled,
  IconPlus,
} from "../components/Icons";
import { Modal } from "../components/motion";
import {
  useForms,
  useCreateForm,
  useUpdateForm,
  useDeleteForm,
  useFormResponses,
  useFormStats,
  useSubmitFormResponse,
  useLinkFormBase,
  type Form,
  type FormResponse,
  type FormField,
  type FormFieldType,
  type FormSettings,
} from "../lib/forms";
import { useAuth } from "../lib/auth";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useBases, useTables } from "../lib/base";
import { ApiError } from "../lib/api";

type TabType = "all" | "published" | "draft" | "closed";

export function FormsPage() {
  const { me } = useAuth();
  const [tab, setTab] = useState<TabType>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals state
  const [builderForm, setBuilderForm] = useState<Form | null | "new">(null);
  const [fillForm, setFillForm] = useState<Form | null>(null);
  const [resultsForm, setResultsForm] = useState<Form | null>(null);

  // Queries
  const { data: rawForms, isLoading } = useForms(tab === "all" ? undefined : tab);
  const forms = useMemo(() => rawForms ?? [], [rawForms]);
  const deleteMutation = useDeleteForm();

  // Search filter
  const filteredForms = useMemo(() => {
    if (!searchQuery.trim()) return forms;
    const q = searchQuery.toLowerCase();
    return forms.filter(
      (f) =>
        (f?.title || "").toLowerCase().includes(q) ||
        (f?.description || "").toLowerCase().includes(q) ||
        (f?.creator_name && f.creator_name.toLowerCase().includes(q))
    );
  }, [forms, searchQuery]);

  const can = useCanManage();
  const handleDelete = async (id: string, title: string) => {
    if (!(await confirmDialog({ title: `Xoá biểu mẫu "${title}"?`, confirmLabel: "Xoá", danger: true }))) return;
    try {
      await deleteMutation.mutateAsync(id);
      toast.success("Đã xóa biểu mẫu thành công.");
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể xóa biểu mẫu.");
    }
  };

  const copyShareLink = (form: Form) => {
    const url = `${window.location.origin}/forms?formId=${form.id}`;
    navigator.clipboard.writeText(url);
    toast.success("Đã sao chép liên kết biểu mẫu vào bộ nhớ tạm!");
  };

  return (
    <div className="enter flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav">
      {/* Hero Header */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-md sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-5xl">
          <div className="hero-top flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="hero-more flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium tracking-wide uppercase text-white/70">
                  <IconForms className="h-3.5 w-3.5 shrink-0" />
                  Biểu mẫu & Khảo sát
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-light tracking-tight text-white">
                <span className="sm:hidden">Biểu mẫu</span><span className="hidden sm:inline">Biểu mẫu Trực tuyến</span>
              </h1>
              <p className="hero-more mt-1 text-xs sm:text-sm text-white/60">
                Tạo biểu mẫu khảo sát, thu thập ý kiến đóng góp và tổng hợp phân tích kết quả tự động.
              </p>
            </div>

            <div className="hero-act w-full sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setBuilderForm("new")}
                className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black shadow-sm transition-all motion-reduce:transition-none hover:bg-slate-200 active:scale-95 sm:w-auto md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Tạo biểu mẫu mới</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto mt-3 w-full max-w-5xl sm:-mt-4 px-4 pb-10 sm:px-6 sm:pb-24">
        {/* Navigation Tabs Bar */}
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto sm:w-auto">
            {[
              { id: "all", label: "Tất cả" },
              { id: "published", label: "Đang nhận" },
              { id: "draft", label: "Bản nháp" },
              { id: "closed", label: "Đã đóng" },
            ].map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setTab(t.id as TabType)}
                className={`touch-target-row flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 sm:px-4 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                  tab === t.id
                    ? "bg-black text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 transition-all motion-reduce:transition-none focus-within:border-black focus-within:bg-white sm:w-auto">
            <IconSearch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm kiếm biểu mẫu..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-mobile-safe min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400 sm:w-48 md:h-7"
            />
          </div>
        </div>

        {/* Forms Grid */}
        <div className="mt-3 sm:mt-5">
          {isLoading ? (
            <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-400">
              Đang tải danh sách biểu mẫu...
            </div>
          ) : filteredForms.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <IconForms className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">Chưa có biểu mẫu nào</p>
              <p className="mt-1 text-xs text-slate-400">
                Bấm vào nút "Tạo biểu mẫu mới" để tạo bài khảo sát hoặc đăng ký thông tin đầu tiên.
              </p>
            </div>
          ) : (
            <div className="enter grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredForms.map((form) => (
                <div
                  key={form.id}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-slate-300 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <FormStatusBadge status={form.status} />
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {form.response_count} câu trả lời
                      </span>
                    </div>

                    <h3 className="mt-3 text-sm font-semibold text-slate-900 line-clamp-1 group-hover:text-black">
                      {form.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 line-clamp-2">
                      {form.description || "Không có mô tả chi tiết."}
                    </p>

                    <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{form.schema?.length ?? 0} câu hỏi</span>
                      <span>•</span>
                      <span>{form.creator_name || "Ẩn danh"}</span>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="mt-5 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {form.status === "published" && (
                        <button
                          type="button"
                          onClick={() => setFillForm(form)}
                          className="touch-target-row rounded-lg bg-black px-3 py-1 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 md:min-h-0 md:px-2.5"
                        >
                          Điền mẫu
                        </button>
                      )}
                      {can(form.creator_id) && (
                        <button
                          type="button"
                          onClick={() => setResultsForm(form)}
                          className="touch-target-row rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 transition-colors motion-reduce:transition-none hover:bg-slate-50 md:min-h-0 md:px-2.5"
                        >
                          Kết quả
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => copyShareLink(form)}
                        title="Sao chép liên kết"
                        className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors motion-reduce:transition-none hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                      >
                        <IconLink className="w-3.5 h-3.5" />
                      </button>
                      {can(form.creator_id) && (
                        <button
                          type="button"
                          onClick={() => setBuilderForm(form)}
                          title="Chỉnh sửa"
                          className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors motion-reduce:transition-none hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                        >
                          <IconEdit className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {can(form.creator_id) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(form.id, form.title)}
                          title="Xóa"
                          className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors motion-reduce:transition-none hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                        >
                          <IconTrash className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal: Form Builder (Create / Edit) */}
      {builderForm && (
        <FormBuilderModal
          initialForm={builderForm === "new" ? null : builderForm}
          onClose={() => setBuilderForm(null)}
        />
      )}

      {/* Modal: Form Filler (Submit Response) */}
      {fillForm && (
        <FormFillerModal
          form={fillForm}
          currentUserName={me?.display_name}
          currentUserEmail={me?.email}
          onClose={() => setFillForm(null)}
        />
      )}

      {/* Modal: Form Results & Analytics */}
      {resultsForm && (
        <FormResultsModal
          form={resultsForm}
          onClose={() => setResultsForm(null)}
        />
      )}
    </div>
  );
}

// ── Status Badge ──────────────────────────────────────────────────────────

function FormStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "published":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Đang nhận phản hồi
        </span>
      );
    case "draft":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Bản nháp
        </span>
      );
    case "closed":
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          Đã đóng
        </span>
      );
  }
}

// ── Modal 1: Form Builder ──────────────────────────────────────────────────

function FormBuilderModal({
  initialForm,
  onClose,
}: {
  initialForm: Form | null;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialForm?.title || "");
  const [description, setDescription] = useState(initialForm?.description || "");
  const [status, setStatus] = useState<"draft" | "published" | "closed">(
    initialForm?.status || "published"
  );
  const [settings, setSettings] = useState<FormSettings>(
    initialForm?.settings || {
      is_public: false,
      allow_multiple: false,
      require_login: true,
      notify_on_submit: true,
      submit_button: "Gửi câu trả lời",
    }
  );
  const [schema, setSchema] = useState<FormField[]>(
    initialForm?.schema || [
      {
        id: "field_1",
        label: "Họ và tên của bạn",
        type: "text",
        required: true,
        placeholder: "Nhập câu trả lời...",
      },
    ]
  );

  const createMutation = useCreateForm();
  const updateMutation = useUpdateForm();

  const addField = (type: FormFieldType) => {
    const id = `field_${Date.now()}`;
    const newField: FormField = {
      id,
      label: type === "rating" ? "Đánh giá mức độ hài lòng (1-5 sao)" : "Câu hỏi mới",
      type,
      required: false,
      placeholder: "Nhập câu trả lời...",
      options:
        type === "single_choice" || type === "multiple_choice"
          ? ["Lựa chọn 1", "Lựa chọn 2"]
          : undefined,
    };
    setSchema((prev) => [...prev, newField]);
  };

  const removeField = (id: string) => {
    setSchema((prev) => prev.filter((f) => f.id !== id));
  };

  const updateField = (id: string, updates: Partial<FormField>) => {
    setSchema((prev) =>
      prev.map((f) => (f.id === id ? { ...f, ...updates } : f))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề biểu mẫu.");
      return;
    }

    try {
      if (initialForm) {
        await updateMutation.mutateAsync({
          id: initialForm.id,
          title,
          description,
          status,
          settings,
          schema,
        });
        toast.success("Đã cập nhật biểu mẫu thành công!");
      } else {
        await createMutation.mutateAsync({
          title,
          description,
          status,
          settings,
          schema,
        });
        toast.success("Đã tạo biểu mẫu mới thành công!");
      }
      onClose();
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể lưu biểu mẫu.");
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={initialForm ? "Chỉnh sửa biểu mẫu" : "Tạo biểu mẫu mới"}
      description="Thiết lập các trường câu hỏi và quy định nộp phản hồi"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Form Info */}
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Tiêu đề biểu mẫu *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Khảo sát nhu cầu đào tạo quý 4..."
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none md:h-10"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Mô tả hướng dẫn
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Giải thích mục đích biểu mẫu và hướng dẫn người điền..."
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Trạng thái nhận đơn</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as "draft" | "published" | "closed")}
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-black md:h-9"
              >
                <option value="published">Đang nhận phản hồi (Công khai)</option>
                <option value="draft">Bản nháp</option>
                <option value="closed">Đã đóng nhận đơn</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Chữ trên nút gửi</label>
              <input
                type="text"
                value={settings.submit_button || "Gửi câu trả lời"}
                onChange={(e) => setSettings((s) => ({ ...s, submit_button: e.target.value }))}
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-black md:h-9"
              />
            </div>
          </div>

          {/* Checkbox settings */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
            <label className="touch-target-row flex items-center gap-2 text-xs text-slate-700 cursor-pointer md:min-h-0">
              <input
                type="checkbox"
                checked={settings.require_login}
                onChange={(e) => setSettings((s) => ({ ...s, require_login: e.target.checked }))}
                className="rounded border-slate-300 text-black focus:ring-black"
              />
              <span>Bắt buộc đăng nhập để điền</span>
            </label>
            <label className="touch-target-row flex items-center gap-2 text-xs text-slate-700 cursor-pointer md:min-h-0">
              <input
                type="checkbox"
                checked={settings.allow_multiple}
                onChange={(e) => setSettings((s) => ({ ...s, allow_multiple: e.target.checked }))}
                className="rounded border-slate-300 text-black focus:ring-black"
              />
              <span>Cho phép nộp nhiều lần</span>
            </label>
            <label className="touch-target-row flex items-center gap-2 text-xs text-slate-700 cursor-pointer md:min-h-0">
              <input
                type="checkbox"
                checked={settings.notify_on_submit}
                onChange={(e) => setSettings((s) => ({ ...s, notify_on_submit: e.target.checked }))}
                className="rounded border-slate-300 text-black focus:ring-black"
              />
              <span>Báo thông báo khi có người nộp</span>
            </label>
          </div>
        </div>

        {/* Questions Builder */}
        <div className="pt-4 border-t border-slate-100">
          <div className="flex flex-col gap-2 mb-3 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Danh sách câu hỏi ({schema.length})
            </h3>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              <span className="shrink-0 text-[11px] text-slate-400">Thêm:</span>
              <button
                type="button"
                onClick={() => addField("text")}
                className="touch-target-row shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 md:min-h-0 md:px-2"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Văn bản
              </button>
              <button
                type="button"
                onClick={() => addField("single_choice")}
                className="touch-target-row shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 md:min-h-0 md:px-2"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                1 lựa chọn
              </button>
              <button
                type="button"
                onClick={() => addField("multiple_choice")}
                className="touch-target-row shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 md:min-h-0 md:px-2"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Nhiều lựa chọn
              </button>
              <button
                type="button"
                onClick={() => addField("rating")}
                className="touch-target-row shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 md:min-h-0 md:px-2"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Đánh giá sao
              </button>
              <button
                type="button"
                onClick={() => addField("date")}
                className="touch-target-row shrink-0 whitespace-nowrap rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 md:min-h-0 md:px-2"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Ngày
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {schema.map((field, idx) => (
              <div
                key={field.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-bold text-slate-400">#{idx + 1}</span>
                      <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {field.type === "single_choice"
                          ? "Một lựa chọn"
                          : field.type === "multiple_choice"
                          ? "Nhiều lựa chọn"
                          : field.type === "rating"
                          ? "Đánh giá 1-5"
                          : field.type === "textarea"
                          ? "Đoạn văn"
                          : field.type === "number"
                          ? "Số lượng"
                          : field.type === "date"
                          ? "Ngày tháng"
                          : "Văn bản ngắn"}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) => updateField(field.id, { label: e.target.value })}
                      placeholder="Nội dung câu hỏi..."
                      className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-black md:h-9"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:justify-end sm:pt-5">
                    <label className="touch-target-row flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer md:min-h-0">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) => updateField(field.id, { required: e.target.checked })}
                        className="rounded border-slate-300 text-black focus:ring-black"
                      />
                      <span>Bắt buộc</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => removeField(field.id)}
                      className="touch-target flex items-center justify-center rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                      title="Xóa câu hỏi này"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Options editor for choice types */}
                {(field.type === "single_choice" || field.type === "multiple_choice") && (
                  <div className="pl-3 sm:pl-4 border-l-2 border-slate-200 space-y-1.5">
                    <p className="text-[11px] font-medium text-slate-500">Các phương án lựa chọn:</p>
                    {field.options?.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">•</span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => {
                            const newOpts = [...(field.options || [])];
                            newOpts[optIdx] = e.target.value;
                            updateField(field.id, { options: newOpts });
                          }}
                          className="input-mobile-safe min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-black md:h-8"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const newOpts = field.options?.filter((_, i) => i !== optIdx);
                            updateField(field.id, { options: newOpts });
                          }}
                          className="touch-target flex shrink-0 items-center justify-center rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                        >
                          <IconX className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const newOpts = [...(field.options || []), `Lựa chọn ${(field.options?.length ?? 0) + 1}`];
                        updateField(field.id, { options: newOpts });
                      }}
                      className="touch-target-row text-[11px] font-semibold text-black hover:underline md:min-h-0"
                    >
                      <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                      Thêm phương án
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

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
            disabled={createMutation.isPending || updateMutation.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createMutation.isPending || updateMutation.isPending ? "Đang lưu..." : "Lưu biểu mẫu"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Modal 2: Form Filler (Submit Response) ─────────────────────────────────

function FormFillerModal({
  form,
  currentUserName,
  currentUserEmail,
  onClose,
}: {
  form: Form;
  currentUserName?: string;
  currentUserEmail?: string;
  onClose: () => void;
}) {
  const [name, setName] = useState(currentUserName || "");
  const [email, setEmail] = useState(currentUserEmail || "");
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const submitMutation = useSubmitFormResponse();

  const handleAnswerChange = (fieldId: string, val: unknown) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: val }));
  };

  const handleCheckboxToggle = (fieldId: string, option: string) => {
    const current = (answers[fieldId] as string[]) || [];
    if (current.includes(option)) {
      setAnswers((prev) => ({ ...prev, [fieldId]: current.filter((o) => o !== option) }));
    } else {
      setAnswers((prev) => ({ ...prev, [fieldId]: [...current, option] }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Check required fields
    for (const f of form.schema || []) {
      if (f.required && (answers[f.id] === undefined || answers[f.id] === "" || (Array.isArray(answers[f.id]) && (answers[f.id] as unknown[]).length === 0))) {
        toast.error(`Vui lòng trả lời câu hỏi: "${f.label}"`);
        return;
      }
    }

    try {
      await submitMutation.mutateAsync({
        formId: form.id,
        respondent_name: name,
        respondent_email: email,
        answers,
      });
      toast.success("Đã gửi câu trả lời thành công!");
      onClose();
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể gửi câu trả lời.");
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={form.title}
      description={form.description || "Điền biểu mẫu"}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Respondent identity if not pre-filled */}
        {!currentUserName && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Họ và tên của bạn</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nhập tên..."
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-black md:h-9"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email liên hệ</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-black md:h-9"
              />
            </div>
          </div>
        )}

        {/* Questions */}
        <div className="space-y-5">
          {form.schema.map((field, idx) => (
            <div key={field.id} className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-800">
                <span className="text-slate-400 font-normal mr-1">{idx + 1}.</span>
                {field.label} {field.required && <span className="text-red-500">*</span>}
              </label>

              {field.type === "textarea" ? (
                <textarea
                  rows={3}
                  placeholder={field.placeholder || ""}
                  value={String(answers[field.id] ?? "")}
                  onChange={(e) => handleAnswerChange(field.id, e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-none focus:border-black transition-all motion-reduce:transition-none"
                />
              ) : field.type === "single_choice" ? (
                <div className="space-y-2 pt-1">
                  {field.options?.map((opt) => (
                    <label
                      key={opt}
                      className="touch-target-row flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors motion-reduce:transition-none"
                    >
                      <input
                        type="radio"
                        name={field.id}
                        value={opt}
                        checked={answers[field.id] === opt}
                        onChange={() => handleAnswerChange(field.id, opt)}
                        className="text-black focus:ring-black"
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              ) : field.type === "multiple_choice" ? (
                <div className="space-y-2 pt-1">
                  {field.options?.map((opt) => {
                    const selected = ((answers[field.id] as string[]) || []).includes(opt);
                    return (
                      <label
                        key={opt}
                        className="touch-target-row flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors motion-reduce:transition-none"
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => handleCheckboxToggle(field.id, opt)}
                          className="rounded border-slate-300 text-black focus:ring-black"
                        />
                        <span>{opt}</span>
                      </label>
                    );
                  })}
                </div>
              ) : field.type === "rating" ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = Number(answers[field.id] ?? 0) >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => handleAnswerChange(field.id, star)}
                        className={`touch-target flex items-center justify-center rounded-xl border text-xs font-bold transition-all motion-reduce:transition-none md:h-9 md:w-9 md:min-h-0 md:min-w-0 ${
                          active
                            ? "border-black bg-black text-white shadow-sm"
                            : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                        }`}
                      >
                        <IconStarFilled className="w-3 h-3 mr-0.5 inline-block" />
                        <span>{star}</span>
                      </button>
                    );
                  })}
                </div>
              ) : field.type === "date" ? (
                <input
                  type="date"
                  value={String(answers[field.id] ?? "")}
                  onChange={(e) => handleAnswerChange(field.id, e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black md:h-10"
                />
              ) : field.type === "number" ? (
                <input
                  type="number"
                  value={String(answers[field.id] ?? "")}
                  onChange={(e) => handleAnswerChange(field.id, e.target.value)}
                  placeholder={field.placeholder || ""}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black md:h-10"
                />
              ) : (
                <input
                  type="text"
                  value={String(answers[field.id] ?? "")}
                  onChange={(e) => handleAnswerChange(field.id, e.target.value)}
                  placeholder={field.placeholder || ""}
                  className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black md:h-10"
                />
              )}
            </div>
          ))}
        </div>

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
            disabled={submitMutation.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-6 py-2.5 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {submitMutation.isPending
              ? "Đang gửi..."
              : form.settings.submit_button || "Gửi câu trả lời"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Modal 3: Form Results & Analytics ──────────────────────────────────────

function FormResultsModal({
  form,
  onClose,
}: {
  form: Form;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"summary" | "individual">("summary");
  const { data: stats, isLoading: statsLoading } = useFormStats(form.id);
  const { data: responses = [], isLoading: respsLoading } = useFormResponses(form.id);

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{form.title}</span>
          <FormStatusBadge status={form.status} />
        </span>
      }
      description={`Tổng cộng ${responses.length} câu trả lời đã ghi nhận.`}
    >
      <div className="space-y-4">
        <ResultsLinks form={form} responses={responses} />
        {/* Sub tabs */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveTab("summary")}
            className={`touch-target-row shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              activeTab === "summary"
                ? "bg-black text-white"
                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            Tổng quan biểu đồ ({stats?.fields.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("individual")}
            className={`touch-target-row shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              activeTab === "individual"
                ? "bg-black text-white"
                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
            }`}
          >
            Danh sách chi tiết ({responses.length})
          </button>
        </div>

        <div>
          {activeTab === "summary" ? (
            statsLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">Đang tổng hợp dữ liệu...</div>
            ) : !stats || stats.fields.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">Chưa có câu hỏi nào trong biểu mẫu.</div>
            ) : (
              <div className="space-y-5">
                {stats.fields.map((f, idx) => (
                  <div
                    key={f.field_id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-slate-800">
                        <span className="text-slate-400 mr-1.5">#{idx + 1}</span>
                        {f.label}
                      </h4>
                      <span className="text-[11px] text-slate-400">{f.total_answers} phản hồi</span>
                    </div>

                    {/* Breakdown by type */}
                    {f.option_counts && Object.keys(f.option_counts).length > 0 ? (
                      <div className="space-y-2 pt-1">
                        {Object.entries(f.option_counts).map(([opt, cnt]) => {
                          const pct = f.total_answers > 0 ? Math.round((cnt / f.total_answers) * 100) : 0;
                          return (
                            <div key={opt} className="space-y-1">
                              <div className="flex items-center justify-between text-xs text-slate-700">
                                <span>{opt}</span>
                                <span className="font-semibold text-slate-900">
                                  {cnt} ({pct}%)
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full bg-black rounded-full transition-all duration-500 motion-reduce:transition-none"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : f.average !== undefined ? (
                      <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="text-2xl font-bold text-black">{f.average.toFixed(1)}</span>
                        <div className="text-xs text-slate-500">
                          <p className="font-medium text-slate-800">Điểm trung bình</p>
                          <p>Trên tổng số {f.total_answers} lượt đánh giá</p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic">
                        Dạng câu hỏi văn bản tự do — xem chi tiết trong tab "Danh sách chi tiết".
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : (
            /* Tab 2: Individual responses list */
            respsLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">Đang tải phản hồi...</div>
            ) : responses.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">Chưa có ai gửi câu trả lời nào.</div>
            ) : (
              <div className="space-y-3">
                {responses.map((r, i) => (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black text-white text-[10px] font-bold">
                          {i + 1}
                        </span>
                        <span className="truncate font-semibold text-slate-800">{r.respondent_name}</span>
                        {r.respondent_email && (
                          <span className="truncate text-slate-400 text-[11px]">({r.respondent_email})</span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {new Date(r.created_at).toLocaleString("vi-VN")}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {Object.entries(r.answers).map(([k, v]) => (
                        <div key={k} className="p-2 rounded-xl bg-slate-50">
                          <p className="text-[10px] uppercase font-bold text-slate-400">{k}</p>
                          <p className="mt-0.5 text-slate-800 break-words font-medium">
                            {Array.isArray(v) ? v.join(", ") : String(v ?? "—")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </Modal>
  );
}

function csvCell(v: unknown): string {
  const s = Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Excel opens a UTF-8 CSV with a BOM correctly, Vietnamese included. */
function exportResponses(form: Form, responses: FormResponse[]) {
  const head = ["Thời gian", "Người trả lời", "Email", ...form.schema.map((f) => f.label)];
  const rows = responses.map((r) => [
    new Date(r.created_at).toLocaleString("vi-VN"),
    r.respondent_name,
    r.respondent_email,
    ...form.schema.map((f) => r.answers[f.id]),
  ]);
  const csv = "\uFEFF" + [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${form.title.replace(/[\\/:*?"<>|]/g, "_")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Export and "send responses into Base" for the form's owner. */
function ResultsLinks({ form, responses }: { form: Form; responses: FormResponse[] }) {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const [linked, setLinked] = useState(form.settings.base_table_id ?? "");
  const [baseId, setBaseId] = useState("");
  const [tableId, setTableId] = useState("");
  const { data: bases = [] } = useBases(ws);
  const { data: tables = [] } = useTables(baseId);
  const link = useLinkFormBase(form.id);
  const save = (id: string) =>
    link.mutate(id, {
      onSuccess: () => {
        setLinked(id);
        toast.success(id ? "Đã nối. Câu trả lời mới sẽ thành dòng trong bảng; cột còn thiếu đã được thêm." : "Đã bỏ nối với Base");
      },
      onError: (e) => toast.error(e instanceof ApiError ? e.message : "Không nối được bảng"),
    });
  const select = "input-mobile-safe min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 md:py-1.5 text-xs text-slate-700";
  const btn = "touch-target-row md:min-h-0 shrink-0 rounded-xl px-3.5 py-2 md:py-1.5 text-xs font-semibold disabled:opacity-50";

  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">
          {linked ? "Đang nối với một bảng Base: mỗi câu trả lời mới tự thành một dòng." : "Chưa nối với Base."}
        </p>
        <button
          type="button"
          disabled={responses.length === 0}
          onClick={() => exportResponses(form, responses)}
          className={`${btn} border border-slate-200 bg-white text-slate-800 hover:bg-slate-50`}
        >
          Xuất Excel (CSV)
        </button>
      </div>
      {linked ? (
        <button type="button" disabled={link.isPending} onClick={() => save("")} className={`${btn} border border-slate-200 bg-white text-slate-800`}>
          Bỏ nối
        </button>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <select aria-label="Chọn Base" className={select} value={baseId} onChange={(e) => { setBaseId(e.target.value); setTableId(""); }}>
            <option value="">Chọn Base…</option>
            {bases.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select aria-label="Chọn bảng" className={select} value={tableId} disabled={!baseId} onChange={(e) => setTableId(e.target.value)}>
            <option value="">Chọn bảng…</option>
            {tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button type="button" disabled={!tableId || link.isPending} onClick={() => save(tableId)} className={`${btn} bg-slate-900 text-white`}>
            Nối với Base
          </button>
        </div>
      )}
    </div>
  );
}
