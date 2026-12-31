import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { ProductKey } from "./admin";
import type { Role } from "./workspaceAdmin";

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  status: string;
  my_role?: Role;
  is_hr?: boolean;
  leads?: string[]; // departments the caller heads or deputises
};

const key = ["workspaces"] as const;

export function useWorkspaces() {
  return useQuery<Workspace[]>({ queryKey: key, queryFn: () => api<Workspace[]>("/workspaces") });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; slug: string; products: Record<ProductKey, boolean> }) =>
      api<Workspace>("/workspaces", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useUpdateWorkspace(wsId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; logo_url: string | null }) =>
      api<Workspace>(`/workspaces/${wsId}`, { method: "PATCH", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}
