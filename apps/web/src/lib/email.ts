import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type EmailRecipient = {
  email: string;
  name: string;
};

export type EmailAttachment = {
  id: string;
  name: string;
  size: number;
  type: string;
};

export type EmailMessage = {
  id: string;
  tenant_id: string;
  thread_id: string;
  folder: "inbox" | "sent" | "drafts" | "trash";
  sender_email: string;
  sender_name: string;
  recipients: EmailRecipient[];
  subject: string;
  body_html: string;
  body_text: string;
  attachments: EmailAttachment[];
  is_read: boolean;
  is_starred: boolean;
  created_at: string;
};

export type SendEmailInput = {
  recipients: EmailRecipient[];
  subject: string;
  body_html: string;
  body_text: string;
  attachments?: EmailAttachment[];
  is_draft?: boolean;
};

// ── Hooks ───────────────────────────────────────────────────────────────────

export function useEmails(filter?: { folder?: string; starred?: boolean; search?: string }) {
  const wsId = useActiveWorkspace((s) => s.id);
  const params = new URLSearchParams();
  if (filter?.folder) params.set("folder", filter.folder);
  if (filter?.starred) params.set("starred", "true");
  if (filter?.search) params.set("q", filter.search);
  const qStr = params.toString() ? `?${params.toString()}` : "";

  return useQuery<EmailMessage[]>({
    queryKey: ["emails", wsId, filter?.folder, filter?.starred, filter?.search],
    queryFn: () => api<EmailMessage[]>(`/email/messages${qStr}`),
    enabled: !!wsId,
  });
}

export function useEmail(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<EmailMessage>({
    queryKey: ["email", wsId, id],
    queryFn: () => api<EmailMessage>(`/email/messages/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useSendEmail() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: SendEmailInput) =>
      api<EmailMessage>("/email/messages", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["emails", wsId] });
    },
  });
}

export function useMarkEmailRead() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, is_read }: { id: string; is_read: boolean }) =>
      api<{ is_read: boolean }>(`/email/messages/${id}/read`, { method: "POST", body: JSON.stringify({ is_read }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["emails", wsId] });
      void qc.invalidateQueries({ queryKey: ["email", wsId, vars.id] });
    },
  });
}

export function useMarkEmailStarred() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, is_starred }: { id: string; is_starred: boolean }) =>
      api<{ is_starred: boolean }>(`/email/messages/${id}/star`, { method: "POST", body: JSON.stringify({ is_starred }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["emails", wsId] });
      void qc.invalidateQueries({ queryKey: ["email", wsId, vars.id] });
    },
  });
}

export function useDeleteEmail() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/email/messages/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["emails", wsId] });
    },
  });
}
