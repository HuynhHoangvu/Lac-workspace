// Attendance data hooks. Scoped to the active workspace via the
// X-Workspace-Id header that api() sets.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import imageCompression from "browser-image-compression";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type Zone = { id: string; name: string; lat: number; lng: number; radius_m: number; active: boolean };
export type ZoneInput = Omit<Zone, "id">;

export type AttendanceRecord = {
  id: string;
  user_id: string;
  user_name: string;
  kind: "in" | "out";
  at: string;
  lat: number;
  lng: number;
  accuracy_m: number;
  zone_id: string | null;
  zone_name: string;
  distance_m: number | null;
  inside_zone: boolean;
  photo_file_id: string | null;
  reason: string;
  status: "ok" | "pending" | "approved" | "rejected";
  review_note: string;
  source: "tap" | "auto" | "qr";
};

export type Shift = {
  id: string;
  dept_id: string | null;
  dept_name: string;
  name: string;
  start_min: number;
  end_min: number;
  grace_min: number;
  weekdays: number[]; // 0 = Sunday
};
export type ShiftInput = Omit<Shift, "id" | "dept_name"> & { id?: string };
export type Holiday = { day: string; name: string };
export type SheetDay = {
  date: string;
  status: "work" | "holiday" | "off" | "leave" | "absent" | "upcoming";
  in: string | null;
  out: string | null;
  late_min: number;
  early_min: number;
  note: string;
};

export type Today = { records: AttendanceRecord[]; zones: Zone[]; shift: Shift | null; auto_open: boolean; due?: "" | "in" | "out" };
export type Report = {
  month: string;
  days_worked: number;
  outside_zone: number;
  pending: number;
  rejected: number;
  missing_clock_out: number;
  late: number;
  early: number;
  leave_days: number;
  holidays: number;
  absent: number;
  shift: Shift | null;
  days: SheetDay[];
};
export type ClockInput = {
  kind: "in" | "out";
  lat: number;
  lng: number;
  accuracy_m: number;
  photo_file_id?: string;
  reason?: string;
  auto?: boolean;
  qr?: string;
};
export type Fix = { lat: number; lng: number; accuracy: number };

const useWs = () => useActiveWorkspace().id;

export function useToday() {
  const ws = useWs();
  return useQuery({ queryKey: ["attendance", ws, "today"], queryFn: () => api<Today>("/attendance/today"), enabled: !!ws });
}

export type EmployeeSummary = {
  user_id: string;
  user_name: string;
  days_worked: number;
  outside_zone: number;
  pending: number;
  rejected: number;
};

export function useRecords(month: string, userId?: string) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "records", month, userId],
    queryFn: () =>
      api<AttendanceRecord[]>(
        `/attendance/records?month=${encodeURIComponent(month)}${userId ? `&user_id=${encodeURIComponent(userId)}` : ""}`,
      ),
    enabled: !!ws,
  });
}

export function useAdminSummary(month: string) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "admin-summary", month],
    queryFn: () => api<EmployeeSummary[]>(`/attendance/admin/summary?month=${encodeURIComponent(month)}`),
    enabled: !!ws,
  });
}

export function useReport(month: string) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "report", month],
    queryFn: () => api<Report>(`/attendance/report?month=${month}`),
    enabled: !!ws,
  });
}

export function useZones() {
  const ws = useWs();
  return useQuery({ queryKey: ["attendance", ws, "zones"], queryFn: () => api<Zone[]>("/attendance/zones"), enabled: !!ws });
}

export function usePending(enabled = true) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "pending"],
    queryFn: () => api<AttendanceRecord[]>("/attendance/pending"),
    enabled: !!ws && enabled,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["home"] });
    return qc.invalidateQueries({ queryKey: ["attendance"] });
  };
}

export function useClock() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (body: ClockInput) => api<AttendanceRecord>("/attendance/clock", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: done,
  });
}

export function useSaveZone() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<Zone> & ZoneInput) =>
      id
        ? api<Zone>(`/attendance/zones/${id}`, { method: "PATCH", body: JSON.stringify(body) })
        : api<Zone>("/attendance/zones", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: done,
  });
}

export function useDeleteZone() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/attendance/zones/${id}`, { method: "DELETE" }),
    onSuccess: done,
  });
}

export function useReview() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: ({ id, decision, note }: { id: string; decision: "approve" | "reject"; note?: string }) =>
      api<AttendanceRecord>(`/attendance/records/${id}/review`, { method: "POST", body: JSON.stringify({ decision, note: note ?? "" }) }),
    onSuccess: done,
  });
}

export function useUndo() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/attendance/records/${id}/undo`, { method: "POST" }),
    onSuccess: done,
  });
}

export function useShifts(enabled = true) {
  const ws = useWs();
  return useQuery({ queryKey: ["attendance", ws, "shifts"], queryFn: () => api<Shift[]>("/attendance/shifts"), enabled: !!ws && enabled });
}

