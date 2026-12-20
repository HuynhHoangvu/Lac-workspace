import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type OkrCycle = {
  id: string;
  tenant_id: string;
  title: string;
  start_date: string;
  end_date: string;
  status: "active" | "closed" | "upcoming";
  created_at: string;
};

export type KeyResult = {
  id: string;
  tenant_id: string;
  objective_id: string;
  title: string;
  type: "percentage" | "number" | "currency" | "boolean";
  start_value: number;
  target_value: number;
  current_value: number;
  unit: string;
  confidence: number;
  owner_id: string;
  owner_name: string;
  progress: number;
  created_at: string;
  updated_at: string;
};

export type Checkin = {
  id: string;
  tenant_id: string;
  key_result_id: string;
  objective_id: string;
  user_id: string;
  user_name: string;
  previous_value: number;
  new_value: number;
  confidence: number;
  note: string;
  created_at: string;
};

export type Objective = {
  id: string;
  tenant_id: string;
  cycle_id: string;
  title: string;
  description: string;
  level: "company" | "department" | "individual";
  department_id?: string;
  department_name: string;
  owner_id: string;
  owner_name: string;
  owner_avatar: string;
  status: "on_track" | "at_risk" | "behind" | "achieved";
  progress: number;
  parent_id?: string;
  key_results: KeyResult[];
  children?: Objective[];
  created_at: string;
  updated_at: string;
};

export type OkrStats = {
  total_objectives: number;
  on_track_count: number;
  at_risk_count: number;
  behind_count: number;
  achieved_count: number;
  average_progress: number;
};

export type CreateObjectiveInput = {
  cycle_id: string;
  title: string;
  description?: string;
  level: "company" | "department" | "individual";
  department_id?: string;
  department_name?: string;
  owner_id?: string;
  owner_name?: string;
  parent_id?: string;
};

export type UpdateObjectiveInput = {
  title?: string;
  description?: string;
  level?: "company" | "department" | "individual";
  department_id?: string;
  department_name?: string;
  owner_id?: string;
  owner_name?: string;
  status?: "on_track" | "at_risk" | "behind" | "achieved";
  progress?: number;
  parent_id?: string;
};

export type CreateKeyResultInput = {
  objective_id: string;
  title: string;
  type: "percentage" | "number" | "currency" | "boolean";
  start_value: number;
  target_value: number;
  current_value?: number;
  unit: string;
  confidence?: number;
  owner_id?: string;
  owner_name?: string;
};

export type UpdateKeyResultInput = {
  title?: string;
  target_value?: number;
  current_value?: number;
  unit?: string;
  confidence?: number;
  owner_id?: string;
  owner_name?: string;
};

export type CreateCheckinInput = {
  new_value: number;
  confidence: number;
  note: string;
};

export function useOkrCycles() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<OkrCycle[]>({
    queryKey: ["okr-cycles", wsId],
    queryFn: () => api<OkrCycle[]>("/okr/cycles"),
    enabled: !!wsId,
  });
}

export function useCreateOkrCycle() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: { title: string; start_date: string; end_date: string }) =>
      api<OkrCycle>("/okr/cycles", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-cycles", wsId] });
    },
  });
}

export function useOkrStats(cycleId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<OkrStats>({
    queryKey: ["okr-stats", wsId, cycleId],
    queryFn: () => api<OkrStats>(`/okr/stats${cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ""}`),
    enabled: !!wsId,
  });
}

export function useOkrObjectives(params?: {
  cycle_id?: string;
  level?: string;
  owner_id?: string;
  q?: string;
}) {
  const wsId = useActiveWorkspace((s) => s.id);
  const qp = new URLSearchParams();
  if (params?.cycle_id) qp.set("cycle_id", params.cycle_id);
  if (params?.level) qp.set("level", params.level);
  if (params?.owner_id) qp.set("owner_id", params.owner_id);
  if (params?.q) qp.set("q", params.q);

  const queryStr = qp.toString() ? `?${qp.toString()}` : "";

  return useQuery<Objective[]>({
    queryKey: ["okr-objectives", wsId, params],
    queryFn: () => api<Objective[]>(`/okr/objectives${queryStr}`),
    enabled: !!wsId,
  });
}

export function useOkrTree(cycleId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Objective[]>({
    queryKey: ["okr-tree", wsId, cycleId],
    queryFn: () => api<Objective[]>(`/okr/tree${cycleId ? `?cycle_id=${encodeURIComponent(cycleId)}` : ""}`),
    enabled: !!wsId,
  });
}

export function useOkrObjective(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Objective>({
    queryKey: ["okr-objective", wsId, id],
    queryFn: () => api<Objective>(`/okr/objectives/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateObjective() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateObjectiveInput) =>
      api<Objective>("/okr/objectives", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useUpdateObjective() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateObjectiveInput & { id: string }) =>
      api<Objective>(`/okr/objectives/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-objective", wsId, vars.id] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useDeleteObjective() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) => api<void>(`/okr/objectives/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useCreateKeyResult() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateKeyResultInput) =>
      api<KeyResult>("/okr/key-results", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useUpdateKeyResult() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateKeyResultInput & { id: string }) =>
      api<KeyResult>(`/okr/key-results/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useDeleteKeyResult() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) => api<void>(`/okr/key-results/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}

export function useKeyResultCheckins(krId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Checkin[]>({
    queryKey: ["okr-checkins", wsId, krId],
    queryFn: () => api<Checkin[]>(`/okr/key-results/${krId}/checkins`),
    enabled: !!wsId && !!krId,
  });
}

export function useCreateCheckin() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ keyResultId, ...body }: CreateCheckinInput & { keyResultId: string }) =>
      api<Checkin>(`/okr/key-results/${keyResultId}/checkins`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["okr-checkins", wsId, vars.keyResultId] });
      void qc.invalidateQueries({ queryKey: ["okr-objectives", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-tree", wsId] });
      void qc.invalidateQueries({ queryKey: ["okr-stats", wsId] });
    },
  });
}
