import { confirmDialog } from "../components/confirm";
import { toast } from "sonner";
import { useState, useId } from "react";
import { MotionConfig, motion } from "framer-motion";
import {
  Webinar,
  WebinarStatus,
  useAnswerQA,
  useAskQA,
  useCreatePoll,
  useCreateWebinar,
  useDeleteWebinar,
  useRegisterWebinar,
  useRegistrations,
  useSetWebinarStatus,
  useUpvoteQA,
  useVotePoll,
  useWebinar,
  useWebinarPolls,
  useWebinarQA,
  useWebinars,
} from "../lib/webinar";
import { Modal } from "../components/motion";
import { IconWebinar, IconRadio, IconMic, IconTrash, IconUsers, IconPlus, IconBack } from "../components/Icons";

const STATUS_CONFIG: Record<WebinarStatus, { label: string; bg: string; text: string; dot: string }> = {
  live: { label: "Đang diễn ra", bg: "bg-slate-900 text-white border-slate-700", text: "text-white", dot: "bg-white animate-pulse motion-reduce:animate-none" },
  scheduled: { label: "Sắp diễn ra", bg: "bg-slate-100 text-slate-800 border-slate-200", text: "text-slate-800", dot: "bg-black" },
  draft: { label: "Bản nháp", bg: "bg-slate-100 text-slate-700 border-slate-200", text: "text-slate-600", dot: "bg-slate-400" },
  ended: { label: "Đã kết thúc", bg: "bg-slate-100 text-slate-500 border-slate-200", text: "text-slate-500", dot: "bg-slate-400" },
};

