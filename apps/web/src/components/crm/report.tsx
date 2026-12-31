// Blocks of figures shared by the sales homes and the report page.
import { Link } from "react-router-dom";
import { fullMoney, money } from "../../lib/crmLogic";
import type { Deal, Me, PersonSum, Summary } from "../../lib/crm";
import { Badge } from "../admin/ui";
import { Avatar, Box, LineItem, Meter } from "./ui";

export function Team({ people, title, away }: { people: PersonSum[]; title: string; away?: Set<string> }) {
  const goal = (p: PersonSum) => (
    <span className="block" title={`${fullMoney(p.won)} trên ${fullMoney(p.target)}`}>
      <Meter part={p.won} whole={p.target} />
      <small className="mt-1 block tabular-nums text-slate-600">{money(p.won)}{p.target ? ` / ${money(p.target)}` : ""}</small>
    </span>
  );
  const late = (p: PersonSum) => (p.overdue ? <Badge tone="bad">{p.overdue} quá hạn</Badge> : null);
  return (
    <Box title={title}>
      {!people.length && <p className="py-2 text-xs text-slate-500">Chưa có ai được giao vai trò bán hàng.</p>}
      {people.map((p) => (
        <Link
          key={p.id}
          to={`/crm?owner=${p.id}`}
          className="grid grid-cols-[auto_minmax(0,1fr)_minmax(110px,40%)] items-center gap-x-3 border-t border-slate-100 py-2 text-[13px] first-of-type:border-t-0 hover:bg-slate-50"
        >
          <Avatar name={p.name} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-1.5">
              <b className="truncate font-semibold text-slate-900">{p.name}</b>
              {away?.has(p.id) && <Badge tone="warn">Nghỉ hôm nay</Badge>}
              {late(p)}
            </span>
            <small className="block tabular-nums text-slate-500">{p.open} khách, đang theo {money(p.open_value)}</small>
          </span>
          {goal(p)}
        </Link>
      ))}
    </Box>
  );
}

export function Stuck({ deals, me, title = "Kẹt lâu nhất", count = 5 }: { deals: Deal[]; me: Me; title?: string; count?: number }) {
  return (
    <Box title={title}>
      {deals.slice(0, count).map((d) => (
        <LineItem
          key={d.id}
          to={`/crm/deals/${d.id}`}
          title={d.customer}
          sub={`${d.owner_name || "Chưa ai nhận"}, ${me.stage_list.find((s) => s.id === d.stage_id)?.name ?? ""}, ${money(d.value)}`}
          right={<Badge tone={d.idle_days >= me.idle_days ? "warn" : "neutral"}>{d.idle_days ? `im ${d.idle_days} ngày` : "hôm nay"}</Badge>}
        />
      ))}
      {!deals.length && <p className="py-2 text-xs text-slate-500">Không có khách nào đang kẹt.</p>}
    </Box>
  );
}

/** The latest closed deals, so a figure that moved explains itself, also days later. */
export function JustWon({ deals }: { deals: Deal[] }) {
  if (!deals.length) return null;
  const when = (at: string) => {
    const d = new Date(at);
    const time = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? `hôm nay ${time}` : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }).replace("-", "/");
  };
  return (
    <Box title="Vừa chốt">
      {deals.slice(0, 3).map((d) => (
        <LineItem key={d.id} to={`/crm/deals/${d.id}`} title={d.customer} sub={`${d.owner_name}, ${d.won_at ? when(d.won_at) : ""}`} right={<b className="text-[13px] tabular-nums text-emerald-700">+{money(d.value)}</b>} />
      ))}
    </Box>
  );
}

export function Lost({ sum }: { sum: Summary }) {
  const top = Math.max(1, ...sum.reasons.map((r) => r.count));
  return (
    <Box title="Vì sao khách không mua" count={sum.lost}>
      {!sum.reasons.length && <p className="py-2 text-xs text-slate-500">Tháng này chưa mất khách nào.</p>}
      {sum.reasons.map((r) => (
        <div key={r.reason} className="grid min-h-[34px] grid-cols-[minmax(0,130px)_1fr_auto] items-center gap-2.5 text-[13px]">
          <span className="truncate">{r.reason}</span>
          <Meter part={r.count} whole={top} />
          <span className="text-xs tabular-nums text-slate-600"><b className="text-slate-900">{r.count}</b>, {money(r.value)}</span>
        </div>
      ))}
      {sum.big_lost.length > 0 && (
        <div className="mt-2 border-t border-slate-100 pt-1">
          {sum.big_lost.slice(0, 3).map((d) => (
            <LineItem key={d.id} to={`/crm/deals/${d.id}`} title={d.customer} sub={`${d.lost_reason}, ${d.owner_name}`} right={<b className="text-[13px] tabular-nums">{money(d.value)}</b>} />
          ))}
        </div>
      )}
    </Box>
  );
}

/** "12% more than the same days last month", or nothing to compare with. */
export function versus(sum: Summary): string {
  if (!sum.won_before) return "tháng trước chưa có";
  const pct = Math.round(((sum.won - sum.won_before) / sum.won_before) * 100);
  return pct === 0 ? "bằng cùng kỳ tháng trước" : `${pct > 0 ? "hơn" : "kém"} ${Math.abs(pct)}% cùng kỳ tháng trước`;
}
