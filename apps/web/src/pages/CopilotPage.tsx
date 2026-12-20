import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MotionConfig, motion } from "framer-motion";
import {
  COPILOT_MAX_MESSAGE_RUNES,
  isAssistantTrigger,
  parseSafeInlineMarkdown,
  useCopilotChat,
  useCopilotStatus,
} from "../lib/copilot";
import { IconCopilot, IconDocs, IconSparkles, IconArrowRight } from "../components/Icons";
import { EmptyState, ListSkeleton, useToast } from "../components/motion";

const SUGGESTIONS = [
  "Tóm tắt tài liệu hướng dẫn làm việc mới nhất",
  "Tìm quy định chấm công và nghỉ phép của công ty",
  "Chính sách bảo mật thông tin nội bộ gồm những gì?",
  "Tổng hợp các tài liệu kế hoạch và OKR hiện tại",
];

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

export function CopilotPage() {
  const toast = useToast();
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

  const [text, setText] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const seenIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }, [messages]);

  const triggered = isAssistantTrigger(text);
  const isAvailable = status?.available === true;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full w-full flex-col overflow-hidden bg-white">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-black text-white shadow-sm">
              <IconCopilot className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-semibold tracking-tight text-slate-900">
                Trợ lý AI Lạc
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                Hỏi đáp và tra cứu tài liệu trong không gian làm việc
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isAvailable && messages.length > 0 && (
              <button
                type="button"
                onClick={clear}
                disabled={isSending}
                className="touch-target-row rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-950 disabled:opacity-40 md:min-h-0"
              >
                Làm mới
              </button>
            )}
            <div className="hidden shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 sm:flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  statusLoading
                    ? "bg-slate-400 animate-pulse motion-reduce:animate-none"
                    : isAvailable
                      ? "bg-black"
                      : "bg-slate-300"
                }`}
              />
              <span>
                {statusLoading
                  ? "Đang kiểm tra…"
                  : isAvailable
                    ? "Sẵn sàng"
                    : "Chưa bật"}
              </span>
            </div>
          </div>
        </header>

        {/* Body */}
        {statusLoading ? (
          <div className="flex-1 overflow-y-auto bg-slate-50/50 p-4 md:p-6">
            <div className="mx-auto max-w-2xl">
              <ListSkeleton rows={4} variant="card" showAvatar={false} lines={2} />
            </div>
          </div>
        ) : statusError ? (
          <div className="flex flex-1 items-center justify-center bg-slate-50/50 p-4">
            <EmptyState
              icon={<IconCopilot className="h-11 w-11" />}
              title="Không kiểm tra được trạng thái Trợ lý AI"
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
          <div className="flex flex-1 items-center justify-center bg-slate-50/50 p-4">
            <EmptyState
              icon={<IconCopilot className="h-11 w-11" />}
              title="Trợ lý AI chưa được bật"
              description="Trợ lý AI chưa được bật trên máy chủ này, liên hệ quản trị viên"
            />
          </div>
        ) : (
          <>
            {/* Message list */}
            <div className="flex-1 space-y-3.5 overflow-y-auto bg-slate-50/50 p-3 sm:p-4 md:p-6">
              {messages.length === 0 && (
                <div className="mx-auto max-w-lg pt-2 sm:pt-6">
                  <EmptyState
                    compact
                    icon={
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-white shadow-sm">
                        <IconSparkles className="h-6 w-6" />
                      </div>
                    }
                    title="Tôi có thể giúp gì cho bạn hôm nay?"
                    description="Trợ lý AI Lạc tra cứu trực tiếp các tài liệu mà bạn có quyền xem trong không gian làm việc."
                  />

                  <div className="mt-2 flex flex-col gap-2">
                    <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Gợi ý câu hỏi nhanh
                    </p>
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={isSending}
                        onClick={() => sendMessage(s)}
                        className="lift press touch-target-row flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-400 hover:text-slate-950 disabled:opacity-40 motion-reduce:transition-none md:min-h-0"
                      >
                        <span className="min-w-0 break-words">{s}</span>
                        <IconArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) => {
                const mine = m.role === "user";
                const isNew = !seenIds.current.has(m.id);
                seenIds.current.add(m.id);

                return (
                  <motion.div
                    key={m.id}
                    initial={isNew ? { opacity: 0, y: 10, scale: 0.98 } : false}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className={`flex ${mine ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed sm:max-w-[70%] ${
                        mine
                          ? "rounded-tr-xs bg-slate-950 text-white shadow-sm"
                          : "rounded-tl-xs border border-slate-200 bg-white text-slate-900 shadow-sm"
                      }`}
                    >
                      {!mine && (
                        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                          <IconCopilot className="h-3 w-3" /> Trợ lý AI Lạc
                        </div>
                      )}

                      {mine ? (
                        <span className="whitespace-pre-wrap break-words">{m.content}</span>
                      ) : m.pending ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-400">
                          <Dot delay="0ms" />
                          <Dot delay="150ms" />
                          <Dot delay="300ms" />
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
                                    className="touch-target-row inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950 md:min-h-0"
                                  >
                                    <IconDocs className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                    <span className="max-w-[220px] truncate">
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
                  </motion.div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Input bar */}
            <form
              className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white p-3 safe-bottom md:px-6"
              onSubmit={(e) => {
                e.preventDefault();
                if (isSending) return;
                const v = text.trim();
                if (!v) return;
                setText("");
                sendMessage(v);
              }}
            >
              <div className="relative min-w-0 flex-1">
                <input
                  type="text"
                  maxLength={COPILOT_MAX_MESSAGE_RUNES}
                  className={`input-mobile-safe w-full rounded-full border bg-slate-50/80 px-4 py-2.5 text-slate-800 placeholder-slate-400 outline-none transition-all focus:bg-white focus:ring-2 focus:ring-slate-100 md:text-xs ${
                    triggered
                      ? "border-slate-900 focus:border-slate-900"
                      : "border-slate-200 focus:border-slate-400"
                  }`}
                  placeholder="Nhập câu hỏi về tài liệu trong workspace…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={!text.trim() || isSending}
                className="touch-target-row shrink-0 rounded-full bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-40 md:min-h-0"
              >
                {isSending ? "Đang gửi…" : "Gửi"}
              </button>
            </form>
          </>
        )}
      </div>
    </MotionConfig>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 motion-reduce:animate-none"
      style={{ animationDelay: delay }}
    />
  );
}