export function useSaveShift() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: ShiftInput) =>
      id
        ? api<Shift>(`/attendance/shifts/${id}`, { method: "PATCH", body: JSON.stringify(body) })
        : api<Shift>("/attendance/shifts", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: done,
  });
}

export function useDeleteShift() {
  const done = useInvalidate();
  return useMutation({ mutationFn: (id: string) => api<void>(`/attendance/shifts/${id}`, { method: "DELETE" }), onSuccess: done });
}

export function useHolidays(year: number, enabled = true) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "holidays", year],
    queryFn: () => api<Holiday[]>(`/attendance/holidays?year=${year}`),
    enabled: !!ws && enabled,
  });
}

export function useSaveHoliday() {
  const done = useInvalidate();
  return useMutation({ mutationFn: (h: Holiday) => api<Holiday>("/attendance/holidays", { method: "POST", body: JSON.stringify(h) }), onSuccess: done });
}

export function useDeleteHoliday() {
  const done = useInvalidate();
  return useMutation({ mutationFn: (day: string) => api<void>(`/attendance/holidays/${day}`, { method: "DELETE" }), onSuccess: done });
}

/** Who is on approved leave in [from, to] (inclusive dates); dates only, readable by any colleague. */
export type Away = { user_id: string; name: string; from: string; to: string };
export function useAway(from: string, to: string, userIds: string[] = []) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "away", from, to, userIds.join(",")],
    queryFn: () => api<Away[]>(`/attendance/away?from=${from}&to=${to}${userIds.length ? `&user_ids=${userIds.map(encodeURIComponent).join(",")}` : ""}`),
    enabled: !!ws && !!from && !!to,
  });
}

export type OfficeQr = { token: string; url: string; png: string; refresh_at: string; expires_at: string };

/** The office code; fetched again as soon as the shown one is due to change. */
export function useOfficeQr() {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "qr"],
    queryFn: () => api<OfficeQr>("/attendance/qr"),
    enabled: !!ws,
    refetchInterval: (q) => {
      const at = q.state.data ? new Date(q.state.data.refresh_at).getTime() - Date.now() : 0;
      return Math.max(1000, at + 300);
    },
    refetchIntervalInBackground: true,
  });
}

/** "08:30" for minutes after midnight. */
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + (m || 0);
};

// ── helpers ────────────────────────────────────────────────────────────────

/** One-shot high-accuracy position. Rejects with a Vietnamese message. */
export function getFix(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("Thiết bị không hỗ trợ định vị"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? "Bạn cần cấp quyền vị trí để chấm công"
              : e.code === e.TIMEOUT
                ? "Không lấy được vị trí, thử lại ở nơi thoáng hơn"
                : "Không xác định được vị trí",
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Nearest active zone to a fix (mirrors the server; the server is authoritative). */
export function nearestZone(zones: Zone[], fix: Fix): { zone: Zone; distance: number; inside: boolean } | null {
  let best: { zone: Zone; distance: number; inside: boolean } | null = null;
  for (const z of zones) {
    if (!z.active) continue;
    const d = distanceM(fix.lat, fix.lng, z.lat, z.lng);
    if (!best || d < best.distance) best = { zone: z, distance: d, inside: d <= z.radius_m };
  }
  return best;
}

type PendingUpload = { file: { id: string }; upload_url: string; method: string };

/** Compress a photo, upload it through the presigned URL and confirm it. Returns the file id. */
export async function uploadPhoto(photo: File): Promise<string> {
  const small = await imageCompression(photo, { maxSizeMB: 0.6, maxWidthOrHeight: 1280, useWebWorker: true });
  const up = await api<PendingUpload>("/files", {
    method: "POST",
    body: JSON.stringify({ filename: photo.name || "attendance.jpg", content_type: small.type || "image/jpeg", size_bytes: small.size }),
  });
  const put = await fetch(up.upload_url, { method: up.method || "PUT", headers: { "Content-Type": small.type || "image/jpeg" }, body: small });
  if (!put.ok) throw new Error("Tải ảnh lên thất bại");
  await api(`/files/${up.file.id}/confirm`, { method: "POST", body: JSON.stringify({ size_bytes: small.size }) });
  return up.file.id;
}

export async function photoUrl(fileId: string): Promise<string> {
  const f = await api<{ download_url?: string }>(`/files/${fileId}`);
  return f.download_url ?? "";
}

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export type DeptPerson = {
  user_id: string;
  name: string;
  days_worked: number;
  late: number;
  early: number;
  leave_days: number;
  absent: number;
  missing_clock: number;
  outside_zone: number;
  pending: number;
};
export type DeptLine = { dept_id: string; name: string; people: DeptPerson[]; total: DeptPerson };

/** The month's sheet rolled up by department (HR and admins: everyone; heads: their people). */
export function useDeptReport(month: string, enabled: boolean) {
  const ws = useWs();
  return useQuery({
    queryKey: ["attendance", ws, "dept-report", month],
    queryFn: async () => (await api<DeptLine[]>(`/attendance/report/departments?month=${month}`)) ?? [],
    enabled: !!ws && enabled,
  });
}
