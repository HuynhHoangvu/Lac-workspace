import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  useDeleteMessage,
  useEditMessage,
  useLoadOlder,
  useMarkRead,
  useMessages,
  useReact,
  useSendMessage,
  type Conversation,
  type Message,
} from "../../lib/chat";
import { uploadFile, useFile, formatFileSize, type FileRecord } from "../../lib/files";
import { confirmDialog } from "../confirm";
import { IconCheck, IconEye, IconHeart, IconHelp, IconStar, IconThumbUp, IconChevronLeft, IconEdit, IconFileText, IconMeetings, IconPaperclip, IconSend, IconTrash, IconUsers, IconX } from "../Icons";
import { MembersDialog } from "./MembersDialog";

export type Person = { user_id: string; display_name: string };

// Work-style reactions, stored by key. Older messages may still carry an emoji.
const REACTIONS = [
  { key: "like", label: "Đồng ý", Icon: IconThumbUp },
  { key: "seen", label: "Đã xem", Icon: IconEye },
  { key: "done", label: "Đã xong", Icon: IconCheck },
  { key: "thanks", label: "Cảm ơn", Icon: IconHeart },
  { key: "great", label: "Tuyệt", Icon: IconStar },
  { key: "question", label: "Cần hỏi lại", Icon: IconHelp },
];
const LEGACY: Record<string, string> = { "👍": "like", "👀": "seen", "✅": "done", "❤️": "thanks", "🎉": "great", "😄": "great" };
const reactionOf = (k: string) => REACTIONS.find((r) => r.key === (LEGACY[k] ?? k));
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit" });

