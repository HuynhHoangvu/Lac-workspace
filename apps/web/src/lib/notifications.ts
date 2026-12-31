import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  resource_type?: string;
  resource_id?: string;
  data?: { conversation_id?: string; event_id?: string; link?: string; urgent?: string };
  read_at?: string;
  created_at: string;
};

export type NotificationPreferences = {
  in_app_messages: boolean;
  push_messages: boolean;
  email_digest: "none" | "daily" | "weekly";
  updated_at: string;
};

// Where a click opens. New notes carry data.link from the server; older ones are mapped here.
export function linkOf(n: Notification): string | undefined {
  if (n.data?.link) return n.data.link;
  const id = encodeURIComponent(n.resource_id ?? "");
  if (n.data?.conversation_id) return `/messenger?conversation=${encodeURIComponent(n.data.conversation_id)}`;
  if (n.type.startsWith("calendar.")) {
    const ev = n.data?.event_id;
    return ev && n.type !== "calendar.cancelled" ? `/calendar?event=${encodeURIComponent(ev)}` : "/calendar";
  }
  if (n.resource_type === "approval_request") return id ? `/approval?request=${id}` : "/approval";
  if (n.resource_type === "crm_deal") return id ? `/crm/deals/${id}` : "/crm";
  if (n.type === "attendance.pending") return "/attendance?tab=review";
  if (n.resource_type === "attendance_record") return "/attendance";
  if (n.resource_type === "form_response") return "/forms";
  if (n.resource_type === "announcement") return `/announcements?id=${id}`;
  if (n.type.startsWith("approval")) return "/approval";
  return undefined;
}

const key = ["notifications"] as const;
const unreadKey = ["notifications", "unread-count"] as const;

/** "do" is what waits for this person, "fyi" is everything else. */
export type Box = "do" | "fyi";

export function useNotifications(box: Box, enabled = true) {
  return useQuery({ queryKey: [...key, box], queryFn: () => api<Notification[]>(`/notifications?limit=30&box=${box}`), enabled });
}

/** The video room behind a reminder or a "meeting is on" note, while it is still fresh. */
export function joinOf(n: Notification, now = Date.now()): string | undefined {
  const link = n.data?.link;
  const live = n.type === "calendar.reminder" || n.type === "calendar.meeting_started";
  return live && link?.startsWith("/meetings?room=") && now - Date.parse(n.created_at) < 2 * 3600e3 ? link : undefined;
}

/** The newest notes of both lists, for what pops up while the app is open. */
export function useLatestNotifications() {
  return useQuery({ queryKey: [...key, "latest"], queryFn: () => api<Notification[]>("/notifications?limit=5") });
}

export function useUnreadNotifications() {
  return useQuery({
    queryKey: unreadKey,
    queryFn: () => api<{ count: number; todo: number; fyi: number }>("/notifications/unread-count"),
    refetchInterval: 120_000, // the socket says when something new arrives; this only catches up
  });
}

export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: unreadKey });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api("/notifications/read-all", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: unreadKey });
    },
  });
}

export function useNotificationPreferences(enabled = true) {
  return useQuery({
    queryKey: ["notifications", "preferences"],
    queryFn: () => api<NotificationPreferences>("/notifications/preferences"),
    enabled,
  });
}

export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Pick<NotificationPreferences, "in_app_messages" | "push_messages" | "email_digest">) =>
      api<NotificationPreferences>("/notifications/preferences", {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    onSuccess: (data) => qc.setQueryData(["notifications", "preferences"], data),
  });
}

export type PushDevice = {
  id: string;
  platform: "ios" | "android" | "web";
  provider: "apns" | "fcm" | "webpush";
  device_label: string;
  last_seen_at: string;
  revoked_at: string | null;
  created_at: string;
};

const devicesKey = ["notifications", "devices"] as const;

export function usePushDevices() {
  return useQuery({
    queryKey: devicesKey,
    queryFn: () => api<PushDevice[]>("/notifications/devices"),
  });
}

export function useRevokePushDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/notifications/devices/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: devicesKey }),
  });
}

export type Announcement = {
  id: string;
  sender_id: string;
  sender_name: string;
  title: string;
  body: string;
  scope: "company" | "departments" | "people";
  require_ack: boolean;
  reminded_at: string | null;
  created_at: string;
  total: number;
  read_count: number;
  ack_count: number;
  my_read_at: string | null;
  my_acked_at: string | null;
  mine: boolean;
  recipients?: { user_id: string; name: string; read_at: string | null; acked_at: string | null }[];
};

export type AnnounceInput = {
  title: string;
  body: string;
  scope: Announcement["scope"];
  dept_ids?: string[];
  user_ids?: string[];
  require_ack: boolean;
};

export function useAnnouncements(box: "inbox" | "sent") {
  return useQuery({
    queryKey: ["announcements", box],
    queryFn: () => api<Announcement[]>(`/notifications/announcements?box=${box}`),
  });
}

export function useAnnouncement(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["announcements", "one", id],
    enabled: !!id,
    queryFn: async () => {
      const a = await api<Announcement>(`/notifications/announcements/${id}`);
      // Opening it marked it read on the server.
      void qc.invalidateQueries({ queryKey: ["announcements", "inbox"] });
      void qc.invalidateQueries({ queryKey: key });
      return a;
    },
  });
}

function useAnnouncementAction<T, R>(fn: (arg: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["announcements"] });
      void qc.invalidateQueries({ queryKey: key });
    },
  });
}

export const useSendAnnouncement = () =>
  useAnnouncementAction((input: AnnounceInput) =>
    api<Announcement>("/notifications/announcements", { method: "POST", body: JSON.stringify(input) }),
  );
export const useAckAnnouncement = () =>
  useAnnouncementAction((id: string) => api(`/notifications/announcements/${id}/ack`, { method: "POST" }));
export const useRemindAnnouncement = () =>
  useAnnouncementAction((id: string) =>
    api<{ reminded: number }>(`/notifications/announcements/${id}/remind`, { method: "POST" }),
  );

// Web Push: the browser subscribes with the server's public key and the subscription is
// stored as a device. Returns a reason in Vietnamese when it cannot.
export async function enablePushHere(): Promise<string | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "Trình duyệt này chưa hỗ trợ. Trên iPhone, hãy thêm Lạc vào Màn hình chính rồi mở từ đó.";
  }
  const { public_key } = await api<{ public_key: string }>("/notifications/push-key");
  if (!public_key) return "Máy chủ chưa bật thông báo đẩy (thiếu khóa VAPID).";
  if ((await window.Notification.requestPermission()) !== "granted") return "Bạn chưa cho phép thông báo trong trình duyệt.";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64Url(public_key) }));
  await api("/notifications/devices", {
    method: "POST",
    body: JSON.stringify({
      platform: "web",
      provider: "webpush",
      push_token: JSON.stringify(sub),
      device_label: navigator.userAgent.slice(0, 120),
    }),
  });
  return null;
}

function base64Url(s: string) {
  const raw = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
