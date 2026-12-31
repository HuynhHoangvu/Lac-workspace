// Small pieces the board, the customer page and the sales home share.
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../admin/ui";
import { IconPhone } from "../Icons";
import { STAGE_HEX, openCrm, useReaders, type Deal, type Stage, type Summary } from "../../lib/crm";
import { digits, dueOf, fullMoney, money, plain } from "../../lib/crmLogic";

export const stageVar = (s?: Stage) => ({ "--c": STAGE_HEX[s?.color ?? "slate"] }) as CSSProperties;

export function DueTag({ deal, idle }: { deal: Deal; idle: number }) {
  const d = dueOf(deal, idle);
  return <span className="shrink-0 whitespace-nowrap tabular-nums"><Badge tone={d.tone}>{d.text}</Badge></span>;
}

export function StageTag({ stage }: { stage?: Stage }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-700" style={stageVar(stage)}>
      <i className="h-2.5 w-2.5 shrink-0 rounded-[3px] bg-[var(--c)]" />
      {stage?.name ?? "Đã xóa"}
    </span>
  );
}

const initials = (n: string) => n.trim().split(/\s+/).slice(-2).map((w) => w[0]).join("").toUpperCase() || "?";

export function Avatar({ name, small, className = "" }: { name: string; small?: boolean; className?: string }) {
  return (
    <span
      title={name || "Chưa ai nhận"}
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${small ? "h-6 w-6 bg-slate-200 text-[10px] text-slate-700" : "h-8 w-8 bg-slate-900 text-[11px] text-white"} ${className}`}
    >
      {name ? initials(name) : "?"}
    </span>
  );
}

/** Where the deal stands. On a phone only the current step keeps its name, the others are bars. */
export function StageBar({ stages, deal }: { stages: Stage[]; deal: Deal }) {
  const at = stages.findIndex((s) => s.id === deal.stage_id);
  const lost = !!deal.lost_at;
  return (
    <ol className="flex gap-[3px]" aria-label={`Giai đoạn: ${stages[at]?.name ?? ""}`} style={stageVar(stages[at])}>
      {stages.map((s, i) => (
        <li
          key={s.id}
          aria-current={i === at ? "step" : undefined}
          className={`grid min-h-[36px] min-w-0 place-content-center px-1 py-1 text-center text-[11px] font-semibold leading-tight transition-colors duration-200 first:rounded-l-lg last:rounded-r-lg motion-reduce:transition-none ${
            i === at ? "flex-[3] sm:flex-1" : "flex-1"
          } ${i > at ? "bg-slate-200 text-slate-600" : lost ? "bg-slate-500 text-white" : "bg-[var(--c)] text-white"}`}
        >
          <span className={`truncate ${i === at ? "" : "hidden sm:block"}`}>{s.name}</span>
          {i === at && <small className="font-medium">{lost ? "đã đóng" : deal.stage_days ? `${deal.stage_days} ngày` : "hôm nay"}</small>}
        </li>
      ))}
    </ol>
  );
}

export function Box({ title, count, right, hot, flush, children, className = "" }: {
  title: ReactNode;
  count?: number;
  right?: ReactNode;
  hot?: boolean;
  flush?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-xl border bg-white ${hot ? "border-black" : "border-slate-200"} ${flush ? "" : "px-3.5 py-2.5 md:py-3.5"} ${className}`}>
      <header className={`flex items-center gap-2 ${flush ? "px-3.5 pb-1.5 pt-2.5 md:pt-3" : "mb-1.5"}`}>
        <h2 className="min-w-0 flex-1 text-sm font-semibold text-slate-900">{title}</h2>
        {!!count && <span className="rounded-full bg-black px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">{count}</span>}
        {right}
      </header>
      {children}
    </section>
  );
}

