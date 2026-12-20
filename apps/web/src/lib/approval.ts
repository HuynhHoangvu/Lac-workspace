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

export type ApprovalDefinition = {
  id: string;
  name: string;
  description: string;
  icon: string;
  group_name: string;
  form_schema: FormField[];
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
  action: "submit" | "approve" | "reject" | "cancel" | "comment";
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
    },
  });
}
