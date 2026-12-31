import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMe, useSummary } from "../lib/crm";
import { day, money } from "../lib/crmLogic";
import { errMsg } from "../components/admin/ui";
import { CountUp, EmptyState, ListSkeleton } from "../components/motion";
import { Funnel, Meter } from "../components/crm/ui";
import { Lost, Stuck, Team, versus } from "../components/crm/report";

const months = () =>
  Array.from({ length: 12 }, (_, i) => {
    const [y, m] = day().split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
  });

export function CrmReportPage() {
  const [month, setMonth] = useState(day().slice(0, 7));
  const now = month === day().slice(0, 7);
  const { data: me } = useMe();
  const { data: s, error, refetch } = useSummary(!!me?.role, month);
  if (me && !me.role) return <EmptyState title="Bạn không xem được số liệu bán hàng" description="Hãy hỏi quản trị viên để được giao vai trò trong Bán hàng." />;
  if (error) return <EmptyState title="Chưa tải được số liệu" description={errMsg(error)} action={{ label: "Thử lại", onClick: () => void refetch() }} />;
  if (!me || !s) return <div className="p-4"><ListSkeleton rows={6} showAvatar={false} /></div>;
  const figs: [string, ReactNode, string, number?][] = [
    ["Đã chốt", <CountUp value={s.won} once="report-won" format={money} />, `${s.won_count} khách, ${now ? versus(s) : `tháng trước ${money(s.won_before)}`}`],
    ["So với mục tiêu", s.target ? `${Math.round((s.won / s.target) * 100)}%` : "Chưa đặt", s.target ? `mục tiêu ${money(s.target)}` : "đặt ở Quản trị, Bán hàng", s.target ? s.won / s.target : undefined],
    ["Đang chờ chốt", <CountUp value={s.open_value} once="report-open" format={money} />, `${s.open} cơ hội`],
    ["Không mua", <CountUp value={s.lost} once="report-lost" />, s.won_count + s.lost ? `chốt được ${Math.round((s.won_count / (s.won_count + s.lost)) * 100)}% số khách đã trả lời` : "chưa có"],
  ];
  return (
    <div className="h-full overflow-y-auto bg-slate-50 safe-bottom-nav">
      <header className="flex flex-wrap items-center gap-3 px-4 pt-3">
        <h1 className="w-full text-lg font-semibold tracking-tight text-slate-900 md:w-auto md:flex-1">Số liệu bán hàng</h1>
        <Link to="/crm" className="touch-target-row inline-flex flex-1 items-center text-xs font-medium text-slate-600 underline md:min-h-0 md:flex-none">Mở bảng khách</Link>
        <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Tháng" className="input-mobile-safe min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-[13px] md:min-h-[34px]">
          {months().map((m) => <option key={m} value={m}>Tháng {m.slice(5)}/{m.slice(0, 4)}</option>)}
        </select>
      </header>
      <div key={month} className="enter space-y-3 p-4">
        <dl className="enter grid grid-cols-2 gap-3 lg:grid-cols-4">
          {figs.map(([l, v, sub, part]) => (
            <div key={l} className="rounded-xl border border-slate-200 bg-white p-3.5">
              <dt className="text-xs text-slate-500">{l}</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-tight">{v}</dd>
              {part !== undefined && <dd className="my-1"><Meter part={part} whole={1} /></dd>}
              <dd className="text-xs text-slate-500">{sub}</dd>
            </div>
          ))}
        </dl>
        <div className="enter grid items-start gap-3 lg:grid-cols-2">
          <Team people={s.people} title="Từng người" />
          <Lost sum={s} />
          <Funnel stages={me.stage_list} sums={s.stages} title="Đang có theo giai đoạn" />
          <Stuck deals={s.stuck} me={me} />
        </div>
      </div>
    </div>
  );
}