export function LineItem({ title, sub, right, to }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; to?: string }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-[13px] font-semibold text-slate-900">{title}</b>
        {sub && <small className="block text-xs text-slate-500">{sub}</small>}
      </span>
      {right}
    </>
  );
  const cls = "flex min-h-[48px] w-full items-center gap-3 border-t border-slate-100 py-2 first:border-t-0";
  return to ? <Link to={to} className={`${cls} hover:bg-slate-50`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Calls the customer, and has the "how did it go" question ready for when they come back. */
export function CallButton({ deal, label = true, className = "" }: { deal: Deal; label?: boolean; className?: string }) {
  const n = digits(deal.phone);
  if (n.length < 8 || deal.phone.includes("*")) return null;
  return (
    <a
      href={`tel:${n}`}
      aria-label={`Gọi ${deal.customer}`}
      onClick={(e) => {
        e.stopPropagation();
        if (deal.can_edit) openCrm({ kind: "call", deal });
      }}
      className={`press inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 ${
        label ? "touch-target-row px-3 md:h-8 md:min-h-0" : "h-11 w-11 shrink-0"
      } ${className}`}
    >
      <IconPhone className="h-4 w-4" />
      {label && "Gọi"}
    </a>
  );
}

export function ZaloButton({ deal }: { deal: Deal }) {
  const n = digits(deal.phone);
  if (n.length < 9 || deal.phone.includes("*")) return null;
  return (
    <a
      href={`https://zalo.me/${n}`}
      target="_blank"
      rel="noreferrer"
      className="press touch-target-row inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 md:h-8 md:min-h-0"
    >
      Zalo
    </a>
  );
}

/** One deal as a phone-sized line with a call button. */
export function DealRow({ deal: d, stage, idle, to, as: Tag = "li" }: { deal: Deal; stage?: Stage; idle: number; to: string; as?: "li" | "div" }) {
  return (
    <Tag style={stageVar(stage)} className="flex items-center border-b border-l-4 border-slate-100 border-l-[var(--c)] pr-1 md:pr-2">
      <Link to={to} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 py-1.5 pl-3 pr-1 md:gap-y-1 md:py-2.5 md:pr-2">
        <b className="truncate text-sm font-semibold text-slate-900">{d.customer}</b>
        <span className="text-right text-[13px] font-semibold tabular-nums">{money(d.value)}</span>
        <span className="truncate text-[13px] text-slate-600">{d.won_at ? d.title || "Đã chốt" : (d.next?.title ?? "Chưa có việc tiếp theo")}</span>
        <DueTag deal={d} idle={idle} />
      </Link>
      <CallButton deal={d} label={false} className="max-md:border-0" />
    </Tag>
  );
}

/** Money typed in đồng, with the thousands grouped while typing. */
export function MoneyInput({ value, onChange, id, className = "" }: { value: number; onChange: (v: number) => void; id?: string; className?: string }) {
  return (
    <span className="block">
      <input
        id={id}
        inputMode="numeric"
        value={value ? value.toLocaleString("vi-VN") : ""}
        placeholder="0"
        onChange={(e) => onChange(Math.min(Number(digits(e.target.value)) || 0, 1e15))}
        className={`input-mobile-safe min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-right text-sm tabular-nums outline-none focus:border-slate-900 md:min-h-[36px] ${className}`}
      />
      <small className="mt-1 block text-right text-xs text-slate-500">{value ? money(value) : "đồng"}</small>
    </span>
  );
}

export function Meter({ part, whole, dark }: { part: number; whole: number; dark?: boolean }) {
  const pct = whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
  return (
    <span className={`block h-1.5 overflow-hidden rounded-full ${dark ? "bg-white/20" : "bg-slate-200"}`}>
      <i className={`block h-full rounded-full meter-fill ${dark ? "bg-white" : "bg-slate-900"}`} style={{ width: `${pct}%` }} />
    </span>
  );
}

/** Value per stage. Each line opens the board. */
export function Funnel({ stages, sums, title = "Theo giai đoạn" }: { stages: Stage[]; sums: Summary["stages"]; title?: string }) {
  const of = (id: string) => sums.find((x) => x.stage_id === id) ?? { count: 0, value: 0 };
  const top = Math.max(1, ...stages.map((s) => of(s.id).value));
  return (
    <Box title={title}>
      {stages.map((s) => {
        const x = of(s.id);
        return (
          <Link
            key={s.id}
            to={`/crm?stage=${s.id}`}
            title={`${s.name}: ${x.count} khách, ${fullMoney(x.value)}`}
            style={stageVar(s)}
            className="grid min-h-[44px] grid-cols-[92px_1fr_auto] items-center gap-2 rounded-md hover:bg-slate-50 md:min-h-[34px]"
          >
            <span className="truncate"><StageTag stage={s} /></span>
            <span className="h-2 overflow-hidden rounded-full bg-slate-100">
              <i className="block h-full rounded-full meter-fill bg-[var(--c)]" style={{ width: `${(x.value / top) * 100}%` }} />
            </span>
            <span className="w-[104px] text-right text-xs tabular-nums text-slate-500">
              <b className="font-semibold text-slate-900">{money(x.value)}</b>, {x.count}
            </span>
          </Link>
        );
      })}
    </Box>
  );
}

/** Suggests names while typing "@", and reports who was mentioned. */
export function NoteBox({ deal, onSend, busy }: {
  deal: string;
  onSend: (body: string, mentions: string[]) => Promise<unknown>;
  busy: boolean;
}) {
  const draftKey = `crm-note-${deal}`;
  // A note half written survives leaving the page, a dropped connection and a reload.
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey) ?? "");
  const write = (t: string) => {
    setText(t);
    if (t) sessionStorage.setItem(draftKey, t);
    else sessionStorage.removeItem(draftKey);
  };
  const { data: people = [] } = useReaders(deal, text.includes("@"));
  const asked = /(?:^|\s)@([^@\n]{0,20})$/.exec(text)?.[1]?.toLowerCase();
  const hits = asked === undefined ? [] : people.filter((p) => plain(p.name).includes(plain(asked))).slice(0, 5);
  const submit = () => {
    const body = text.trim();
    if (!body || busy) return;
    onSend(body, people.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id)).then(() => write(""), () => undefined);
  };
  return (
    <div>
      <div className="flex items-end gap-2">
        <textarea
          rows={1}
          value={text}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="Ghi chú"
          placeholder="Ghi chú, gõ @ để nhắc tên"
          className="input-mobile-safe min-h-[44px] flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none [field-sizing:content] focus:border-slate-900 md:min-h-[36px] md:py-1.5"
        />
        <button type="button" onClick={submit} disabled={busy || !text.trim()} className="press touch-target-row rounded-lg bg-slate-900 px-4 text-xs font-medium text-white disabled:opacity-40 md:h-9 md:min-h-0">
          Ghi
        </button>
      </div>
      {hits.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {hits.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => write(text.replace(/@[^@\n]{0,20}$/, `@${p.name} `))}
              className="touch-target-row rounded-full border border-slate-200 bg-slate-50 px-3 text-xs hover:bg-slate-100 md:min-h-[28px]"
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
