import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type WebinarStatus = "draft" | "scheduled" | "live" | "ended";

export type Webinar = {
  id: string;
  tenant_id: string;
  title: string;
  description: string;
  cover_url: string;
  speaker_name: string;
  speaker_title: string;
  speaker_avatar: string;
  status: WebinarStatus;
  scheduled_start: string;
  scheduled_end: string;
  stream_url: string;
  is_public: boolean;
  max_attendees: number;
  recording_file_id?: string;
  created_by?: string;
  attendee_count: number;
  created_at: string;
  updated_at: string;
};

export type Registration = {
  id: string;
  tenant_id: string;
  webinar_id: string;
  user_id?: string;
  name: string;
  email: string;
  company: string;
  registered_at: string;
  attended: boolean;
};

export type QAItem = {
  id: string;
  tenant_id: string;
  webinar_id: string;
  user_id?: string;
  user_name: string;
  question: string;
  upvotes: number;
  is_answered: boolean;
  answer: string;
  created_at: string;
};

export type PollOption = {
  id: string;
  text: string;
  votes: number;
};

export type Poll = {
  id: string;
  tenant_id: string;
  webinar_id: string;
  question: string;
  options: PollOption[];
  status: "active" | "closed";
  created_at: string;
};

export type CreateWebinarInput = {
  title: string;
  description?: string;
  cover_url?: string;
  speaker_name?: string;
  speaker_title?: string;
  speaker_avatar?: string;
  scheduled_start: string;
  scheduled_end: string;
  stream_url?: string;
  is_public?: boolean;
  max_attendees?: number;
};

export type UpdateWebinarInput = {
  title?: string;
  description?: string;
  cover_url?: string;
  speaker_name?: string;
  speaker_title?: string;
  speaker_avatar?: string;
  status?: WebinarStatus;
  scheduled_start?: string;
  scheduled_end?: string;
  stream_url?: string;
  is_public?: boolean;
  max_attendees?: number;
};

export type RegisterInput = {
  name: string;
  email: string;
  company?: string;
};

// ── Hooks ───────────────────────────────────────────────────────────────────

export function useWebinars(filter?: { status?: string; search?: string }) {
  const wsId = useActiveWorkspace((s) => s.id);
  const params = new URLSearchParams();
  if (filter?.status) params.set("status", filter.status);
  if (filter?.search) params.set("q", filter.search);
  const qStr = params.toString() ? `?${params.toString()}` : "";

  return useQuery<Webinar[]>({
    queryKey: ["webinars", wsId, filter?.status, filter?.search],
    queryFn: () => api<Webinar[]>(`/webinars/webinars${qStr}`),
    enabled: !!wsId,
  });
}

export function useWebinar(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Webinar>({
    queryKey: ["webinar", wsId, id],
    queryFn: () => api<Webinar>(`/webinars/webinars/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateWebinar() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateWebinarInput) =>
      api<Webinar>("/webinars/webinars", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["webinars", wsId] });
    },
  });
}

export function useUpdateWebinar() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateWebinarInput & { id: string }) =>
      api<Webinar>(`/webinars/webinars/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinars", wsId] });
      void qc.invalidateQueries({ queryKey: ["webinar", wsId, vars.id] });
    },
  });
}

export function useDeleteWebinar() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/webinars/webinars/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["webinars", wsId] });
    },
  });
}

export function useSetWebinarStatus() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: WebinarStatus }) =>
      api<void>(`/webinars/webinars/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinars", wsId] });
      void qc.invalidateQueries({ queryKey: ["webinar", wsId, vars.id] });
    },
  });
}

export function useRegistrations(webinarId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Registration[]>({
    queryKey: ["webinar-registrations", wsId, webinarId],
    queryFn: () => api<Registration[]>(`/webinars/webinars/${webinarId}/registrations`),
    enabled: !!wsId && !!webinarId,
  });
}

export function useRegisterWebinar() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ webinarId, ...body }: RegisterInput & { webinarId: string }) =>
      api<Registration>(`/webinars/webinars/${webinarId}/register`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-registrations", wsId, vars.webinarId] });
      void qc.invalidateQueries({ queryKey: ["webinars", wsId] });
      void qc.invalidateQueries({ queryKey: ["webinar", wsId, vars.webinarId] });
    },
  });
}

export function useWebinarQA(webinarId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<QAItem[]>({
    queryKey: ["webinar-qa", wsId, webinarId],
    queryFn: () => api<QAItem[]>(`/webinars/webinars/${webinarId}/qa`),
    enabled: !!wsId && !!webinarId,
  });
}

export function useAskQA() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ webinarId, question, user_name }: { webinarId: string; question: string; user_name?: string }) =>
      api<QAItem>(`/webinars/webinars/${webinarId}/qa`, { method: "POST", body: JSON.stringify({ question, user_name: user_name || "" }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-qa", wsId, vars.webinarId] });
    },
  });
}

export function useUpvoteQA() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ qaId, webinarId: _webinarId }: { qaId: string; webinarId: string }) =>
      api<void>(`/webinars/webinars/qa/${qaId}/upvote`, { method: "POST" }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-qa", wsId, vars.webinarId] });
    },
  });
}

export function useAnswerQA() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ qaId, webinarId: _webinarId, answer }: { qaId: string; webinarId: string; answer: string }) =>
      api<void>(`/webinars/webinars/qa/${qaId}/answer`, { method: "POST", body: JSON.stringify({ answer }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-qa", wsId, vars.webinarId] });
    },
  });
}

export function useWebinarPolls(webinarId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Poll[]>({
    queryKey: ["webinar-polls", wsId, webinarId],
    queryFn: () => api<Poll[]>(`/webinars/webinars/${webinarId}/polls`),
    enabled: !!wsId && !!webinarId,
  });
}

export function useCreatePoll() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ webinarId, question, options }: { webinarId: string; question: string; options: string[] }) =>
      api<Poll>(`/webinars/webinars/${webinarId}/polls`, { method: "POST", body: JSON.stringify({ question, options }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-polls", wsId, vars.webinarId] });
    },
  });
}

export function useVotePoll() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ pollId, webinarId: _webinarId, option_id }: { pollId: string; webinarId: string; option_id: string }) =>
      api<void>(`/webinars/webinars/polls/${pollId}/vote`, { method: "POST", body: JSON.stringify({ option_id }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["webinar-polls", wsId, vars.webinarId] });
    },
  });
}
