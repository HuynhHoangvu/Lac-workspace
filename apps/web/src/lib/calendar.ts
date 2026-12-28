// Calendar data hooks (docs/CALENDAR.md). Scoped to the active workspace via
// the X-Workspace-Id header that api() sets.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type RSVP = "needs_action" | "accepted" | "tentative" | "declined";
export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export type Recurrence = {
  freq: Freq;
  interval?: number;
  by_weekday?: number[]; // 0 = Sunday
  until?: string | null; // YYYY-MM-DD, inclusive
  count?: number | null;
};

export type Attendee = {
  user_id: string;
  display_name: string;
  email: string;
  rsvp: RSVP;
  is_organizer: boolean;
};

export type CalendarEvent = {
  id: string;
  organizer_id: string;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string; // exclusive; for all-day the midnight after the last day
  all_day: boolean;
  timezone: string;
  recurrence: Recurrence | null;
  exdates: string[];
  visibility: "default" | "private";
  meeting_id: string | null;
  reminders: number[];
  attendees?: Attendee[];
  updated_at: string;
  company_wide: boolean;
  room_id: string;
  room_name: string;
};

export type Occurrence = {
  event_id: string;
  occurrence_start: string;
  start: string;
  end: string;
  title: string;
  all_day: boolean;
  location: string;
  recurring: boolean;
  organizer_id: string;
  is_organizer: boolean;
  my_rsvp: RSVP;
  meeting_id: string | null;
  visibility: "default" | "private";
  room_name: string;
  company_wide: boolean;
};

export type BusyBlock = {
  user_id: string;
  start: string;
  end: string;
  all_day: boolean;
  title: string; // "Bận" for private events
  event_id?: string;
  tentative: boolean;
};

export type EventInput = {
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  all_day: boolean;
  timezone: string;
  recurrence: Recurrence | null;
  visibility: "default" | "private";
  attendee_ids: string[];
  with_meeting: boolean;
  reminders: number[];
  room_id: string;
  company_wide: boolean;
  dept_ids: string[];
};

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";

const key = (ws: string | null, ...k: unknown[]) => ["calendar", ws, ...k];

export function useOccurrences(from: Date, to: Date) {
  const ws = useActiveWorkspace((s) => s.id);
  const f = from.toISOString();
  const t = to.toISOString();
  return useQuery<Occurrence[]>({
    queryKey: key(ws, "occ", f, t),
    queryFn: () => api(`/calendar/events?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`),
    enabled: !!ws,
    placeholderData: (prev) => prev,
  });
}

export function useFreeBusy(users: string[], from: Date, to: Date) {
  const ws = useActiveWorkspace((s) => s.id);
  const f = from.toISOString();
  const t = to.toISOString();
  const u = [...users].sort().join(",");
  return useQuery<{ users: Record<string, string>; busy: BusyBlock[] }>({
    queryKey: key(ws, "fb", u, f, t),
    queryFn: () => api(`/calendar/freebusy?users=${encodeURIComponent(u)}&from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`),
    enabled: !!ws && users.length > 0,
    placeholderData: (prev) => prev,
  });
}

export function useCalendarEvent(id: string | null) {
  const ws = useActiveWorkspace((s) => s.id);
  return useQuery<CalendarEvent>({
    queryKey: key(ws, "event", id),
    queryFn: () => api(`/calendar/events/${id}`),
    enabled: !!ws && !!id,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  const ws = useActiveWorkspace((s) => s.id);
  return () => qc.invalidateQueries({ queryKey: key(ws) });
}

export function useSaveEvent() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: EventInput }) =>
      api<CalendarEvent>(id ? `/calendar/events/${id}` : "/calendar/events", {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: invalidate,
  });
}

export function useDeleteEvent() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, occurrence }: { id: string; occurrence?: string }) =>
      api(`/calendar/events/${id}${occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ""}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
}

export function useRSVP() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<RSVP, "needs_action"> }) =>
      api(`/calendar/events/${id}/rsvp`, { method: "POST", body: JSON.stringify({ status }) }),
    onSuccess: invalidate,
  });
}
