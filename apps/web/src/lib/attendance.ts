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
};

export type Today = { records: AttendanceRecord[]; zones: Zone[] };
export type Report = {
  month: string;
  days_worked: number;
  outside_zone: number;
  pending: number;
  rejected: number;
  missing_clock_out: number;
};
export type ClockInput = {
  kind: "in" | "out";
  lat: number;
  lng: number;
  accuracy_m: number;
  photo_file_id?: string;
  reason?: string;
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
  return () => qc.invalidateQueries({ queryKey: ["attendance"] });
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
