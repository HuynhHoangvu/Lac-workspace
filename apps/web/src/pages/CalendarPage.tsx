import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useAuth } from "../lib/auth";
import { useFreeBusy, useOccurrences, type Occurrence } from "../lib/calendar";
import { useMembers } from "../lib/workspaceAdmin";
import { Agenda, MonthGrid, TimeGrid, type Block } from "../components/calendar/views";
import { EventDetails, EventForm } from "../components/calendar/EventModals";
import {
  COLLEAGUE_COLORS,
  MAX_COLLEAGUES,
  WEEKDAYS_SHORT,
  addDays,
  addMonths,
  fmtDate,
  monthGrid,
  monthTitle,
  sameDay,
  startOfDay,
  startOfWeek,
} from "../components/calendar/dates";
import { IconChevronLeft, IconSearch, IconPlus } from "../components/Icons";

type View = "day" | "week" | "month" | "agenda";
const VIEWS: { v: View; l: string }[] = [
  { v: "day", l: "Ngày" },
  { v: "week", l: "Tuần" },
  { v: "month", l: "Tháng" },
  { v: "agenda", l: "Lịch trình" },
];
const isMobile = () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
const occKey = (o: Pick<Occurrence, "event_id" | "occurrence_start">) => `${o.event_id}|${o.occurrence_start}`;

