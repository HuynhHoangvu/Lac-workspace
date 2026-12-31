// Create/edit form and details sheet for calendar events.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  browserTimeZone,
  useCalendarEvent,
  useDeleteEvent,
  useFreeBusy,
  useRSVP,
  useSaveEvent,
  type CalendarEvent,
  type Freq,
  type Occurrence,
  type RSVP,
} from "../../lib/calendar";
import { useDepartments, type Member } from "../../lib/workspaceAdmin";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useMyAccess } from "../../lib/admin";
import { useRooms } from "../../lib/rooms";
import { toast } from "sonner";
import { Modal } from "../motion";
import { errMsg } from "../admin/ui";
import { RULES } from "../meetings/HostPanel";
import { saveMeetingRules, useMeetingRoom, type MeetingRules } from "../../lib/meetings";
import { IconMeetings, IconSearch } from "../Icons";
import {
  WEEKDAYS_SHORT,
  WEEK_ORDER,
  addDays,
  describeRecurrence,
  fmtDate,
  fmtDayLong,
  fmtTime,
  fromInputs,
  rsvpLabel,
  sameDay,
  toDateInput,
  toTimeInput,
} from "./dates";

const input =
  "input-mobile-safe w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition motion-reduce:transition-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100 md:h-9";

function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal open onClose={onClose} title={title} size="lg" footer={footer}>
      {children}
    </Modal>
  );
}

