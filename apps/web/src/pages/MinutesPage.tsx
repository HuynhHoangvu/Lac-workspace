import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { useState, useMemo } from "react";
import { toast } from "sonner";
import {
  IconMinutes,
  IconSearch,
  IconSparkles,
  IconZap,
  IconTrash,
  IconPlus,
  IconArrowRight,
} from "../components/Icons";
import { Modal } from "../components/motion";
import {
  useMinutes,
  useCreateMinute,
  useDeleteMinute,
  useGenerateAISummary,
  useToggleActionItem,
  type Minute,
  type TranscriptSegment,
} from "../lib/minutes";
import { useMeetings } from "../lib/meetings";
import { useActiveWorkspace } from "../lib/activeWorkspace";

export function MinutesPage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedMinute, setSelectedMinute] = useState<Minute | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Queries
  const { data: rawMinutesList, isLoading } = useMinutes(undefined, searchQuery || undefined);
  const minutesList = useMemo(() => rawMinutesList ?? [], [rawMinutesList]);
  const deleteMutation = useDeleteMinute();
  const generateAIMutation = useGenerateAISummary();

  // Filtered
  const filteredMinutes = useMemo(() => {
    if (!searchQuery.trim()) return minutesList;
    const q = searchQuery.toLowerCase();
    return minutesList.filter(
      (m) =>
        (m?.title || "").toLowerCase().includes(q) ||
        (m?.summary || "").toLowerCase().includes(q) ||
        (m?.meeting_title && m.meeting_title.toLowerCase().includes(q))
    );
  }, [minutesList, searchQuery]);

  const can = useCanManage();
  const handleDelete = async (id: string, title: string) => {
    if (!(await confirmDialog({ title: `Xoá biên bản "${title}"?`, confirmLabel: "Xoá", danger: true }))) return;
    try {
      await deleteMutation.mutateAsync(id);
      toast.success("Đã xóa biên bản cuộc họp thành công.");
      if (selectedMinute?.id === id) setSelectedMinute(null);
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể xóa biên bản.");
    }
  };

  const handleGenerateAI = async (id: string) => {
    try {
      const updated = await generateAIMutation.mutateAsync(id);
      toast.success("AI đã phân tích và cập nhật tóm tắt thành công!");
      if (selectedMinute?.id === id) setSelectedMinute(updated);
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể khởi tạo tóm tắt AI.");
    }
  };

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const s = sec % 60;
    if (mins === 0) return `${s} giây`;
    return `${mins} phút${s > 0 ? ` ${s}s` : ""}`;
  };

  return (
    <div className="enter flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav">
      {/* Hero Header */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-md sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-5xl">
          <div className="hero-top flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="hero-more flex items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium tracking-wide uppercase text-white/80">
                  Biên bản & AI Meeting Notes
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-light tracking-tight text-white">
                <span className="sm:hidden">Biên bản</span><span className="hidden sm:inline">Biên bản & Ghi chú Cuộc họp</span>
              </h1>
              <p className="hero-more mt-1 text-xs sm:text-sm text-white/60">
                Tự động ghi chép, chuyển giọng nói thành văn bản và trích xuất hành động thông minh bằng AI.
              </p>
            </div>

            <div className="hero-act w-full sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black shadow-sm transition-all motion-reduce:transition-none hover:bg-slate-200 active:scale-95 sm:w-auto md:min-h-0"
              >
                <IconPlus className="h-4 w-4" />
                <span>Tạo biên bản mới</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="mx-auto mt-3 w-full max-w-5xl sm:-mt-4 px-4 pb-10 sm:px-6 sm:pb-24">
        {/* Search Bar & Counter */}
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="hero-more flex items-center gap-2 pl-2">
            <span className="text-xs font-semibold text-slate-800">Tất cả biên bản cuộc họp</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              {filteredMinutes.length}
            </span>
          </div>

          <div className="flex w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5 transition-all motion-reduce:transition-none focus-within:border-black focus-within:bg-white sm:w-auto">
            <IconSearch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm theo tiêu đề, tóm tắt..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-mobile-safe min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400 sm:w-64 md:h-7"
            />
          </div>
        </div>

        {/* Minutes Grid */}
        <div className="mt-3 sm:mt-5">
          {isLoading ? (
            <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-400">
              Đang tải danh sách biên bản...
            </div>
          ) : filteredMinutes.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                <IconMinutes className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-700">Chưa có biên bản cuộc họp nào</p>
              <p className="mt-1 text-xs text-slate-400">
                Bấm vào "Tạo biên bản mới" để lưu trữ nội dung ghi chép hoặc tóm tắt từ cuộc họp.
              </p>
            </div>
          ) : (
            <div className="enter grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filteredMinutes.map((minute) => (
                <div
                  key={minute.id}
                  onClick={() => setSelectedMinute(minute)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-slate-300 hover:shadow-md cursor-pointer"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {formatDuration(minute.duration_seconds || 1800)}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {new Date(minute.created_at).toLocaleDateString("vi-VN", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })}
                      </span>
                    </div>

                    <h3 className="mt-3 text-sm font-semibold text-slate-900 group-hover:text-black line-clamp-1">
                      {minute.title}
                    </h3>

                    {minute.meeting_title && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Phòng họp: {minute.meeting_title}
                      </p>
                    )}

                    <p className="mt-2 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {minute.summary || minute.notes || "Chưa có tóm tắt nội dung."}
                    </p>

                    {/* Quick badges */}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {minute.action_items?.length ?? 0} việc cần làm
                      </span>
                      <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {minute.transcript?.length ?? 0} lượt thoại
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-black group-hover:translate-x-0.5 transition-transform">
                      Xem chi tiết & AI<IconArrowRight className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                    </span>

                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {can(minute.creator_id) && (
                        <button
                          type="button"
                          onClick={() => handleGenerateAI(minute.id)}
                          disabled={generateAIMutation.isPending}
                          title="Tạo lại tóm tắt bằng AI"
                          className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors motion-reduce:transition-none hover:bg-slate-100 hover:text-black md:min-h-0 md:min-w-0"
                        >
                          <IconZap className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {can(minute.creator_id) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(minute.id, minute.title)}
                          title="Xóa biên bản"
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

      {/* Modal: Minute Detail & AI Summary View */}
      {selectedMinute && (
        <MinuteDetailModal
          minute={selectedMinute}
          onClose={() => setSelectedMinute(null)}
          onGenerateAI={handleGenerateAI}
          isGenerating={generateAIMutation.isPending}
        />
      )}

      {/* Modal: Create Minute */}
      {isCreateOpen && (
        <CreateMinuteModal
          workspaceId={ws}
          onClose={() => setIsCreateOpen(false)}
          onSuccess={(m) => {
            setIsCreateOpen(false);
            setSelectedMinute(m);
          }}
        />
      )}
    </div>
  );
}

// ── Detail & AI Modal ──────────────────────────────────────────────────────

function MinuteDetailModal({
  minute,
  onClose,
  onGenerateAI,
  isGenerating,
}: {
  minute: Minute;
  onClose: () => void;
  onGenerateAI: (id: string) => void;
  isGenerating: boolean;
}) {
  const [activeTab, setActiveTab] = useState<"ai" | "transcript" | "notes">("ai");
  const toggleActionMutation = useToggleActionItem();

  const handleToggle = async (itemId: string, current: boolean) => {
    try {
      await toggleActionMutation.mutateAsync({
        minuteId: minute.id,
        itemId,
        completed: !current,
      });
      // Update local state in minute
      const item = minute.action_items.find((x) => x.id === itemId);
      if (item) item.completed = !current;
      toast.success(!current ? "Đã đánh dấu hoàn thành việc!" : "Đã chuyển về chưa hoàn thành.");
    } catch {
      toast.error("Không thể cập nhật trạng thái việc.");
    }
  };

  const copySummary = () => {
    const text = `BIÊN BẢN CUỘC HỌP: ${minute.title}\n\n1. TÓM TẮT:\n${minute.summary}\n\n2. CÁC ĐIỂM CHÍNH:\n${minute.key_points.map((k) => `- ${k}`).join("\n")}\n\n3. VIỆC CẦN LÀM:\n${minute.action_items.map((a) => `[${a.completed ? "x" : " "}] ${a.task} (${a.assignee})`).join("\n")}`;
    navigator.clipboard.writeText(text);
    toast.success("Đã sao chép nội dung tóm tắt biên bản!");
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black px-2.5 py-0.5 text-[10px] font-semibold text-white">
            <IconSparkles className="h-3 w-3" />
            AI Meeting Notes
          </span>
          <span className="text-xs font-normal text-slate-400">
            {new Date(minute.created_at).toLocaleString("vi-VN")}
          </span>
        </span>
      }
      description={
        <span>
          <span className="block text-base font-bold text-slate-900">{minute.title}</span>
          {minute.meeting_title && (
            <span className="mt-0.5 block text-xs text-slate-500">Phòng họp: {minute.meeting_title}</span>
          )}
        </span>
      }
    >
      <div className="space-y-5">
        {/* Action pills & tabs */}
        <div className="flex flex-col gap-2.5 border-b border-slate-100 pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {[
              { id: "ai", label: "Tóm tắt AI & Việc cần làm" },
              { id: "transcript", label: `Văn bản thoại (${minute.transcript?.length ?? 0})` },
              { id: "notes", label: "Ghi chú họp" },
            ].map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setActiveTab(t.id as "ai" | "transcript" | "notes")}
                className={`touch-target-row shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                  activeTab === t.id
                    ? "bg-black text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onGenerateAI(minute.id)}
              disabled={isGenerating}
              className="touch-target-row inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors motion-reduce:transition-none hover:bg-slate-50 disabled:opacity-50 md:min-h-0"
            >
              <IconSparkles className="h-3.5 w-3.5" />
              <span>{isGenerating ? "AI đang tóm tắt..." : "Tạo lại bằng AI"}</span>
            </button>
            <button
              type="button"
              onClick={copySummary}
              className="touch-target-row rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors motion-reduce:transition-none hover:bg-slate-50 md:min-h-0"
            >
              Sao chép
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="space-y-6">
          {activeTab === "ai" ? (
            <div className="space-y-6">
              {/* Executive Summary */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-2">
                <div className="flex items-center gap-2">
                  <IconSparkles className="h-4 w-4 text-black" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Tóm tắt điều hành (Executive Summary)
                  </h3>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {minute.summary || "Chưa có tóm tắt. Bấm nút 'Tạo lại bằng AI' để kích hoạt."}
                </p>
              </div>

              {/* Key Discussion Points */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Các điểm chính thảo luận
                </h3>
                {minute.key_points && minute.key_points.length > 0 ? (
                  <div className="space-y-2">
                    {minute.key_points.map((point, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-3 rounded-xl border border-slate-100 bg-white p-3 shadow-2xs"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                          {i + 1}
                        </span>
                        <p className="text-xs text-slate-800 leading-relaxed">{point}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">Chưa có ghi nhận các điểm chính.</p>
                )}
              </div>

              {/* Action Items Checklist */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Kế hoạch hành động & Việc cần làm ({minute.action_items?.length ?? 0})
                  </h3>
                </div>

                {minute.action_items && minute.action_items.length > 0 ? (
                  <div className="space-y-2">
                    {minute.action_items.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => handleToggle(item.id, item.completed)}
                        className={`flex items-start justify-between gap-3 rounded-xl border p-3 cursor-pointer transition-all ${
                          item.completed
                            ? "border-slate-100 bg-slate-50/80 opacity-70"
                            : "border-slate-200 bg-white hover:border-slate-300 shadow-2xs"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={item.completed}
                            onChange={() => {}}
                            className="mt-0.5 rounded border-slate-300 text-black focus:ring-black cursor-pointer"
                          />
                          <div>
                            <p
                              className={`text-xs font-medium ${
                                item.completed ? "line-through text-slate-400" : "text-slate-800"
                              }`}
                            >
                              {item.task}
                            </p>
                            <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                              <span>Người nhận: <strong className="text-slate-700">{item.assignee}</strong></span>
                              {item.due_date && <span>• Hạn: {item.due_date.split("-").reverse().join("/")}</span>}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            item.completed
                              ? "bg-slate-200 text-slate-600"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          }`}
                        >
                          {item.completed ? "Đã xong" : "Đang thực hiện"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">Không có đầu việc cần làm nào.</p>
                )}
              </div>
            </div>
          ) : activeTab === "transcript" ? (
            /* Transcript Tab */
            <div className="space-y-4">
              {minute.transcript && minute.transcript.length > 0 ? (
                minute.transcript.map((seg, i) => (
                  <div key={i} className="flex items-start gap-3 text-xs">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 font-bold text-slate-700 text-[10px]">
                      {seg.speaker.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 rounded-2xl bg-slate-50 p-3 border border-slate-100 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-900">{seg.speaker}</span>
                        <span className="text-slate-400 font-mono">{seg.timestamp}</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{seg.text}</p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center text-xs text-slate-400">
                  Chưa có bản ghi văn bản cuộc thoại transcript cho phiên họp này.
                </div>
              )}
            </div>
          ) : (
            /* Notes Tab */
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Ghi chú họp bổ sung
              </h3>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                {minute.notes || "Chưa có ghi chú nào được lưu lại."}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── Create Minute Modal ────────────────────────────────────────────────────

function CreateMinuteModal({
  workspaceId,
  onClose,
  onSuccess,
}: {
  workspaceId: string;
  onClose: () => void;
  onSuccess: (m: Minute) => void;
}) {
  const { data: meetings = [] } = useMeetings(workspaceId);
  const [title, setTitle] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const [durationMins, setDurationMins] = useState(30);
  const [notes, setNotes] = useState("");
  const [rawTranscript, setRawTranscript] = useState("");

  const createMutation = useCreateMinute();

  const handleMeetingSelect = (id: string) => {
    setMeetingId(id);
    const found = meetings.find((m) => m.id === id);
    if (found && !title) {
      setTitle(`Biên bản: ${found.title}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Vui lòng nhập tiêu đề biên bản.");
      return;
    }

    // Parse raw transcript lines if entered
    const parsedTranscript: TranscriptSegment[] = [];
    if (rawTranscript.trim()) {
      const lines = rawTranscript.split("\n");
      for (const line of lines) {
        if (!line.trim()) continue;
        const parts = line.split(":");
        if (parts.length >= 2) {
          parsedTranscript.push({
            speaker: parts[0].trim(),
            timestamp: "00:00",
            text: parts.slice(1).join(":").trim(),
          });
        } else {
          parsedTranscript.push({
            speaker: "Thành viên",
            timestamp: "00:00",
            text: line.trim(),
          });
        }
      }
    }

    try {
      const created = await createMutation.mutateAsync({
        title: title.trim(),
        meeting_id: meetingId || undefined,
        duration_seconds: durationMins * 60,
        notes: notes.trim(),
        transcript: parsedTranscript,
      });
      toast.success("Đã tạo biên bản cuộc họp thành công!");
      onSuccess(created);
    } catch (err: unknown) {
      const e = err as { message?: string };
      toast.error(e?.message || "Không thể tạo biên bản.");
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Tạo biên bản cuộc họp mới"
      description="Lưu trữ ghi chú hoặc liên kết với phòng họp LiveKit"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Liên kết phòng họp (tuỳ chọn)
          </label>
          <select
            value={meetingId}
            onChange={(e) => handleMeetingSelect(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black focus:bg-white md:h-10"
          >
            <option value="">-- Cuộc họp độc lập / Chưa có phòng --</option>
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} ({new Date(m.created_at).toLocaleDateString("vi-VN")})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Tiêu đề biên bản *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Họp giao ban phòng Kỹ thuật..."
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black md:h-10"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Thời lượng cuộc họp (phút)
          </label>
          <input
            type="number"
            min={1}
            value={durationMins}
            onChange={(e) => setDurationMins(Number(e.target.value))}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-800 outline-none focus:border-black md:h-10"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Ghi chú nội dung chính
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ghi chú nhanh các quyết định quan trọng trong buổi họp..."
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-none focus:border-black"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
            Văn bản thoại Transcript (Dán theo định dạng Người nói: Nội dung)
          </label>
          <textarea
            rows={4}
            value={rawTranscript}
            onChange={(e) => setRawTranscript(e.target.value)}
            placeholder="Nguyễn Văn A: Bắt đầu cuộc họp nhé mọi người&#10;Trần Thị B: Em đã kiểm tra xong phần báo cáo..."
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-none focus:border-black font-mono"
          />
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
            disabled={createMutation.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createMutation.isPending ? "Đang tạo..." : "Lưu biên bản"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
