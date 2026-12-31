import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "../lib/auth";
import { isAdminRole, useMyRole } from "../lib/admin";
import {
  COPILOT_MAX_MESSAGE_RUNES,
  parseSafeInlineMarkdown,
  useCopilotChat,
  useCopilotStatus,
} from "../lib/copilot";
import { IconCopilot, IconDocs, IconShield, IconSparkles } from "./Icons";
import { EmptyState, ListSkeleton } from "./motion";
import { toast } from "sonner";

const QUICK_PROMPTS = [
  "Tóm tắt tài liệu mới nhất",
  "Quy định chấm công và nghỉ phép",
  "Quy trình phê duyệt nội bộ",
  "Chính sách bảo mật thông tin",
];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function SafeReplyText({ text }: { text: string }) {
  const segments = parseSafeInlineMarkdown(text);
  return (
    <span className="whitespace-pre-wrap break-words">
      {segments.map((seg, idx) => {
        if (seg.type === "bold") {
          return (
            <strong key={idx} className="font-semibold text-slate-950">
              {seg.value}
            </strong>
          );
        }
        if (seg.type === "code") {
          return (
            <code
              key={idx}
              className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800"
            >
              {seg.value}
            </code>
          );
        }
        return <span key={idx}>{seg.value}</span>;
      })}
    </span>
  );
}

