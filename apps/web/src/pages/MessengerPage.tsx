import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useMembers, useDepartments, useDepartmentMembers, useInviteMember } from "../lib/workspaceAdmin";
import { isAdminRole, useFeatures, useMyRole } from "../lib/admin";
import { countOf, usePending } from "../lib/pending";
import {
  useConversations,
  useCreateConversation,
  useSearchMessages,
  type Conversation,
  usePresence,
} from "../lib/chat";
import { IconSearch, IconMessage, IconPlus } from "../components/Icons";
import { ConversationView } from "../components/chat/ConversationView";
import { BOT_ID, BotFace, LacBot } from "../components/chat/LacBot";
import { PeoplePicker } from "../components/chat/PeoplePicker";
import { Modal } from "../components/motion";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

export function MessengerPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { me } = useAuth();
  const role = useMyRole();
  const isAdmin = isAdminRole(role);
  const { data: features } = useFeatures();
  const { home, rows: pending } = usePending();
  // The server decides; this only picks what the dialog offers.
  const canChannel = isAdmin || !!home?.role.head || !!features?.members_can_create_channels;
  const botWaiting = countOf(pending.filter((p) => p.key !== "chat"));

  const { data: members } = useMembers(wsId);
  const { data: departments } = useDepartments(wsId);
  const { data: deptMembers } = useDepartmentMembers(wsId);
  const { data: conversations, isLoading: conversationsLoading } = useConversations(wsId);
  const createConv = useCreateConversation(wsId);
  const inviteMember = useInviteMember(wsId);

  const [activeId, setActiveId] = useState<string>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");
  const [focusId, setFocusId] = useState<string>();
  const { data: foundMessages } = useSearchMessages(searchQuery);
  const open = (id: string | undefined, messageId?: string) => {
    setActiveId(id);
    setFocusId(messageId);
  };
  const [sidebarTab, setSidebarTab] = useState<"chats" | "channels" | "directory">("chats");

  // Modals
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [showNewChannelModal, setShowNewChannelModal] = useState(false);

  // New member form
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<"MEMBER" | "ADMIN">("MEMBER");

  // New channel form
  const [newChannelTitle, setNewChannelTitle] = useState("");
  const [asChannel, setAsChannel] = useState(false);
  const channel = asChannel && canChannel;
  const [newChannelMembers, setNewChannelMembers] = useState<string[]>([]);
  const didAutoSelectRef = useRef(false);

  useEffect(() => {
    const requested = searchParams.get("conversation");
    if (requested && (requested === BOT_ID || conversations?.some((conversation) => conversation.id === requested))) {
      setActiveId(requested);
      didAutoSelectRef.current = true;
      // Asked once: keeping it would jump back here whenever the list reloads.
      setSearchParams((p) => {
        p.delete("conversation");
        return p;
      }, { replace: true });
      return;
    }
    if (!didAutoSelectRef.current && conversations && conversations.length > 0) {
      didAutoSelectRef.current = true;
      if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
        // Default to first conversation (e.g. general channel) on desktop
        setActiveId(conversations[0].id);
      }
    }
  }, [conversations, searchParams, setSearchParams]);

  const nameOf = useMemo(() => {
    const map = new Map((members ?? []).map((m) => [m.user_id, m.display_name]));
    return (id: string) => map.get(id) ?? "Người đã rời công ty";
  }, [members]);

  // Map each user to department name
  const online = usePresence();
  const userDeptMap = useMemo(() => {
    const deptNameMap = new Map((departments ?? []).map((d) => [d.id, d.name]));
    const userMap = new Map<string, string>();
    (deptMembers ?? []).forEach((dm) => {
      const dName = deptNameMap.get(dm.department_id);
      if (dName) userMap.set(dm.user_id, dName);
    });
    return userMap;
  }, [departments, deptMembers]);

  const title = (c: Conversation) => {
    if (c.title) return c.title;
    const others = c.member_ids.filter((id) => id !== me?.id);
    return others.map(nameOf).join(", ") || "Hội thoại cá nhân";
  };

  const handleStartDirectChat = (targetUserId: string) => {
    createConv.mutate(
      { type: "DIRECT", user_id: targetUserId },
      {
        onSuccess: (c) => {
          setActiveId(c.id);
          setSidebarTab("chats");
          toast.success("Đã mở cuộc trò chuyện");
        },
      }
    );
  };

  const handleCreateChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelTitle.trim()) return;
    const name = newChannelTitle.trim();
    const formattedTitle = channel && !name.startsWith("#") ? `#${name}` : name;
    createConv.mutate(
      { type: channel ? "CHANNEL" : "GROUP", title: formattedTitle, member_ids: newChannelMembers },
      {
        onSuccess: (c) => {
          setActiveId(c.id);
          setShowNewChannelModal(false);
          setNewChannelTitle("");
          setNewChannelMembers([]);
          toast.success(`Đã tạo ${channel ? "kênh" : "nhóm"} ${formattedTitle}`);
        },
      }
    );
  };

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberEmail.trim()) return;
    inviteMember.mutate(
      { email: newMemberEmail.trim(), role: newMemberRole },
      {
        onSuccess: () => {
          toast.success(`Đã gửi lời mời tới ${newMemberEmail}`);
          setShowAddMemberModal(false);
          setNewMemberEmail("");
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Thêm nhân viên thất bại"),
      }
    );
  };

  // Group members by department (must be declared before any early return)
  const groupedMembers = useMemo(() => {
    const groups: { deptName: string; members: typeof members }[] = [];
    const depts = departments ?? [];
    const allM = members ?? [];

    if (depts.length === 0) {
      groups.push({ deptName: "Toàn thể thành viên công ty", members: allM });
      return groups;
    }

    depts.forEach((d) => {
      const userIdsInDept = new Set(
        (deptMembers ?? []).filter((dm) => dm.department_id === d.id).map((dm) => dm.user_id)
      );
      const mList = allM.filter((m) => userIdsInDept.has(m.user_id));
      if (mList.length > 0) {
        groups.push({ deptName: d.name, members: mList });
      }
    });

    // Unassigned members
    const assignedUserIds = new Set((deptMembers ?? []).map((dm) => dm.user_id));
    const unassigned = allM.filter((m) => !assignedUserIds.has(m.user_id));
    if (unassigned.length > 0) {
      groups.push({ deptName: "Nhân sự mới / Khác", members: unassigned });
    }

    return groups;
  }, [departments, members, deptMembers]);

  if (!wsId) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">
        Vui lòng chọn Không gian làm việc
      </div>
    );
  }

  const active = conversations?.find((c) => c.id === activeId);

  // Filtered items
  const filteredConversations = (conversations ?? []).filter((c) =>
    title(c).toLowerCase().includes(searchQuery.toLowerCase())
  );

  const channelConversations = (conversations ?? []).filter((c) => c.type === "CHANNEL");

  return (
    <div className="flex h-full max-h-[100dvh] w-full flex-col overflow-hidden bg-slate-50">
      {/* ── LẠC Monochrome Header ────────────────────────────────────────── */}
      <header
        className={`shrink-0 bg-black text-white px-4 py-2 sm:px-5 sm:py-4 border-b border-slate-800 shadow-md ${
          activeId ? "hidden md:block" : "block"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-white flex items-center gap-1.5">
                <IconMessage className="h-4 w-4 shrink-0" />
                <span className="sm:hidden">Tin nhắn</span><span className="hidden sm:inline">Tin nhắn & Kênh Doanh nghiệp</span>
              </h1>
              <span className="hero-more rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                {members?.length || 0} Nhân sự · {departments?.length || 0} Phòng ban
              </span>
            </div>
            <p className="hero-more mt-0.5 text-[11px] text-slate-400">
              Trao đổi tức thì, phân cấp kênh phòng ban và danh bạ tổ chức đồng bộ LẠC.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {role !== "GUEST" && (
              <button
                type="button"
                onClick={() => setShowNewChannelModal(true)}
                className="touch-target-row flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-all motion-reduce:transition-none active:scale-95 md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>{canChannel ? <><span className="sm:hidden">Nhóm, kênh</span><span className="hidden sm:inline">Tạo nhóm hoặc kênh</span></> : "Tạo nhóm"}</span>
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAddMemberModal(true)}
                className="touch-target-row flex items-center justify-center gap-1.5 rounded-xl bg-white text-black px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-200 transition-all motion-reduce:transition-none active:scale-95 shadow-sm md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span className="sm:hidden">Mời</span><span className="hidden sm:inline">Mời nhân viên</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ── Main Chat Area ──────────────────────────────────────────────── */}
      <div className="relative flex flex-1 min-h-0 w-full overflow-hidden bg-white">
        {/* Left Sidebar Pane */}
        <aside
          className={`flex h-full min-h-0 w-full flex-col border-r border-slate-200 bg-white transition-all motion-reduce:transition-none md:w-80 md:shrink-0 ${
            activeId ? "hidden md:flex" : "flex"
          }`}
        >
          {/* Search bar */}
          <div className="px-3 py-2 border-b border-slate-100 sm:p-3">
            <div className="relative flex items-center text-xs">
              <IconSearch className="pointer-events-none absolute left-3 text-slate-400 h-3.5 w-3.5" />
              <input
                type="text"
                placeholder="Tìm cuộc trò chuyện hoặc nội dung tin"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSidebarTab("chats"); // where the results are shown
                }}
                className="input-mobile-safe w-full rounded-xl bg-slate-100 py-1.5 pl-9 pr-3 text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-1 focus:ring-black transition-all motion-reduce:transition-none"
              />
            </div>

            {/* Navigation Tabs */}
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-0.5 sm:p-1 text-[11px] font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setSidebarTab("chats")}
                className={`min-h-[36px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
                  sidebarTab === "chats" ? "bg-white text-black font-semibold shadow-2xs" : "hover:text-black"
                }`}
              >
                Hội thoại
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("channels")}
                className={`min-h-[36px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
                  sidebarTab === "channels" ? "bg-white text-black font-semibold shadow-2xs" : "hover:text-black"
                }`}
              >
                Kênh ({channelConversations.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("directory")}
                className={`min-h-[36px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
                  sidebarTab === "directory" ? "bg-white text-black font-semibold shadow-2xs" : "hover:text-black"
                }`}
              >
                Danh bạ ({members?.length || 0})
              </button>
            </div>
          </div>

          {/* Tab 1: Hội thoại gần nhất */}
          {sidebarTab === "chats" && (
            <ul className="flex-1 divide-y divide-slate-50 overflow-y-auto safe-bottom-nav">
              {!searchQuery && (
                <li>
                  <button
                    type="button"
                    onClick={() => open(BOT_ID)}
                    className={`touch-target-row flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors motion-reduce:transition-none ${activeId === BOT_ID ? "bg-slate-100" : "hover:bg-slate-50"}`}
                  >
                    <BotFace className="h-9 w-9" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900">Trợ lý Lạc</span>
                        {botWaiting > 0 && (
                          <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{botWaiting}</span>
                        )}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">{pending.find((p) => p.key !== "chat")?.title ?? "Chấm công, việc hôm nay, tìm khách"}</span>
                    </span>
                  </button>
                </li>
              )}
              {conversationsLoading && (
                <div className="p-4 text-center text-xs text-slate-400">Đang tải cuộc trò chuyện…</div>
              )}
              {!conversationsLoading && filteredConversations.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400">
                  <p className="font-semibold text-slate-700">Chưa có tin nhắn nào</p>
                  <p className="mt-1">Chọn tab "Danh bạ" để bắt đầu nhắn tin với đồng nghiệp.</p>
                </div>
              )}
              {filteredConversations.map((c) => {
                const isSelected = c.id === activeId;
                const convTitle = title(c);
                const isChannel = c.type === "CHANNEL";

                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => open(c.id)}
                      className={`touch-target-row flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors motion-reduce:transition-none ${
                        isSelected ? "bg-slate-100 border-l-3 border-black" : "hover:bg-slate-50"
                      }`}
                    >
                      <div
                        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
                          isChannel ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-800"
                        }`}
                      >
                        {isChannel ? "#" : convTitle.slice(0, 2).toUpperCase()}
                        {c.type === "DIRECT" && c.member_ids.some((id) => id !== me?.id && online.has(id)) && (
                          <span aria-label="Đang hoạt động" className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-slate-900">{convTitle}</p>
                          {(c.unread_count ?? 0) > 0 && (
                            <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-slate-950 px-1.5 text-[10px] font-bold text-white">
                              {c.unread_count}
                            </span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-slate-400 mt-0.5">
                          {c.last_message
                            ? `${c.last_message_by === me?.id ? "Bạn: " : isChannel && c.last_message_by ? `${nameOf(c.last_message_by)}: ` : ""}${c.last_message}`
                            : "Chưa có tin nhắn"}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
              {searchQuery.trim().length >= 2 && !!foundMessages?.length && (
                <li className="px-3 pb-1 pt-3 text-[11px] font-semibold text-slate-500">Trong tin nhắn</li>
              )}
              {searchQuery.trim().length >= 2 &&
                foundMessages?.map((m) => {
                  const where = conversations?.find((c) => c.id === m.conversation_id);
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => open(m.conversation_id, m.id)}
                        className="block min-h-[44px] w-full px-3 py-2 text-left hover:bg-slate-50"
                      >
                        <p className="truncate text-[11px] text-slate-500">
                          {nameOf(m.sender_id)}
                          {where && ` · ${title(where)}`} · {new Date(m.created_at).toLocaleDateString("vi-VN")}
                        </p>
                        <p className="line-clamp-2 text-xs text-slate-900">{m.content}</p>
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}

          {/* Tab 2: Kênh phòng ban */}
          {sidebarTab === "channels" && (
            <div className="flex-1 overflow-y-auto p-2 space-y-1 safe-bottom-nav">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Kênh thảo luận chung
              </div>
              {channelConversations.map((c) => {
                const isSelected = c.id === activeId;
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => open(c.id)}
                    className={`touch-target-row flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors motion-reduce:transition-none ${
                      isSelected ? "bg-slate-900 text-white font-medium" : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span className="truncate">{c.title || "#kênh-chung"}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {c.member_ids?.length || 0} thành viên
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Tab 3: Danh bạ công ty chia theo phòng ban */}
          {sidebarTab === "directory" && (
            <div className="flex-1 overflow-y-auto p-2 space-y-3 safe-bottom-nav">
              {groupedMembers.map((g, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="px-2 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between gap-2">
                    <span className="truncate">{g.deptName}</span>
                    <span className="shrink-0 text-[10px] text-slate-400 font-mono font-normal">
                      ({g.members?.length || 0})
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    {g.members?.map((m) => {
                      const isMe = m.user_id === me?.id;
                      return (
                        <div
                          key={m.user_id}
                          className="flex items-center justify-between gap-2 rounded-xl p-2 hover:bg-slate-50 transition-colors motion-reduce:transition-none"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-white text-[11px] font-medium">
                              {m.display_name.slice(0, 2).toUpperCase()}
                              {online.has(m.user_id) && <span aria-label="Đang hoạt động" className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-slate-900 flex items-center gap-1.5">
                                <span className="truncate">{m.display_name}</span>
                                {isMe && (
                                  <span className="shrink-0 rounded-sm bg-slate-100 px-1 text-[9px] text-slate-500">Tôi</span>
                                )}
                              </p>
                              <p className="truncate text-[10px] text-slate-400">{m.email}</p>
                            </div>
                          </div>

                          {!isMe && (
                            <button
                              type="button"
                              onClick={() => handleStartDirectChat(m.user_id)}
                              className="touch-target-row shrink-0 rounded-lg bg-slate-900 hover:bg-black text-white px-3 py-1.5 text-[10px] font-medium transition-all motion-reduce:transition-none active:scale-95 md:min-h-0 md:px-2.5 md:py-1"
                            >
                              Nhắn tin
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Right Chat Conversation Detail Pane */}
        <section
          className={`flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-slate-50/50 ${
            !activeId ? "hidden md:flex" : "flex"
          }`}
        >
          {activeId === BOT_ID ? (
            <LacBot onBack={() => open(undefined)} />
          ) : active ? (
            <ConversationView
              key={active.id}
              conv={active}
              title={title(active)}
              people={members ?? []}
              deptOf={userDeptMap}
              meId={me?.id ?? ""}
              focusId={focusId}
              onBack={() => open(undefined)}
              onLeft={() => open(undefined)}
            />
          ) : (
            <div className="hidden h-full flex-col items-center justify-center text-xs text-slate-400 md:flex">
              <div className="h-12 w-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-2">
                <IconMessage className="h-6 w-6" />
              </div>
              <p className="font-semibold text-slate-700">Chọn cuộc trò chuyện hoặc Kênh phòng ban</p>
              <p className="mt-1 text-slate-400">Giao tiếp công việc, đồng bộ tài liệu và bảo mật dữ liệu doanh nghiệp.</p>
            </div>
          )}
        </section>
      </div>

      {/* ── Modal Cấp Tài Khoản Nhân Viên Mới ────────────────────────────── */}
      <Modal
        open={showAddMemberModal}
        onClose={() => setShowAddMemberModal(false)}
        size="md"
        title="Mời nhân viên"
        description="Người được mời nhận email có liên kết để vào không gian làm việc."
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowAddMemberModal(false)}
              className="touch-target-row rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 md:min-h-0"
            >
              Huỷ
            </button>
            <button
              type="submit"
              form="messenger-add-member-form"
              disabled={inviteMember.isPending}
              className="touch-target-row rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 md:min-h-0"
            >
              {inviteMember.isPending ? "Đang gửi…" : "Gửi lời mời"}
            </button>
          </>
        }
      >
        <form id="messenger-add-member-form" onSubmit={handleAddMember} className="space-y-3.5 text-xs">
          <div>
            <label className="text-xs font-medium text-slate-700">Email công ty (Dùng để đăng nhập)</label>
            <input
              type="email"
              required
              placeholder="binh.nguyen@alpha-corp.vn"
              value={newMemberEmail}
              onChange={(e) => setNewMemberEmail(e.target.value)}
              className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 outline-none focus:bg-white focus:border-black"
            />
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-700">Vai trò</label>
              <select
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value as "MEMBER" | "ADMIN")}
                className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none focus:bg-white focus:border-black"
              >
                <option value="MEMBER">Nhân viên (Member)</option>
                <option value="ADMIN">Quản trị viên (Admin)</option>
              </select>
            </div>
          </div>

        </form>
      </Modal>

      {/* ── Modal Tạo Kênh Mới ───────────────────────────────────────────── */}
      <Modal
        open={showNewChannelModal}
        onClose={() => setShowNewChannelModal(false)}
        size="md"
        title={channel ? "Tạo kênh" : "Tạo nhóm"}
        description={canChannel ? "Chỉ người được thêm mới thấy." : "Chỉ người được thêm mới thấy. Cần một kênh chung thì nhờ trưởng phòng hoặc quản trị tạo."}
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowNewChannelModal(false)}
              className="touch-target-row rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 md:min-h-0"
            >
              Huỷ
            </button>
            <button
              type="submit"
              form="messenger-new-channel-form"
              disabled={createConv.isPending}
              className="touch-target-row rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 md:min-h-0"
            >
              {createConv.isPending ? "Đang tạo…" : channel ? "Tạo kênh" : "Tạo nhóm"}
            </button>
          </>
        }
      >
        <form id="messenger-new-channel-form" onSubmit={handleCreateChannel} className="space-y-3.5 text-xs">
          {canChannel && (
            <div role="radiogroup" aria-label="Loại" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              {([[false, "Nhóm", "Vài người trao đổi"], [true, "Kênh", "Chủ đề chung của phòng, công ty"]] as const).map(([v, l, d]) => (
                <button key={l} type="button" role="radio" aria-checked={asChannel === v} onClick={() => setAsChannel(v)} className={`min-h-[44px] rounded-lg px-2 py-1.5 text-center ${asChannel === v ? "bg-white font-semibold text-black shadow-2xs" : "text-slate-600"}`}>
                  <span className="block text-xs">{l}</span>
                  <span className="block text-[11px] font-normal text-slate-500">{d}</span>
                </button>
              ))}
            </div>
          )}
          <div>
            <label htmlFor="new-chat-name" className="text-xs font-medium text-slate-700">{channel ? "Tên kênh" : "Tên nhóm"}</label>
            <input
              id="new-chat-name"
              type="text"
              required
              placeholder={channel ? "ví dụ: #du-an-moi" : "ví dụ: Chuẩn bị sự kiện tháng 3"}
              value={newChannelTitle}
              onChange={(e) => setNewChannelTitle(e.target.value)}
              className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 outline-none focus:bg-white focus:border-black"
            />
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-slate-700">Thêm người</p>
            <PeoplePicker
              people={(members ?? []).filter((m) => m.user_id !== me?.id)}
              deptOf={userDeptMap}
              value={newChannelMembers}
              onChange={setNewChannelMembers}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
