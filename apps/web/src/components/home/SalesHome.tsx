// The home page of people who sell: a seller sees whom to call next, a lead who is stuck and what
// waits for them, a director the figures and what needs a decision.
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useFeatures } from "../../lib/admin";
import { useAuth } from "../../lib/auth";
import { useApprovalAction } from "../../lib/approval";
import { crm, openCrm, useCrmAction, useDeal, useDeals, useSummary, type Deal, type Me, type PersonSum } from "../../lib/crm";
import { byDue, day, groupOf, money, type Group } from "../../lib/crmLogic";
import { useHome, type Home } from "../../lib/home";
import { Button } from "../admin/ui";
import { CrmDialogs } from "../crm/dialogs";
import { Thread } from "../crm/Thread";
import { JustWon, Lost, Stuck, Team, versus } from "../crm/report";
import { Box, CallButton, DealRow, DueTag, Funnel, LineItem, Meter, NoteBox, StageBar, StageTag, ZaloButton, stageVar } from "../crm/ui";
import { CountUp, ListSkeleton, LiveList, useMediaQuery } from "../motion";

export type Duty = "seller" | "lead" | "director";

function Fig({ label, value, format, sub, up, to, part, whole }: { label: string; value: number; format?: (v: number) => string; sub: string; up?: number; to: string; part?: number; whole?: number }) {
  return (
    <Link to={to} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-baseline gap-x-1.5 border-l-2 border-white/25 pl-2.5 md:block md:pl-3 transition-colors hover:border-white">
      <span className="col-span-2 block text-[11px] leading-4 text-white/70 md:text-xs">{label}</span>
      <b className="block text-[17px] font-semibold leading-6 md:text-xl tracking-tight"><CountUp value={value} once={`home-${label}`} format={format} /></b>
      {!!whole && <span className="order-last col-span-2 mt-0.5 block md:my-1"><Meter dark part={part ?? 0} whole={whole} /></span>}
      <small className="block truncate text-[11px] text-white/70 md:text-xs">{!!up && <b className="font-semibold text-emerald-300">+{money(up)} hôm nay</b>}<span className={up ? "hidden md:inline" : undefined}>{!!up && ", "}{sub}</span></small>
    </Link>
  );
}

function useMine(on: boolean) {
  const { me } = useAuth();
  const { data } = useDeals(on);
  return useMemo(() => data && { all: data.filter((d) => d.owner_id === me?.id), queue: data.filter((d) => !d.won_at && (d.owner_id === me?.id || d.next?.assignee_id === me?.id)) }, [data, me?.id]);
}

const teammates = (h: Home | undefined) => new Set((h?.away ?? []).filter((a) => a.from <= day() && a.to >= day()).map((a) => a.user_id));

/** The greeting line and the four figures of the black header. */
export function useSalesHero(duty: Duty | null, me: Me | undefined): { line: string; figures: ReactNode } | null {
  const { me: user } = useAuth();
  const mine = useMine(duty === "seller");
  const { data: s } = useSummary(!!duty);
  const { data: h } = useHome();
  if (!duty || !me || !s) return null;
  const idle = <Fig label={`Im từ ${me.idle_days} ngày`} value={s.idle} format={(v) => String(Math.round(v))} sub={money(s.idle_value)} to="/crm?due=idle" />;
  if (duty === "seller") {
    if (!mine) return null;
    const p = s.people.find((x) => x.id === user?.id);
    const n = (g: Group) => mine.queue.filter((d) => groupOf(d, me.idle_days) === g).length;
    const open = mine.all.filter((d) => !d.won_at);
    const todo = n("late") + n("today");
    return {
      line: todo ? `${todo} việc cần làm hôm nay` : "hôm nay không có việc tới hạn",
      figures: (
        <>
          <Fig label="Đã chốt tháng này" value={p?.won ?? 0} format={money} sub={p?.target ? `mục tiêu ${money(p.target)}` : "chưa đặt mục tiêu"} up={s.won_today} to="/crm/report" part={p?.won} whole={p?.target} />
          <Fig label="Đang theo" value={open.reduce((a, d) => a + d.value, 0)} format={money} sub={`${open.length} khách`} to="/crm" />
          <Fig label="Hôm nay" value={n("today")} sub="việc tới hạn" to="/crm?due=today" />
          <Fig label="Quá hạn" value={n("late")} sub={n("late") ? "làm trước nhé" : "không có"} to="/crm?due=late" />
        </>
      ),
    };
  }
  const late = s.people.reduce((a, p) => a + p.overdue, 0);
  const wait = (h?.approvals?.count ?? 0) + (duty === "lead" ? toHand(s.people, h).length + (s.unassigned ? 1 : 0) : 0);
  const won = <Fig label={duty === "lead" ? "Đội đã chốt" : "Đã chốt tháng này"} value={s.won} format={money} sub={s.target ? `mục tiêu ${money(s.target)}` : "chưa đặt mục tiêu"} up={s.won_today} to="/crm/report" part={s.won} whole={s.target} />;
  const open = <Fig label="Đang chờ chốt" value={s.open_value} format={money} sub={`${s.open} cơ hội`} to="/crm" />;
  return {
    line: wait ? (duty === "lead" ? `${wait} việc chờ bạn` : `cần bạn quyết ${wait} việc`) : "không có gì chờ bạn",
    figures: (
      <>
        {won}
        {open}
        {duty === "lead" ? (
          <>
            {idle}
            <Fig label="Quá hạn" value={late} sub="việc của đội" to="/crm?due=late" />
          </>
        ) : (
          <>
            <Fig label="So với tháng trước" value={s.won - s.won_before} format={(v) => `${v < 0 ? "-" : "+"}${money(Math.abs(v))}`} sub={versus(s)} to="/crm/report" />
            {idle}
          </>
        )}
      </>
    ),
  };
}

