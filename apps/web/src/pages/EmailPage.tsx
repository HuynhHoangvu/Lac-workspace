import { toast } from "sonner";
import { useState, useId } from "react";
import {
  EmailAttachment,
  EmailMessage,
  useDeleteEmail,
  useEmails,
  useMarkEmailRead,
  useMarkEmailStarred,
  useSendEmail,
} from "../lib/email";
import { uploadFile, formatFileSize } from "../lib/files";
import {
  IconChevronLeft,
  IconEmail,
  IconInbox,
  IconStar,
  IconStarFilled,
  IconSend,
  IconDraft,
  IconTrash,
  IconEdit,
  IconPaperclip,
  IconX,
} from "../components/Icons";
import { Modal } from "../components/motion";

type FolderKey = "inbox" | "starred" | "sent" | "drafts" | "trash";

const FOLDERS: { key: FolderKey; label: string; iconComponent: React.ComponentType<{ className?: string }> }[] = [
  { key: "inbox", label: "Hộp thư đến", iconComponent: IconInbox },
  { key: "starred", label: "Đã gắn sao", iconComponent: IconStar },
  { key: "sent", label: "Đã gửi", iconComponent: IconSend },
  { key: "drafts", label: "Bản nháp", iconComponent: IconDraft },
  { key: "trash", label: "Thùng rác", iconComponent: IconTrash },
];

