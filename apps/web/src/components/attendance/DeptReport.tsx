import { useState } from "react";
import { useDeptReport } from "../../lib/attendance";

const nowMonth = () => new Date().toISOString().slice(0, 7);
const COLS: [keyof import("../../lib/attendance").DeptPerson, string][] = [
  ["days_worked", "Ngày công"],
  ["late", "Đi muộn"],
  ["early", "Về sớm"],
  ["leave_days", "Nghỉ phép"],
  ["absent", "Vắng"],
  ["missing_clock", "Quên ra"],
];

// The month's attendance by department, for HR, admins and heads.
export function DeptReport() {
  const [month, setMonth] = useState(nowMonth());
  const { data, isLoading } = useDeptReport(month, true);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      <input type="month" value={month} max={nowMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="input-mobile-safe rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-black" />
      {isLoading ? (
        <p className="mt-4 text-center text-xs text-slate-400">Đang tải...</p>
      ) : !data?.length ? (
        <p className="mt-4 rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">Chưa có số liệu.</p>
      ) : (
        <ul className="enter mt-3 space-y-2">
          {data.map((d) => (
            <li key={d.dept_id || "none"} className="rounded-2xl border border-slate-200 bg-white">
              <button type="button" onClick={() => setOpen(open === d.dept_id ? null : d.dept_id)} className="touch-target-row w-full p-4 text-left md:min-h-0">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{d.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">{d.people.length} người</span>
                </span>
                <span className="mt-2 grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
                  {COLS.map(([k, l]) => (
                    <span key={k}>
                      <span className={`block text-base font-semibold ${(k === "absent" || k === "late") && d.total[k] > 0 ? "text-red-600" : "text-slate-900"}`}>{d.total[k]}</span>
                      <span className="block text-[11px] text-slate-500">{l}</span>
                    </span>
                  ))}
                </span>
              </button>
              {open === d.dept_id && (
                <div className="overflow-x-auto border-t border-slate-100 px-4 pb-3">
                  <table className="mt-2 w-full min-w-[420px] text-xs">
                    <thead>
                      <tr className="text-left text-slate-400">
                        <th className="py-1 font-medium">Nhân viên</th>
                        {COLS.map(([k, l]) => <th key={k} className="px-1 py-1 text-right font-medium">{l}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {d.people.map((p) => (
                        <tr key={p.user_id} className="border-t border-slate-100">
                          <td className="py-1.5 pr-2 text-slate-800">{p.name}</td>
                          {COLS.map(([k]) => <td key={k} className="px-1 py-1.5 text-right text-slate-700">{p[k]}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
