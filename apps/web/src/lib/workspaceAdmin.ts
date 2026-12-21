import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Role = "OWNER" | "ADMIN" | "MEMBER" | "GUEST";

export type Member = {
  user_id: string;
  email: string;
  display_name: string;
  role: Role;
  status: string;
  joined_at: string | null;
  is_hr: boolean;
};

export type Department = {
  id: string;
  parent_id: string | null;
  name: string;
  path: string;
};

export function useMembers(wsId: string) {
  return useQuery<Member[]>({
    queryKey: ["members", wsId],
    queryFn: () => api<Member[]>(`/workspaces/${wsId}/members`),
    enabled: !!wsId,
  });
}

export function useInviteMember(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; role: Exclude<Role, "OWNER"> }) =>
      api(`/workspaces/${wsId}/invitations`, { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", wsId] });
      qc.invalidateQueries({ queryKey: ["admin", wsId, "invitations"] });
    },
  });
}

export function useChangeRole(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; role: Role }) =>
      api(`/workspaces/${wsId}/members/${input.userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role: input.role }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["members", wsId] }),
  });
}

export function useRemoveMember(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api(`/workspaces/${wsId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["members", wsId] }),
  });
}

export function useDepartments(wsId: string) {
  return useQuery<Department[]>({
    queryKey: ["departments", wsId],
    queryFn: () => api<Department[]>(`/workspaces/${wsId}/departments`),
    enabled: !!wsId,
  });
}

export function useCreateDepartment(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; parent_id: string | null }) =>
      api(`/workspaces/${wsId}/departments`, { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["departments", wsId] }),
  });
}

export function useUpdateDepartment(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      deptId: string;
      name: string;
      reparent?: boolean;
      parent_id?: string | null;
    }) =>
      api(`/workspaces/${wsId}/departments/${input.deptId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: input.name,
          reparent: input.reparent ?? false,
          parent_id: input.parent_id ?? null,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["departments", wsId] }),
  });
}

export function useAssignToDepartment(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { deptId: string; userId: string }) =>
      api(`/workspaces/${wsId}/departments/${input.deptId}/members`, {
        method: "POST",
        body: JSON.stringify({ user_id: input.userId }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["department-members", wsId] }),
  });
}

export type DeptRole = "HEAD" | "DEPUTY" | "MEMBER";
export type DepartmentMember = { department_id: string; user_id: string; role: DeptRole };

export function useSetDepartmentRole(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { deptId: string; userId: string; role: DeptRole }) =>
      api(`/workspaces/${wsId}/departments/${input.deptId}/members/${input.userId}/role`, {
        method: "PUT",
        body: JSON.stringify({ role: input.role }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["department-members", wsId] });
      qc.invalidateQueries({ queryKey: ["workspaces"] });
    },
  });
}

export function useSetHR(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { userId: string; isHR: boolean }) =>
      api(`/workspaces/${wsId}/members/${input.userId}/hr`, { method: "PUT", body: JSON.stringify({ is_hr: input.isHR }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["members", wsId] });
      qc.invalidateQueries({ queryKey: ["workspaces"] });
    },
  });
}

export function useDepartmentMembers(wsId: string) {
  return useQuery<DepartmentMember[]>({
    queryKey: ["department-members", wsId],
    queryFn: () => api<DepartmentMember[]>(`/workspaces/${wsId}/department-members`),
    enabled: !!wsId,
  });
}

export function useRemoveFromDepartment(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { deptId: string; userId: string }) =>
      api(`/workspaces/${wsId}/departments/${input.deptId}/members/${input.userId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["department-members", wsId] }),
  });
}

export function useDeleteDepartment(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deptId: string) => api(`/workspaces/${wsId}/departments/${deptId}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["departments", wsId] });
      qc.invalidateQueries({ queryKey: ["department-members", wsId] });
    },
  });
}
