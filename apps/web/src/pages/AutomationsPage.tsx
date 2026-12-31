import { confirmDialog } from "../components/confirm";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, api } from "../lib/api";
import {
  useAutomation,
  useAutomations,
  useCreateAutomation,
  useDeleteAutomation,
  useDryRun,
  useRuns,
  useSetSteps,
  useTrigger,
  type DryRun,
  type Step,
  type TriggerType,
} from "../lib/automations";
import { AUTOMATION_TEMPLATES, SAMPLE_EVENT } from "../lib/automationTemplates";
import { IconChevronLeft, IconWorkflow, IconClock, IconZap, IconTrash, IconPlus } from "../components/Icons";

const ACTION_SAMPLES: Record<string, { label: string; sample: Record<string, unknown> }> = {
  send_message: { label: "Gửi tin nhắn", sample: { type: "send_message", conversation_id: "<id_hội_thoại>", content: "Thông báo từ Lạc: {{event.name}}" } },
  create_record: { label: "Tạo bản ghi Base", sample: { type: "create_record", table_id: "<id_bảng>", data: { "<id_trường>": "{{event.x}}" } } },
  create_document: { label: "Tạo tài liệu mới", sample: { type: "create_document", title: "Tài liệu tự động {{event.id}}" } },
  send_email: { label: "Gửi Email", sample: { type: "send_email", to: "dongnghiep@example.com", subject: "Cập nhật", body: "{{event.msg}}" } },
  call_webhook: { label: "Gọi Webhook", sample: { type: "call_webhook", url: "https://api.example.com/webhook", body: { deal: "{{event.name}}" } } },
};

