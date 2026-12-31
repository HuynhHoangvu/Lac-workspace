// Calendar views: time grid (day/week), month grid and agenda list.

import { Link } from "react-router-dom";
import { IconMeetings, IconPlus } from "../Icons";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  WEEKDAYS_SHORT,
  addDays,
  fmtDayLong,
  fmtTime,
  monthGrid,
  overlapsDay,
  sameDay,
  startOfDay,
} from "./dates";

/** Anything drawn on the calendar: one of my occurrences or a colleague's busy block. */
export type Block = {
  key: string;
  start: Date;
  end: Date;
  allDay: boolean;
  title: string;
  kind: "mine" | "invited" | "tentative" | "declined" | "busy";
  color?: string; // busy blocks: the colleague's hue
  who?: string; // busy blocks: colleague name (identity is never colour-only)
  onClick?: () => void;
  join?: string; // video room of a meeting that is not over
};

/** Straight into the video room, without opening the event first. */
function JoinLink({ to, className = "" }: { to: string; className?: string }) {
  return (
    <Link
      to={to}
      onClick={(e) => e.stopPropagation()}
      className={`press inline-flex shrink-0 items-center justify-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white ring-1 ring-white/40 hover:bg-black ${className}`}
    >
      <IconMeetings className="h-3.5 w-3.5" /> Vào họp
    </Link>
  );
}

function blockStyle(b: Block): { className: string; style?: React.CSSProperties } {
  switch (b.kind) {
    case "mine":
      return { className: "bg-blue-600 text-white border border-blue-700" };
    case "invited":
      return { className: "bg-white text-blue-800 border border-dashed border-blue-500" };
    case "tentative":
      return { className: "bg-blue-50 text-blue-800 border border-blue-300" };
    case "declined":
      return { className: "bg-slate-50 text-slate-400 line-through border border-slate-200" };
    case "busy":
      return {
        className: "text-slate-800 border",
        style: { background: `${b.color}1f`, borderColor: `${b.color}66`, borderLeft: `3px solid ${b.color}` },
      };
  }
}

function Chip({ b, compact = false }: { b: Block; compact?: boolean }) {
  const s = blockStyle(b);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        b.onClick?.();
      }}
      disabled={!b.onClick}
      title={b.who ? `${b.who}: ${b.title}` : b.title}
      className={`block w-full truncate rounded px-1.5 text-left text-[11px] leading-5 disabled:cursor-default ${s.className}`}
      style={s.style}
    >
      {!b.allDay && !compact && <span className="mr-1 opacity-80">{fmtTime(b.start)}</span>}
      {b.who && <span className="mr-1 font-semibold">{b.who}:</span>}
      {b.title}
    </button>
  );
}

// ── time grid ──────────────────────────────────────────────────────────────

type Placed = { b: Block; top: number; height: number; col: number; cols: number };

/** Lays out one day's timed blocks into side-by-side columns where they overlap. */
function layoutDay(blocks: Block[], day: Date, HOUR: number): Placed[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = dayStart + 24 * 3600e3;
  const items = blocks
    .map((b) => {
      const s = Math.max(b.start.getTime(), dayStart);
      const e = Math.min(b.end.getTime(), dayEnd);
      return { b, s, e: Math.max(e, s + 15 * 60e3) };
    })
    .sort((x, y) => x.s - y.s || y.e - x.e);

  const out: Placed[] = [];
  let group: { item: (typeof items)[number]; col: number }[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    group.forEach(({ item, col }) =>
      out.push({ b: item.b, top: ((item.s - dayStart) / 3600e3) * HOUR, height: ((item.e - item.s) / 3600e3) * HOUR, col, cols }),
    );
    group = [];
  };
  for (const it of items) {
    if (group.length && it.s >= groupEnd) flush();
    const used = new Set(group.filter((g) => g.item.e > it.s).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ item: it, col });
    groupEnd = Math.max(groupEnd, it.e);
  }
  if (group.length) flush();
  return out;
}

