import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type TriggerType = "event" | "schedule" | "webhook";

export type Automation = {
  id: string;
  name: string;
  trigger_type: TriggerType;
  trigger_config: Record<string, unknown>;
  status: "active" | "paused";
  last_run_at: string | null;
};

export type Step = { kind: "condition" | "action"; config: Record<string, unknown> };

export type Run = {
  id: string;
  status: "running" | "success" | "failed" | "skipped";
  trigger_data: unknown;
  log: unknown;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

const key = ["automations"] as const;

export const useAutomations = () =>
  useQuery<Automation[]>({ queryKey: key, queryFn: () => api<Automation[]>("/automations") });

export const useAutomation = (id: string) =>
  useQuery<{ automation: Automation; steps: Step[] }>({
    queryKey: ["automation", id],
    queryFn: () => api(`/automations/${id}`),
    enabled: !!id,
  });

export function useCreateAutomation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; trigger_type: TriggerType; trigger_config?: object }) =>
      api<Automation>("/automations", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useUpdateAutomation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; status: string; trigger_config: object }) =>
      api<Automation>(`/automations/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["automation", id] });
    },
  });
}

export function useDeleteAutomation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/automations/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useSetSteps(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (steps: Step[]) =>
      api(`/automations/${id}/steps`, { method: "PUT", body: JSON.stringify({ steps }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automation", id] }),
  });
}

export const useRuns = (id: string) =>
  useQuery<Run[]>({
    queryKey: ["runs", id],
    queryFn: () => api<Run[]>(`/automations/${id}/runs`),
    enabled: !!id,
    refetchInterval: 60_000, // the socket says when a run moves; this only catches up
  });

export function useTrigger(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: object) =>
      api<{ run_id: string }>(`/automations/${id}/trigger`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["runs", id] }),
  });
}

export type DryRun = {
  status: "success" | "skipped" | "failed";
  steps: { step: number; kind: "condition" | "action"; result: "passed" | "not_met" | "would_run" | "error"; detail?: string }[];
};

/** Walks the given (possibly unsaved) steps against sample data without sending or writing anything. */
export function useDryRun(id: string) {
  return useMutation({
    mutationFn: (input: { data: object; steps: Step[] }) =>
      api<DryRun>(`/automations/${id}/dry-run`, { method: "POST", body: JSON.stringify(input) }),
  });
}
