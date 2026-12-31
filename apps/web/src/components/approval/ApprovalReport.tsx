import { useMemo, useState } from "react";
import { useApprovalReport } from "../../lib/approval";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const hours = (h: number) => (h < 1 ? "dưới 1 giờ" : h < 48 ? `${Math.round(h)} giờ` : `${(h / 24).toFixed(1)} ngày`);

// Processing times per template: how many were decided, how long they took, what is stuck.
export function ApprovalReport() {
  const [days, setDays] = useState(30);
  const { from, to } = useMemo(() => {
    const t = new Date();
    return { from: iso(new Date(t.getTime() - (days - 1) * 864e5)), to: iso(t) };
  }, [days]);
  const { data, isLoading } = useApprovalReport(from, to, true);
  const rows = data ?? [];
  const sum = (k: "total" | "overdue" | "pending") => rows.reduce((n, r) => n + r[k], 0);

  return (
    <div className="mt-4 space-y-3">
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
        {[7, 30, 90].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDays(d)}
            className={`touch-target-row shrink-0 rounded-full px-3 py-1 text-xs font-medium md:min-h-0 ${days === d ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
          >
            {d} ngày gần đây
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Đã gửi", sum("total")],
          ["Đang chờ", sum("pending")],
          ["Quá hạn", sum("overdue")],
        ].map(([l, n]) => (
          <div key={l as string} className="rounded-2xl border border-slate-200 bg-white p-3">
            <p className="text-xl font-semibold text-slate-900">{n}</p>
            <p className="text-[11px] text-slate-500">{l}</p>
          </div>
        ))}
      </div>
      {isLoading ? (
        <p className="p-6 text-center text-xs text-slate-400">Đang tải báo cáo...</p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-400">Chưa có đơn nào trong khoảng này.</p>
      ) : (
        <ul className="enter space-y-2">
          {rows.map((r) => (
            <li key={r.definition_id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-semibold text-slate-900">{r.name}</h3>
                <span className="shrink-0 text-xs text-slate-500">{r.total} đơn</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                <div><dt className="text-slate-400">Đã duyệt</dt><dd className="font-medium text-slate-800">{r.approved}</dd></div>
                <div><dt className="text-slate-400">Từ chối</dt><dd className="font-medium text-slate-800">{r.rejected}</dd></div>
                <div><dt className="text-slate-400">Đã hủy</dt><dd className="font-medium text-slate-800">{r.cancelled}</dd></div>
                <div><dt className="text-slate-400">Đang chờ</dt><dd className="font-medium text-slate-800">{r.pending}</dd></div>
                <div><dt className="text-slate-400">Xử lý trung bình</dt><dd className="font-medium text-slate-800">{r.approved + r.rejected ? hours(r.avg_hours) : "chưa có"}</dd></div>
                <div><dt className="text-slate-400">Chờ lâu nhất</dt><dd className="font-medium text-slate-800">{r.pending ? hours(r.longest_pending_hours) : "không có"}</dd></div>
                <div><dt className="text-slate-400">Quá hạn</dt><dd className={`font-medium ${r.overdue ? "text-red-600" : "text-slate-800"}`}>{r.overdue}</dd></div>
                <div><dt className="text-slate-400">Đã chuyển cấp</dt><dd className="font-medium text-slate-800">{r.escalated}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