const toHand = (people: PersonSum[], h: Home | undefined) => {
  const off = teammates(h);
  return people.filter((p) => off.has(p.id) && p.overdue + p.due_today > 0);
};

export function SalesHome({ duty, me }: { duty: Duty; me: Me }) {
  return (
    <>
      {duty === "seller" ? <Seller me={me} /> : <Boss me={me} duty={duty} />}
      <CrmDialogs />
    </>
  );
}

function Agenda() {
  const { data: h } = useHome();
  const { data: features } = useFeatures();
  if (features?.products.calendar === false) return null;
  const now = Date.now();
  const items = h?.events?.items ?? [];
  const next = items.find((e) => e.at && Date.parse(e.at) > now)?.id;
  return (
    <Box title="Lịch hôm nay" right={<Link to="/calendar" className="text-xs font-medium text-slate-500 hover:text-black">Mở lịch</Link>}>
      {!items.length && <p className="py-1.5 text-xs text-slate-500">Hôm nay chưa có lịch hẹn.</p>}
      <ol>
        {items.map((e) => (
          <li key={e.id} className="flex items-center gap-2 border-t border-slate-100 first:border-t-0">
            <Link to={`/calendar?event=${e.id}`} className={`grid min-h-[44px] min-w-0 flex-1 grid-cols-[46px_1fr] items-center gap-2.5 py-1.5 text-[13px] ${e.at && Date.parse(e.at) < now ? "opacity-60" : ""}`}>
              <time className={`rounded-md py-0.5 text-center font-semibold tabular-nums ${e.id === next ? "bg-black text-white" : ""}`}>
                {e.at && new Date(e.at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
              </time>
              <span className="min-w-0">
                <b className="block truncate font-semibold text-slate-900">{e.title}</b>
                {(e.sub || e.flag === "meeting") && <small className="block truncate text-slate-500">{e.flag === "meeting" ? "Họp video" : e.sub}</small>}
              </span>
            </Link>
            {e.join && <Link to={e.join} className="press touch-target-row inline-flex shrink-0 items-center rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 md:h-8 md:min-h-0">Vào họp</Link>}
          </li>
        ))}
      </ol>
    </Box>
  );
}

/** Rows a phone shows per group before "Xem thêm". */
const SHORT = 4;
const GROUPS: [Group, string][] = [["late", "Quá hạn"], ["today", "Hôm nay"], ["idle", "Khách im lâu"], ["none", "Chưa có việc tiếp theo"], ["soon", "Sắp tới"]];

function Seller({ me }: { me: Me }) {
  const mine = useMine(true);
  const three = useMediaQuery("(min-width: 1152px)");
  const [sel, setSel] = useState<string>();
  const queue = useMemo(() => [...(mine?.queue ?? [])].sort(byDue), [mine]);
  if (!mine) return <ListSkeleton rows={6} />;
  const groups = GROUPS.map(([g, title]) => ({ g, title, deals: queue.filter((d) => groupOf(d, me.idle_days) === g) })).filter((x) => x.deals.length);
  const current = queue.find((d) => d.id === sel) ?? groups[0]?.deals[0];
  const stage = (d: Deal) => me.stage_list.find((s) => s.id === d.stage_id);
  const sums = me.stage_list.map((s) => {
    const x = mine.all.filter((d) => d.stage_id === s.id);
    return { stage_id: s.id, count: x.length, value: x.reduce((a, d) => a + d.value, 0) };
  });
  return (
    <div className="enter grid items-start gap-3 wide:grid-cols-[minmax(0,1.45fr)_minmax(0,1.1fr)_minmax(250px,.72fr)]">
      <Box flush title="Việc của tôi" right={<Link to="/crm" className="text-xs font-medium text-slate-500 hover:text-black">Xem tất cả</Link>}>
        {!groups.length && (
          <div className="px-3.5 pb-4 pt-1 text-[13px] text-slate-600">
            <p className="mb-3">Bạn chưa giữ khách nào.</p>
            <Button variant="primary" onClick={() => openCrm({ kind: "new" })}>Thêm khách đầu tiên</Button>
          </div>
        )}
        {groups.map(({ g, title, deals }) => (
          <section key={g}>
            <h3 className="border-y border-slate-100 bg-slate-50 px-3.5 py-1 text-xs font-semibold text-slate-600 md:py-1.5">{title} <span className="font-medium tabular-nums">{deals.length}</span></h3>
            <ul className="relative">
              <LiveList as="li" items={deals.slice(0, three ? (g === "soon" ? 6 : 12) : SHORT)} keyOf={(d) => d.id}>{(d) =>
                three ? (
                  <div style={stageVar(stage(d))} className="border-b border-l-4 border-slate-100 border-l-[var(--c)]">
                    <button
                      type="button"
                      aria-current={current?.id === d.id || undefined}
                      onClick={() => setSel(d.id)}
                      className={`grid w-full grid-cols-[minmax(0,1.25fr)_minmax(0,1.3fr)_56px_auto] items-center gap-2.5 px-3 py-2 text-left text-[13px] ${current?.id === d.id ? "bg-slate-100 ring-1 ring-inset ring-slate-300" : "hover:bg-slate-50"}`}
                    >
                      <span className="min-w-0">
                        <b className="block truncate font-semibold text-slate-900">{d.customer}</b>
                        <small className="block truncate"><StageTag stage={stage(d)} /></small>
                      </span>
                      <span className="truncate text-slate-700">{d.next?.title ?? <span className="text-slate-500">Chưa có</span>}</span>
                      <span className="text-right font-medium tabular-nums">{money(d.value)}</span>
                      <DueTag deal={d} idle={me.idle_days} />
                    </button>
                  </div>
                ) : (
                  <DealRow as="div" deal={d} stage={stage(d)} idle={me.idle_days} to={`/crm/deals/${d.id}`} />
                )
              }</LiveList>
            </ul>
            {!three && deals.length > SHORT && <Link to={g === "none" || g === "soon" ? "/crm" : `/crm?due=${g}`} className="flex min-h-[36px] items-center justify-center border-b border-slate-100 text-xs font-medium text-slate-600">Xem thêm {deals.length - SHORT}</Link>}
          </section>
        ))}
      </Box>
      {three && current && <Panel key={current.id} deal={current} me={me} />}
      <div className="min-w-0 space-y-3">
        <Agenda />
        <Funnel stages={me.stage_list} sums={sums} />
      </div>
    </div>
  );
}

function Panel({ deal: d, me }: { deal: Deal; me: Me }) {
  const { data: page } = useDeal(d.id);
  const note = useCrmAction(crm.note);
  return (
    <Box title={<><span className="block truncate text-base">{d.customer}</span><span className="block truncate text-xs font-normal tabular-nums text-slate-500">{[d.contact, d.phone].filter(Boolean).join(", ")}</span></>} right={<b className="text-xl font-semibold tabular-nums tracking-tight">{money(d.value)}</b>}>
      <StageBar stages={me.stage_list} deal={d} />
      <div className="my-3 flex flex-wrap gap-2">
        <Link to={`/crm/deals/${d.id}`} className="press inline-flex h-8 items-center rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800">Mở hồ sơ</Link>
        <CallButton deal={d} />
        <ZaloButton deal={d} />
        {d.can_edit && <Button onClick={() => openCrm({ kind: "task", deal: d })}>Đặt việc</Button>}
        {d.can_edit && <Button onClick={() => openCrm({ kind: "move", deal: d })}>Chuyển</Button>}
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
        <dt className="text-slate-500">Tiếp theo</dt>
        <dd>{d.next?.title ?? "Chưa có"} <DueTag deal={d} idle={me.idle_days} /></dd>
        {d.last_note && <><dt className="text-slate-500">Lần trước</dt><dd className="line-clamp-3 break-words">{d.last_note}</dd></>}
      </dl>
      <h3 className="mb-0.5 mt-3 text-xs font-semibold text-slate-900">Dòng việc</h3>
      {page ? <Thread dealId={d.id} items={page.activities.slice(0, 4)} /> : <ListSkeleton rows={2} variant="compact" />}
      {d.can_edit && <div className="mt-1.5"><NoteBox deal={d.id} busy={note.isPending} onSend={(body, mentions) => note.mutateAsync({ id: d.id, body, mentions })} /></div>}
    </Box>
  );
}

function Boss({ me, duty }: { me: Me; duty: Duty }) {
  const { data: s } = useSummary();
  const { data: h } = useHome();
  const act = useApprovalAction();
  if (!s) return <ListSkeleton rows={6} />;
  const lead = duty === "lead";
  const hand = lead ? toHand(s.people, h) : [];
  const approvals = h?.approvals?.items ?? [];
  const n = (h?.approvals?.count ?? 0) + hand.length + (lead && s.unassigned ? 1 : 0);
  return (
    <div className="enter grid items-start gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3">
        <Box className="relative" hot={n > 0} count={n} title={lead ? "Cần tôi xử lý" : "Cần bạn quyết"}>
          {n === 0 && <p className="py-1.5 text-[13px] text-slate-500">Đã xử lý hết.</p>}
          <LiveList items={approvals} keyOf={(a) => a.id} className="border-t border-slate-100 first:border-t-0">{(a) => (
            <LineItem
              title={<span className="whitespace-normal">{a.title}</span>}
              sub={a.sub}
              right={
                <span className="flex shrink-0 gap-2">
                  <Link to={`/approval?request=${a.id}`} className="touch-target-row inline-flex items-center rounded-lg border border-slate-200 px-3 text-xs font-medium hover:bg-slate-50 md:h-8 md:min-h-0">Xem</Link>
                  <Button variant="primary" disabled={act.isPending} onClick={() => act.mutate({ id: a.id, action: "approve" }, { onSuccess: () => toast.success(`Đã duyệt: ${a.title}`) })}>Duyệt</Button>
                </span>
              }
            />
          )}</LiveList>
          {hand.map((p) => (
            <LineItem key={p.id} title={`${p.name} nghỉ hôm nay, còn ${p.overdue + p.due_today} việc gấp`} sub="Giao cho người khác làm hôm nay, khách vẫn của họ" right={<Button variant="primary" onClick={() => openCrm({ kind: "handover", from: p })}>Giao lại</Button>} />
          ))}
          {lead && s.unassigned > 0 && (
            <LineItem title={`${s.unassigned} khách mới chưa ai nhận`} sub="Xem ai đang ít khách rồi giao" right={<Link to="/crm?owner=none&view=list" className="touch-target-row inline-flex shrink-0 items-center rounded-lg bg-slate-900 px-3 text-xs font-medium text-white md:h-8 md:min-h-0">Chia khách</Link>} />
          )}
        </Box>
        <JustWon deals={s.recent_won} />
        <Team people={s.people} away={teammates(h)} title={lead ? "Đội của tôi" : "Từng người tháng này"} />
        {!lead && <Lost sum={s} />}
      </div>
      <div className="min-w-0 space-y-3">
        <Funnel stages={me.stage_list} sums={s.stages} title={lead ? "Cả đội theo giai đoạn" : "Cơ hội theo giai đoạn"} />
        <Stuck deals={s.stuck} me={me} title={lead ? "Kẹt lâu nhất" : "Cần để ý"} />
        <Agenda />
      </div>
    </div>
  );
}
