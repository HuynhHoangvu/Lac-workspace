import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type TranscriptSegment = {
  speaker: string;
  timestamp: string;
  text: string;
};

export type ActionItem = {
  id: string;
  task: string;
  assignee: string;
  due_date?: string;
  completed: boolean;
};

export type Minute = {
  id: string;
  tenant_id: string;
  creator_id: string;
  creator_name?: string;
  meeting_id?: string;
  meeting_title?: string;
  title: string;
  recording_url: string;
  duration_seconds: number;
  status: "recording" | "processing" | "ready";
  summary: string;
  key_points: string[];
  action_items: ActionItem[];
  transcript: TranscriptSegment[];
  notes: string;
  created_at: string;
  updated_at: string;
};

export type CreateMinuteInput = {
  meeting_id?: string;
  title: string;
  duration_seconds?: number;
  recording_url?: string;
  summary?: string;
  key_points?: string[];
  action_items?: ActionItem[];
  transcript?: TranscriptSegment[];
  notes?: string;
};

export type UpdateMinuteInput = {
  title?: string;
  summary?: string;
  key_points?: string[];
  action_items?: ActionItem[];
  transcript?: TranscriptSegment[];
  notes?: string;
  status?: "recording" | "processing" | "ready";
};

const useWs = () => useActiveWorkspace().id;

export function useMinutes(meetingId?: string, search?: string) {
  const ws = useWs();
  const q = new URLSearchParams();
  if (meetingId) q.set("meeting_id", meetingId);
  if (search) q.set("q", search);
  const qs = q.toString() ? `?${q.toString()}` : "";

  return useQuery({
    queryKey: ["minutes", ws, "list", meetingId ?? "", search ?? ""],
    queryFn: async () => (await api<Minute[]>(`/minutes${qs}`)) ?? [],
    enabled: !!ws,
  });
}

export function useMinute(id: string | null) {
  const ws = useWs();
  return useQuery({
    queryKey: ["minutes", ws, "detail", id],
    queryFn: () => api<Minute>(`/minutes/${id}`),
    enabled: !!ws && !!id,
  });
}

export function useCreateMinute() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateMinuteInput) =>
      api<Minute>("/minutes", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["minutes", ws] });
    },
  });
}

export function useUpdateMinute() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: UpdateMinuteInput & { id: string }) =>
      api<Minute>(`/minutes/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["minutes", ws] });
      qc.invalidateQueries({ queryKey: ["minutes", ws, "detail", vars.id] });
    },
  });
}

export function useDeleteMinute() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/minutes/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["minutes", ws] });
    },
  });
}

export function useGenerateAISummary() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<Minute>(`/minutes/${id}/ai-generate`, { method: "POST" }),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["minutes", ws] });
      qc.invalidateQueries({ queryKey: ["minutes", ws, "detail", id] });
    },
  });
}

export function useToggleActionItem() {
  const ws = useWs();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      minuteId,
      itemId,
      completed,
    }: {
      minuteId: string;
      itemId: string;
      completed: boolean;
    }) =>
      api<Minute>(`/minutes/${minuteId}/action-items/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ completed }),
      }),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["minutes", ws] });
      qc.invalidateQueries({ queryKey: ["minutes", ws, "detail", vars.minuteId] });
    },
  });
}