const Btn = ({ children, primary, danger, ...p }: { primary?: boolean; danger?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    {...p}
    className={`touch-target-row rounded-lg px-4 text-xs font-semibold transition-colors motion-reduce:transition-none disabled:opacity-50 md:h-9 md:min-h-0 ${
      primary ? "bg-slate-900 text-white hover:bg-black" : danger ? "border border-red-200 text-red-600 hover:bg-red-50" : "border border-slate-200 text-slate-700 hover:bg-slate-50"
    } ${p.className ?? ""}`}
  >
    {children}
  </button>
);

const REMINDERS = [
  { v: -1, l: "Không nhắc" },
  { v: 0, l: "Khi bắt đầu" },
  { v: 5, l: "Trước 5 phút" },
  { v: 10, l: "Trước 10 phút" },
  { v: 15, l: "Trước 15 phút" },
  { v: 30, l: "Trước 30 phút" },
  { v: 60, l: "Trước 1 giờ" },
  { v: 1440, l: "Trước 1 ngày" },
];

// ── create / edit ──────────────────────────────────────────────────────────

export function EventForm({
  eventId,
  initialStart,
  members,
  meId,
  onClose,
  meeting,
  onSaved,
}: {
  eventId?: string;
  initialStart?: Date;
  members: Member[];
  meId?: string;
  onClose: () => void;
  meeting?: boolean; // a new event starts as a video meeting
  onSaved?: (ev: CalendarEvent) => void;
}) {
  const { data: existing, isLoading } = useCalendarEvent(eventId ?? null);
  const save = useSaveEvent();
  const [err, setErr] = useState<string>();

  const base = initialStart ?? (() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return d;
  })();
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState(toDateInput(base));
  const [startTime, setStartTime] = useState(toTimeInput(base));
  const [endDate, setEndDate] = useState(toDateInput(base));
  const [endTime, setEndTime] = useState(toTimeInput(new Date(base.getTime() + 3600e3)));
  const [freq, setFreq] = useState<Freq | "NONE">("NONE");
  const [interval, setInterval] = useState(1);
  const [byWeekday, setByWeekday] = useState<number[]>([]);
  const [ends, setEnds] = useState<"never" | "until" | "count">("never");
  const [until, setUntil] = useState(toDateInput(addDays(base, 30)));
  const [count, setCount] = useState(10);
  const [attendees, setAttendees] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [withMeeting, setWithMeeting] = useState(!!meeting);
  const [reminder, setReminder] = useState(meeting ? 10 : 15);
  const { data: roomInfo } = useMeetingRoom(existing?.meeting_id ?? null);
  const [changedRules, setChangedRules] = useState<Partial<MeetingRules>>({});
  const [deptIds, setDeptIds] = useState<string[]>([]);
  const [companyWide, setCompanyWide] = useState(false);
  const [roomId, setRoomId] = useState("");
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: departments = [] } = useDepartments(wsId);
  const { data: rooms = [] } = useRooms({ status: "available" });
  const { admin, leads } = useMyAccess();
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState<"default" | "private">("default");
  const [loaded, setLoaded] = useState(!eventId);

  // Prefill once when editing.
  useEffect(() => {
    if (!existing || loaded) return;
    const s = new Date(existing.start);
    const e = new Date(existing.end);
    const lastDay = existing.all_day ? addDays(e, -1) : e;
    setTitle(existing.title);
    setAllDay(existing.all_day);
    setStartDate(toDateInput(s));
    setStartTime(toTimeInput(s));
    setEndDate(toDateInput(lastDay));
    setEndTime(toTimeInput(e));
    const r = existing.recurrence;
    setFreq(r ? r.freq : "NONE");
    setInterval(r?.interval || 1);
    setByWeekday(r?.by_weekday ?? []);
    setEnds(r?.until ? "until" : r?.count ? "count" : "never");
    if (r?.until) setUntil(r.until);
    if (r?.count) setCount(r.count);
    setAttendees((existing.attendees ?? []).filter((a) => !a.is_organizer).map((a) => a.user_id));
    setWithMeeting(!!existing.meeting_id);
    setCompanyWide(existing.company_wide);
    setRoomId(existing.room_id);
    setReminder(existing.reminders.length ? existing.reminders[0] : -1);
    setLocation(existing.location);
    setDescription(existing.description);
    setVisibility(existing.visibility);
    setLoaded(true);
  }, [existing, loaded]);

  // Moving the start keeps the duration.
  const shiftStart = (date: string, time: string) => {
    const oldS = fromInputs(startDate, startTime);
    const oldE = fromInputs(endDate, endTime);
    const newS = fromInputs(date, time);
    const newE = new Date(newS.getTime() + Math.max(oldE.getTime() - oldS.getTime(), allDay ? 0 : 30 * 60e3));
    setStartDate(date);
    setStartTime(time);
    setEndDate(toDateInput(newE));
    setEndTime(toTimeInput(newE));
  };

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter(
      (m) =>
        m.status === "active" &&
        m.user_id !== meId &&
        !attendees.includes(m.user_id) &&
        (!q || m.display_name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q)),
    );
  }, [members, meId, attendees, search]);
  const nameOf = (id: string) => members.find((m) => m.user_id === id)?.display_name ?? id;

  // Who is busy at the chosen time (first 20 invitees; the server caps free/busy at 20).
  const [slotStart, slotEnd] = useMemo(
    () => (allDay ? [fromInputs(startDate), addDays(fromInputs(endDate), 1)] : [fromInputs(startDate, startTime), fromInputs(endDate, endTime)]),
    [allDay, startDate, startTime, endDate, endTime],
  );
  const { data: fb } = useFreeBusy(slotEnd > slotStart ? attendees.slice(0, 20) : [], slotStart, slotEnd);
  const busyNames = [
    ...new Set(
      (fb?.busy ?? [])
        .filter((b) => b.event_id !== eventId && new Date(b.start) < slotEnd && new Date(b.end) > slotStart)
        .map((b) => fb?.users[b.user_id] ?? nameOf(b.user_id)),
    ),
  ];

  const submit = () => {
    setErr(undefined);
    const start = allDay ? fromInputs(startDate) : fromInputs(startDate, startTime);
    const end = allDay ? addDays(fromInputs(endDate), 1) : fromInputs(endDate, endTime);
    if (!title.trim()) return setErr("Nhập tiêu đề sự kiện.");
    if (end <= start) return setErr("Thời gian kết thúc phải sau thời gian bắt đầu.");
    save.mutate(
      {
        id: eventId,
        input: {
          title: title.trim(),
          description,
          location,
          start: start.toISOString(),
          end: end.toISOString(),
          all_day: allDay,
          timezone: existing?.timezone ?? browserTimeZone(),
          recurrence:
            freq === "NONE"
              ? null
              : {
                  freq,
                  interval,
                  by_weekday: freq === "WEEKLY" ? byWeekday : undefined,
                  until: ends === "until" ? until : null,
                  count: ends === "count" ? count : null,
                },
          visibility,
          attendee_ids: attendees,
          with_meeting: withMeeting,
          reminders: reminder >= 0 ? [reminder] : [],
          room_id: freq === "NONE" ? roomId : "",
          company_wide: companyWide,
          dept_ids: deptIds,
        },
      },
      {
        onSuccess: async (ev) => {
          if (ev.meeting_id && Object.keys(changedRules).length)
            await saveMeetingRules(ev.meeting_id, changedRules).catch((e) => toast.error("Đã lưu lịch, nhưng chưa lưu được quy tắc phòng họp", { description: errMsg(e) }));
          onSaved?.(ev);
          onClose();
        },
        onError: (e) => setErr(errMsg(e)),
      },
    );
  };

  return (
    <Sheet
      title={eventId ? "Sửa sự kiện" : meeting ? "Đặt lịch họp" : "Tạo sự kiện"}
      onClose={onClose}
      footer={
        <>
          <Btn onClick={onClose}>Huỷ</Btn>
          <Btn primary onClick={submit} disabled={save.isPending || !loaded}>
            {save.isPending ? "Đang lưu…" : "Lưu"}
          </Btn>
        </>
      }
    >
      {eventId && isLoading ? (
        <p className="text-sm text-slate-400">Đang tải…</p>
      ) : (
        <form
          className="space-y-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            autoFocus
            aria-label="Tiêu đề"
            className="w-full border-0 border-b border-slate-200 px-0 pb-2 text-lg font-semibold outline-none placeholder:text-slate-300 focus:border-blue-500"
            placeholder="Thêm tiêu đề"
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />

          <div className="space-y-3">
            <label className="touch-target-row flex items-center gap-2 text-xs text-slate-600 md:min-h-0">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Cả ngày
            </label>
            <div className="space-y-2 sm:space-y-0 sm:grid sm:grid-cols-[4rem_1fr_auto] sm:items-center sm:gap-2">
              <span className="block text-xs font-medium text-slate-500">Bắt đầu</span>
              <div className="grid grid-cols-1 gap-2 sm:contents">
                <input type="date" aria-label="Ngày bắt đầu" className={input} value={startDate} onChange={(e) => e.target.value && shiftStart(e.target.value, startTime)} />
                {!allDay && (
                  <input type="time" aria-label="Giờ bắt đầu" step={300} className={`${input} sm:w-28`} value={startTime} onChange={(e) => e.target.value && shiftStart(startDate, e.target.value)} />
                )}
              </div>
              <span className="block text-xs font-medium text-slate-500">Kết thúc</span>
              <div className="grid grid-cols-1 gap-2 sm:contents">
                <input type="date" aria-label="Ngày kết thúc" className={input} value={endDate} onChange={(e) => e.target.value && setEndDate(e.target.value)} />
                {!allDay && <input type="time" aria-label="Giờ kết thúc" step={300} className={`${input} sm:w-28`} value={endTime} onChange={(e) => setEndTime(e.target.value)} />}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Lặp lại</span>
              <select className={input} value={freq} onChange={(e) => setFreq(e.target.value as Freq | "NONE")}>
                <option value="NONE">Không lặp lại</option>
                <option value="DAILY">Hằng ngày</option>
                <option value="WEEKLY">Hằng tuần</option>
                <option value="MONTHLY">Hằng tháng</option>
                <option value="YEARLY">Hằng năm</option>
              </select>
            </label>
            {freq !== "NONE" && (
              <div className="space-y-2 rounded-lg bg-slate-50 p-3">
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  Mỗi
                  <input type="number" min={1} max={365} className={`${input} w-20 sm:w-16`} value={interval} onChange={(e) => setInterval(Math.max(1, Number(e.target.value) || 1))} />
                  {{ DAILY: "ngày", WEEKLY: "tuần", MONTHLY: "tháng", YEARLY: "năm" }[freq]}
                </label>
                {freq === "WEEKLY" && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Các thứ trong tuần">
                    {WEEK_ORDER.map((d) => {
                      const on = byWeekday.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setByWeekday(on ? byWeekday.filter((x) => x !== d) : [...byWeekday, d])}
                          className={`touch-target rounded-full text-xs font-medium md:h-8 md:w-9 md:min-h-0 md:min-w-0 ${on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
                        >
                          {WEEKDAYS_SHORT[d]}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex flex-col gap-2 text-xs text-slate-600 sm:flex-row sm:flex-wrap sm:items-center">
                  <span>Kết thúc</span>
                  <select className={`${input} w-full sm:w-auto`} value={ends} onChange={(e) => setEnds(e.target.value as typeof ends)}>
                    <option value="never">Không bao giờ</option>
                    <option value="until">Vào ngày</option>
                    <option value="count">Sau số lần</option>
                  </select>
                  {ends === "until" && <input type="date" aria-label="Lặp đến ngày" className={`${input} w-full sm:w-auto`} value={until} onChange={(e) => setUntil(e.target.value)} />}
                  {ends === "count" && (
                    <input type="number" min={1} max={500} aria-label="Số lần" className={`${input} w-full sm:w-20`} value={count} onChange={(e) => setCount(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} />
                  )}
                </div>
              </div>
            )}
          </div>

          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600">Người tham dự</span>
            {attendees.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attendees.map((id) => (
                  <span key={id} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-slate-200 bg-slate-100 py-0.5 pl-3 pr-1 text-xs text-slate-800 md:min-h-0 md:pl-2.5">
                    {nameOf(id)}
                    <button type="button" aria-label={`Bỏ ${nameOf(id)}`} className="touch-target flex items-center justify-center rounded-full leading-none hover:bg-slate-200 md:h-4 md:w-4 md:min-h-0 md:min-w-0" onClick={() => setAttendees(attendees.filter((x) => x !== id))}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input className={`${input} pl-9`} placeholder="Tìm thành viên để mời" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {search.trim() && (
              <ul className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-slate-200">
                {candidates.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">Không tìm thấy</li>}
                {candidates.slice(0, 20).map((m) => (
                  <li key={m.user_id}>
                    <button
                      type="button"
                      className="touch-target-row flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50 md:min-h-0"
                      onClick={() => {
                        setAttendees([...attendees, m.user_id]);
                        setSearch("");
                      }}
                    >
                      <span className="truncate font-medium text-slate-800">{m.display_name}</span>
                      <span className="truncate text-slate-400">{m.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {busyNames.length > 0 && (
              <p className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Bận giờ này: {busyNames.join(", ")}</p>
            )}
            {departments.length > 0 && !companyWide && (
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Mời cả phòng ban">
                {departments.map((d) => {
                  const on = deptIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setDeptIds(on ? deptIds.filter((x) => x !== d.id) : [...deptIds, d.id])}
                      className={`touch-target-row rounded-full px-3 text-xs font-medium md:h-8 md:min-h-0 ${on ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
                    >
                      {on ? "✓ " : "+ "}
                      {d.name}
                    </button>
                  );
                })}
              </div>
            )}
            {(admin || leads.length > 0 || companyWide) && (
              <label className="touch-target-row mt-2 flex items-center gap-2 text-xs text-slate-700 md:min-h-0">
                <input type="checkbox" checked={companyWide} onChange={(e) => setCompanyWide(e.target.checked)} /> Mời cả công ty
              </label>
            )}
          </div>

          <label className="touch-target-row flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
            <span className="flex min-w-0 items-center gap-2">
              <IconMeetings className="h-5 w-5 shrink-0 text-slate-600" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-800">Kèm cuộc họp video</span>
                <span className="block text-[11px] text-slate-500">Chỉ người được mời vào được phòng</span>
              </span>
            </span>
            <input type="checkbox" checked={withMeeting} onChange={(e) => setWithMeeting(e.target.checked)} />
          </label>
          {withMeeting && (
            <fieldset className="-mt-2 rounded-lg border border-slate-200 px-3 py-1.5">
              <legend className="px-1 text-xs font-medium text-slate-600">Quyền trong phòng họp</legend>
              {RULES.map((r) => (
                <label key={r.key} className="touch-target-row flex items-center gap-2.5 py-1 md:min-h-0">
                  <input type="checkbox" checked={changedRules[r.key] ?? roomInfo?.[r.key] ?? false} onChange={(e) => setChangedRules({ ...changedRules, [r.key]: e.target.checked })} />
                  <span className="min-w-0">
                    <span className="block text-sm text-slate-800">{r.label}</span>
                    <span className="block text-[11px] text-slate-500">{r.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Phòng họp</span>
            <select className={input} value={freq === "NONE" ? roomId : ""} disabled={freq !== "NONE"} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">{freq === "NONE" ? "Không đặt phòng" : "Lịch lặp lại: đặt phòng riêng từng buổi"}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.capacity} chỗ
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label>
              <span className="mb-1 block text-xs font-medium text-slate-600">Nhắc lịch</span>
              <select className={input} value={reminder} onChange={(e) => setReminder(Number(e.target.value))}>
                {REMINDERS.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}
              </select>
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-slate-600">Hiển thị với đồng nghiệp</span>
              <select className={input} value={visibility} onChange={(e) => setVisibility(e.target.value as "default" | "private")}>
                <option value="default">Hiện tiêu đề</option>
                <option value="private">Riêng tư (chỉ hiện “Bận”)</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Địa điểm</span>
            <input className={input} maxLength={300} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Phòng họp, địa chỉ…" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mô tả</span>
            <textarea
              className="input-mobile-safe min-h-[72px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900 focus:ring-4 focus:ring-slate-100"
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          {err && <p className="text-xs text-red-600">{err}</p>}
          <button type="submit" hidden />
        </form>
      )}
    </Sheet>
  );
}

// ── details ────────────────────────────────────────────────────────────────

const rsvpTone: Record<RSVP, string> = {
  accepted: "bg-emerald-50 text-emerald-700",
  tentative: "bg-amber-50 text-amber-800",
  declined: "bg-red-50 text-red-700",
  needs_action: "bg-slate-100 text-slate-600",
};

export function EventDetails({ occ, onClose, onEdit }: { occ: Occurrence; onClose: () => void; onEdit: () => void }) {
  const navigate = useNavigate();
  const { data: ev } = useCalendarEvent(occ.event_id);
  const rsvp = useRSVP();
  const del = useDeleteEvent();
  const [askDelete, setAskDelete] = useState(false);
  const [err, setErr] = useState<string>();
  const start = new Date(occ.start);
  const end = new Date(occ.end);

  const when = occ.all_day
    ? (() => {
        const last = addDays(end, -1);
        return sameDay(start, last) ? `${fmtDayLong(start)} · Cả ngày` : `${fmtDate(start)} – ${fmtDate(last)} · Cả ngày`;
      })()
    : sameDay(start, end)
      ? `${fmtDayLong(start)} · ${fmtTime(start)} – ${fmtTime(end)}`
      : `${fmtDate(start)} ${fmtTime(start)} – ${fmtDate(end)} ${fmtTime(end)}`;

  const remove = (occurrence?: string) =>
    del.mutate({ id: occ.event_id, occurrence }, { onSuccess: onClose, onError: (e) => setErr(errMsg(e)) });
  const organizer = ev?.attendees?.find((a) => a.is_organizer);

  return (
    <Sheet
      title="Chi tiết sự kiện"
      onClose={onClose}
      footer={
        occ.is_organizer ? (
          askDelete ? (
            <>
              <span className="mr-auto self-center text-xs text-slate-500">Xoá sự kiện này?</span>
              <Btn onClick={() => setAskDelete(false)}>Huỷ</Btn>
              {occ.recurring && <Btn danger onClick={() => remove(occ.occurrence_start)} disabled={del.isPending}>Chỉ lần này</Btn>}
              <Btn danger onClick={() => remove()} disabled={del.isPending}>{occ.recurring ? "Cả chuỗi" : "Xoá"}</Btn>
            </>
          ) : (
            <>
              <Btn danger onClick={() => setAskDelete(true)}>Xoá</Btn>
              <Btn primary onClick={onEdit}>Sửa</Btn>
            </>
          )
        ) : undefined
      }
    >
      <div className="space-y-4 text-sm">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{occ.title}</h3>
          <p className="mt-1 text-slate-600">{when}</p>
          {ev?.recurrence && <p className="text-xs text-slate-500">{describeRecurrence(ev.recurrence)}</p>}
          {occ.visibility === "private" && <p className="mt-1 text-xs text-slate-500">Riêng tư — đồng nghiệp chỉ thấy “Bận”.</p>}
        </div>

        {occ.meeting_id && (
          <button
            type="button"
            onClick={() => navigate(`/meetings?room=${occ.meeting_id}`)}
            className="touch-target-row flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-black"
          >
            <IconMeetings className="h-4 w-4" /> Vào họp
          </button>
        )}

        {occ.meeting_id && end < new Date() && (
          <Link
            to={`/minutes?meeting_id=${occ.meeting_id}`}
            className="touch-target-row flex w-full items-center justify-center rounded-lg border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Xem biên bản họp
          </Link>
        )}

        {ev?.room_name && (
          <div>
            <div className="text-xs font-medium text-slate-500">Phòng họp</div>
            <div className="text-slate-800">{ev.room_name}</div>
          </div>
        )}
        {ev?.company_wide && <p className="text-xs text-slate-500">Họp toàn công ty</p>}

        {occ.location && (
          <div>
            <div className="text-xs font-medium text-slate-500">Địa điểm</div>
            <div className="text-slate-800">{occ.location}</div>
          </div>
        )}
        {ev?.description && (
          <div>
            <div className="text-xs font-medium text-slate-500">Mô tả</div>
            <p className="whitespace-pre-wrap text-slate-800">{ev.description}</p>
          </div>
        )}

        {ev?.attendees && (
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">
              Người tham dự · {ev.attendees.filter((a) => a.rsvp === "accepted").length}/{ev.attendees.length} tham gia
            </div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {ev.attendees.map((a) => (
                <li key={a.user_id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-slate-800">{a.display_name}</span>
                    {a.is_organizer && <span className="ml-1.5 text-xs text-slate-400">Người tổ chức</span>}
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${rsvpTone[a.rsvp]}`}>{rsvpLabel[a.rsvp]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!occ.is_organizer && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-500">
              Bạn sẽ tham dự?{organizer && <span className="font-normal"> · Mời bởi {organizer.display_name}</span>}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Phản hồi lời mời">
              {(["accepted", "tentative", "declined"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={occ.my_rsvp === s}
                  disabled={rsvp.isPending}
                  onClick={() => rsvp.mutate({ id: occ.event_id, status: s }, { onError: (e) => setErr(errMsg(e)) })}
                  className={`touch-target-row rounded-lg text-xs font-semibold md:h-9 md:min-h-0 ${
                    occ.my_rsvp === s ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {rsvpLabel[s]}
                </button>
              ))}
            </div>
          </div>
        )}
        {err && <p className="text-xs text-red-600">{err}</p>}
      </div>
    </Sheet>
  );
}
