// Local-time date helpers for the calendar views. Weeks start on Monday (VN).

export const WEEKDAYS_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"]; // index = getDay()
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday-first display order

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function startOfWeek(d: Date) {
  const s = startOfDay(d);
  const shift = (s.getDay() + 6) % 7; // days since Monday
  return addDays(s, -shift);
}

/** The 6×7 grid of days shown by the month view. */
export function monthGrid(d: Date) {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export const pad = (n: number) => String(n).padStart(2, "0");
export const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const fmtDate = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
export const fmtDayLong = (d: Date) => `${WEEKDAYS_SHORT[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
export const monthTitle = (d: Date) => `Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;

/** <input type="date"> value. */
export const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** <input type="time"> value. */
export const toTimeInput = (d: Date) => fmtTime(d);
export function fromInputs(date: string, time = "00:00") {
  const [y, m, day] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, day, h || 0, min || 0);
}

/** Does [start, end) touch the given local day? */
export function overlapsDay(start: Date, end: Date, day: Date) {
  const s = startOfDay(day);
  const e = addDays(s, 1);
  return start < e && end > s;
}

/** Human description of a recurrence rule. */
export function describeRecurrence(r: { freq: string; interval?: number; by_weekday?: number[]; until?: string | null; count?: number | null } | null) {
  if (!r) return "";
  const n = r.interval && r.interval > 1 ? r.interval : 1;
  const unit = { DAILY: "ngày", WEEKLY: "tuần", MONTHLY: "tháng", YEARLY: "năm" }[r.freq] ?? "";
  let s = n === 1 ? `Hằng ${unit}` : `Mỗi ${n} ${unit}`;
  if (r.freq === "WEEKLY" && r.by_weekday?.length) {
    s += " vào " + WEEK_ORDER.filter((d) => r.by_weekday!.includes(d)).map((d) => WEEKDAYS_SHORT[d]).join(", ");
  }
  if (r.until) {
    const [y, m, d] = r.until.split("-");
    s += `, đến ${d}/${m}/${y}`;
  } else if (r.count) {
    s += `, ${r.count} lần`;
  }
  return s;
}

export const rsvpLabel: Record<string, string> = {
  needs_action: "Chưa phản hồi",
  accepted: "Tham gia",
  tentative: "Có thể",
  declined: "Từ chối",
};

// Colleague overlay hues: fixed order, never cycled past the list (max 6 people).
export const COLLEAGUE_COLORS = ["#0d9488", "#7c3aed", "#d97706", "#db2777", "#2563eb", "#65a30d"];
export const MAX_COLLEAGUES = COLLEAGUE_COLORS.length;
