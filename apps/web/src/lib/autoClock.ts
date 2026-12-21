// Auto clock-in when the app is opened (or brought back) near the office in the morning.
// Opt-in per device; it never asks for location itself, it only runs once permission is granted.

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";
import { getFix, nearestZone, type AttendanceRecord, type Today } from "./attendance";

const KEY = "lac.autoClockIn";
const RETRY_MS = 10 * 60 * 1000;
const SKIP = "lac.autoClockIn.skip"; // the day the person undid it: do not clock them in again
const todayKey = () => new Date().toDateString();

export const autoClockOn = () => localStorage.getItem(KEY) === "1";
export const setAutoClock = (on: boolean) => (on ? localStorage.setItem(KEY, "1") : localStorage.removeItem(KEY));

export function useAutoClockIn(enabled: boolean) {
  const ws = useActiveWorkspace().id;
  const qc = useQueryClient();
  const last = useRef(0);

  useEffect(() => {
    if (!ws || !enabled) return;
    const run = async () => {
      if (!autoClockOn() || localStorage.getItem(SKIP) === todayKey() || document.visibilityState !== "visible" || Date.now() - last.current < RETRY_MS) return;
      last.current = Date.now();
      try {
        const perm = await navigator.permissions?.query({ name: "geolocation" as PermissionName }).catch(() => null);
        if (perm && perm.state !== "granted") return;
        const today = await api<Today>("/attendance/today");
        if (!today.auto_open) return;
        const fix = await getFix();
        if (!nearestZone(today.zones, fix)?.inside) return;
        const rec = await api<AttendanceRecord>("/attendance/clock", {
          method: "POST",
          body: JSON.stringify({ kind: "in", lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy, auto: true }),
        });
        void qc.invalidateQueries({ queryKey: ["attendance"] });
        const at = new Date(rec.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
        toast.success(`Đã vào ca ${at}`, {
          duration: 10000,
          action: {
            label: "Hoàn tác",
            onClick: () =>
              api(`/attendance/records/${rec.id}/undo`, { method: "POST" })
                .then(() => {
                  localStorage.setItem(SKIP, todayKey());
                  void qc.invalidateQueries({ queryKey: ["attendance"] });
                  toast("Đã hoàn tác lần vào ca tự động");
                })
                .catch(() => toast.error("Không hoàn tác được, hãy nhờ trưởng phòng sửa công")),
          },
        });
      } catch {
        // Quiet on purpose: the person can still tap to clock in.
      }
    };
    void run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [ws, enabled, qc]);
}