/** Shows @names and links inside a message. */
function MessageText({ text, names }: { text: string; names: string[] }) {
  const parts = useMemo(() => {
    const escaped = [...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const re = new RegExp(`(https?://[^\\s<>"]+${escaped.length ? `|@(?:${escaped.join("|")})` : ""})`, "g");
    return text.split(re);
  }, [text, names]);
  return (
    <span className="whitespace-pre-wrap break-words">
      {parts.map((p, i) =>
        i % 2 === 0 ? p : p.startsWith("@") ? (
          <strong key={i} className="font-semibold underline decoration-dotted underline-offset-2">{p}</strong>
        ) : (
          <a key={i} href={p} target="_blank" rel="noreferrer noopener" className="break-all underline">{p}</a>
        ),
      )}
    </span>
  );
}

function Attachment({ id }: { id: string }) {
  const { data: f, isError } = useFile(id);
  if (isError) return <p className="mt-1 text-[11px] opacity-60">Tệp không còn hoặc bạn không có quyền xem.</p>;
  if (!f) return <div className="skeleton mt-1 h-10 w-40 rounded-lg" />;
  if (f.content_type.startsWith("image/") && f.download_url)
    return (
      <a href={f.download_url} target="_blank" rel="noreferrer" className="mt-1 block">
        <img src={f.download_url} alt={f.filename} loading="lazy" className="max-h-60 max-w-full rounded-lg object-contain" />
      </a>
    );
  return (
    <a href={f.download_url} target="_blank" rel="noreferrer" className="mt-1 flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-400/40 px-3 py-2">
      <IconFileText className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{f.filename}</span>
        <span className="block text-[10px] opacity-60">{formatFileSize(f.size_bytes)}</span>
      </span>
    </a>
  );
}

export function ConversationView({ conv, title, people, deptOf, meId, focusId, onBack, onLeft }: {
  conv: Conversation;
  title: string;
  people: Person[];
  deptOf: Map<string, string>;
  meId: string;
  /** A message to scroll to, from search. */
  focusId?: string;
  onBack: () => void;
  onLeft: () => void;
}) {
  const { data: messages, isLoading, isError, refetch } = useMessages(conv.id);
  const older = useLoadOlder(conv.id);
  const send = useSendMessage(conv.id);
  const edit = useEditMessage();
  const del = useDeleteMessage();
  const markRead = useMarkRead(conv.id);
  const react = useReact();
  const navigate = useNavigate();

  const [text, setText] = useState("");
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [uploading, setUploading] = useState(0);
  const [replyTo, setReplyTo] = useState<Message>();
  const [editing, setEditing] = useState<Message>();
  const [menuFor, setMenuFor] = useState<string>();
  const [showMembers, setShowMembers] = useState(false);
  const [flash, setFlash] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const isGroup = conv.type !== "DIRECT";
  const nameOf = useMemo(() => {
    const map = new Map(people.map((p) => [p.user_id, p.display_name]));
    return (id: string) => map.get(id) ?? "Người đã rời công ty";
  }, [people]);
  const members = useMemo(() => people.filter((p) => conv.member_ids.includes(p.user_id)), [people, conv.member_ids]);
  const memberNames = useMemo(() => members.map((m) => m.display_name), [members]);
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages]);

  // ── scrolling ──────────────────────────────────────────────────────────
  const lastId = messages?.[messages.length - 1]?.id;
  const firstId = messages?.[0]?.id;
  const seen = useRef<{ last?: string; first?: string; height: number; nearEnd: boolean }>({ height: 0, nearEnd: true });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !messages) return;
    const s = seen.current;
    if (s.first && firstId !== s.first && lastId === s.last) {
      el.scrollTop += el.scrollHeight - s.height; // older ones were put on top: stay on the same message
    } else if (lastId !== s.last && (s.nearEnd || !s.last || messages[messages.length - 1]?.sender_id === meId)) {
      el.scrollTo({ top: el.scrollHeight, behavior: s.last ? "smooth" : "auto" });
    }
    seen.current = { ...s, first: firstId, last: lastId, height: el.scrollHeight };
  }, [messages, firstId, lastId, meId]);

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    seen.current.nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    seen.current.height = el.scrollHeight;
    if (el.scrollTop < 80 && older.hasMore && !older.loading) void older.load();
  };

  // Search can point at an old message: load back until it is here.
  const jumped = useRef<string>();
  useEffect(() => {
    if (!focusId || !messages || jumped.current === focusId) return;
    const node = document.getElementById(`msg-${focusId}`);
    if (node) {
      jumped.current = focusId;
      node.scrollIntoView({ block: "center" });
      setFlash(focusId);
      window.setTimeout(() => setFlash(undefined), 1800);
    } else if (older.hasMore && !older.loading) {
      void older.load();
    }
  }, [focusId, messages, older]);

  useEffect(() => {
    if (lastId) markRead.mutate(lastId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, conv.id]);

  // ── writing ────────────────────────────────────────────────────────────
  const mentionQuery = isGroup && !editing ? /(?:^|\s)@([^\s@]{0,30})$/.exec(text)?.[1] : undefined;
  const suggestions =
    mentionQuery === undefined
      ? []
      : members
          .filter((m) => m.user_id !== meId && m.display_name.toLowerCase().includes(mentionQuery.toLowerCase()))
          .slice(0, 6);

  const pickMention = (p: Person) => {
    setText((t) => t.replace(/@([^\s@]{0,30})$/, () => `@${p.display_name} `));
    input.current?.focus();
  };

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 140)}px`;
  }, [text]);

  const addFiles = async (picked: File[]) => {
    for (const f of picked) {
      setUploading((n) => n + 1);
      try {
        const rec = await uploadFile(f);
        setFiles((cur) => [...cur, rec]);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `Không tải được ${f.name}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const stopEditing = () => {
    setEditing(undefined);
    setText("");
  };

  const submit = () => {
    const content = text.trim();
    if (editing) {
      if (content) edit.mutate({ id: editing.id, content }, { onSuccess: stopEditing });
      return;
    }
    if ((!content && !files.length) || uploading) return;
    const draft = { text, files, replyTo };
    setText("");
    setFiles([]);
    setReplyTo(undefined);
    send.mutate(
      {
        content,
        parent_message_id: replyTo?.id,
        file_ids: files.length ? files.map((f) => f.id) : undefined,
        mentions: members.filter((m) => content.includes(`@${m.display_name}`)).map((m) => m.user_id).slice(0, 50),
      },
      {
        // Not sent: give everything back, unless the user is already writing something else.
        onError: () => {
          setText((cur) => cur || draft.text);
          setFiles((cur) => (cur.length ? cur : draft.files));
          setReplyTo((cur) => cur ?? draft.replyTo);
        },
      },
    );
  };

  const startEditing = (m: Message) => {
    setMenuFor(undefined);
    setReplyTo(undefined);
    setEditing(m);
    setText(m.content);
    input.current?.focus();
  };
  const remove = async (m: Message) => {
    setMenuFor(undefined);
    const ok = await confirmDialog({
      title: "Thu hồi tin nhắn?",
      body: "Mọi người trong cuộc trò chuyện sẽ không đọc được tin này nữa.",
      confirmLabel: "Thu hồi",
      danger: true,
    });
    if (ok) del.mutate(m.id);
  };
  const toggleReaction = (m: Message, emoji: string) => {
    setMenuFor(undefined);
    react.mutate({ messageId: m.id, emoji, add: !m.reactions?.some((r) => r.emoji === emoji && r.user_id === meId) });
  };

  const iconBtn =
    "touch-target flex shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 md:h-8 md:w-8 md:min-h-0 md:min-w-0";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button type="button" onClick={onBack} aria-label="Quay lại" className={`${iconBtn} md:hidden`}>
            <IconChevronLeft className="h-5 w-5" />
          </button>
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
              conv.type === "CHANNEL" ? "bg-black text-white" : "bg-slate-200 text-slate-800"
            }`}
          >
            {conv.type === "CHANNEL" ? "#" : title.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900">{title}</p>
            <p className="truncate text-[11px] text-slate-500">
              {isGroup ? `${conv.member_ids.length} thành viên` : "Chỉ hai bạn đọc được"}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isGroup && (
            <button type="button" onClick={() => setShowMembers(true)} aria-label="Thành viên" title="Thành viên" className={iconBtn}>
              <IconUsers className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={() => navigate("/meetings")} aria-label="Họp trực tuyến" title="Họp trực tuyến" className={iconBtn}>
            <IconMeetings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div ref={list} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 p-3 sm:p-4 md:p-6">
        {isLoading &&
          [0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={`mb-3 flex ${i % 2 ? "justify-end" : ""}`}>
              <div className="skeleton h-10 w-1/2 rounded-2xl" />
            </div>
          ))}
        {isError && (
          <div className="p-8 text-center text-xs text-slate-500">
            Không tải được tin nhắn.{" "}
            <button type="button" className="touch-target-row px-2 font-semibold text-slate-900 underline" onClick={() => refetch()}>
              Thử lại
            </button>
          </div>
        )}
        {older.loading && <p className="pb-3 text-center text-[11px] text-slate-400">Đang tải tin cũ…</p>}
        {messages?.length === 0 && <p className="p-8 text-center text-xs text-slate-500">Chưa có tin nào. Hãy gửi lời chào đầu tiên.</p>}

        {messages?.map((m, i) => {
          const prev = messages[i - 1];
          const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
          const day = newDay && <p className="my-4 text-center text-[11px] font-medium text-slate-400">{dayOf(m.created_at)}</p>;
          if (m.type === "SYSTEM")
            return (
              <div key={m.id}>
                {day}
                <p className="my-2 text-center text-[11px] text-slate-500">{m.content}</p>
              </div>
            );

          const mine = m.sender_id === meId;
          const joined =
            !newDay &&
            prev.sender_id === m.sender_id &&
            prev.type !== "SYSTEM" &&
            +new Date(m.created_at) - +new Date(prev.created_at) < 5 * 60_000;
          const parent = m.parent_message_id ? byId.get(m.parent_message_id) : undefined;
          const counts = new Map<string, string[]>();
          m.reactions?.forEach((r) => counts.set(r.emoji, [...(counts.get(r.emoji) ?? []), r.user_id]));
          const open = menuFor === m.id;
          return (
            <div key={m.id} id={`msg-${m.id}`}>
              {day}
              <div className={`flex gap-2.5 ${joined ? "mt-1" : "mt-3.5"} ${mine ? "justify-end" : ""}`}>
                {!mine && (
                  <div
                    className={`h-7 w-7 shrink-0 ${
                      joined ? "" : "flex items-center justify-center rounded-full bg-slate-800 text-[10px] font-semibold text-white"
                    }`}
                  >
                    {!joined && nameOf(m.sender_id).slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className={`flex min-w-0 max-w-[85%] flex-col sm:max-w-[70%] ${mine ? "items-end" : "items-start"}`}>
                  {!joined && (
                    <p className="mb-1 text-[11px] text-slate-500">
                      {!mine && <span className="font-semibold text-slate-700">{nameOf(m.sender_id)}</span>}
                      {!mine && deptOf.get(m.sender_id) && ` · ${deptOf.get(m.sender_id)}`}
                      {!mine && " · "}
                      {timeOf(m.created_at)}
                    </p>
                  )}
                  <div
                    onClick={(e) => {
                      if (m.deleted_at || (e.target as Element).closest("a") || window.getSelection()?.toString()) return;
                      setMenuFor(open ? undefined : m.id);
                    }}
                    className={`max-w-full rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed transition-shadow duration-300 ${
                      mine ? "bg-slate-950 text-white" : "border border-slate-200 bg-white text-slate-900"
                    } ${flash === m.id ? "ring-2 ring-amber-400 ring-offset-2" : ""}`}
                  >
                    {m.parent_message_id && (
                      <span className="mb-1.5 block truncate border-l-2 border-current pl-2 text-[11px] opacity-60">
                        {parent
                          ? `${nameOf(parent.sender_id)}: ${parent.deleted_at ? "Tin đã thu hồi" : parent.content || "Tệp đính kèm"}`
                          : "Trả lời một tin cũ"}
                      </span>
                    )}
                    {m.deleted_at ? (
                      <em className="text-[11px] opacity-60">Tin nhắn đã được thu hồi</em>
                    ) : (
                      <>
                        {m.content && <MessageText text={m.content} names={memberNames} />}
                        {m.attachment_file_ids?.map((id) => <Attachment key={id} id={id} />)}
                        {m.edited_at && <span className="ml-1.5 text-[10px] opacity-50">đã sửa</span>}
                        {/* The bubble itself is clickable; this gives the keyboard the same door. */}
                        <button type="button" aria-expanded={open} className="sr-only focus:not-sr-only focus:ml-2 focus:underline" onClick={(e) => { e.stopPropagation(); setMenuFor(open ? undefined : m.id); }}>
                          Thao tác
                        </button>
                      </>
                    )}
                  </div>
                  {counts.size > 0 && !m.deleted_at && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {[...counts].map(([emoji, who]) => (
                        <button
                          key={emoji}
                          type="button"
                          title={`${reactionOf(emoji)?.label ?? emoji}: ${who.map(nameOf).join(", ")}`}
                          onClick={() => toggleReaction(m, emoji)}
                          className={`min-h-[28px] rounded-full border px-2 text-[11px] ${
                            who.includes(meId) ? "border-slate-900 bg-slate-100" : "border-slate-200 bg-white"
                          }`}
                        >
                          {(() => {
                            const r = reactionOf(emoji);
                            return r ? <><r.Icon className="inline h-3.5 w-3.5 align-[-3px]" aria-label={r.label} /> {who.length}</> : <>{emoji} {who.length}</>;
                          })()}
                        </button>
                      ))}
                    </div>
                  )}
                  {open && (
                    <div className="reveal mt-1 flex max-w-full flex-wrap items-center rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                      {REACTIONS.map(({ key, label, Icon }) => (
                        <button key={key} type="button" aria-label={label} title={label} onClick={() => toggleReaction(m, key)} className="flex h-11 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-black md:h-8 md:w-8">
                          <Icon className="h-4 w-4" />
                        </button>
                      ))}
                      <button
                        type="button"
                        className="min-h-[44px] rounded-lg px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 md:min-h-8"
                        onClick={() => {
                          setMenuFor(undefined);
                          if (editing) stopEditing();
                          setReplyTo(m);
                          input.current?.focus();
                        }}
                      >
                        Trả lời
                      </button>
                      {mine && m.content && (
                        <button type="button" aria-label="Sửa tin" title="Sửa" className={iconBtn} onClick={() => startEditing(m)}>
                          <IconEdit className="h-4 w-4" />
                        </button>
                      )}
                      {(mine || (isGroup && conv.created_by === meId)) && (
                        <button type="button" aria-label="Thu hồi tin" title="Thu hồi" className={`${iconBtn} hover:text-red-600`} onClick={() => remove(m)}>
                          <IconTrash className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <form
        className="relative shrink-0 border-t border-slate-200 bg-white p-2.5 sm:p-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {suggestions.length > 0 && (
          <div className="absolute inset-x-3 bottom-full mb-1 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl sm:right-auto sm:w-72">
            {suggestions.map((p) => (
              <button
                key={p.user_id}
                type="button"
                onClick={() => pickMention(p)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-xs hover:bg-slate-100 md:min-h-9"
              >
                <span className="truncate font-medium text-slate-900">{p.display_name}</span>
                <span className="truncate text-[11px] text-slate-500">{deptOf.get(p.user_id)}</span>
              </button>
            ))}
          </div>
        )}
        {(replyTo || editing) && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-slate-100 px-3 py-1 text-[11px] text-slate-600">
            <span className="min-w-0 truncate">
              {replyTo ? `Trả lời ${nameOf(replyTo.sender_id)}: ${replyTo.content || "Tệp đính kèm"}` : "Đang sửa tin nhắn"}
            </span>
            <button type="button" aria-label="Bỏ" className={iconBtn} onClick={() => (editing ? stopEditing() : setReplyTo(undefined))}>
              <IconX className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {(files.length > 0 || uploading > 0) && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f.id} className="flex max-w-full items-center gap-1 rounded-lg border border-slate-200 pl-2.5 text-[11px] text-slate-700">
                <span className="truncate">{f.filename}</span>
                <button type="button" aria-label={`Bỏ ${f.filename}`} className={iconBtn} onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}>
                  <IconX className="h-3 w-3" />
                </button>
              </span>
            ))}
            {uploading > 0 && <span className="self-center text-[11px] text-slate-500">Đang tải tệp lên…</span>}
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []); // copy first: clearing the input empties the list
              e.target.value = "";
              void addFiles(picked);
            }}
          />
          {!editing && (
            <button type="button" aria-label="Đính kèm tệp" title="Đính kèm tệp" onClick={() => picker.current?.click()} className={iconBtn}>
              <IconPaperclip className="h-4 w-4" />
            </button>
          )}
          <textarea
            ref={input}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return;
              e.preventDefault();
              void addFiles(Array.from(e.clipboardData.files));
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                if (editing) stopEditing();
                else setReplyTo(undefined);
              }
              // Enter sends; while a Vietnamese keyboard is composing it only accepts the word.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (suggestions.length) pickMention(suggestions[0]);
              else submit();
            }}
            placeholder={isGroup ? `Nhắn trong ${title}, gõ @ để nhắc tên` : `Nhắn tin cho ${title}…`}
            aria-label="Nội dung tin nhắn"
            className="input-mobile-safe min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-black focus:bg-white"
          />
          <button
            type="submit"
            aria-label={editing ? "Lưu" : "Gửi"}
            disabled={(!text.trim() && !files.length) || uploading > 0 || edit.isPending}
            className="touch-target flex shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white transition-transform hover:bg-black active:scale-95 disabled:opacity-30"
          >
            {editing ? <IconCheck className="h-4 w-4" /> : <IconSend className="h-4 w-4" />}
          </button>
        </div>
      </form>

      <MembersDialog
        open={showMembers}
        onClose={() => setShowMembers(false)}
        conv={conv}
        title={title}
        people={people}
        deptOf={deptOf}
        meId={meId}
        onLeft={onLeft}
      />
    </div>
  );
}
