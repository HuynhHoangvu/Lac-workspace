import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { toast } from "sonner";
import { useSearchParams } from "react-router-dom";
import { AwayCalendar } from "../components/attendance/AwayCalendar";
import { fmtTime, useClockFlow } from "../components/attendance/clock";
import { DeptReport } from "../components/attendance/DeptReport";
import { useMyAccess } from "../lib/admin";
import { PendingRow } from "../components/attendance/PendingRow";
import { CountUp, LiveList, SLIDE } from "../components/motion";
import { AttendanceSetup, OfficeQrScreen } from "../components/attendance/AttendanceSetup";
import { QrScanSheet, canScanQr } from "../components/attendance/QrScan";
import { autoClockOn, setAutoClock } from "../lib/autoClock";
import {
  getFix,
  hhmm,
  monthKey,
  useReport,
  usePending,
  type AttendanceRecord,
  type SheetDay,
} from "../lib/attendance";

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("vi-VN", { weekday: "short", day: "2-digit", month: "2-digit" });

const statusLabel: Record<AttendanceRecord["status"], string> = {
  ok: "Hợp lệ",
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Bị từ chối",
};

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function StatusPill({ r }: { r: AttendanceRecord }) {
  const tone =
    r.status === "rejected"
      ? "border-slate-900 bg-slate-900 text-white"
      : r.status === "pending"
        ? "border-slate-400 bg-white text-slate-700"
        : "border-slate-200 bg-slate-50 text-slate-600";
  return <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${tone}`}>{statusLabel[r.status]}</span>;
}

function RecordRow({ r }: { r: AttendanceRecord }) {
  return (
    <li className="flex items-start gap-3 py-3">
      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${r.kind === "in" ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>
        {r.kind === "in" ? "VÀO" : "RA"}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold tabular-nums text-slate-900">{fmtTime(r.at)}</span>
          <StatusPill r={r} />
        </div>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {r.source === "qr"
            ? "Mã QR tại văn phòng"
            : r.inside_zone
              ? r.zone_name || "Trong khu vực"
              : `Ngoài khu vực${r.distance_m != null ? ` · cách ${Math.round(r.distance_m)} m` : ""}`}
          {r.source === "auto" && " · tự động khi mở app"}
        </p>
        {r.reason && <p className="mt-1 text-xs text-slate-600">“{r.reason}”</p>}
        {r.review_note && <p className="mt-1 text-xs italic text-slate-500">Quản lý: {r.review_note}</p>}
      </div>
    </li>
  );
}

export function AttendancePage() {
  const { admin, hr } = useMyAccess();
  if (useSearchParams()[0].get("view") === "qr" && (admin || hr)) return <OfficeQrScreen />;
  return <ClockPage />;
}

function ClockPage() {
  const now = useNow();
  const [tab, setTab] = useState<"today" | "month" | "away" | "review" | "dept" | "setup">("today");
  const { reviewer, admin, hr } = useMyAccess();
  const [params, setParams] = useSearchParams();
  const linkedTab = params.get("tab"); // a notification asked for the review list
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    if (linkedTab === "review" && reviewer) setTab("review");
  }, [linkedTab, reviewer]);
  const { today, isLoading, phase, nextKind, zones, tap: onTap, byQr: clockByQr, sheet } = useClockFlow();
  const records = today?.records ?? [];

  const linkedQr = params.get("qr");
  const usedQr = useRef("");
  useEffect(() => {
    if (!linkedQr || isLoading || usedQr.current === linkedQr) return;
    usedQr.current = linkedQr;
    setParams((p) => {
      p.delete("qr");
      return p;
    }, { replace: true });
    void clockByQr(linkedQr);
  }, [linkedQr, isLoading, clockByQr, setParams]);
  const onScanToken = useCallback((t: string) => {
    setScanning(false);
    void clockByQr(t);
  }, [clockByQr]);
  const closeScan = useCallback(() => setScanning(false), []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="enter h-full overflow-y-auto bg-white safe-bottom-nav">
        {/* Black cover header, same language as the login screen */}
        <div className="relative overflow-hidden rounded-b-[2rem] bg-black px-4 pb-12 pt-3 sm:pb-16 text-white sm:rounded-b-[2.5rem] sm:px-6 sm:pt-8">
          <p className="hero-more text-xs uppercase tracking-[0.25em] text-white/50">Chấm công</p>
          <motion.div className="max-sm:flex max-sm:items-baseline max-sm:justify-between" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: "easeOut" }}>
            <p className="text-3xl font-light sm:mt-3 tabular-nums tracking-tight sm:text-6xl">
              {now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false })}
              <span className="ml-1 text-base text-white/40 sm:text-2xl">{String(now.getSeconds()).padStart(2, "0")}</span>
            </p>
            <p className="mt-1 text-sm text-white/60">
              {now.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}
            </p>
          </motion.div>
        </div>

        <div className="mx-auto -mt-10 max-w-md px-4 pb-10 sm:pb-24">
          {/* Clock button */}
          <div className="flex flex-col items-center">
            <div className="relative">
              {phase === "idle" && (
                <motion.span
                  className="absolute inset-0 rounded-full border border-black/30"
                  animate={{ scale: [1, 1.35], opacity: [0.5, 0] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeOut" }}
                />
              )}
              <motion.button
                type="button"
                onClick={onTap}
                disabled={isLoading || phase !== "idle"}
                whileTap={{ scale: 0.94 }}
                whileHover={{ scale: 1.03 }}
                transition={{ type: "spring", stiffness: 400, damping: 22 }}
                className="relative flex h-32 w-32 flex-col sm:h-40 sm:w-40 items-center justify-center rounded-full border border-black/10 bg-white text-black shadow-[0_12px_40px_rgba(0,0,0,0.18)] disabled:opacity-70"
                aria-label={nextKind === "in" ? "Chấm công vào" : "Chấm công ra"}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={phase === "idle" ? nextKind : phase}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18 }}
                    className="text-center"
                  >
                    <span className="block text-xl font-semibold sm:text-2xl tracking-tight">
                      {phase === "locating" ? "Đang định vị…" : phase === "sending" ? "Đang gửi…" : nextKind === "in" ? "Chấm vào" : "Chấm ra"}
                    </span>
                    {phase === "idle" && <span className="mt-1 block text-[11px] text-slate-500">Chạm để chấm công</span>}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            </div>
            {today?.shift && (
              <p className="mt-3 text-sm font-medium text-slate-700 sm:mt-5">
                Ca {today.shift.name} · {hhmm(today.shift.start_min)}–{hhmm(today.shift.end_min)}
              </p>
            )}
            <p className="mt-1 max-w-xs sm:mt-2 text-center text-xs text-slate-500">
              {zones.length === 0
                ? "Chưa có khu vực chấm công. Chấm công sẽ cần ảnh và lý do, hoặc quét mã QR ở văn phòng."
                : "Trong khu vực chấm công 1 chạm; ngoài khu vực cần ảnh và lý do. Không bật vị trí thì quét mã QR ở văn phòng."}
            </p>
            <button
              type="button"
              onClick={() => (canScanQr() ? setScanning(true) : toast("Mở camera điện thoại và quét mã ở quầy lễ tân"))}
              disabled={phase !== "idle"}
              className="touch-target-row mt-2 rounded-full sm:mt-3 border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Quét mã QR
            </button>
          </div>
          <AutoToggle />

          {/* Tabs */}
          <div className="mt-3 flex scroll-mt-3 sm:mt-8 flex-wrap rounded-3xl border border-slate-200 p-1 text-sm">
            {(["today", "month", "away", ...(reviewer ? ["review", "dept"] : []), ...(admin || hr ? ["setup"] : [])] as Array<typeof tab>).map((t) => (
              <button key={t} type="button" onClick={(e) => { setTab(t); e.currentTarget.parentElement?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }} className="touch-target-row relative flex-1 shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-medium md:min-h-0">
                {tab === t && <motion.span layoutId="att-tab" className="absolute inset-0 rounded-full bg-black" transition={SLIDE} />}
                <span className={`relative ${tab === t ? "text-white" : "text-slate-600"}`}>{t === "today" ? "Hôm nay" : t === "month" ? "Tháng này" : t === "away" ? "Lịch vắng" : t === "review" ? "Cần duyệt" : t === "dept" ? "Theo phòng" : "Thiết lập"}</span>
              </button>
            ))}
          </div>

            <div key={tab} className="enter mt-4">
              {tab === "today" ? (
                <TodayList records={records} loading={isLoading} />
              ) : tab === "month" ? (
                <MonthView />
              ) : tab === "away" ? (
                <AwayCalendar />
              ) : tab === "review" ? (
                <ReviewList />
              ) : tab === "dept" ? (
                <DeptReport />
              ) : (
                <AttendanceSetup />
              )}
            </div>
        </div>

        <QrScanSheet open={scanning} onClose={closeScan} onToken={onScanToken} />
        {sheet}
      </div>
    </MotionConfig>
  );
}

function TodayList({ records, loading }: { records: AttendanceRecord[]; loading: boolean }) {
  if (loading) return <p className="py-8 text-center text-sm text-slate-400">Đang tải…</p>;
  if (!records.length) return <p className="py-8 text-center text-sm text-slate-400">Hôm nay bạn chưa chấm công.</p>;
  return (
    <ul className="enter divide-y divide-slate-100">
      {records.map((r) => (
        <RecordRow key={r.id} r={r} />
      ))}
    </ul>
  );
}

function ReviewList() {
  const { data, isLoading } = usePending();
  if (isLoading) return <p className="py-8 text-center text-sm text-slate-400">Đang tải…</p>;
  if (!data?.length) return <p className="py-8 text-center text-sm text-slate-400">Không có lần chấm công nào chờ bạn duyệt.</p>;
  return (
    <ul className="enter relative divide-y divide-slate-100">
      <LiveList as="li" items={data} keyOf={(r) => r.id}>{(r) => <PendingRow r={r} />}</LiveList>
    </ul>
  );
}

const dayLabel: Record<SheetDay["status"], string> = {
  work: "Đi làm",
  holiday: "Ngày lễ",
  off: "Nghỉ tuần",
  leave: "Nghỉ phép",
  absent: "Vắng",
  upcoming: "",
};

function MonthView() {
  const month = monthKey();
  const { data: report, isLoading, isError, refetch } = useReport(month);
  const days = useMemo(() => (report?.days ?? []).filter((d) => d.status !== "upcoming" && d.status !== "off").reverse(), [report]);
  const stats: [string, number | undefined][] = [
    ["Ngày công", report?.days_worked],
    ["Đi muộn", report?.late],
    ["Về sớm", report?.early],
    ["Nghỉ phép", report?.leave_days],
    ["Vắng", report?.absent],
    ["Quên chấm ra", report?.missing_clock_out],
  ];
  if (isError)
    return (
      <button type="button" onClick={() => refetch()} className="w-full py-8 text-center text-sm underline">
        Không tải được bảng công, thử lại
      </button>
    );
  return (
    <div>
      <div className="enter grid grid-cols-2 gap-2 sm:grid-cols-3">
        {stats.map(([label, v]) => (
          <div key={label} className="rounded-2xl border border-slate-200 p-3">
            <p className="text-2xl font-semibold tabular-nums">{isLoading ? "–" : <CountUp value={v ?? 0} once={`att-${label}`} />}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </div>
      {report?.shift && (
        <p className="mt-3 text-xs text-slate-500">
          Tính theo ca {report.shift.name} {hhmm(report.shift.start_min)}–{hhmm(report.shift.end_min)}, cho phép muộn {report.shift.grace_min} phút.
        </p>
      )}
      <ul className="mt-4 divide-y divide-slate-100">
        {days.map((d) => (
          <li key={d.date} className="flex items-center gap-3 py-3">
            <span className="w-20 shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-400">{fmtDay(`${d.date}T12:00:00`)}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm tabular-nums text-slate-900">
                {d.status === "work" ? `${d.in ? fmtTime(d.in) : "–"} → ${d.out ? fmtTime(d.out) : "chưa ra"}` : dayLabel[d.status]}
              </p>
              {(d.late_min > 0 || d.early_min > 0 || d.note) && (
                <p className="truncate text-xs text-slate-500">
                  {[d.late_min > 0 && `Muộn ${d.late_min} phút`, d.early_min > 0 && `Về sớm ${d.early_min} phút`, d.note].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            {d.status !== "work" && (
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${d.status === "absent" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
                {dayLabel[d.status]}
              </span>
            )}
          </li>
        ))}
        {!isLoading && !days.length && <p className="py-6 text-center text-sm text-slate-400">Chưa có dữ liệu tháng này.</p>}
      </ul>
    </div>
  );
}

/** Opt-in for the automatic morning clock-in, with what it does with the position. */
function AutoToggle() {
  const [on, setOn] = useState(autoClockOn);
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    if (on) {
      setAutoClock(false);
      setOn(false);
      return;
    }
    setBusy(true);
    try {
      await getFix(); // asks the browser for permission now, while the person is looking
      setAutoClock(true);
      setOn(true);
      toast.success("Đã bật. Sáng mai mở Lạc gần văn phòng là tự vào ca.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Chưa có quyền vị trí");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-2xl border border-slate-200 px-4 py-2.5 sm:mt-6 sm:p-4">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Tự vào ca khi mở Lạc buổi sáng</p>
          <p className="mt-1 text-xs text-slate-500">
            Chỉ chạy trên máy này, khi bạn mở app trong khu vực văn phòng, gần giờ vào ca và hôm đó chưa chấm. Vị trí chỉ lấy lúc mở app, lưu cùng lần chấm công; trưởng phòng và Nhân sự xem được. Có nút hoàn tác. Không tự ra ca.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Tự vào ca khi mở Lạc buổi sáng"
          disabled={busy}
          onClick={flip}
          className={`relative h-7 w-12 shrink-0 rounded-full before:absolute before:-inset-2 before:content-[''] transition-colors duration-[120ms] motion-reduce:transition-none ${on ? "bg-black" : "bg-slate-300"}`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-transform duration-[120ms] motion-reduce:transition-none ${on ? "translate-x-[1.375rem]" : "translate-x-0.5"}`} />
        </button>
      </div>
    </div>
  );
}
