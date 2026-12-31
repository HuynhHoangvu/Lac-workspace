import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

/** The room this tab is in, so nothing calls people into a meeting they are already in. */
export const openRoom: { id?: string } = {};

/** Room rules set by a host. */
export type MeetingRules = { listen_only: boolean; share_host_only: boolean; waiting_room: boolean; locked: boolean };

export type Meeting = MeetingRules & {
  id: string;
  title: string;
  room_name: string;
  status: "SCHEDULED" | "ACTIVE" | "ENDED";
  created_by: string;
  created_at: string;
  ended_at?: string;
};

export type MeetingToken = {
  waiting: boolean; // a host has to let me in first: ask again
  token: string;
  url: string;
  room_name: string;
  identity: string;
  built_in: boolean; // no video server: browsers connect to each other, token is this tab's session
  name?: string;
  ice_servers?: RTCIceServer[];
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
  is_owner: boolean; // may name co-hosts
  can_speak: boolean;
  can_share: boolean;
  hand: boolean;
  participants: { identity: string; name: string; role: "" | "host" | "cohost"; can_speak: boolean; hand: boolean }[];
  waiting: { identity: string; name: string }[]; // hosts only, like removed
  removed: { identity: string; name: string }[];
};

export type HostAction = "mute" | "remove" | "end" | "admit" | "allow-speak" | "stop-speak" | "add-cohost" | "drop-cohost";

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
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, identity }: { id: string; action: HostAction; identity?: string }) =>
      api(`/meetings/${id}/${action}`, { method: "POST", body: identity ? JSON.stringify({ identity }) : undefined }),
    onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: ["meeting-room", v.id] }),
  });
}

export const saveMeetingRules = (id: string, rules: Partial<MeetingRules>) =>
  api(`/meetings/${id}/rules`, { method: "PATCH", body: JSON.stringify(rules) });

export function useMeetingRules(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rules: Partial<MeetingRules>) => saveMeetingRules(id, rules),
    onSettled: () => qc.invalidateQueries({ queryKey: ["meeting-room", id] }),
  });
}

export function useRaiseHand(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (up: boolean) => api(`/meetings/${id}/hand`, { method: "POST", body: JSON.stringify({ up }) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["meeting-room", id] }),
  });
}

export function useMeetingToken() {
  return useMutation({
    mutationFn: (meetingId: string) =>
      api<MeetingToken>(`/meetings/${meetingId}/token`, { method: "POST" }),
  });
}
