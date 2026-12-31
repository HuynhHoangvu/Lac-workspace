// What still waits for this person, read from its current state: a row leaves when the work is
// done, not when somebody opened a notification. Shown by the bell and by the assistant.
import { useActiveWorkspace } from "./activeWorkspace";
import { useFeatures } from "./admin";
import { useConversations } from "./chat";
import { useHome, type Home } from "./home";
import { useNotificationPreferences } from "./notifications";

export type Pending = {
  key: "clock" | "approvals" | "review" | "customers" | "tasks" | "notices" | "chat";
  title: string;
  sub?: string;
  to: string;
  n: number;
  late?: boolean;
  /** A single request can be approved right on the row. */
  approve?: string;
};

const names = (b: { count: number; items: { title: string }[] }) => {
  const two = b.items.slice(0, 2).map((i) => i.title);
  return two.join(", ") + (b.count > two.length ? ` và ${b.count - two.length} mục khác` : "");
};

export function pendingOf(h: Home | undefined, unread: { messages: number; chats: number }): Pending[] {
  const out: Pending[] = [];
  const clock = h?.attendance?.due;
  if (clock)
    out.push({ key: "clock", n: 1, to: "/messenger?conversation=lac", title: clock === "in" ? "Bạn chưa vào ca" : "Bạn chưa ra ca", sub: h.attendance?.shift?.name });
  const a = h?.approvals;
  if (a?.count)
    out.push({
      key: "approvals", n: a.count, late: a.items.some((i) => i.flag === "overdue"),
      to: a.count === 1 ? `/approval?request=${a.items[0].id}` : "/approval",
      title: a.count === 1 ? a.items[0].title : `${a.count} đơn chờ bạn duyệt`, sub: a.count === 1 ? a.items[0].sub : names(a),
      approve: a.count === 1 ? a.items[0].id : undefined,
    });
  if (h?.attendance_review?.count)
    out.push({ key: "review", n: h.attendance_review.count, to: "/attendance?tab=review", title: `${h.attendance_review.count} lần chấm công cần xem xét`, sub: names(h.attendance_review) });
  const c = h?.customers;
  if (c?.count)
    out.push({
      key: "customers", n: c.count, late: c.overdue > 0, to: c.count === 1 ? `/crm/deals/${c.items[0].id}` : `/crm?due=${c.overdue ? "late" : "today"}`,
      title: c.overdue ? `${c.count} khách cần liên hệ, ${c.overdue} quá hạn` : `${c.count} khách cần liên hệ hôm nay`, sub: names(c),
    });
  if (h?.tasks?.overdue) out.push({ key: "tasks", n: h.tasks.overdue, late: true, to: "/meegle", title: `${h.tasks.overdue} việc dự án quá hạn` });
  if (h?.notices?.count)
    out.push({ key: "notices", n: h.notices.count, to: h.notices.count === 1 ? `/announcements?id=${h.notices.items[0].id}` : "/announcements", title: `${h.notices.count} thông báo chung chưa đọc`, sub: names(h.notices) });
  if (unread.messages)
    out.push({ key: "chat", n: unread.messages, to: "/messenger", title: `${unread.messages} tin nhắn chưa đọc`, sub: `trong ${unread.chats} cuộc trò chuyện` });
  return out;
}

export const countOf = (l: Pending[]) => l.reduce((n, p) => n + p.n, 0);

export function usePending() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data: features } = useFeatures();
  const chatOn = !!features && features.products.chat !== false;
  const { data: home } = useHome();
  const { data: chats } = useConversations(chatOn ? ws : "");
  const { data: prefs } = useNotificationPreferences();
  const waiting = (chats ?? []).filter((c) => c.unread_count > 0);
  const messages = waiting.reduce((n, c) => n + c.unread_count, 0);
  // Someone who turned chat notices off still sees the number on the Messenger tab, not on the bell.
  const quiet = prefs?.in_app_messages === false;
  const rows = pendingOf(home, { messages: quiet ? 0 : messages, chats: waiting.length })
    .map((r) => (r.key === "clock" && !chatOn ? { ...r, to: "/attendance" } : r));
  return { home, rows, messages };
}
