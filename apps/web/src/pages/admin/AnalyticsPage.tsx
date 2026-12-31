import { useState } from "react";
import { useAnalytics, type DayPoint } from "../../lib/admin";
import { PageHeader, SkeletonRows, StatCard, TableShell, errMsg, tdCls, thCls } from "../../components/admin/ui";

type Metric = Exclude<keyof DayPoint, "day">;

// Each measure has its own scale, so they are small multiples (one chart per
// metric, one hue) rather than a dual-axis or stacked chart.
const metrics: { key: Metric; label: string }[] = [
  { key: "active_users", label: "Người dùng hoạt động" },
  { key: "messages", label: "Tin nhắn" },
  { key: "docs", label: "Trang tài liệu mới" },
  { key: "records", label: "Bản ghi Base mới" },
  { key: "meetings", label: "Cuộc họp" },
];

const ranges = [
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" },
  { value: "90d", label: "90 ngày" },
] as const;

const fmtDay = (d: string) => {
  const [, m, day] = d.split("-");
  return `${day}/${m}`;
};

function BarChart({ data, metric, label }: { data: DayPoint[]; metric: Metric; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560;
  const H = 140;
  const padL = 28;
  const padB = 18;
  const padT = 8;
  const max = Math.max(1, ...data.map((d) => d[metric]));
  const step = (W - padL) / data.length;
  const barW = Math.max(2, Math.min(18, step - 2)); // 2px surface gap between bars
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const total = data.reduce((s, d) => s + d[metric], 0);
  const labelEvery = Math.ceil(data.length / 7);
  const h = hover !== null ? data[hover] : null;

  return (
    <figure className="rounded-xl border border-slate-200 bg-white p-4">
      <figcaption className="flex items-baseline justify-between">
        <span className="text-sm font-semibold text-slate-800">{label}</span>
        <span className="text-xs tabular-nums text-slate-500">Tổng {total.toLocaleString("vi-VN")}</span>
      </figcaption>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${label} theo ngày`} onMouseLeave={() => setHover(null)}>
          {/* recessive grid: baseline + max line */}
          <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="#e2e8f0" />
          <line x1={padL} x2={W} y1={y(max)} y2={y(max)} stroke="#f1f5f9" strokeDasharray="3 3" />
          <text x={padL - 6} y={y(max) + 3} textAnchor="end" className="fill-slate-400" fontSize="9">{max}</text>
          <text x={padL - 6} y={y(0) + 3} textAnchor="end" className="fill-slate-400" fontSize="9">0</text>
          {data.map((d, i) => {
            const v = d[metric];
            const x = padL + i * step + (step - barW) / 2;
            const top = y(v);
            const bh = y(0) - top;
            const r = Math.min(4, barW / 2, bh);
            return (
              <g key={d.day} onMouseEnter={() => setHover(i)}>
                {/* hit target larger than the mark */}
                <rect x={padL + i * step} y={padT} width={step} height={H - padT - padB} fill="transparent" />
                {v > 0 && (
                  <path
                    d={`M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y(0)} Z`}
                    fill={hover === null || hover === i ? "#1e293b" : "#94a3b8"}
                  />
                )}
                {i % labelEvery === 0 && (
                  <text x={padL + i * step + step / 2} y={H - 4} textAnchor="middle" className="fill-slate-400" fontSize="9">
                    {fmtDay(d.day)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-[11px] text-white shadow"
            style={{ left: `${((padL + hover * step + step / 2) / W) * 100}%` }}
          >
            <span className="text-slate-300">{fmtDay(h.day)}</span> · <b className="tabular-nums">{h[metric]}</b>
          </div>
        )}
      </div>
    </figure>
  );
}

export function AnalyticsPage() {
  const [range, setRange] = useState<"7d" | "30d" | "90d">("30d");
  const [asTable, setAsTable] = useState(false);
  const { data, isLoading, error } = useAnalytics(range);
  const sum = (k: Metric) => (data ?? []).reduce((s, d) => s + d[k], 0);
  const peakActive = Math.max(0, ...(data ?? []).map((d) => d.active_users));

  return (
    <div className="enter">
      <PageHeader title="Báo cáo sử dụng" description="Hoạt động theo ngày (UTC). Người dùng hoạt động = có gửi tin nhắn, tạo nội dung hoặc thao tác được ghi nhật ký trong ngày." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Khoảng thời gian">
          {ranges.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => setRange(r.value)}
              aria-pressed={range === r.value}
              className={`touch-target-row rounded-md px-3 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${range === r.value ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="touch-target-row inline-flex items-center text-xs font-medium text-slate-600 underline-offset-2 hover:underline md:min-h-0"
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Xem biểu đồ" : "Xem dạng bảng"}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {isLoading && <SkeletonRows n={5} />}
      {data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Người hoạt động cao nhất / ngày" value={peakActive} />
            <StatCard label="Tin nhắn" value={sum("messages").toLocaleString("vi-VN")} />
            <StatCard label="Trang tài liệu mới" value={sum("docs").toLocaleString("vi-VN")} />
            <StatCard label="Cuộc họp" value={sum("meetings").toLocaleString("vi-VN")} />
          </div>
          {asTable ? (
            <TableShell minWidth={520} cards>
              <thead className="border-b border-slate-200">
                <tr>
                  <th className={thCls}>Ngày</th>
                  {metrics.map((m) => <th key={m.key} className={`${thCls} text-right`}>{m.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...data].reverse().map((d) => (
                  <tr key={d.day} className="border-b border-slate-100 last:border-0">
                    <td className={`${tdCls} text-xs text-slate-600`} data-label="Ngày">{d.day}</td>
                    {metrics.map((m) => <td key={m.key} className={`${tdCls} text-right tabular-nums`} data-label={m.label}>{d[m.key]}</td>)}
                  </tr>
                ))}
              </tbody>
            </TableShell>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {metrics.map((m) => <BarChart key={m.key} data={data} metric={m.key} label={m.label} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