export function CopilotBubble() {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState("");
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  const { me } = useAuth();
  const role = useMyRole();
  const isAdmin = isAdminRole(role);

  const {
    data: status,
    isLoading: statusLoading,
    isError: statusError,
    refetch: refetchStatus,
  } = useCopilotStatus();

  const { messages, sendMessage, retryMessage, isSending, clear } = useCopilotChat({
    onError: (info) => {
      toast.error(info.message);
    },
  });

  const isAvailable = status?.available === true;

  useEffect(() => {
    if (!isOpen) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    chatBottomRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }, [messages, isSending, isOpen]);

  const handleSend = (textToSend?: string) => {
    if (isSending || !isAvailable) return;
    const q = (textToSend ?? input).trim();
    if (!q) return;
    if (!textToSend) setInput("");
    sendMessage(q);
  };

  // The assistant page already is this chat; in Messenger the bubble would cover the Send button.
  if (pathname === "/copilot" || pathname === "/messenger") return null;

  return (
    <>
      {/* ── Floating Chat Bubble Button ───────────────────────────────────── */}
      <div className="fixed bottom-[calc(var(--mobile-tab-bar-height)+env(safe-area-inset-bottom,0px)+0.75rem)] right-4 z-40 md:bottom-6 md:right-6">
        <AnimatePresence>
          {!isOpen && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={() => setIsOpen(true)}
              title="Trợ lý AI Lạc"
              aria-label="Mở Trợ lý AI Lạc"
              className="touch-target group relative flex h-10 w-10 sm:h-12 sm:w-12 cursor-pointer items-center justify-center rounded-full border border-slate-700/70 bg-black text-white shadow-2xl transition-all duration-300 hover:scale-110 hover:shadow-slate-950/50 active:scale-95 motion-reduce:transition-none sm:h-13 sm:w-13"
            >
              <IconCopilot className="h-6 w-6" />

              {isAvailable && (
                <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
                  <span className="relative inline-flex h-3 w-3 rounded-full border-2 border-black bg-white" />
                </span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* ── Copilot Chat Modal Window ─────────────────────────────────────── */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-x-2 bottom-[calc(var(--mobile-tab-bar-height)+env(safe-area-inset-bottom,0px)+0.5rem)] z-50 flex h-[70dvh] max-h-[calc(100dvh-7rem)] origin-bottom-right flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xl sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[620px] sm:w-[420px] sm:max-h-[calc(100dvh-48px)]"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-slate-950 px-4 py-3 text-white sm:px-5 sm:py-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-white shadow-inner backdrop-blur-sm">
                  <IconCopilot className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-sm font-semibold tracking-tight text-white">
                      Trợ lý Lạc
                    </h2>
                    <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-2 py-0.5 text-[9px] font-medium text-slate-200">
                      {statusLoading
                        ? "Đang kiểm tra"
                        : isAvailable
                          ? "Sẵn sàng"
                          : "Chưa bật"}
                    </span>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-slate-400">
                    <IconShield className="h-3 w-3 shrink-0 text-slate-400" />
                    <span className="truncate">
                      {me?.display_name || "Nhân viên"} ·{" "}
                      {isAdmin ? "Quản trị viên" : "Nhân viên"}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isAvailable && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={clear}
                    disabled={isSending}
                    title="Làm mới hội thoại"
                    aria-label="Làm mới hội thoại"
                    className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 motion-reduce:transition-none md:min-h-0 md:min-w-0"
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Thu nhỏ"
                  aria-label="Thu nhỏ"
                  className="touch-target ml-1 flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white motion-reduce:transition-none md:min-h-0 md:min-w-0"
                >
                  <svg
                    className="h-4.5 w-4.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                  >
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Body */}
            {statusLoading ? (
              <div className="flex-1 overflow-y-auto bg-slate-50/60 p-4">
                <ListSkeleton rows={3} variant="compact" showAvatar={false} lines={2} />
              </div>
            ) : statusError ? (
              <div className="flex flex-1 items-center justify-center bg-slate-50/60 p-4">
                <EmptyState
                  compact
                  icon={<IconCopilot className="h-10 w-10" />}
                  title="Không kiểm tra được trạng thái"
                  description="Vui lòng thử kết nối lại với máy chủ."
                  action={{
                    label: "Thử lại",
                    onClick: () => {
                      void refetchStatus();
                    },
                  }}
                />
              </div>
            ) : !isAvailable ? (
              <div className="flex flex-1 items-center justify-center bg-slate-50/60 p-4">
                <EmptyState
                  compact
                  icon={<IconCopilot className="h-10 w-10" />}
                  title="Trợ lý AI chưa được bật"
                  description="Trợ lý AI chưa được bật trên máy chủ này, liên hệ quản trị viên"
                />
              </div>
            ) : (
              <>
                {/* Messages Area */}
                <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/60 p-4">
                  {messages.length === 0 && (
                    <EmptyState
                      compact
                      icon={
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-950 text-white shadow-sm">
                          <IconSparkles className="h-5 w-5" />
                        </div>
                      }
                      title={`Xin chào ${me?.display_name || "bạn"}!`}
                      description="Hỏi tôi về tài liệu, quy trình hoặc thông tin trong Workspace."
                    />
                  )}

                  {messages.map((m) => {
                    const mine = m.role === "user";
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-xs ${
                            mine
                              ? "rounded-tr-xs bg-slate-950 text-white"
                              : "rounded-tl-xs border border-slate-200/80 bg-white text-slate-900"
                          }`}
                        >
                          {mine ? (
                            <span className="whitespace-pre-wrap break-words">
                              {m.content}
                            </span>
                          ) : m.pending ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-400">
                              <span
                                className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none"
                                style={{ animationDelay: "0ms" }}
                              />
                              <span
                                className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none"
                                style={{ animationDelay: "150ms" }}
                              />
                              <span
                                className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none"
                                style={{ animationDelay: "300ms" }}
                              />
                              <span className="ml-1 text-[11px] italic">
                                đang trả lời…
                              </span>
                            </span>
                          ) : m.error ? (
                            <div className="space-y-2">
                              <p className="text-slate-700">{m.error}</p>
                              {m.canRetry && (
                                <button
                                  type="button"
                                  disabled={isSending}
                                  onClick={() => retryMessage(m.id)}
                                  className="press touch-target-row inline-flex items-center rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-900 transition-colors hover:border-slate-500 hover:bg-slate-100 disabled:opacity-40 md:min-h-0"
                                >
                                  Thử lại
                                </button>
                              )}
                            </div>
                          ) : (
                            <div>
                              <SafeReplyText text={m.content} />

                              {typeof m.toolCalls === "number" && m.toolCalls > 0 && (
                                <p className="mt-2 text-[11px] text-slate-400">
                                  Đã tra cứu {m.toolCalls} lần
                                </p>
                              )}

                              {m.sources && m.sources.length > 0 && (
                                <div className="mt-2.5 border-t border-slate-100 pt-2">
                                  <p className="mb-1.5 text-[11px] font-semibold text-slate-500">
                                    Nguồn
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {m.sources.map((src) => (
                                      <Link
                                        key={src.id}
                                        to={`/docs?doc=${encodeURIComponent(src.id)}`}
                                        onClick={() => setIsOpen(false)}
                                        className="touch-target-row inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950 md:min-h-0"
                                      >
                                        <IconDocs className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                        <span className="max-w-[180px] truncate">
                                          {src.title || "Tài liệu"}
                                        </span>
                                      </Link>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-slate-400">
                          {formatTime(m.createdAt)}
                        </span>
                      </div>
                    );
                  })}

                  <div ref={chatBottomRef} />
                </div>

                {/* Quick Prompts Bar */}
                <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2 no-scrollbar">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isSending}
                      onClick={() => handleSend(prompt)}
                      className="touch-target-row flex shrink-0 items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 motion-reduce:transition-none md:min-h-0"
                    >
                      <span>{prompt}</span>
                    </button>
                  ))}
                </div>

                {/* Input Footer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="flex items-center gap-2 border-t border-slate-200 bg-white p-3 safe-bottom"
                >
                  <input
                    type="text"
                    maxLength={COPILOT_MAX_MESSAGE_RUNES}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Hỏi về tài liệu trong workspace…"
                    className="input-mobile-safe min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-900 placeholder:text-slate-400 transition-all focus:border-slate-950 focus:bg-white focus:outline-hidden motion-reduce:transition-none md:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!input.trim() || isSending}
                    aria-label="Gửi"
                    className="touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white shadow-sm transition-all hover:bg-black active:scale-95 disabled:pointer-events-none disabled:opacity-30 motion-reduce:transition-none md:h-9 md:w-9 md:min-h-0 md:min-w-0"
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <path d="m5 12 14 0" />
                      <path d="m12 5 7 7-7 7" />
                    </svg>
                  </button>
                </form>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