export function AutomationsPage() {
  const { data: list, isLoading } = useAutomations();
  const create = useCreateAutomation();
  const del = useDeleteAutomation();
  const [sel, setSel] = useState<string>();
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<TriggerType>("webhook");
  const qc = useQueryClient();

  const fromTemplate = async (tplId: string) => {
    const tpl = AUTOMATION_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    try {
      const a = await create.mutateAsync({ name: tpl.name, trigger_type: tpl.trigger_type, trigger_config: tpl.trigger_config });
      await api(`/automations/${a.id}/steps`, { method: "PUT", body: JSON.stringify({ steps: tpl.steps }) });
      await qc.invalidateQueries({ queryKey: ["automation", a.id] });
      setSel(a.id);
      toast.success("Đã tạo từ mẫu. " + tpl.hint);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Tạo từ mẫu thất bại");
    }
  };

  // Only where the list stays on screen: on a phone this would undo the back button.
  useEffect(() => {
    if (!sel && list?.length && window.matchMedia("(min-width: 1152px)").matches) setSel(list[0].id);
  }, [list, sel]);

  return (
    <div className="flex h-full w-full overflow-hidden bg-slate-50/40">
      {/* Sidebar - danh sách quy trình */}
      <aside className={`flex h-full w-full flex-col border-r border-slate-200 bg-white wide:w-80 wide:shrink-0 ${sel ? "hidden wide:flex" : "flex"}`}>
        <div className="border-b border-slate-100 p-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-black text-white">
              <IconWorkflow className="h-4 w-4" />
            </span>
            <h1 className="text-sm font-semibold tracking-tight text-slate-900">Tự động hoá quy trình</h1>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Kích hoạt hành động tự động dựa trên sự kiện hoặc lịch trình.</p>
        </div>

        {/* Khung tạo mới */}
        <div className="border-b border-slate-100 bg-slate-50/50 p-3">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const cfg =
                trigger === "event"
                  ? { event_type: "record.created" }
                  : trigger === "schedule"
                    ? { every_minutes: 15 }
                    : {};
              create.mutate(
                { name: name.trim(), trigger_type: trigger, trigger_config: cfg },
                {
                  onSuccess: (a) => {
                    setSel(a.id);
                    setName("");
                    toast.success("Đã tạo quy trình mới");
                  },
                  onError: (err) => toast.error(err instanceof ApiError ? err.message : "Tạo thất bại"),
                },
              );
            }}
          >
            <input
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-800 placeholder-slate-400 outline-none transition-all focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
              placeholder="Tên quy trình mới..."
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <select
                className="input-mobile-safe flex-1 min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 md:py-1.5 text-slate-700 outline-none"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value as TriggerType)}
              >
                <option value="webhook">Kích hoạt Webhook</option>
                <option value="event">Sự kiện hệ thống</option>
                <option value="schedule">Lịch trình định kỳ</option>
              </select>
              <button
                type="submit"
                disabled={!name.trim() || create.isPending}
                className="touch-target-row md:min-h-0 shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 md:py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-50"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Tạo
              </button>
            </div>
          </form>
          <select
            aria-label="Bắt đầu từ mẫu có sẵn"
            className="input-mobile-safe mt-2 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 md:py-1.5 text-slate-700 outline-none"
            value=""
            disabled={create.isPending}
            onChange={(e) => void fromTemplate(e.target.value)}
          >
            <option value="">Hoặc bắt đầu từ mẫu có sẵn…</option>
            {AUTOMATION_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Danh sách quy trình */}
        <div className="enter flex-1 overflow-y-auto p-2 safe-bottom-nav">
          {isLoading && (
            <div className="space-y-2 p-2">
              <div className="skeleton skeleton-row w-full" />
              <div className="skeleton skeleton-row w-full" />
            </div>
          )}
          {list?.map((a) => (
            <div
              key={a.id}
              className={`group mb-1 flex items-center justify-between rounded-xl px-2.5 py-1.5 md:px-3 md:py-2.5 transition-colors ${
                a.id === sel ? "bg-slate-900 text-white shadow-sm" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <button
                type="button"
                className="touch-target-row md:min-h-0 flex min-w-0 flex-1 items-center gap-2 text-left"
                onClick={() => setSel(a.id)}
              >
                {a.status === "paused" ? (
                  <IconClock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <IconZap className={`w-3.5 h-3.5 shrink-0 ${a.id === sel ? "text-white" : "text-black"}`} />
                )}
                <span className="truncate text-xs font-medium">{a.name}</span>
              </button>
              <button
                type="button"
                title="Xóa quy trình"
                aria-label="Xóa quy trình"
                className={`touch-target md:min-h-0 md:min-w-0 ml-1 inline-flex shrink-0 items-center justify-center rounded p-1 text-xs opacity-100 transition-opacity hover:bg-slate-200/50 md:opacity-0 md:group-hover:opacity-100 ${
                  a.id === sel ? "text-white/80 hover:text-white" : "text-slate-400 hover:text-black"
                }`}
                onClick={async (e) => {
                  e.stopPropagation();
                  if (await confirmDialog({ title: `Xoá quy trình "${a.name}"?`, confirmLabel: "Xoá", danger: true })) {
                    del.mutate(a.id, {
                      onSuccess: () => {
                        toast.success("Đã xoá quy trình");
                        if (sel === a.id) setSel(undefined);
                      },
                    });
                  }
                }}
              >
                <IconTrash className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {list?.length === 0 && !isLoading && (
            <div className="p-6 text-center text-xs text-slate-400">Chưa có quy trình tự động nào.</div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <main className={`flex-1 overflow-y-auto bg-white ${!sel ? "hidden wide:flex" : "flex flex-col"}`}>
        {sel ? (
          <Editor key={sel} id={sel} onBack={() => setSel(undefined)} />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-6 text-center text-xs text-slate-400">
            Chọn một quy trình từ danh sách bên trái hoặc tạo quy trình mới.
          </div>
        )}
      </main>
    </div>
  );
}

function Editor({ id, onBack }: { id: string; onBack: () => void }) {
  const { data } = useAutomation(id);
  const save = useSetSteps(id);
  const trigger = useTrigger(id);
  const dry = useDryRun(id);
  const [dryResult, setDryResult] = useState<DryRun>();
  const { data: runs, isLoading: runsLoading } = useRuns(id);
  const [steps, setSteps] = useState<Step[]>([]);
  const [payload, setPayload] = useState('{\n  "stage": "won",\n  "name": "Acme Corp"\n}');

  // Sample data that looks like what this automation's event really sends.
  const eventType = data?.automation.trigger_config?.event_type as string | undefined;
  useEffect(() => {
    if (eventType && SAMPLE_EVENT[eventType]) setPayload(JSON.stringify(SAMPLE_EVENT[eventType], null, 2));
  }, [eventType]);
  const [activeTab, setActiveTab] = useState<"builder" | "test" | "runs">("builder");

  useEffect(() => {
    if (data?.steps) setSteps(data.steps);
  }, [data?.steps]);

  const setStep = (i: number, patch: Partial<Step>) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const triggerTypeLabels: Record<string, string> = {
    webhook: "Webhook ngoài",
    event: "Sự kiện hệ thống",
    schedule: "Lịch định kỳ",
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex shrink-0 flex-col gap-2.5 border-b border-slate-200 px-3 py-3 wide:flex-row wide:items-center wide:justify-between md:px-6">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="Quay lại danh sách"
            className="touch-target shrink-0 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 wide:hidden"
            onClick={onBack}
          >
            <IconChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-semibold tracking-tight text-slate-900 break-words">{data?.automation.name}</h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {triggerTypeLabels[data?.automation.trigger_type ?? ""] ?? data?.automation.trigger_type}
              </span>
              {data?.automation.trigger_type === "webhook" && (
                <code className="break-all rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-600">
                  POST /api/v1/automations/{id}/trigger
                </code>
              )}
            </div>
          </div>
        </div>

        {/* Tab switch */}
        <div className="no-scrollbar flex w-full overflow-x-auto rounded-xl bg-slate-100 p-1 wide:w-auto shrink-0">
          <button
            type="button"
            className={`touch-target-row md:min-h-0 flex-1 wide:flex-initial shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 md:py-1 text-xs font-medium transition-colors ${
              activeTab === "builder" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setActiveTab("builder")}
          >
            Cấu hình bước
          </button>
          <button
            type="button"
            className={`touch-target-row md:min-h-0 flex-1 wide:flex-initial shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 md:py-1 text-xs font-medium transition-colors ${
              activeTab === "test" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setActiveTab("test")}
          >
            Chạy thử
          </button>
          <button
            type="button"
            className={`touch-target-row md:min-h-0 flex-1 wide:flex-initial shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 md:py-1 text-xs font-medium transition-colors ${
              activeTab === "runs" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
            onClick={() => setActiveTab("runs")}
          >
            Lịch sử ({runs?.length ?? 0})
          </button>
        </div>
      </header>

      {/* Nội dung tab */}
      <div className="flex-1 overflow-y-auto p-4 md:p-8 safe-bottom-nav">
        <div className="mx-auto max-w-3xl">
          {activeTab === "builder" && (
            <div className="space-y-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Các bước xử lý (Steps)</h2>
                  <p className="text-xs text-slate-500">Chuỗi điều kiện và hành động thực thi tuần tự khi kích hoạt.</p>
                </div>
                <button
                  type="button"
                  className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-full bg-slate-900 px-4 py-2 md:py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95"
                  onClick={() => {
                    save.mutate(steps, {
                      onSuccess: () => toast.success("Đã lưu cấu hình các bước"),
                      onError: (e) => toast.error(e instanceof ApiError ? e.message : "Lưu thất bại"),
                    });
                  }}
                >
                  Lưu thay đổi
                </button>
              </div>

              <div className="space-y-3">
                {steps.map((st, i) => (
                  <div key={i} className="reveal-item rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                          {i + 1}
                        </span>
                        <select
                          className="input-mobile-safe w-full sm:w-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 md:py-1 font-medium text-slate-800 outline-none"
                          value={st.kind}
                          onChange={(e) => setStep(i, { kind: e.target.value as Step["kind"] })}
                        >
                          <option value="condition">Điều kiện (Condition)</option>
                          <option value="action">Hành động (Action)</option>
                        </select>
                        {st.kind === "action" && (
                          <select
                            className="input-mobile-safe w-full sm:w-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 md:py-1 text-slate-600 outline-none"
                            value=""
                            onChange={(e) => {
                              if (e.target.value && ACTION_SAMPLES[e.target.value]) {
                                setStep(i, { config: ACTION_SAMPLES[e.target.value].sample });
                              }
                            }}
                          >
                            <option value="">Chèn mẫu hành động…</option>
                            {Object.entries(ACTION_SAMPLES).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <button
                        type="button"
                        className="touch-target-row md:min-h-0 rounded px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 hover:text-black"
                        onClick={() => setSteps((s) => s.filter((_, j) => j !== i))}
                      >
                        Gỡ bỏ
                      </button>
                    </div>
                    <textarea
                      className="input-mobile-safe h-28 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-slate-800 outline-none transition-all focus:border-slate-500 focus:bg-white focus:ring-2 focus:ring-slate-100"
                      value={JSON.stringify(st.config, null, 2)}
                      onChange={(e) => {
                        try {
                          setStep(i, { config: JSON.parse(e.target.value) });
                        } catch {
                          /* người dùng đang gõ tiếp */
                        }
                      }}
                    />
                  </div>
                ))}

                {steps.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-400">
                    Chưa có bước thực thi nào. Thêm điều kiện hoặc hành động bên dưới.
                  </div>
                )}

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 pt-2">
                  <button
                    type="button"
                    className="touch-target-row md:min-h-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-95"
                    onClick={() =>
                      setSteps((s) => [
                        ...s,
                        { kind: "condition", config: { field: "event.stage", op: "eq", value: "won" } },
                      ])
                    }
                  >
                    <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                    Thêm điều kiện
                  </button>
                  <button
                    type="button"
                    className="touch-target-row md:min-h-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 active:scale-95"
                    onClick={() =>
                      setSteps((s) => [...s, { kind: "action", config: ACTION_SAMPLES.send_message.sample }])
                    }
                  >
                    <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                    Thêm hành động
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === "test" && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Kiểm tra & Chạy thử quy trình</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Sửa dữ liệu mẫu rồi bấm Chạy thử: xem từng bước sẽ làm gì, không gửi tin hay ghi dữ liệu nào. Dùng các bước đang soạn, kể cả khi chưa lưu.
              </p>
              <div className="mt-4 space-y-3">
                <textarea
                  className="input-mobile-safe h-36 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-slate-800 outline-none transition-all focus:border-slate-500 focus:bg-white focus:ring-2 focus:ring-slate-100"
                  value={payload}
                  onChange={(e) => setPayload(e.target.value)}
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={dry.isPending}
                  className="touch-target-row md:min-h-0 w-full sm:w-auto inline-flex items-center justify-center rounded-full bg-slate-900 px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-50"
                  onClick={() => {
                    let dataObj: object;
                    try {
                      dataObj = JSON.parse(payload);
                    } catch {
                      toast.error("Dữ liệu mẫu phải là JSON hợp lệ");
                      return;
                    }
                    dry.mutate(
                      { data: dataObj, steps },
                      {
                        onSuccess: setDryResult,
                        onError: (err) => toast.error(err instanceof ApiError ? err.message : "Chạy thử thất bại"),
                      },
                    );
                  }}
                >
                  Chạy thử (không gửi gì)
                </button>
                <button
                  type="button"
                  className="touch-target-row md:min-h-0 w-full sm:w-auto inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-5 py-2 text-xs font-semibold text-slate-800 shadow-sm transition-all hover:bg-slate-50 active:scale-95"
                  onClick={() => {
                    try {
                      const dataObj = JSON.parse(payload);
                      trigger.mutate(dataObj, {
                        onSuccess: () => {
                          toast.success("Đã kích hoạt chạy thử thành công");
                          setActiveTab("runs");
                        },
                        onError: (err) => toast.error(err instanceof ApiError ? err.message : "Chạy thử thất bại"),
                      });
                    } catch {
                      toast.error("Dữ liệu payload phải là định dạng JSON hợp lệ");
                    }
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <IconZap className="w-3.5 h-3.5" />
                    <span>Chạy thật với dữ liệu này</span>
                  </span>
                </button>
                </div>
                {dryResult && <DryRunView result={dryResult} />}
              </div>
            </div>
          )}

          {activeTab === "runs" && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Lịch sử thực thi</h2>
              <p className="mt-0.5 text-xs text-slate-500">Các phiên kích hoạt quy trình gần nhất.</p>
              <div className="enter mt-4 space-y-2.5">
                {runsLoading && (
                  <div className="space-y-2">
                    <div className="skeleton skeleton-row w-full" />
                    <div className="skeleton skeleton-row w-full" />
                  </div>
                )}
                {runs?.map((r) => {
                  const statusMap: Record<string, { label: string; tone: string }> = {
                    success: { label: "Thành công", tone: "bg-black text-white" },
                    failed: { label: "Thất bại", tone: "bg-slate-200 text-slate-900" },
                    skipped: { label: "Bỏ qua", tone: "bg-slate-100 text-slate-600" },
                    running: { label: "Đang chạy", tone: "bg-slate-100 text-slate-800 border border-slate-300" },
                  };
                  const meta = statusMap[r.status] ?? { label: r.status, tone: "bg-slate-100 text-slate-600" };
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.tone}`}>
                            {meta.label}
                          </span>
                          <span className="text-xs text-slate-500">
                            {new Date(r.started_at).toLocaleString("vi-VN")}
                          </span>
                        </div>
                      </div>
                      {r.error && <p className="mt-1.5 text-xs text-slate-900 font-medium break-words">Lỗi: {r.error}</p>}
                      {r.log != null && (
                        <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-slate-200">
                          {JSON.stringify(r.log, null, 2)}
                        </pre>
                      )}
                    </div>
                  );
                })}
                {runs?.length === 0 && !runsLoading && (
                  <div className="py-8 text-center text-xs text-slate-400">Chưa có lượt chạy nào.</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const DRY_LABEL: Record<DryRun["steps"][number]["result"], string> = {
  passed: "Điều kiện đạt",
  not_met: "Điều kiện không đạt, dừng tại đây",
  would_run: "Sẽ làm",
  error: "Lỗi",
};

function DryRunView({ result }: { result: DryRun }) {
  const head =
    result.status === "success"
      ? "Quy trình sẽ chạy hết các bước."
      : result.status === "skipped"
        ? "Quy trình sẽ dừng vì điều kiện không đạt."
        : "Quy trình sẽ lỗi ở bước dưới đây.";
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3" aria-live="polite">
      <p className="text-xs font-semibold text-slate-900">{head}</p>
      {result.steps.length === 0 && <p className="mt-1 text-xs text-slate-500">Chưa có bước nào.</p>}
      <ol className="mt-2 space-y-1.5">
        {result.steps.map((s) => (
          <li key={s.step} className="text-xs text-slate-700 break-words">
            <span className="font-medium">
              Bước {s.step + 1}. {DRY_LABEL[s.result]}
            </span>
            {s.detail && <span className="block whitespace-pre-wrap text-slate-500">{s.detail}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
