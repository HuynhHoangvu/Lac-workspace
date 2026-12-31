import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type FormField = {
  id: string;
  label: string;
  type: "text" | "textarea" | "number" | "date" | "select" | "file";
  required: boolean;
  placeholder?: string;
  options?: string[];
};

/** One level of a template. manager = the sender's head; when = only from this amount. */
export type ApprovalStep = {
  type: "manager" | "dept_head" | "hr" | "admin" | "users";
  user_ids?: string[];
  level?: number; // manager: 1 = direct head, 2 = the head above
  dept_id?: string; // dept_head
  mode?: "any" | "all";
  when?: { field?: string; min?: number; dept_ids?: string[] };
};

export type ApprovalDefinition = {
  id: string;
  name: string;
  description: string;
  icon: string;
  group_name: string;
  form_schema: FormField[];
  steps: ApprovalStep[];
  kind: "" | "leave";
  sla_hours: number; // hours a step may wait before approvers are reminded; 0 = none
  approver_type: "admin" | "manager" | "specific_users";
  approver_ids: string[];
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type TimelineItem = {
  id: string;
  tenant_id: string;
  request_id: string;
  actor_id: string;
  actor_name: string;
  action: "submit" | "approve" | "reject" | "cancel" | "comment" | "remind" | "escalate" | "change";
  comment: string;
  created_at: string;
};

export type ApprovalRequest = {
  id: string;
  tenant_id: string;
  definition_id: string;
  definition_name: string;
  applicant_id: string;
  applicant_name: string;
  title: string;
  form_data: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "cancelled";
  current_step: number;
  step_approvers: string[][];
  step_modes?: ("any" | "all")[];
  can_act: boolean;
  due_at: string | null;
  decided_at: string | null;
  overdue: boolean;
  created_at: string;
  updated_at: string;
  timeline?: TimelineItem[];
};

export type CreateApprovalInput = {
  definition_id: string;
  title: string;
  form_data: Record<string, unknown>;
};

export type ApprovalActionInput = {
  action: "approve" | "reject" | "cancel" | "comment";
  comment?: string;
};

const useWs = () => useActiveWorkspace().id;

export function useApprovalDefinitions() {
  const ws = useWs();
  return useQuery({
    queryKey: ["approval", ws, "definitions"],
    queryFn: async () => (await api<ApprovalDefinition[]>("/approval/definitions")) ?? [],
    enabled: !!ws,
  });
}

export function useApprovalRequests(tab: string = "to_review", status?: string) {
  const ws = useWs();
  const query = new URLSearchParams();
  if (tab) query.set("tab", tab);
  if (status) query.set("status", status);

  return useQuery({
    queryKey: ["approval", ws, "requests", tab, status ?? ""],
    queryFn: async () => (await api<ApprovalRequest[]>(`/approval/requests?${query.toString()}`)) ?? [],
    enabled: !!ws,
  });
}

export function useApprovalRequest(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: ["approval", ws, "request", id],
    queryFn: () => api<ApprovalRequest>(`/approval/requests/${id}`),
    enabled: !!ws && !!id,
  });
}

export function useCreateApprovalRequest() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateApprovalInput) =>
      api<ApprovalRequest>("/approval/requests", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["approval", ws, "requests"] });
    },
  });
}

export function useApprovalAction() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: ApprovalActionInput & { id: string }) =>
      api<ApprovalRequest>(`/approval/requests/${id}/action`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["approval", ws, "requests"] });
      qc.invalidateQueries({ queryKey: ["approval", ws, "request", vars.id] });
      qc.invalidateQueries({ queryKey: ["home"] });
    },
  });
}

export type TemplateInput = {
  name: string;
  description: string;
  group_name: string;
  kind: "" | "leave";
  form_schema: FormField[];
  steps: ApprovalStep[];
  sla_hours?: number;
  active?: boolean;
};

export function useSaveTemplate() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: TemplateInput & { id?: string }) =>
      api<ApprovalDefinition>(id ? `/approval/definitions/${id}` : "/approval/definitions", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approval", ws, "definitions"] }),
  });
}

export type Delegation = { id: string; user_id: string; delegate_id: string; from_date: string; to_date: string };

export function useDelegations() {
  const ws = useWs();
  return useQuery({
    queryKey: ["approval", ws, "delegations"],
    queryFn: async () => (await api<Delegation[]>("/approval/delegations")) ?? [],
    enabled: !!ws,
  });
}

export function useSaveDelegation() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: string; delegate_id?: string; from_date?: string; to_date?: string }) =>
      v.id
        ? api(`/approval/delegations/${v.id}`, { method: "DELETE" })
        : api<Delegation>("/approval/delegations", { method: "POST", body: JSON.stringify(v) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approval", ws, "delegations"] }),
  });
}

/** Approved leave moves to other dates: a new request, approved again; the old one is cancelled. */
export function useChangeLeave() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; start_date: string; end_date: string }) =>
      api<ApprovalRequest>(`/approval/requests/${id}/change`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["approval", ws] }),
  });
}

export type ApprovalReportRow = {
  definition_id: string;
  name: string;
  total: number;
  approved: number;
  rejected: number;
  cancelled: number;
  pending: number;
  overdue: number;
  escalated: number;
  avg_hours: number;
  longest_pending_hours: number;
};

export function useApprovalReport(from: string, to: string, enabled: boolean) {
  const ws = useWs();
  return useQuery({
    queryKey: ["approval", ws, "report", from, to],
    queryFn: async () => (await api<ApprovalReportRow[]>(`/approval/report?from=${from}&to=${to}`)) ?? [],
    enabled: !!ws && enabled,
  });
}
