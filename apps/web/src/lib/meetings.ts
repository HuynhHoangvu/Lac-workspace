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

export type MeetingRoomInfo = Meeting & {
  is_host: boolean;
  participants: { identity: string; name: string }[];
};

// The waiting screen polls who is inside; the room itself has live events.
export function useMeetingRoom(id: string | null) {
  return useQuery<MeetingRoomInfo>({
    queryKey: ["meeting-room", id],
    queryFn: () => api<MeetingRoomInfo>(`/meetings/${id}`),
    enabled: !!id,
    refetchInterval: 5000,
    retry: false,
  });
}

export function useHostAction() {
  return useMutation({
    mutationFn: ({ id, action, identity }: { id: string; action: "mute" | "remove" | "end"; identity?: string }) =>
      api(`/meetings/${id}/${action}`, { method: "POST", body: identity ? JSON.stringify({ identity }) : undefined }),
  });
}

export function useMeetingToken() {
  return useMutation({
    mutationFn: (meetingId: string) =>
      api<MeetingToken>(`/meetings/${meetingId}/token`, { method: "POST" }),
  });
}
