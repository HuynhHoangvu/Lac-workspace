import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Meeting = {
  id: string;
  title: string;
  room_name: string;
  status: "SCHEDULED" | "ACTIVE" | "ENDED";
  created_by: string;
  created_at: string;
  ended_at?: string;
};

export type MeetingToken = {
  token: string;
  url: string;
  room_name: string;
  identity: string;
};

const meetingsKey = (ws: string) => ["meetings", ws] as const;

export function useMeetings(ws: string) {
  return useQuery<Meeting[]>({
    queryKey: meetingsKey(ws),
    queryFn: () => api<Meeting[]>("/meetings"),
    enabled: !!ws,
  });
}

export function useCreateMeeting(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (title: string) =>
      api<Meeting>("/meetings", { method: "POST", body: JSON.stringify({ title }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: meetingsKey(ws) }),
  });
}

export function useMeetingToken() {
  return useMutation({
    mutationFn: (meetingId: string) =>
      api<MeetingToken>(`/meetings/${meetingId}/token`, { method: "POST" }),
  });
}