export function TimeGrid({ days, blocks, onSlot }: { days: Date[]; blocks: Block[]; onSlot: (at: Date) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const single = days.length === 1;
  const HOUR = single ? 72 : 48; // px per hour: one day alone has room for its details
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    // Today opens a little before now, any other day at the start of work.
    const t = new Date();
    const from = single && sameDay(days[0], t) ? Math.max(0, t.getHours() - 1) : 7;
    if (scroller.current) scroller.current.scrollTop = from * HOUR - 8;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another day or layout opens
  }, [single && days[0].getTime()]);

  const allDay = blocks.filter((b) => b.allDay);
  const timed = blocks.filter((b) => !b.allDay);
  const cols = `3.25rem repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-x-auto">
      <div className="flex h-full min-h-0 w-full flex-col">
      <div className="grid shrink-0 border-b border-slate-200 bg-white" style={{ gridTemplateColumns: cols }}>
        <div className={single ? "max-md:hidden" : ""} />
        {days.map((d) => {
          const today = sameDay(d, now);
          return (
            <div key={d.toISOString()} className={`border-l border-slate-100 py-1.5 text-center ${single ? "max-md:hidden" : ""}`}>
              <div className={`text-[11px] ${today ? "font-semibold text-slate-900" : "text-slate-500"}`}>{WEEKDAYS_SHORT[d.getDay()]}</div>
              <div
                className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm ${
                  today ? "bg-slate-900 font-semibold text-white" : "text-slate-800"
                }`}
              >
                {d.getDate()}
              </div>
            </div>
          );
        })}
        {(!single || allDay.length > 0) && <div className="py-1 pr-1 text-right text-[10px] leading-5 text-slate-400">Cả ngày</div>}
        {(!single || allDay.length > 0) && days.map((d) => (
          <div key={d.toISOString()} className="space-y-0.5 border-l border-slate-100 p-0.5">
            {allDay.filter((b) => overlapsDay(b.start, b.end, d)).map((b) => (
              <Chip key={b.key} b={b} compact />
            ))}
          </div>
        ))}
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-white safe-bottom-nav">
        <div className="relative grid" style={{ gridTemplateColumns: cols, height: 24 * HOUR }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-slate-400" style={{ top: h * HOUR }}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </div>
            ))}
          </div>
          {days.map((d) => (
            <div
              key={d.toISOString()}
              className="relative cursor-pointer border-l border-slate-100"
              onClick={(e) => {
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const mins = Math.floor((y / HOUR) * 2) * 30; // snap to 30 min
                const at = startOfDay(d);
                at.setMinutes(mins);
                onSlot(at);
              }}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: h * HOUR }} />
              ))}
              {layoutDay(timed.filter((b) => overlapsDay(b.start, b.end, d)), d, HOUR).map((p) => {
                const s = blockStyle(p.b);
                // Side by side on a phone there is no room for it: the event itself still has the button.
                const join = single && p.cols <= 3 && p.height >= 34 ? p.b.join : undefined;
                return (
                  <Fragment key={p.b.key}>
                  <button
                    type="button"
                    disabled={!p.b.onClick}
                    onClick={(e) => {
                      e.stopPropagation();
                      p.b.onClick?.();
                    }}
                    title={p.b.who ? `${p.b.who}: ${p.b.title}` : p.b.title}
                    className={`absolute overflow-hidden rounded-md text-left leading-tight disabled:cursor-default ${single && p.height >= 34 ? "px-2.5 py-1 text-[13px]" : "px-1.5 py-0.5 text-[11px]"} ${join ? (p.cols > 1 ? "md:pr-28" : "pr-28") : ""} ${s.className}`}
                    style={{
                      ...s.style,
                      top: p.top + 1,
                      height: Math.max(p.height - 2, 18),
                      left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                      width: `calc(${100 / p.cols}% - 4px)`,
                    }}
                  >
                    <div className="truncate font-medium">
                      {p.b.who && <span className="font-semibold">{p.b.who}: </span>}
                      {p.b.title}
                    </div>
                    {p.height >= (single ? 44 : 34) && <div className="truncate opacity-80">{fmtTime(p.b.start)} – {fmtTime(p.b.end)}</div>}
                  </button>
                  {join && (
                    <span className={`absolute z-20 items-center ${p.cols > 1 ? "hidden md:flex" : "flex"}`} style={{ top: p.top + 1, height: Math.min(p.height - 2, 52), right: `calc(${100 - ((p.col + 1) / p.cols) * 100}% + 8px)` }}>
                      <JoinLink to={join} className="h-8" />
                    </span>
                  )}
                  </Fragment>
                );
              })}
              {sameDay(d, now) && (
                <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}>
                  <div className="relative h-0.5 bg-red-500">
                    <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500" />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}

// ── month grid ─────────────────────────────────────────────────────────────

export function MonthGrid({ month, blocks, onDay }: { month: Date; blocks: Block[]; onDay: (d: Date) => void }) {
  const days = useMemo(() => monthGrid(month), [month]);
  const today = new Date();
  return (
    <div className="flex h-full min-h-0 flex-col bg-white safe-bottom-nav">
      <div className="grid shrink-0 grid-cols-7 border-b border-slate-200">
        {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((w) => (
          <div key={w} className="py-1.5 text-center text-[11px] font-medium text-slate-500">{w}</div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {days.map((d) => {
          const inMonth = d.getMonth() === month.getMonth();
          const list = blocks
            .filter((b) => overlapsDay(b.start, b.end, d))
            .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
          return (
            <button
              type="button"
              key={d.toISOString()}
              onClick={() => onDay(d)}
              className={`flex min-h-[52px] min-w-0 cursor-pointer flex-col items-center overflow-hidden border-b border-l border-slate-100 p-1 text-left transition-colors motion-reduce:transition-none hover:bg-slate-50 md:min-h-0 md:items-stretch ${inMonth ? "" : "bg-slate-50/60"}`}
            >
              <div
                className={`mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                  sameDay(d, today) ? "bg-slate-900 font-semibold text-white" : inMonth ? "text-slate-800" : "text-slate-400"
                }`}
              >
                {d.getDate()}
              </div>
              {/* Compact dot indicator on mobile */}
              {list.length > 0 && (
                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-0.5 md:hidden">
                  {list.slice(0, 3).map((b) => (
                    <span
                      key={b.key}
                      className={`h-1.5 w-1.5 rounded-full ${
                        b.kind === "declined" ? "bg-slate-300" : b.kind === "invited" ? "border border-slate-600 bg-white" : "bg-slate-900"
                      }`}
                    />
                  ))}
                  {list.length > 3 && <span className="text-[9px] font-semibold text-slate-500">+{list.length - 3}</span>}
                </div>
              )}
              {/* Full chips on md+ */}
              <div className="hidden w-full space-y-0.5 md:block">
                {list.slice(0, 3).map((b) => (
                  <Chip key={b.key} b={b} />
                ))}
                {list.length > 3 && <div className="px-1 text-[11px] font-medium text-slate-500">+{list.length - 3} nữa</div>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── agenda (mobile + "Lịch trình") ─────────────────────────────────────────

export function Agenda({ from, days, blocks, onSlot }: { from: Date; days: number; blocks: Block[]; onSlot: (at: Date) => void }) {
  const list = Array.from({ length: days }, (_, i) => addDays(from, i));
  const today = new Date();
  return (
    <div className="h-full overflow-y-auto bg-white safe-bottom-nav">
      {list.map((d) => {
        const items = blocks
          .filter((b) => overlapsDay(b.start, b.end, d))
          .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
        return (
          <section key={d.toISOString()} className="border-b border-slate-100 px-4 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className={`text-xs font-semibold ${sameDay(d, today) ? "text-slate-900" : "text-slate-500"}`}>
                {fmtDayLong(d)}
                {sameDay(d, today) && " · Hôm nay"}
              </h3>
              <button
                type="button"
                className="touch-target-row px-2 text-[11px] font-medium text-slate-500 hover:text-slate-900 md:min-h-0 md:px-0"
                onClick={() => {
                  const at = startOfDay(d);
                  at.setHours(9);
                  onSlot(at);
                }}
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Thêm
              </button>
            </div>
            {items.length === 0 ? (
              <p className="text-xs text-slate-300">Không có sự kiện</p>
            ) : (
              <ul className="space-y-1.5">
                {items.map((b) => {
                  const s = blockStyle(b);
                  return (
                    <li key={b.key} className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!b.onClick}
                        onClick={b.onClick}
                        className={`touch-target-row flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg px-3 py-1.5 text-left disabled:cursor-default sm:flex-row sm:items-start sm:gap-3 md:min-h-0 ${s.className}`}
                        style={s.style}
                      >
                        <span className="shrink-0 text-[11px] opacity-80 sm:w-24">
                          {b.allDay ? "Cả ngày" : `${fmtTime(b.start)} – ${fmtTime(b.end)}`}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {b.who && <span className="font-semibold">{b.who}: </span>}
                          {b.title}
                        </span>
                      </button>
                      {b.join && <JoinLink to={b.join} className="h-10 md:h-8" />}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
