import { Link } from "react-router-dom";
import { useDeal, useMe } from "../../lib/crm";
import { money } from "../../lib/crmLogic";
import { StageTag } from "./ui";

/** A link to a deal pasted in a chat, as a small card. Each reader sees it by their own access. */
export function DealLink({ id }: { id: string }) {
  const { data: me } = useMe();
  const { data, isError } = useDeal(me?.role ? id : undefined);
  if (isError || (me && !me.role)) return <span className="my-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-600">Khách hàng: bạn không có quyền xem</span>;
  if (!data || !me) return <span className="skeleton my-1 block h-12 w-52 rounded-lg" />;
  const d = data.deal;
  return (
    <Link to={`/crm/deals/${id}`} className="my-1 block min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 no-underline hover:border-black">
      <span className="flex items-baseline justify-between gap-3">
        <b className="truncate text-[13px] font-semibold">{d.customer}</b>
        <span className="text-xs tabular-nums">{money(d.value)}</span>
      </span>
      <span className="mt-0.5 flex items-center justify-between gap-3 text-xs text-slate-600">
        <StageTag stage={me.stage_list.find((s) => s.id === d.stage_id)} />
        <span className="truncate">{d.owner_name}</span>
      </span>
    </Link>
  );
}
