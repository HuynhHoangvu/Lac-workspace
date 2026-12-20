import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../lib/auth";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useMembers, useDepartments, useDepartmentMembers, useInviteMember } from "../lib/workspaceAdmin";
import { isAdminRole, useMyRole } from "../lib/admin";
import {
  useConversations,
  useCreateConversation,
  useMarkRead,
  useMessages,
  useReact,
  useSendMessage,
  type Conversation,
} from "../lib/chat";
import { useChatSocket } from "../lib/chatSocket";
import { IconChevronLeft, IconSearch, IconMessage, IconLock, IconThumbUp, IconPlus } from "../components/Icons";
import { Modal } from "../components/motion";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";

export function MessengerPage() {
  useChatSocket();
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { me } = useAuth();
  const role = useMyRole();
  const isAdmin = isAdminRole(role);

  const { data: members } = useMembers(wsId);
  const { data: departments } = useDepartments(wsId);
  const { data: deptMembers } = useDepartmentMembers(wsId);
  const { data: conversations, isLoading: conversationsLoading } = useConversations(wsId);
  const createConv = useCreateConversation(wsId);
  const inviteMember = useInviteMember(wsId);

  const [activeId, setActiveId] = useState<string>();
  const [searchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");
  const [sidebarTab, setSidebarTab] = useState<"chats" | "channels" | "directory">("chats");

  // Modals
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [showNewChannelModal, setShowNewChannelModal] = useState(false);

  // New member form
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [newMemberRole, setNewMemberRole] = useState<"MEMBER" | "ADMIN">("MEMBER");

  // New channel form
  const [newChannelTitle, setNewChannelTitle] = useState("");
  const didAutoSelectRef = useRef(false);

  useEffect(() => {
    const requested = searchParams.get("conversation");
    if (requested && conversations?.some((conversation) => conversation.id === requested)) {
      setActiveId(requested);
      didAutoSelectRef.current = true;
      return;
    }
    if (!didAutoSelectRef.current && conversations && conversations.length > 0) {
      didAutoSelectRef.current = true;
      if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
        // Default to first conversation (e.g. general channel) on desktop
        setActiveId(conversations[0].id);
      }
    }
  }, [conversations, searchParams]);

  const nameOf = useMemo(() => {
    const map = new Map((members ?? []).map((m) => [m.user_id, m.display_name]));
    return (id: string) => map.get(id) ?? id.slice(0, 6);
  }, [members]);

  // Map each user to department name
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
    const formattedTitle = newChannelTitle.startsWith("#") ? newChannelTitle.trim() : `#${newChannelTitle.trim()}`;
    createConv.mutate(
      { type: "CHANNEL", title: formattedTitle },
      {
        onSuccess: (c) => {
          setActiveId(c.id);
          setShowNewChannelModal(false);
          setNewChannelTitle("");
          toast.success(`Đã tạo kênh ${formattedTitle}`);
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
          toast.success(`Đã cấp quyền mời nhân sự ${newMemberEmail}. Mật khẩu khởi tạo: password123`);
          setShowAddMemberModal(false);
          setNewMemberName("");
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
  const directConversations = (conversations ?? []).filter((c) => c.type === "DIRECT" || c.type === "GROUP");
  const chatsList = searchQuery ? filteredConversations : directConversations.length > 0 ? directConversations : filteredConversations;

  return (
    <div className="flex h-full max-h-[100dvh] w-full flex-col overflow-hidden bg-slate-50">
      {/* ── LẠC Monochrome Header ────────────────────────────────────────── */}
      <header
        className={`shrink-0 bg-black text-white px-4 py-3 sm:px-5 sm:py-4 border-b border-slate-800 shadow-md ${
          activeId ? "hidden md:block" : "block"
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-2 w-2 shrink-0 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none"></span>
              <h1 className="text-sm font-semibold tracking-tight text-white flex items-center gap-1.5">
                <IconMessage className="h-4 w-4 shrink-0" />
                <span>Tin nhắn & Kênh Doanh nghiệp</span>
              </h1>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                {members?.length || 0} Nhân sự · {departments?.length || 0} Phòng ban
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Trao đổi tức thì, phân cấp kênh phòng ban và danh bạ tổ chức đồng bộ LẠC.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewChannelModal(true)}
              className="touch-target-row flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-all motion-reduce:transition-none active:scale-95 md:min-h-0"
            >
              <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>Tạo kênh mới</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAddMemberModal(true)}
                className="touch-target-row flex items-center justify-center gap-1.5 rounded-xl bg-white text-black px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-200 transition-all motion-reduce:transition-none active:scale-95 shadow-sm md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>Cấp tài khoản nhân viên</span>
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
          <div className="p-3 border-b border-slate-100">
            <div className="relative flex items-center text-xs">
              <IconSearch className="pointer-events-none absolute left-3 text-slate-400 h-3.5 w-3.5" />
              <input
                type="text"
                placeholder="Tìm cuộc trò chuyện, nhân viên…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="input-mobile-safe w-full rounded-xl bg-slate-100 py-1.5 pl-9 pr-3 text-slate-900 placeholder:text-slate-400 outline-none focus:bg-white focus:ring-1 focus:ring-black transition-all motion-reduce:transition-none"
              />
            </div>

            {/* Navigation Tabs */}
            <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-[11px] font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setSidebarTab("chats")}
                className={`min-h-[44px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
                  sidebarTab === "chats" ? "bg-white text-black font-semibold shadow-2xs" : "hover:text-black"
                }`}
              >
                Hội thoại
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("channels")}
                className={`min-h-[44px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
                  sidebarTab === "channels" ? "bg-white text-black font-semibold shadow-2xs" : "hover:text-black"
                }`}
              >
                Kênh ({channelConversations.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("directory")}
                className={`min-h-[44px] md:min-h-0 truncate rounded-lg px-1 py-1 transition-all motion-reduce:transition-none ${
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
              {conversationsLoading && (
                <div className="p-4 text-center text-xs text-slate-400">Đang tải cuộc trò chuyện…</div>
              )}
              {!conversationsLoading && chatsList.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-400">
                  <p className="font-semibold text-slate-700">Chưa có tin nhắn nào</p>
                  <p className="mt-1">Chọn tab "Danh bạ" để bắt đầu nhắn tin với đồng nghiệp.</p>
                </div>
              )}
              {chatsList.map((c) => {
                const isSelected = c.id === activeId;
                const convTitle = title(c);
                const isChannel = c.type === "CHANNEL";

                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(c.id)}
                      className={`touch-target-row flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors motion-reduce:transition-none ${
                        isSelected ? "bg-slate-100 border-l-3 border-black" : "hover:bg-slate-50"
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
                          isChannel ? "bg-slate-900 text-white" : "bg-slate-200 text-slate-800"
                        }`}
                      >
                        {isChannel ? "#" : convTitle.slice(0, 2).toUpperCase()}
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
                          {isChannel ? "Kênh phòng ban" : "Tin nhắn cá nhân"}
                        </p>
                      </div>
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
                    onClick={() => setActiveId(c.id)}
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
                              <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 border border-white"></span>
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
          {active ? (
            <ConversationView
              key={active.id}
              conv={active}
              title={title(active)}
              nameOf={nameOf}
              userDeptMap={userDeptMap}
              meId={me?.id ?? ""}
              onBack={() => setActiveId(undefined)}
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
        title="Cấp tài khoản nhân viên mới"
        description="Nhân viên được tạo sẽ lập tức gia nhập Không gian làm việc và đồng bộ vào danh bạ phòng ban."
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
              {inviteMember.isPending ? "Đang tạo…" : "Cấp tài khoản"}
            </button>
          </>
        }
      >
        <form id="messenger-add-member-form" onSubmit={handleAddMember} className="space-y-3.5 text-xs">
          <div>
            <label className="text-xs font-medium text-slate-700">Họ và tên nhân viên</label>
            <input
              type="text"
              required
              placeholder="Ví dụ: Nguyễn Văn Bình"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 outline-none focus:bg-white focus:border-black"
            />
          </div>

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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            <div>
              <label className="text-xs font-medium text-slate-700">Phòng ban</label>
              <select
                className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none focus:bg-white focus:border-black"
              >
                {departments?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-500 border border-slate-100">
            <IconLock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span>Mật khẩu khởi tạo mặc định: <strong className="text-slate-900 font-mono">password123</strong> (Nhân viên có thể đổi sau khi đăng nhập).</span>
          </div>
        </form>
      </Modal>

      {/* ── Modal Tạo Kênh Mới ───────────────────────────────────────────── */}
      <Modal
        open={showNewChannelModal}
        onClose={() => setShowNewChannelModal(false)}
        size="sm"
        title="Tạo kênh thảo luận mới"
        description="Kênh thảo luận công khai cho phòng ban hoặc dự án toàn công ty."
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
              {createConv.isPending ? "Đang tạo…" : "Tạo kênh"}
            </button>
          </>
        }
      >
        <form id="messenger-new-channel-form" onSubmit={handleCreateChannel} className="space-y-3.5 text-xs">
          <div>
            <label className="text-xs font-medium text-slate-700">Tên kênh</label>
            <input
              type="text"
              required
              placeholder="ví dụ: #du-an-moi hoặc #marketing-campaign"
              value={newChannelTitle}
              onChange={(e) => setNewChannelTitle(e.target.value)}
              className="input-mobile-safe mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 outline-none focus:bg-white focus:border-black"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

function ConversationView({
  conv,
  title,
  nameOf,
  userDeptMap,
  meId,
  onBack,
}: {
  conv: Conversation;
  title: string;
  nameOf: (id: string) => string;
  userDeptMap: Map<string, string>;
  meId: string;
  onBack: () => void;
}) {
  const { data: messages, isLoading: messagesLoading } = useMessages(conv.id);
  const send = useSendMessage(conv.id);
  const markRead = useMarkRead(conv.id);
  const react = useReact();
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const navigate = useNavigate();

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length]);

  useEffect(() => {
    const last = messages?.[messages.length - 1];
    if (last) markRead.mutate(last.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages?.length, conv.id]);

  const isChannel = conv.type === "CHANNEL";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Top Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-2 sm:px-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Quay lại"
            className="touch-target flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"
          >
            <IconChevronLeft className="h-5 w-5" />
          </button>
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
              isChannel ? "bg-black text-white" : "bg-slate-200 text-slate-800"
            }`}
          >
            {isChannel ? "#" : title.slice(0, 2).toUpperCase()}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="truncate text-xs font-bold text-slate-900">{title}</span>
            <span className="truncate text-[10px] text-slate-400">
              {isChannel ? "Kênh thảo luận công khai" : "Tin nhắn trực tiếp bảo mật"}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/meetings")}
            aria-label="Họp trực tuyến"
            className="touch-target flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0"
          >
            <svg className="h-3.5 w-3.5 text-slate-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 10l5-3v10l-5-3" />
              <rect width="15" height="12" x="2" y="6" rx="2" />
            </svg>
            <span className="hidden sm:inline">Họp trực tuyến</span>
          </button>
        </div>
      </header>

      {/* Message List */}
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3 sm:p-4 md:p-6 bg-slate-50/50">
        {messagesLoading &&
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={`flex ${i % 2 === 0 ? "justify-start" : "justify-end"}`}>
              <div className="skeleton skeleton-card h-10 w-1/2 max-w-[70%]" />
            </div>
          ))}

        {messages?.map((m) => {
          const mine = m.sender_id === meId;
          const senderName = nameOf(m.sender_id);
          const senderDept = userDeptMap.get(m.sender_id);
          const isNew = !seenIds.current.has(m.id);
          seenIds.current.add(m.id);

          return (
            <div
              key={m.id}
              className={`flex gap-2.5 ${mine ? "justify-end" : "justify-start"} ${isNew ? "reveal-item" : ""}`}
            >
              {!mine && (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[10px] font-semibold text-white">
                  {senderName.slice(0, 2).toUpperCase()}
                </div>
              )}

              <div
                className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-2xs ${
                  mine
                    ? "bg-slate-950 text-white rounded-tr-xs"
                    : "bg-white text-slate-900 border border-slate-200/90 rounded-tl-xs"
                }`}
              >
                {!mine && (
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
                    <span>{senderName}</span>
                    {senderDept && <span className="font-normal text-slate-400">· {senderDept}</span>}
                  </div>
                )}
                {m.deleted_at ? (
                  <em className="text-[11px] opacity-60">Tin nhắn đã được thu hồi</em>
                ) : (
                  <span className="whitespace-pre-wrap break-words">{m.content}</span>
                )}

                {/* Reactions badge */}
                <div className="mt-1.5 flex items-center gap-1 pt-0.5">
                  {(m.reactions ?? []).length > 0 && (
                    <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px]">
                      {Array.from(new Set((m.reactions ?? []).map((r) => r.emoji))).join(" ")}
                    </span>
                  )}
                  {!mine && !m.deleted_at && (
                    <button
                      type="button"
                      className="touch-target inline-flex items-center justify-center rounded opacity-40 hover:opacity-100 hover:bg-slate-100 transition-all motion-reduce:transition-none text-slate-700 md:min-h-0 md:min-w-0 md:p-1"
                      title="Thích tin nhắn"
                      aria-label="Thích tin nhắn"
                      onClick={() => react.mutate({ messageId: m.id, emoji: "👍", add: true })}
                    >
                      <IconThumbUp className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>

      {/* Input Bar */}
      <form
        className="sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white p-2.5 sm:p-3 safe-bottom"
        onSubmit={(e) => {
          e.preventDefault();
          const v = text.trim();
          if (!v) return;
          setText("");
          // Not sent: give the text back, unless the user is already writing something else.
          send.mutate({ content: v }, { onError: () => setText((cur) => cur || v) });
        }}
      >
        <div className="min-w-0 flex-1 text-xs">
          <input
            className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-slate-900 placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all motion-reduce:transition-none"
            placeholder={isChannel ? `Gửi tin nhắn trong ${title}…` : `Nhắn tin cho ${title}…`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <button
          type="submit"
          disabled={!text.trim()}
          className="touch-target-row flex shrink-0 items-center justify-center rounded-xl bg-slate-950 px-4 text-xs font-semibold text-white transition-all motion-reduce:transition-none hover:bg-black disabled:opacity-30 active:scale-95 shadow-sm md:h-9 md:min-h-0"
        >
          Gửi
        </button>
      </form>
    </div>
  );
}
