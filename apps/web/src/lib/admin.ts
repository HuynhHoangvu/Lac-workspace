// Admin Console data hooks (docs/ADMIN_CONSOLE.md). All calls are scoped to the
// active workspace through the X-Workspace-Id header set by api().

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { getActiveWorkspaceId, useActiveWorkspace } from "./activeWorkspace";
import { useWorkspaces } from "./workspaces";
import type { Role } from "./workspaceAdmin";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080";

// ── role ───────────────────────────────────────────────────────────────────

/** The caller's role in the active workspace, or undefined while loading. */
export function useMyRole(): Role | undefined {
  const id = useActiveWorkspace((s) => s.id);
  const { data } = useWorkspaces();
  return data?.find((w) => w.id === id)?.my_role;
}

/** What the caller oversees: admins and HR the whole company, heads their departments. */
export function useMyAccess() {
  const id = useActiveWorkspace((s) => s.id);
  const { data } = useWorkspaces();
  const w = data?.find((x) => x.id === id);
  const admin = isAdminRole(w?.my_role);
  const hr = !!w?.is_hr;
  const leads = w?.leads ?? [];
  return { admin, hr, leads, reviewer: admin || hr || leads.length > 0 };
}

export const isAdminRole = (r?: Role) => r === "OWNER" || r === "ADMIN";

// ── types ──────────────────────────────────────────────────────────────────

export type ProductKey =
  | "chat"
  | "docs"
  | "base"
  | "meetings"
  | "calendar"
  | "attendance"
  | "approval"
  | "forms"
  | "minutes"
  | "okr"
  | "slides"
  | "meegle"
  | "webinar"
  | "email"
  | "rooms"
  | "copilot"
  | "automations"
  | "records"
  | "logistics"
  | "retail"
  | "manufacturing"
  | "real_estate"
  | "education"
  | "hospitality"
  | "healthcare";

export type Company = {
  legal_name: string;
  industry: string;
  size: "" | "1-10" | "11-50" | "51-200" | "201-1000" | "1000+";
  contact_email: string;
};

export type Security = {
  session_ttl_hours: number;
  invite_domains: string[];
  members_can_invite: boolean;
  guest_allowed: boolean;
};

export type AdminSettings = {
  company: Company;
  products: Record<ProductKey, boolean>;
  security: Security;
  updated_at: string | null;
};

export type AuditEntry = {
  id: string;
  action: string;
  actor_id: string | null;
  actor_name: string;
  actor_email: string;
  resource_type: string | null;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  created_at: string;
};

export type OverviewStats = {
  members_active: number;
  members_suspended: number;
  admins: number;
  guests: number;
  invites_pending: number;
  departments: number;
  storage_bytes: number;
  files: number;
  messages_7d: number;
  docs_7d: number;
  records_7d: number;
  meetings_7d: number;
  plan: string;
};

export type Invitation = {
  id: string;
  email: string;
  role: Exclude<Role, "OWNER">;
  status: "pending" | "accepted" | "revoked" | "expired";
  invited_by: string;
  inviter_name: string;
  expires_at: string;
  created_at: string;
};

export type AdminSession = {
  id: string;
  kind: "web" | "mobile";
  user_id: string;
  email: string;
  display_name: string;
  role: Role;
  user_agent: string;
  device_label: string;
  ip: string;
  created_at: string;
  expires_at: string;
  current: boolean;
};

export type DayPoint = {
  day: string;
  active_users: number;
  messages: number;
  docs: number;
  records: number;
  meetings: number;
};

// ── queries ────────────────────────────────────────────────────────────────

const wsKey = (...k: unknown[]) => ["admin", getActiveWorkspaceId(), ...k];

export function useFeatures() {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<{ products: Record<ProductKey, boolean> }>({
    queryKey: ["admin", id, "features"],
    queryFn: () => api("/admin/features"),
    enabled: !!id,
    staleTime: 30_000,
  });
}

export function useOverview() {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<{ stats: OverviewStats; recent_audit: AuditEntry[] }>({
    queryKey: ["admin", id, "overview"],
    queryFn: () => api("/admin/overview"),
    enabled: !!id,
  });
}

export function useAnalytics(range: "7d" | "30d" | "90d") {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<DayPoint[]>({
    queryKey: ["admin", id, "analytics", range],
    queryFn: () => api(`/admin/analytics?range=${range}`),
    enabled: !!id,
  });
}

export function useAdminSettings() {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<AdminSettings>({
    queryKey: ["admin", id, "settings"],
    queryFn: () => api("/admin/settings"),
    enabled: !!id,
  });
}

function useSettingsMutation<T>(path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => api<AdminSettings>(`/admin/settings/${path}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (data) => {
      qc.setQueryData(wsKey("settings"), data);
      qc.invalidateQueries({ queryKey: wsKey("features") });
    },
  });
}

export const useUpdateCompany = () => useSettingsMutation<Company>("company");
export const useUpdateProducts = () => useSettingsMutation<{ products: Partial<Record<ProductKey, boolean>> }>("products");
export const useUpdateSecurity = () => useSettingsMutation<Security>("security");

export function useInvitations() {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<Invitation[]>({
    queryKey: ["admin", id, "invitations"],
    queryFn: () => api("/admin/invitations"),
    enabled: !!id,
  });
}

export function useInvitationAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "revoke" | "resend" }) =>
      action === "revoke"
        ? api(`/admin/invitations/${id}`, { method: "DELETE" })
        : api(`/admin/invitations/${id}/resend`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: wsKey("invitations") }),
  });
}

export function useMemberAction(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, action }: { userId: string; action: "suspend" | "reactivate" | "sign-out" }) =>
      api(`/admin/members/${userId}/${action}`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", wsId] });
      qc.invalidateQueries({ queryKey: wsKey("sessions") });
    },
  });
}

export function useSessions(userId = "") {
  const id = useActiveWorkspace((s) => s.id);
  return useQuery<AdminSession[]>({
    queryKey: ["admin", id, "sessions", userId],
    queryFn: () => api(`/admin/sessions${userId ? `?user=${encodeURIComponent(userId)}` : ""}`),
    enabled: !!id,
  });
}

export function useRevokeSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api(`/admin/sessions/${sessionId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: wsKey("sessions") }),
  });
}

export type AuditQuery = { action?: string; actor?: string; resource_type?: string; from?: string; to?: string };

/** Fetches one audit page; the envelope's meta carries next_cursor, so this
 *  bypasses api() (which drops meta). */
export async function fetchAuditPage(q: AuditQuery, cursor?: string) {
  const params = new URLSearchParams();
  Object.entries(q).forEach(([k, v]) => v && params.set(k, v));
  if (cursor) params.set("cursor", cursor);
  params.set("limit", "50");
  const ws = getActiveWorkspaceId();
  const res = await fetch(`${BASE_URL}/api/v1/admin/audit-logs?${params}`, {
    credentials: "include",
    headers: ws ? { "X-Workspace-Id": ws } : {},
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message ?? res.statusText);
  return { entries: body.data as AuditEntry[], next: (body.meta?.next_cursor as string) || "" };
}
