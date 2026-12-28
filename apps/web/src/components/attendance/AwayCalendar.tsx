import { useMemo, useState } from "react";
import { useAway } from "../../lib/attendance";

const pad = (n: number) => String(n).padStart(2, "0");
const key = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const WEEK = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

// Who is away, by day: names and dates only, for every colleague.
export function AwayCalendar() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const days = new Date(ym.y, ym.m + 1, 0).getDate();
  const lead = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7; // Monday first
  const from = key(ym.y, ym.m, 1);
  const to = key(ym.y, ym.m, days);
  const { data, isLoading } = useAway(from, to);

  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of data ?? []) {
      for (let d = Number(a.from.slice(8)); d <= Number(a.to.slice(8)) || a.to.slice(0, 7) !== from.slice(0, 7); d++) {
        const k = key(ym.y, ym.m, d);
        if (k > a.to || d > days) break;
        if (k >= a.from) m.set(k, [...(m.get(k) ?? []), a.name]);
      }
    }
    return m;
  }, [data, from, days, ym]);
  const today = key(now.getFullYear(), now.getMonth(), now.getDate());
  const [open, setOpen] = useState<string | null>(null);
  const move = (n: number) => setYm(({ y, m }) => ({ y: y + Math.floor((m + n) / 12), m: (m + n + 12) % 12 }));
  const names = open ? byDay.get(open) ?? [] : [];

  return (
    <div>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} className="touch-target-row rounded-full border border-slate-200 px-3 py-1 text-sm md:min-h-0" aria-label="Tháng trước">‹</button>
        <p className="text-sm font-semibold text-slate-900">Tháng {ym.m + 1}/{ym.y}</p>
        <button type="button" onClick={() => move(1)} className="touch-target-row rounded-full border border-slate-200 px-3 py-1 text-sm md:min-h-0" aria-label="Tháng sau">›</button>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] text-slate-400">
        {WEEK.map((w) => <span key={w}>{w}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const k = key(ym.y, ym.m, i + 1);
          const n = byDay.get(k)?.length ?? 0;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setOpen(open === k ? null : k)}
              className={`flex aspect-square flex-col items-center justify-center rounded-xl border text-xs ${k === today ? "border-black" : "border-slate-200"} ${open === k ? "bg-slate-900 text-white" : "bg-white text-slate-700"}`}
            >
              <span>{i + 1}</span>
              {n > 0 && <span className={`mt-0.5 rounded-full px-1.5 text-[10px] font-semibold ${open === k ? "bg-white text-black" : "bg-black text-white"}`}>{n}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-3 text-sm">
        {isLoading ? (
          <p className="text-xs text-slate-400">Đang tải...</p>
        ) : open ? (
          names.length ? (
            <>
              <p className="text-xs font-semibold text-slate-500">Vắng ngày {open.slice(8)}/{open.slice(5, 7)}</p>
              <ul className="mt-1 divide-y divide-slate-100">{names.map((n, i) => <li key={n + i} className="py-1.5">{n}</li>)}</ul>
            </>
          ) : (
            <p className="text-xs text-slate-400">Ngày này không ai nghỉ.</p>
          )
        ) : (
          <p className="text-xs text-slate-400">{(data ?? []).length ? "Chạm vào một ngày để xem ai nghỉ." : "Tháng này chưa ai nghỉ phép."}</p>
        )}
      </div>
    </div>
  );
}