export function WebinarPage() {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selectedWebinarId, setSelectedWebinarId] = useState<string | null>(null);
  const [registeringWebinar, setRegisteringWebinar] = useState<Webinar | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const { data: webinars, isLoading } = useWebinars({
    status: statusFilter === "all" ? undefined : statusFilter,
    search: search.trim() || undefined,
  });

  const deleteWebinar = useDeleteWebinar();

  // If a webinar is active in Live Stage view
  if (selectedWebinarId) {
    return (
      <LiveStageRoom
        webinarId={selectedWebinarId}
        onBack={() => setSelectedWebinarId(null)}
      />
    );
  }

  const totalCount = webinars?.length ?? 0;
  const liveCount = webinars?.filter((w) => w.status === "live").length ?? 0;
  const scheduledCount = webinars?.filter((w) => w.status === "scheduled").length ?? 0;
  const totalAttendees = webinars?.reduce((acc, w) => acc + (w.attendee_count || 0), 0) ?? 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full overflow-y-auto bg-slate-50/50 pb-10 safe-bottom-nav">
        {/* LẠC Curved Black Hero Header */}
        <div className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-black text-white px-4 pt-6 pb-7 sm:px-6 sm:pt-7 sm:pb-8 shadow-xl relative overflow-hidden">
          <div className="max-w-7xl mx-auto relative z-10">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                  <IconWebinar className="w-3.5 h-3.5 text-white shrink-0" />
                  <span>Sân khấu Trực tuyến & Hội thảo</span>
                </div>
                <h1 className="mt-3 text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-white">
                  Hội thảo Trực tuyến & Sự kiện LẠC
                </h1>
                <p className="mt-1.5 text-sm text-slate-300 max-w-2xl">
                  Tổ chức hội thảo quy mô lớn, phát sóng trực tiếp, khảo sát tương tác và hỏi đáp Q&A chuyên nghiệp.
                </p>
              </div>

              <div className="w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="touch-target-row w-full md:w-auto md:min-h-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black text-xs font-bold hover:bg-slate-100 transition-all shadow-md"
                >
                  <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>Tạo hội thảo mới</span>
                </button>
              </div>
            </div>

            {/* Metric Chips */}
            <div className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400">Đang Live</div>
                <div className="mt-1 text-2xl font-bold text-white">{liveCount}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400">Sắp diễn ra</div>
                <div className="mt-1 text-2xl font-bold text-slate-200">{scheduledCount}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400">Tổng người đăng ký</div>
                <div className="mt-1 text-2xl font-bold text-slate-100">{totalAttendees}</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
                <div className="text-[11px] font-medium text-slate-400">Tổng sự kiện</div>
                <div className="mt-1 text-2xl font-bold text-white">{totalCount}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Main Body */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-6 sm:mt-8">
          {/* Controls Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
              {[
                { id: "all", label: "Tất cả" },
                { id: "live", label: "Đang Live" },
                { id: "scheduled", label: "Sắp diễn ra" },
                { id: "ended", label: "Đã kết thúc" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`touch-target-row md:min-h-0 px-3.5 py-2 md:py-1.5 rounded-xl text-xs font-semibold shrink-0 whitespace-nowrap transition-all ${
                    statusFilter === tab.id
                      ? "bg-black text-white shadow-sm"
                      : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo chủ đề, diễn giả..."
                className="input-mobile-safe px-3.5 py-2.5 md:py-2 rounded-xl border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-black w-full md:w-64 shadow-sm"
              />
            </div>
          </div>

        {/* Webinars Grid */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-64 bg-white rounded-3xl border border-slate-200 animate-pulse" />
            ))
          ) : !webinars || webinars.length === 0 ? (
            <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-dashed border-slate-200 p-8">
              <IconWebinar className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-semibold text-slate-700">Chưa có hội thảo nào</p>
              <p className="text-xs text-slate-400 mt-1">Bấm "Tạo hội thảo mới" để lên lịch sự kiện đầu tiên.</p>
            </div>
          ) : (
            webinars.map((w) => {
              const cfg = STATUS_CONFIG[w.status];
              const startDate = new Date(w.scheduled_start);
              const formattedDate = startDate.toLocaleDateString("vi-VN", {
                weekday: "short",
                day: "numeric",
                month: "numeric",
                year: "numeric",
              });
              const formattedTime = startDate.toLocaleTimeString("vi-VN", {
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <motion.div
                  key={w.id}
                  whileHover={{ y: -3 }}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col group"
                >
                  {/* Top Cover / Header Stripe */}
                  <div className="h-28 bg-gradient-to-br from-slate-900 to-slate-800 p-4 relative flex flex-col justify-between text-white">
                    <div className="flex items-center justify-between">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border backdrop-blur-sm ${cfg.bg}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                        {cfg.label}
                      </span>
                      <span className="text-[11px] font-medium text-slate-300">
                        {formattedTime} · {formattedDate}
                      </span>
                    </div>

                    <div className="text-xs text-slate-300 truncate font-mono flex items-center gap-1.5">
                      {w.stream_url ? (
                        <>
                          <IconRadio className="w-3.5 h-3.5" />
                          <span>Sân khấu Live sẵn sàng</span>
                        </>
                      ) : (
                        <>
                          <IconMic className="w-3.5 h-3.5" />
                          <span>Phòng hội thảo</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Body */}
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 group-hover:text-black transition-colors line-clamp-2 leading-snug">
                        {w.title}
                      </h3>
                      {w.description && (
                        <p className="mt-1.5 text-xs text-slate-500 line-clamp-2 leading-relaxed">
                          {w.description}
                        </p>
                      )}
                    </div>

                    {/* Speaker Info */}
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className="w-8 h-8 shrink-0 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                          {w.speaker_name ? w.speaker_name.charAt(0).toUpperCase() : "S"}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-800 truncate">
                            {w.speaker_name || "Diễn giả khách mời"}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {w.speaker_title || "Chuyên gia"}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold text-slate-900">
                          {w.attendee_count} / {w.max_attendees}
                        </div>
                        <div className="text-[10px] text-slate-400">đã đăng ký</div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedWebinarId(w.id)}
                        className="touch-target-row md:min-h-0 flex-1 min-w-0 py-2 px-3 rounded-xl bg-black hover:bg-slate-800 text-white text-xs font-bold transition-all text-center shadow-sm inline-flex items-center justify-center gap-1.5"
                      >
                        {w.status === "live" && <span className="w-2 h-2 rounded-full bg-white animate-pulse motion-reduce:animate-none" />}
                        <span className="truncate">{w.status === "live" ? "Vào Sân khấu Live" : "Truy cập Phòng"}</span>
                      </button>

                      {w.status !== "ended" && (
                        <button
                          type="button"
                          onClick={() => setRegisteringWebinar(w)}
                          className="touch-target-row md:min-h-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-all"
                        >
                          Đăng ký
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog({ title: `Xoá hội thảo "${w.title}"?`, confirmLabel: "Xoá", danger: true })) {
                            deleteWebinar.mutate(w.id);
                          }
                        }}
                        className="touch-target md:min-h-0 md:min-w-0 p-2 rounded-xl border border-transparent hover:border-slate-200 text-slate-400 hover:text-black transition-all text-xs inline-flex items-center justify-center"
                        title="Xoá hội thảo"
                        aria-label="Xoá hội thảo"
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      </div>

      {/* Create Webinar Modal */}
      {showCreateModal && (
        <CreateWebinarModal onClose={() => setShowCreateModal(false)} />
      )}

      {/* Register Webinar Modal */}
      {registeringWebinar && (
        <RegisterWebinarModal
          webinar={registeringWebinar}
          onClose={() => setRegisteringWebinar(null)}
        />
      )}
    </div>
    </MotionConfig>
  );
}

// ── Live Stage Room ─────────────────────────────────────────────────────────

function LiveStageRoom({
  webinarId,
  onBack,
}: {
  webinarId: string;
  onBack: () => void;
}) {
  const { data: webinar, isLoading } = useWebinar(webinarId);
  const setStatus = useSetWebinarStatus();

  const [activeTab, setActiveTab] = useState<"qa" | "polls" | "attendees">("qa");

  if (isLoading || !webinar) {
    return (
      <div className="min-h-full flex items-center justify-center bg-slate-900 text-white">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
          <p className="mt-3 text-sm text-slate-400">Đang chuẩn bị sân khấu trực tuyến...</p>
        </div>
      </div>
    );
  }

  const isLive = webinar.status === "live";

  return (
    <div className="h-full overflow-y-auto lg:overflow-hidden bg-slate-950 text-white flex flex-col safe-bottom-nav">
      {/* Top Header Bar */}
      <header className="px-3 py-3 sm:px-6 sm:py-3.5 bg-black/80 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 backdrop-blur-md sticky top-0 z-20">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            className="touch-target-row md:min-h-0 shrink-0 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
          >
            <IconBack className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Quay lại
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-xs font-bold text-white truncate max-w-full sm:max-w-md">
                {webinar.title}
              </span>
              {isLive ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-black animate-pulse motion-reduce:animate-none" />
                  TRỰC TIẾP
                </span>
              ) : (
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-white/10 text-slate-300 text-[10px] font-bold">
                  {webinar.status === "scheduled" ? "SẮP DIỄN RA" : "ĐÃ KẾT THÚC"}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Diễn giả: {webinar.speaker_name || "Chuyên gia"} · {webinar.speaker_title || ""}
            </p>
          </div>
        </div>

        {/* Stage Host Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {!isLive && webinar.status !== "ended" && (
            <button
              type="button"
              onClick={() => setStatus.mutate({ id: webinar.id, status: "live" })}
              className="touch-target-row md:min-h-0 px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-200 text-black text-xs font-bold transition-all shadow-md flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-black animate-ping motion-reduce:animate-none" />
              Bắt đầu Live
            </button>
          )}

          {isLive && (
            <button
              type="button"
              onClick={() => setStatus.mutate({ id: webinar.id, status: "ended" })}
              className="touch-target-row md:min-h-0 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-white/20 transition-all"
            >
              Kết thúc Hội thảo
            </button>
          )}
        </div>
      </header>

      {/* Main Studio Area */}
      <div className="flex-1 flex flex-col lg:flex-row lg:overflow-hidden min-h-0">
        {/* Left: Video / Stage Canvas */}
        <div className="flex-1 p-4 sm:p-6 flex flex-col justify-center items-center bg-black relative">
          <div className="w-full max-w-4xl lg:aspect-video rounded-2xl sm:rounded-3xl bg-slate-900 border border-white/10 shadow-2xl relative overflow-hidden flex flex-col items-center justify-center p-6 sm:p-8 text-center">
            {/* Stage Visual Placeholder */}
            <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-full bg-slate-800 text-white font-bold text-2xl sm:text-3xl flex items-center justify-center shadow-xl border-4 border-white/10">
              {webinar.speaker_name ? (
                webinar.speaker_name.charAt(0).toUpperCase()
              ) : (
                <IconMic className="w-7 h-7 sm:w-8 sm:h-8 text-white" />
              )}
            </div>

            <h2 className="mt-4 text-base sm:text-xl font-bold text-white max-w-xl">
              {webinar.title}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Phát trực tiếp chất lượng cao qua giao thức bảo mật LẠC
            </p>

            <div className="mt-5 sm:mt-6 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-slate-300 border border-white/10">
                <IconUsers className="w-3.5 h-3.5" />
                <span>{webinar.attendee_count} Người xem trực tuyến</span>
              </span>
              <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-slate-300 border border-white/10">
                HD 1080p · Âm thanh vòm
              </span>
            </div>
          </div>
        </div>

        {/* Right: Interactive Sidebar (Q&A, Polls, Attendees) */}
        <div className="w-full lg:w-96 bg-slate-900 border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col lg:h-full">
          {/* Tab Headers */}
          <div className="no-scrollbar p-3 border-b border-white/10 flex items-center gap-1 overflow-x-auto">
            {[
              { id: "qa", label: "Hỏi đáp Q&A" },
              { id: "polls", label: "Bình chọn Poll" },
              { id: "attendees", label: "Người tham dự" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`touch-target-row md:min-h-0 flex-1 shrink-0 whitespace-nowrap px-2.5 py-2 md:py-1.5 text-xs font-bold rounded-lg transition-all ${
                  activeTab === tab.id
                    ? "bg-white text-black shadow-sm"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab Contents */}
          <div className="flex-1 overflow-y-auto p-4">
            {activeTab === "qa" && <QASection webinarId={webinar.id} />}
            {activeTab === "polls" && <PollsSection webinarId={webinar.id} />}
            {activeTab === "attendees" && <AttendeesSection webinarId={webinar.id} />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Q&A Tab ─────────────────────────────────────────────────────────────────

function QASection({ webinarId }: { webinarId: string }) {
  const { data: qaList, isLoading } = useWebinarQA(webinarId);
  const askQA = useAskQA();
  const upvoteQA = useUpvoteQA();
  const answerQA = useAnswerQA();

  const [questionText, setQuestionText] = useState("");
  const [answeringQaId, setAnsweringQaId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState("");

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionText.trim()) return;
    askQA.mutate({ webinarId, question: questionText.trim() }, { onSuccess: () => setQuestionText("") });
  };

  const handleSendAnswer = (qaId: string) => {
    if (!answerText.trim()) return;
    answerQA.mutate(
      { qaId, webinarId, answer: answerText.trim() },
      {
        onSuccess: () => {
          setAnsweringQaId(null);
          setAnswerText("");
        },
      },
    );
  };

  return (
    <div className="space-y-4">
      {/* Ask Question Box */}
      <form onSubmit={handleAsk} className="space-y-2">
        <textarea
          rows={2}
          value={questionText}
          onChange={(e) => setQuestionText(e.target.value)}
          placeholder="Đặt câu hỏi cho diễn giả..."
          className="input-mobile-safe w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-white"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!questionText.trim() || askQA.isPending}
            className="touch-target-row md:min-h-0 px-3.5 py-2 md:py-1.5 rounded-lg bg-white text-black text-xs font-bold hover:bg-slate-200 transition-all disabled:opacity-50"
          >
            Gửi câu hỏi
          </button>
        </div>
      </form>

      {/* Questions List */}
      <div className="space-y-3 pt-2">
        {isLoading ? (
          <div className="h-20 bg-white/5 rounded-xl animate-pulse motion-reduce:animate-none" />
        ) : !qaList || qaList.length === 0 ? (
          <p className="text-xs text-slate-500 text-center italic py-6">
            Chưa có câu hỏi nào. Hãy là người đầu tiên đặt câu hỏi!
          </p>
        ) : (
          qaList.map((item) => (
            <div key={item.id} className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-slate-200 truncate">{item.user_name}</span>
                <button
                  type="button"
                  onClick={() => upvoteQA.mutate({ qaId: item.id, webinarId })}
                  className="touch-target-row md:min-h-0 shrink-0 inline-flex items-center gap-1 px-2.5 py-1 md:py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-white font-bold text-[10px]"
                >
                  ▲ {item.upvotes}
                </button>
              </div>

              <p className="text-xs text-slate-100 break-words">{item.question}</p>

              {item.is_answered ? (
                <div className="p-2.5 rounded-xl bg-white/10 border border-white/15 text-[11px] text-slate-200">
                  <span className="font-bold block text-[10px] uppercase text-slate-400">Phản hồi của diễn giả:</span>
                  {item.answer}
                </div>
              ) : (
                <div className="pt-1">
                  {answeringQaId === item.id ? (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        value={answerText}
                        onChange={(e) => setAnswerText(e.target.value)}
                        placeholder="Nhập câu trả lời..."
                        className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg bg-black border border-white/20 text-white"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAnsweringQaId(null)}
                          className="touch-target-row md:min-h-0 px-2.5 py-1 rounded text-xs text-slate-400"
                        >
                          Huỷ
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSendAnswer(item.id)}
                          className="touch-target-row md:min-h-0 px-3 py-1 rounded bg-white text-black text-xs font-bold"
                        >
                          Trả lời
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAnsweringQaId(item.id);
                        setAnswerText("");
                      }}
                      className="touch-target-row md:min-h-0 text-xs text-slate-300 hover:text-white font-semibold underline-offset-2 hover:underline"
                    >
                      <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                      Trả lời câu hỏi này
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ── Polls Tab ───────────────────────────────────────────────────────────────

function PollsSection({ webinarId }: { webinarId: string }) {
  const { data: polls, isLoading } = useWebinarPolls(webinarId);
  const createPoll = useCreatePoll();
  const votePoll = useVotePoll();

  const [showAddPoll, setShowAddPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [opt1, setOpt1] = useState("");
  const [opt2, setOpt2] = useState("");

  const handleCreatePoll = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pollQuestion.trim() || !opt1.trim() || !opt2.trim()) return;
    createPoll.mutate(
      {
        webinarId,
        question: pollQuestion.trim(),
        options: [opt1.trim(), opt2.trim()],
      },
      {
        onSuccess: () => {
          setShowAddPoll(false);
          setPollQuestion("");
          setOpt1("");
          setOpt2("");
        },
      }
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Khảo sát ý kiến</span>
        <button
          type="button"
          onClick={() => setShowAddPoll(!showAddPoll)}
          className="touch-target-row md:min-h-0 text-xs font-semibold text-slate-200 hover:text-white"
        >
          {showAddPoll ? "Đóng" : "Tạo cuộc bình chọn"}
        </button>
      </div>

      {showAddPoll && (
        <form onSubmit={handleCreatePoll} className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
          <input
            type="text"
            required
            value={pollQuestion}
            onChange={(e) => setPollQuestion(e.target.value)}
            placeholder="Câu hỏi bình chọn..."
            className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg bg-black border border-white/20 text-white"
          />
          <input
            type="text"
            required
            value={opt1}
            onChange={(e) => setOpt1(e.target.value)}
            placeholder="Phương án 1..."
            className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg bg-black border border-white/20 text-white"
          />
          <input
            type="text"
            required
            value={opt2}
            onChange={(e) => setOpt2(e.target.value)}
            placeholder="Phương án 2..."
            className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg bg-black border border-white/20 text-white"
          />
          <button
            type="submit"
            disabled={createPoll.isPending}
            className="touch-target-row md:min-h-0 w-full py-2 md:py-1.5 rounded-lg bg-white text-black text-xs font-bold hover:bg-slate-200"
          >
            Đăng bình chọn
          </button>
        </form>
      )}

      {/* Polls List */}
      <div className="space-y-4">
        {isLoading ? (
          <div className="h-24 bg-white/5 rounded-xl animate-pulse motion-reduce:animate-none" />
        ) : !polls || polls.length === 0 ? (
          <p className="text-xs text-slate-500 text-center italic py-6">
            Chưa có cuộc bình chọn nào.
          </p>
        ) : (
          polls.map((p) => {
            const totalVotes = p.options.reduce((acc, o) => acc + (o.votes || 0), 0);
            return (
              <div key={p.id} className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                <h4 className="text-xs font-bold text-white">{p.question}</h4>
                <div className="space-y-2">
                  {p.options.map((opt) => {
                    const percent = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => votePoll.mutate({ pollId: p.id, webinarId, option_id: opt.id })}
                        className="touch-target-row md:min-h-0 w-full text-left p-2.5 rounded-xl bg-black/40 hover:bg-white/10 border border-white/10 transition-colors relative overflow-hidden group"
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-white/20 transition-all motion-reduce:transition-none"
                          style={{ width: `${percent}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-200 group-hover:text-white min-w-0 truncate">{opt.text}</span>
                          <span className="font-bold text-slate-300 shrink-0">{percent}% ({opt.votes})</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Attendees Tab ───────────────────────────────────────────────────────────

function AttendeesSection({ webinarId }: { webinarId: string }) {
  const { data: attendees, isLoading } = useRegistrations(webinarId);

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
        Danh sách đăng ký ({attendees?.length ?? 0})
      </div>

      {isLoading ? (
        <div className="h-20 bg-white/5 rounded-xl animate-pulse" />
      ) : !attendees || attendees.length === 0 ? (
        <p className="text-xs text-slate-500 text-center italic py-6">
          Chưa có người đăng ký nào.
        </p>
      ) : (
        <div className="space-y-2">
          {attendees.map((a) => (
            <div key={a.id} className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-slate-200">{a.name}</div>
                <div className="text-[10px] text-slate-400">{a.company || a.email}</div>
              </div>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${a.attended ? "bg-emerald-500/20 text-emerald-400" : "bg-white/10 text-slate-400"}`}>
                {a.attended ? "Đang xem" : "Đã đăng ký"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Create Webinar Modal ────────────────────────────────────────────────────

function CreateWebinarModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [speakerName, setSpeakerName] = useState("");
  const [speakerTitle, setSpeakerTitle] = useState("");
  const [scheduledStart, setScheduledStart] = useState("");
  const [scheduledEnd, setScheduledEnd] = useState("");
  const [maxAttendees, setMaxAttendees] = useState(500);

  const titleId = useId();
  const descId = useId();
  const speakerNameId = useId();
  const speakerTitleId = useId();
  const startId = useId();
  const endId = useId();
  const maxAttId = useId();

  const createWebinar = useCreateWebinar();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !scheduledStart) return;

    createWebinar.mutate(
      {
        title: title.trim(),
        description: description.trim(),
        speaker_name: speakerName.trim(),
        speaker_title: speakerTitle.trim(),
        scheduled_start: new Date(scheduledStart).toISOString(),
        scheduled_end: scheduledEnd ? new Date(scheduledEnd).toISOString() : new Date(new Date(scheduledStart).getTime() + 3600000).toISOString(),
        max_attendees: Number(maxAttendees),
      },
      {
        onSuccess: () => onClose(),
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Lên lịch hội thảo trực tuyến"
      description="Khởi tạo sự kiện Webinar với diễn giả và thời gian phát sóng dự kiến."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={titleId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Chủ đề hội thảo *
          </label>
          <input
            id={titleId}
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Định hướng chiến lược phát triển 2026"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div>
          <label htmlFor={descId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Mô tả nội dung
          </label>
          <textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tóm tắt nội dung sẽ trình bày..."
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={speakerNameId} className="block text-[11px] font-bold text-slate-500 mb-1">Diễn giả chính</label>
            <input
              id={speakerNameId}
              type="text"
              value={speakerName}
              onChange={(e) => setSpeakerName(e.target.value)}
              placeholder="VD: Nguyễn Văn An"
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
          <div>
            <label htmlFor={speakerTitleId} className="block text-[11px] font-bold text-slate-500 mb-1">Chức danh / Đơn vị</label>
            <input
              id={speakerTitleId}
              type="text"
              value={speakerTitle}
              onChange={(e) => setSpeakerTitle(e.target.value)}
              placeholder="VD: Giám đốc Chuyển đổi số"
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={startId} className="block text-[11px] font-bold text-slate-500 mb-1">Bắt đầu lúc *</label>
            <input
              id={startId}
              type="datetime-local"
              required
              value={scheduledStart}
              onChange={(e) => setScheduledStart(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
          <div>
            <label htmlFor={endId} className="block text-[11px] font-bold text-slate-500 mb-1">Kết thúc dự kiến</label>
            <input
              id={endId}
              type="datetime-local"
              value={scheduledEnd}
              onChange={(e) => setScheduledEnd(e.target.value)}
              className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
            />
          </div>
        </div>

        <div>
          <label htmlFor={maxAttId} className="block text-[11px] font-bold text-slate-500 mb-1">Giới hạn người tham dự</label>
          <input
            id={maxAttId}
            type="number"
            min="10"
            max="10000"
            value={maxAttendees}
            onChange={(e) => setMaxAttendees(Number(e.target.value))}
            className="input-mobile-safe w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-800"
          />
        </div>

        <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-4 py-2.5 md:py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createWebinar.isPending}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-5 py-2.5 md:py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all shadow-sm"
          >
            {createWebinar.isPending ? "Đang lưu..." : "Lên lịch sự kiện"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Register Webinar Modal ──────────────────────────────────────────────────

function RegisterWebinarModal({
  webinar,
  onClose,
}: {
  webinar: Webinar;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");

  const nameId = useId();
  const emailId = useId();
  const compId = useId();

  const register = useRegisterWebinar();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;

    register.mutate(
      {
        webinarId: webinar.id,
        name: name.trim(),
        email: email.trim(),
        company: company.trim(),
      },
      {
        onSuccess: () => {
          toast.success("Đã đăng ký hội thảo");
          onClose();
        },
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Đăng ký tham gia"
      description={webinar.title}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label htmlFor={nameId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Họ và tên *
          </label>
          <input
            id={nameId}
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Trần Minh Đức"
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div>
          <label htmlFor={emailId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Email liên hệ *
          </label>
          <input
            id={emailId}
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="VD: duc.tran@example.com"
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div>
          <label htmlFor={compId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tổ chức / Công ty
          </label>
          <input
            id={compId}
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="VD: Tập đoàn Alpha"
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-4 py-2.5 md:py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={register.isPending}
            className="touch-target-row md:min-h-0 w-full sm:w-auto px-5 py-2.5 md:py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all shadow-sm"
          >
            {register.isPending ? "Đang gửi..." : "Xác nhận đăng ký"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