function MiniMonth({ cursor, selected, onPick }: { cursor: Date; selected: Date; onPick: (d: Date) => void }) {
  const [month, setMonth] = useState(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  useEffect(() => setMonth(new Date(cursor.getFullYear(), cursor.getMonth(), 1)), [cursor]);
  const today = new Date();
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">{monthTitle(month)}</span>
        <span className="flex">
          <button type="button" aria-label="Tháng trước" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setMonth(addMonths(month, -1))}>
            <IconChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button type="button" aria-label="Tháng sau" className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setMonth(addMonths(month, 1))}>
            <IconChevronLeft className="h-3.5 w-3.5 rotate-180" />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] text-slate-400">
        {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((w) => <div key={w}>{w}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {monthGrid(month).map((d) => (
          <button
            key={d.toISOString()}
            type="button"
            onClick={() => onPick(d)}
            className={`m-0.5 flex h-6 items-center justify-center rounded-full text-[11px] ${
              sameDay(d, selected)
                ? "bg-blue-600 font-semibold text-white"
                : sameDay(d, today)
                  ? "font-semibold text-blue-600"
                  : d.getMonth() === month.getMonth()
                    ? "text-slate-700 hover:bg-slate-100"
                    : "text-slate-300 hover:bg-slate-100"
            }`}
          >
            {d.getDate()}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CalendarPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { me } = useAuth();
  const { data: members = [] } = useMembers(wsId);
  const [params, setParams] = useSearchParams();

  const [view, setView] = useState<View>(() => (isMobile() ? "day" : "week"));
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [colleagues, setColleagues] = useState<string[]>([]);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [form, setForm] = useState<{ eventId?: string; start?: Date } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Visible range per view.
  const { from, to, days } = useMemo(() => {
    if (view === "day") return { from: cursor, to: addDays(cursor, 1), days: [cursor] };
    if (view === "week") {
      const s = startOfWeek(cursor);
      return { from: s, to: addDays(s, 7), days: Array.from({ length: 7 }, (_, i) => addDays(s, i)) };
    }
    if (view === "month") {
      const g = monthGrid(cursor);
      return { from: g[0], to: addDays(g[41], 1), days: g };
    }
    return { from: cursor, to: addDays(cursor, 14), days: [] };
  }, [view, cursor]);

  const { data: occs = [], isFetching, error } = useOccurrences(from, to);
  const { data: fb } = useFreeBusy(colleagues, from, to);

  // Deep link from notifications: /calendar?event=<id> opens its next occurrence.
  const deepEvent = params.get("event");
  const [pendingEvent, setPendingEvent] = useState<string | null>(null);
  useEffect(() => {
    if (!deepEvent) return;
    setPendingEvent(deepEvent);
    setParams({}, { replace: true });
  }, [deepEvent, setParams]);
  useEffect(() => {
    if (!pendingEvent || isFetching) return;
    const hit = occs.find((o) => o.event_id === pendingEvent);
    if (hit) setSelected(occKey(hit));
    setPendingEvent(null);
  }, [pendingEvent, occs, isFetching]);

  const selectedOcc = selected ? occs.find((o) => occKey(o) === selected) : undefined;

  const blocks: Block[] = useMemo(() => {
    const mine: Block[] = occs.map((o) => ({
      key: occKey(o),
      start: new Date(o.start),
      end: new Date(o.end),
      allDay: o.all_day,
      title: o.title,
      kind: o.is_organizer || o.my_rsvp === "accepted" ? "mine" : o.my_rsvp === "declined" ? "declined" : o.my_rsvp === "tentative" ? "tentative" : "invited",
      onClick: () => setSelected(occKey(o)),
      join: o.meeting_id && o.my_rsvp !== "declined" && Date.parse(o.end) > Date.now() ? `/meetings?room=${o.meeting_id}` : undefined,
    }));
    const busy: Block[] = (fb?.busy ?? [])
      .filter((b) => colleagues.includes(b.user_id))
      .map((b, i) => ({
        key: `busy-${b.user_id}-${b.start}-${i}`,
        start: new Date(b.start),
        end: new Date(b.end),
        allDay: b.all_day,
        title: b.title,
        kind: "busy",
        color: COLLEAGUE_COLORS[colleagues.indexOf(b.user_id)],
        who: (fb?.users[b.user_id] ?? "").split(" ").slice(-1)[0],
      }));
    return [...mine, ...busy];
  }, [occs, fb, colleagues]);

  const step = (dir: 1 | -1) => {
    if (view === "day") setCursor(addDays(cursor, dir));
    else if (view === "week") setCursor(addDays(cursor, 7 * dir));
    else if (view === "month") setCursor(addMonths(cursor, dir));
    else setCursor(addDays(cursor, 14 * dir));
  };
  const title =
    view === "month"
      ? monthTitle(cursor)
      : view === "day"
        ? `${WEEKDAYS_SHORT[cursor.getDay()]}, ${fmtDate(cursor)}`
        : `${fmtDate(from)} – ${fmtDate(addDays(to, -1))}`;

  const people = members.filter(
    (m) =>
      m.status === "active" &&
      m.user_id !== me?.id &&
      (!peopleQuery.trim() || m.display_name.toLowerCase().includes(peopleQuery.trim().toLowerCase())),
  );
  const toggleColleague = (id: string) =>
    setColleagues((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= MAX_COLLEAGUES ? c : [...c, id]));

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-slate-200 bg-white px-3 py-2 md:flex-row md:flex-wrap md:items-center md:px-4">
        <div className="flex min-w-0 items-center justify-between gap-2 md:contents">
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button type="button" onClick={() => setCursor(startOfDay(new Date()))} className="touch-target-row shrink-0 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:h-8 md:min-h-0">
              Hôm nay
            </button>
            <div className="flex shrink-0">
              <button type="button" aria-label="Trước" onClick={() => step(-1)} className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:min-h-0 md:min-w-0">
                <IconChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Sau" onClick={() => step(1)} className="touch-target flex items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:min-h-0 md:min-w-0">
                <IconChevronLeft className="h-4 w-4 rotate-180" />
              </button>
            </div>
            <h1 className="min-w-0 truncate text-sm font-semibold text-slate-900 md:text-base">{title}</h1>
            {isFetching && <span className="hidden shrink-0 text-[11px] text-slate-400 sm:inline">Đang tải…</span>}
          </div>
          <button type="button" onClick={() => setForm({})} className="touch-target-row shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-black md:order-last md:h-8 md:min-h-0">
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Tạo<span className="max-sm:sr-only"> sự kiện</span>
          </button>
        </div>
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto md:ml-auto">
          <div className="flex w-full rounded-lg border border-slate-200 bg-slate-50 p-0.5 md:w-auto" role="group" aria-label="Chế độ xem">
            {VIEWS.map(({ v, l }) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`touch-target-row flex-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium md:min-h-0 md:flex-initial ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile: week strip */}
      {view !== "month" && (
        <div className="grid shrink-0 grid-cols-7 border-b border-slate-200 bg-white px-1 py-1 md:hidden">
          {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i)).map((d) => (
            <button
              key={d.toISOString()}
              type="button"
              onClick={() => {
                setCursor(d);
                if (view !== "week") setView("day");
              }}
              className="touch-target-row flex flex-col items-center justify-center py-0.5"
            >
              <span className="text-[10px] text-slate-400">{WEEKDAYS_SHORT[d.getDay()]}</span>
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${sameDay(d, cursor) ? "bg-slate-900 font-semibold text-white" : "text-slate-700"}`}>
                {d.getDate()}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <aside className="hidden w-60 shrink-0 space-y-5 overflow-y-auto border-r border-slate-200 bg-white p-4 lg:block">
          <MiniMonth cursor={cursor} selected={cursor} onPick={(d) => setCursor(d)} />
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Chú thích</div>
            <ul className="space-y-1 text-xs text-slate-600">
              <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-blue-600" /> Đã nhận / do tôi tổ chức</li>
              <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-dashed border-blue-500" /> Chưa phản hồi</li>
              <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-blue-300 bg-blue-50" /> Có thể</li>
              <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm border border-slate-200 bg-slate-50" /> Đã từ chối</li>
            </ul>
          </div>
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Lịch đồng nghiệp</div>
            <div className="relative mb-2">
              <IconSearch className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                className="h-8 w-full rounded-lg border border-slate-200 pl-8 pr-2 text-xs outline-none focus:border-blue-500"
                placeholder="Tìm đồng nghiệp"
                value={peopleQuery}
                onChange={(e) => setPeopleQuery(e.target.value)}
              />
            </div>
            <ul className="max-h-64 space-y-0.5 overflow-y-auto">
              {people.map((m) => {
                const idx = colleagues.indexOf(m.user_id);
                const full = idx < 0 && colleagues.length >= MAX_COLLEAGUES;
                return (
                  <li key={m.user_id}>
                    <label className={`flex items-center gap-2 rounded-md px-1.5 py-1 text-xs ${full ? "opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
                      <input type="checkbox" checked={idx >= 0} disabled={full} onChange={() => toggleColleague(m.user_id)} />
                      {idx >= 0 && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLLEAGUE_COLORS[idx] }} />}
                      <span className="truncate text-slate-700">{m.display_name}</span>
                    </label>
                  </li>
                );
              })}
              {people.length === 0 && <li className="px-1.5 text-xs text-slate-400">Không có đồng nghiệp</li>}
            </ul>
            {colleagues.length >= MAX_COLLEAGUES && <p className="mt-1 text-[11px] text-slate-400">Tối đa {MAX_COLLEAGUES} người cùng lúc.</p>}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {error ? (
            <div className="p-6 text-sm text-red-600">Không tải được lịch: {(error as Error).message}</div>
          ) : view === "month" ? (
            <MonthGrid
              month={cursor}
              blocks={blocks}
              onDay={(d) => {
                setCursor(d);
                setView("day");
              }}
            />
          ) : view === "agenda" ? (
            <Agenda from={cursor} days={14} blocks={blocks} onSlot={(at) => setForm({ start: at })} />
          ) : (
            <TimeGrid days={days} blocks={blocks} onSlot={(at) => setForm({ start: at })} />
          )}
        </div>
      </div>

      {form && (
        <EventForm
          key={form.eventId ?? form.start?.toISOString() ?? "new"}
          eventId={form.eventId}
          initialStart={form.start}
          members={members}
          meId={me?.id}
          onClose={() => setForm(null)}
        />
      )}
      {selectedOcc && !form && (
        <EventDetails
          occ={selectedOcc}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setForm({ eventId: selectedOcc.event_id });
            setSelected(null);
          }}
        />
      )}
    </div>
  );
}
