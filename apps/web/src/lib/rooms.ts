import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type MeetingRoom = {
  id: string;
  tenant_id: string;
  name: string;
  building: string;
  floor: string;
  capacity: number;
  equipment: string[];
  status: "available" | "maintenance" | "closed";
  cover_url: string;
  next_booking?: RoomBooking;
  created_at: string;
  updated_at: string;
};

export type RoomBooking = {
  id: string;
  tenant_id: string;
  room_id: string;
  user_id: string;
  user_name: string;
  title: string;
  description: string;
  start_time: string;
  end_time: string;
  attendee_count: number;
  status: "confirmed" | "cancelled";
  created_at: string;
};

export type CreateRoomInput = {
  name: string;
  building?: string;
  floor?: string;
  capacity?: number;
  equipment?: string[];
};

export type UpdateRoomInput = {
  name?: string;
  building?: string;
  floor?: string;
  capacity?: number;
  equipment?: string[];
  status?: "available" | "maintenance" | "closed";
};

export type BookRoomInput = {
  title: string;
  description?: string;
  start_time: string;
  end_time: string;
  attendee_count?: number;
};

// ── Hooks ───────────────────────────────────────────────────────────────────

export function useRooms(filter?: { status?: string; building?: string }) {
  const wsId = useActiveWorkspace((s) => s.id);
  const params = new URLSearchParams();
  if (filter?.status) params.set("status", filter.status);
  if (filter?.building) params.set("building", filter.building);
  const qStr = params.toString() ? `?${params.toString()}` : "";

  return useQuery<MeetingRoom[]>({
    queryKey: ["rooms", wsId, filter?.status, filter?.building],
    queryFn: () => api<MeetingRoom[]>(`/rooms/rooms${qStr}`),
    enabled: !!wsId,
  });
}

export function useRoom(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<MeetingRoom>({
    queryKey: ["room", wsId, id],
    queryFn: () => api<MeetingRoom>(`/rooms/rooms/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateRoom() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateRoomInput) =>
      api<MeetingRoom>("/rooms/rooms", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["rooms", wsId] });
    },
  });
}

export function useUpdateRoom() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateRoomInput & { id: string }) =>
      api<MeetingRoom>(`/rooms/rooms/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["rooms", wsId] });
      void qc.invalidateQueries({ queryKey: ["room", wsId, vars.id] });
    },
  });
}

export function useDeleteRoom() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/rooms/rooms/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["rooms", wsId] });
    },
  });
}

export function useRoomBookings(roomId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<RoomBooking[]>({
    queryKey: ["room-bookings", wsId, roomId],
    queryFn: () => api<RoomBooking[]>(`/rooms/rooms/${roomId}/bookings`),
    enabled: !!wsId && !!roomId,
  });
}

export function useBookRoom() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ roomId, ...body }: BookRoomInput & { roomId: string }) =>
      api<RoomBooking>(`/rooms/rooms/${roomId}/bookings`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["rooms", wsId] });
      void qc.invalidateQueries({ queryKey: ["room", wsId, vars.roomId] });
      void qc.invalidateQueries({ queryKey: ["room-bookings", wsId, vars.roomId] });
    },
  });
}

export function useCancelBooking() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ bookingId, roomId: _roomId }: { bookingId: string; roomId: string }) =>
      api<void>(`/rooms/rooms/bookings/${bookingId}`, { method: "DELETE" }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["rooms", wsId] });
      void qc.invalidateQueries({ queryKey: ["room-bookings", wsId, vars.roomId] });
    },
  });
}