export function EmailPage() {
  const [activeFolder, setActiveFolder] = useState<FolderKey>("inbox");
  const [search, setSearch] = useState("");
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [showCompose, setShowCompose] = useState(false);

  const { data: emails, isLoading } = useEmails({
    folder: activeFolder === "starred" ? undefined : activeFolder,
    starred: activeFolder === "starred" ? true : undefined,
    search: search.trim() || undefined,
  });

  const markRead = useMarkEmailRead();
  const markStarred = useMarkEmailStarred();
  const deleteEmail = useDeleteEmail();

  // Selected email
  const selectedEmail = emails?.find((e) => e.id === selectedEmailId) ?? null;

  const handleSelectEmail = (e: EmailMessage) => {
    setSelectedEmailId(e.id);
    if (!e.is_read) {
      markRead.mutate({ id: e.id, is_read: true });
    }
  };

  const unreadCount = emails?.filter((e) => !e.is_read).length ?? 0;
  const starredCount = emails?.filter((e) => e.is_starred).length ?? 0;
  const totalCount = emails?.length ?? 0;

  return (
    <div className="h-full overflow-y-auto bg-slate-50/50 pb-10 safe-bottom-nav">
      {/* LẠC Curved Black Hero Header */}
      <div className="rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-xl relative overflow-hidden sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="max-w-7xl mx-auto relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                <IconEmail className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Thư điện tử Doanh nghiệp</span>
              </div>
              <h1 className="mt-3 text-2xl md:text-3xl font-bold tracking-tight text-white">
                Hộp thư Điện tử Doanh nghiệp
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-slate-300 max-w-2xl">
                Hệ thống Webmail bảo mật, phân loại thư mục thông minh, gửi đính kèm chuẩn tài liệu LẠC.
              </p>
            </div>

            <div className="w-full sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setShowCompose(true)}
                className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-black shadow-md transition-all motion-reduce:transition-none hover:bg-slate-100 sm:w-auto md:min-h-0"
              >
                <IconEdit className="w-3.5 h-3.5" />
                <span>Soạn thư mới</span>
              </button>
            </div>
          </div>

          {/* Metric Chips */}
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400">Thư chưa đọc</div>
              <div className="mt-1 text-2xl font-bold text-white">{unreadCount}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400">Có gắn sao</div>
              <div className="mt-1 text-2xl font-bold text-white">{starredCount}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400">Thư mục hiện tại</div>
              <div className="mt-1 text-2xl font-bold text-white">{totalCount}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400">Trạng thái bảo mật</div>
              <div className="mt-1 text-2xl font-bold text-white">TLS / Mã hoá</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Mail Studio */}
      <div className="mx-auto mt-5 max-w-7xl px-3 sm:mt-8 sm:px-6">
        <div className="flex min-h-[540px] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:min-h-[650px] md:flex-row">
          {/* Left Folder Sidebar (hidden on mobile when reading an email) */}
          <div className={`w-full shrink-0 flex-col justify-between border-b border-slate-200 bg-slate-50/50 p-3 md:flex md:w-56 md:border-b-0 md:border-r md:p-4 ${selectedEmail ? "hidden" : "flex"}`}>
            <div className="space-y-1">
              <span className="mb-2 hidden px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 md:block">
                Thư mục
              </span>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1 md:block md:space-y-1 md:overflow-x-visible md:pb-0">
                {FOLDERS.map((f) => {
                  const isSelected = activeFolder === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => {
                        setActiveFolder(f.key);
                        setSelectedEmailId(null);
                      }}
                      className={`touch-target-row flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition-all motion-reduce:transition-none md:min-h-0 md:w-full ${
                        isSelected
                          ? "bg-black text-white shadow-sm"
                          : "bg-white text-slate-600 hover:bg-slate-200/70 md:bg-transparent"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <f.iconComponent className="w-3.5 h-3.5 shrink-0" />
                        <span>{f.label}</span>
                      </div>
                      {f.key === "inbox" && unreadCount > 0 && (
                        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isSelected ? "bg-white/20 text-white" : "bg-black text-white"}`}>
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 hidden border-t border-slate-200/80 px-2 pt-4 text-[11px] text-slate-400 md:block">
              <div className="font-semibold text-slate-600">Dung lượng hộp thư</div>
              <div className="mt-1 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-slate-800 rounded-full w-[15%]" />
              </div>
              <div className="mt-1 text-[10px]">1.5 GB / 50 GB</div>
            </div>
          </div>

          {/* Middle Email List (hidden on mobile when an email is selected) */}
          <div className={`w-full shrink-0 flex-col border-b border-slate-200 md:flex md:w-80 md:border-b-0 md:border-r lg:w-96 ${selectedEmail ? "hidden" : "flex flex-1 md:flex-initial"}`}>
            {/* Search Header */}
            <div className="p-3 border-b border-slate-200 bg-white">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm người gửi, chủ đề..."
                className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-black md:h-9"
              />
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="p-4 space-y-2 animate-pulse motion-reduce:animate-none">
                    <div className="h-4 bg-slate-100 rounded w-1/2" />
                    <div className="h-3 bg-slate-100 rounded w-3/4" />
                  </div>
                ))
              ) : !emails || emails.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 italic">
                  Không có thư nào trong thư mục này.
                </div>
              ) : (
                emails.map((item) => {
                  const isSelected = item.id === selectedEmailId;
                  const dateStr = new Date(item.created_at).toLocaleDateString("vi-VN", {
                    month: "numeric",
                    day: "numeric",
                  });

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleSelectEmail(item)}
                      className={`p-3.5 cursor-pointer transition-all motion-reduce:transition-none flex flex-col gap-1 ${
                        isSelected
                          ? "bg-slate-100/90 border-l-4 border-black"
                          : !item.is_read
                          ? "bg-slate-50 hover:bg-slate-100/80 font-semibold"
                          : "hover:bg-slate-50 text-slate-600"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          {!item.is_read && (
                            <span className="w-2 h-2 rounded-full bg-black shrink-0" />
                          )}
                          <span className={`truncate ${!item.is_read ? "font-bold text-slate-900" : "text-slate-800"}`}>
                            {item.sender_name || item.sender_email}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              markStarred.mutate({ id: item.id, is_starred: !item.is_starred });
                            }}
                            aria-label={item.is_starred ? "Bỏ gắn sao" : "Gắn sao"}
                            className="touch-target flex items-center justify-center text-xs transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0 md:p-1"
                          >
                            {item.is_starred ? (
                              <IconStarFilled className="w-3.5 h-3.5 text-black" />
                            ) : (
                              <IconStar className="w-3.5 h-3.5 text-slate-300 hover:text-black" />
                            )}
                          </button>
                          <span className="text-[10px] text-slate-400 shrink-0">{dateStr}</span>
                        </div>
                      </div>

                      <div className={`text-xs truncate ${!item.is_read ? "font-bold text-slate-900" : "text-slate-700 font-medium"}`}>
                        {item.subject}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="min-w-0 flex-1 truncate">{item.body_text || "Không có trích đoạn..."}</span>
                        {item.attachments && item.attachments.length > 0 && (
                          <IconPaperclip className="w-3 h-3 shrink-0 text-slate-500" />
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Email Reader (full-width on mobile when an email is selected, hidden when none) */}
          <div className={`flex-1 flex-col bg-white min-w-0 ${selectedEmail ? "flex" : "hidden md:flex"}`}>
            {selectedEmail ? (
              <div className="flex-1 flex flex-col h-full min-w-0">
                {/* Actions Top Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/50 p-3 sm:p-3.5">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEmailId(null)}
                      className="touch-target-row inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-100 md:hidden"
                    >
                      <IconChevronLeft className="h-4 w-4" />
                      <span>Quay lại</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markRead.mutate({ id: selectedEmail.id, is_read: !selectedEmail.is_read })}
                      className="touch-target-row rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-100 md:min-h-0"
                    >
                      {selectedEmail.is_read ? "Đánh dấu chưa đọc" : "Đã đọc"}
                    </button>
                    <button
                      type="button"
                      onClick={() => markStarred.mutate({ id: selectedEmail.id, is_starred: !selectedEmail.is_starred })}
                      className="touch-target-row rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-100 md:min-h-0"
                    >
                      {selectedEmail.is_starred ? "Bỏ gắn sao" : "Gắn sao"}
                    </button>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        deleteEmail.mutate(selectedEmail.id);
                        setSelectedEmailId(null);
                      }}
                      className="touch-target-row inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-xs transition-colors motion-reduce:transition-none hover:bg-slate-100 md:min-h-0"
                      title="Chuyển vào thùng rác hoặc xoá"
                    >
                      <IconTrash className="w-3.5 h-3.5" />
                      <span>Xoá thư</span>
                    </button>
                  </div>
                </div>

                {/* Email Content Header */}
                <div className="space-y-4 border-b border-slate-100 p-4 sm:p-6">
                  <h2 className="text-lg font-bold leading-snug text-slate-900 break-words sm:text-xl">
                    {selectedEmail.subject}
                  </h2>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                        {selectedEmail.sender_name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 break-words">
                          {selectedEmail.sender_name}
                          <span className="ml-2 text-xs font-normal text-slate-500 break-all">
                            &lt;{selectedEmail.sender_email}&gt;
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 break-words">
                          Đến: {selectedEmail.recipients.map((r) => r.name || r.email).join(", ")}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-xs text-slate-400 sm:text-right">
                      {new Date(selectedEmail.created_at).toLocaleString("vi-VN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        day: "numeric",
                        month: "numeric",
                        year: "numeric",
                      })}
                    </div>
                  </div>
                </div>

                {/* Attachments Section */}
                {selectedEmail.attachments && selectedEmail.attachments.length > 0 && (
                  <div className="border-b border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-6">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
                      Tệp đính kèm ({selectedEmail.attachments.length})
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {selectedEmail.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex max-w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 shadow-xs"
                        >
                          <IconPaperclip className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                          <span className="truncate font-medium">{att.name}</span>
                          <span className="shrink-0 text-[10px] text-slate-400">({formatFileSize(att.size)})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Body Content */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                  {selectedEmail.body_html ? (
                    <div
                      className="prose prose-sm max-w-none overflow-x-auto text-slate-800 text-sm leading-relaxed break-words"
                      dangerouslySetInnerHTML={{ __html: selectedEmail.body_html }}
                    />
                  ) : (
                    <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed break-words">
                      {selectedEmail.body_text}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
                <IconEmail className="w-12 h-12 text-slate-200 mb-3" />
                <h3 className="text-sm font-semibold text-slate-600">Chọn một thư để đọc</h3>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">
                  Chọn từ danh sách bên trái hoặc bấm "Soạn thư mới" để gửi email doanh nghiệp.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compose Email Modal */}
      {showCompose && (
        <ComposeEmailModal onClose={() => setShowCompose(false)} />
      )}
    </div>
  );
}

// ── Compose Email Modal ──────────────────────────────────────────────────────

function ComposeEmailModal({ onClose }: { onClose: () => void }) {
  const [toEmail, setToEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [attachments, setAttachments] = useState<EmailAttachment[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  const toId = useId();
  const subjId = useId();
  const bodyId = useId();

  const sendEmail = useSendEmail();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploading(true);
      const res = await uploadFile(file);
      setAttachments((prev) => [
        ...prev,
        {
          id: res.id,
          name: res.filename || file.name,
          size: res.size_bytes || file.size,
          type: res.content_type || file.type,
        },
      ]);
    } catch (err) {
      toast.error("Không thể tải lên tệp: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsUploading(false);
    }
  };

  const handleSend = (isDraft: boolean) => {
    if (!toEmail.trim() || !subject.trim()) return;

    sendEmail.mutate(
      {
        recipients: [{ email: toEmail.trim(), name: toEmail.split("@")[0] }],
        subject: subject.trim(),
        body_text: bodyText.trim(),
        body_html: `<p>${bodyText.trim().replace(/\n/g, "<br/>")}</p>`,
        attachments,
        is_draft: isDraft,
      },
      {
        onSuccess: () => {
          onClose();
        },
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Soạn thư điện tử mới"
      size="xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={() => handleSend(true)}
            disabled={sendEmail.isPending}
            className="touch-target-row w-full text-center text-xs font-semibold text-slate-600 hover:text-slate-900 sm:w-auto md:min-h-0"
          >
            Lưu bản nháp
          </button>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onClose}
              className="touch-target-row w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto md:min-h-0"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={() => handleSend(false)}
              disabled={sendEmail.isPending || !toEmail.trim() || !subject.trim()}
              className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-bold text-white shadow-sm transition-all motion-reduce:transition-none hover:bg-slate-800 disabled:opacity-50 sm:w-auto md:min-h-0"
            >
              {sendEmail.isPending ? "Đang gửi..." : "Gửi thư ngay"}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label htmlFor={toId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Người nhận (Email) *
          </label>
          <input
            id={toId}
            type="email"
            required
            value={toEmail}
            onChange={(e) => setToEmail(e.target.value)}
            placeholder="VD: doanhtrinh@example.com"
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
          />
        </div>

        <div>
          <label htmlFor={subjId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Chủ đề *
          </label>
          <input
            id={subjId}
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="VD: Kế hoạch hợp tác chiến lược Quý 4"
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
          />
        </div>

        <div>
          <label htmlFor={bodyId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Nội dung thư
          </label>
          <textarea
            id={bodyId}
            rows={7}
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            placeholder="Viết nội dung thư..."
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        {/* Attachments Section via lib/files.ts */}
        <div className="pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Tệp đính kèm ({attachments.length})
            </span>
            <label className="touch-target-row inline-flex items-center gap-1 cursor-pointer text-xs font-semibold text-slate-800 hover:text-black md:min-h-0">
              <IconPaperclip className="w-3.5 h-3.5" />
              <span>{isUploading ? "Đang tải lên..." : "Đính kèm tệp"}</span>
              <input
                type="file"
                onChange={handleFileUpload}
                disabled={isUploading}
                className="hidden"
              />
            </label>
          </div>

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <div
                  key={att.id + idx}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700"
                >
                  <IconPaperclip className="w-3 h-3 text-slate-500 shrink-0" />
                  <span className="truncate max-w-[200px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments(attachments.filter((_, i) => i !== idx))}
                    className="touch-target flex items-center justify-center text-slate-400 hover:text-black font-bold text-xs ml-1 md:min-h-0 md:min-w-0"
                  >
                    <IconX className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
