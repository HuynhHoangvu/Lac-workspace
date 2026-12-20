import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  resource_type?: string;
  resource_id?: string;
  data?: { conversation_id?: string; event_id?: string };
  read_at?: string;
  created_at: string;
};

export type NotificationPreferences = {
  in_app_messages: boolean;
  push_messages: boolean;
  email_digest: "none" | "daily" | "weekly";
  updated_at: string;
};

const key = ["notifications"] as const;
const unreadKey = ["notifications", "unread-count"] as const;

export function useNotifications(enabled = true) {
  return useQuery({ queryKey: key, queryFn: () => api<Notification[]>("/notifications?limit=30"), enabled });
}

export function useUnreadNotifications() {
  return useQuery({
    queryKey: unreadKey,
    queryFn: () => api<{ count: number }>("/notifications/unread-count"),
    refetchInterval: 30_000,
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
