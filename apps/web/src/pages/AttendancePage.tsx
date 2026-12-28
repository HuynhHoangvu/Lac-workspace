import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Drawer } from "vaul";
import { toast } from "sonner";
import { useSearchParams } from "react-router-dom";
import { AwayCalendar } from "../components/attendance/AwayCalendar";
import { DeptReport } from "../components/attendance/DeptReport";
import { ApiError } from "../lib/api";
import { useMyAccess } from "../lib/admin";
import { PendingRow } from "../components/attendance/PendingRow";
import { AttendanceSetup, OfficeQrScreen } from "../components/attendance/AttendanceSetup";
import { QrScanSheet, canScanQr } from "../components/attendance/QrScan";
import { autoClockOn, setAutoClock } from "../lib/autoClock";
import {
  getFix,
  hhmm,
  monthKey,
  nearestZone,
  uploadPhoto,
  useClock,
  useReport,
  useToday,
  usePending,
  type AttendanceRecord,
  type Fix,
  type SheetDay,
} from "../lib/attendance";

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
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

type Phase = "idle" | "locating" | "sending";

export function AttendancePage() {
  const { admin, hr } = useMyAccess();
  if (useSearchParams()[0].get("view") === "qr" && (admin || hr)) return <OfficeQrScreen />;
  return <ClockPage />;
}

function ClockPage() {
  const now = useNow();
  const { data: today, isLoading } = useToday();
  const clock = useClock();
  const [tab, setTab] = useState<"today" | "month" | "away" | "review" | "dept" | "setup">("today");
  const { reviewer, admin, hr } = useMyAccess();
  const [params, setParams] = useSearchParams();
  const linkedTab = params.get("tab"); // a notification asked for the review list
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    if (linkedTab === "review" && reviewer) setTab("review");
  }, [linkedTab, reviewer]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pendingFix, setPendingFix] = useState<{ kind: "in" | "out"; fix: Fix } | null>(null);

  const records = today?.records ?? [];
  const lastKind = records.length ? records[records.length - 1].kind : null;
  const nextKind: "in" | "out" = lastKind === "in" ? "out" : "in";
  const zones = useMemo(() => today?.zones ?? [], [today]);

  const submit = async (kind: "in" | "out", fix: Fix, extra?: { photo_file_id: string; reason: string }) => {
    setPhase("sending");
    try {
      const rec = await clock.mutateAsync({ kind, lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy, ...extra });
      setPendingFix(null);
      toast.success(
        rec.status === "pending"
          ? "Đã ghi nhận, chờ quản lý duyệt"
          : kind === "in"
            ? `Đã chấm công vào lúc ${fmtTime(rec.at)}`
            : `Đã chấm công ra lúc ${fmtTime(rec.at)}`,
      );
    } catch (e) {
      // Server is authoritative about the zone: if it wants a photo/reason, ask for it.
      if (e instanceof ApiError && e.fields && ("reason" in e.fields || "photo_file_id" in e.fields) && !extra) {
        setPendingFix({ kind, fix });
      } else {
        toast.error(e instanceof Error ? e.message : "Chấm công thất bại");
      }
    } finally {
      setPhase("idle");
    }
  };

  const onTap = async () => {
    if (phase !== "idle") return;
    setPhase("locating");
    let fix: Fix;
    try {
      fix = await getFix();
    } catch (e) {
      setPhase("idle");
      toast.error(e instanceof Error ? e.message : "Không lấy được vị trí");
      return;
    }
    const near = nearestZone(zones, fix);
    if (near && near.inside) await submit(nextKind, fix);
    else {
      setPhase("idle");
      setPendingFix({ kind: nextKind, fix });
    }
  };

  const near = useMemo(() => (pendingFix ? nearestZone(zones, pendingFix.fix) : null), [pendingFix, zones]);

  // An office code, scanned in the app or opened from the phone camera (/attendance?qr=…).
  const clockByQr = useCallback(
    async (qr: string) => {
      setScanning(false);
      setPhase("sending");
      try {
        const rec = await clock.mutateAsync({ kind: nextKind, lat: 0, lng: 0, accuracy_m: 0, qr });
        toast.success(`${rec.kind === "in" ? "Đã vào ca" : "Đã ra ca"} lúc ${fmtTime(rec.at)} bằng mã QR`);
      } catch (e) {
        toast.error(e instanceof ApiError && e.fields && "qr" in e.fields ? "Mã đã hết hạn hoặc đã dùng, hãy quét mã mới" : e instanceof Error ? e.message : "Chấm công thất bại");
      } finally {
        setPhase("idle");
      }
    },
    [clock, nextKind],
  );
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
  const onScanToken = useCallback((t: string) => void clockByQr(t), [clockByQr]);
  const closeScan = useCallback(() => setScanning(false), []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full overflow-y-auto bg-white safe-bottom-nav">
        {/* Black cover header, same language as the login screen */}
        <div className="relative overflow-hidden rounded-b-[2rem] bg-black px-4 pb-16 pt-7 text-white sm:rounded-b-[2.5rem] sm:px-6 sm:pt-8">
          <p className="text-xs uppercase tracking-[0.25em] text-white/50">Chấm công</p>
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: "easeOut" }}>
            <p className="mt-3 text-5xl font-light tabular-nums tracking-tight sm:text-6xl">
              {now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false })}
              <span className="ml-1 text-xl text-white/40 sm:text-2xl">{String(now.getSeconds()).padStart(2, "0")}</span>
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
                className="relative flex h-40 w-40 flex-col items-center justify-center rounded-full border border-black/10 bg-white text-black shadow-[0_12px_40px_rgba(0,0,0,0.18)] disabled:opacity-70"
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
                    <span className="block text-2xl font-semibold tracking-tight">
                      {phase === "locating" ? "Đang định vị…" : phase === "sending" ? "Đang gửi…" : nextKind === "in" ? "Chấm vào" : "Chấm ra"}
                    </span>
                    {phase === "idle" && <span className="mt-1 block text-[11px] text-slate-500">Chạm để chấm công</span>}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            </div>
            {today?.shift && (
              <p className="mt-5 text-sm font-medium text-slate-700">
                Ca {today.shift.name} · {hhmm(today.shift.start_min)}–{hhmm(today.shift.end_min)}
              </p>
            )}
            <p className="mt-2 max-w-xs text-center text-xs text-slate-500">
              {zones.length === 0
                ? "Chưa có khu vực chấm công. Chấm công sẽ cần ảnh và lý do, hoặc quét mã QR ở văn phòng."
                : "Trong khu vực chấm công 1 chạm; ngoài khu vực cần ảnh và lý do. Không bật vị trí thì quét mã QR ở văn phòng."}
            </p>
            <button
              type="button"
              onClick={() => (canScanQr() ? setScanning(true) : toast("Mở camera điện thoại và quét mã ở quầy lễ tân"))}
              disabled={phase !== "idle"}
              className="touch-target-row mt-3 rounded-full border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              Quét mã QR
            </button>
          </div>
          <AutoToggle />

          {/* Tabs */}
          <div className="mt-8 flex scroll-mt-3 flex-wrap rounded-3xl border border-slate-200 p-1 text-sm">
            {(["today", "month", "away", ...(reviewer ? ["review", "dept"] : []), ...(admin || hr ? ["setup"] : [])] as Array<typeof tab>).map((t) => (
              <button key={t} type="button" onClick={(e) => { setTab(t); e.currentTarget.parentElement?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }} className="touch-target-row relative flex-1 shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 font-medium md:min-h-0">
                {tab === t && <motion.span layoutId="att-tab" className="absolute inset-0 rounded-full bg-black" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                <span className={`relative ${tab === t ? "text-white" : "text-slate-600"}`}>{t === "today" ? "Hôm nay" : t === "month" ? "Tháng này" : t === "away" ? "Lịch vắng" : t === "review" ? "Cần duyệt" : t === "dept" ? "Theo phòng" : "Thiết lập"}</span>
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="mt-4">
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
            </motion.div>
          </AnimatePresence>
        </div>

        <QrScanSheet open={scanning} onClose={closeScan} onToken={onScanToken} />
        <OutsideSheet
          open={!!pendingFix}
          fix={pendingFix?.fix ?? null}
          kind={pendingFix?.kind ?? "in"}
          distance={near?.distance ?? null}
          zoneName={near?.zone.name ?? null}
          sending={phase === "sending"}
          onClose={() => setPendingFix(null)}
          onSubmit={(photo, reason) => {
            if (!pendingFix) return;
            void (async () => {
              setPhase("sending");
              try {
                const fileId = await uploadPhoto(photo);
                await submit(pendingFix.kind, pendingFix.fix, { photo_file_id: fileId, reason });
              } catch (e) {
                setPhase("idle");
                toast.error(e instanceof Error ? e.message : "Tải ảnh thất bại");
              }
            })();
          }}
        />
      </div>
    </MotionConfig>
  );
}

function TodayList({ records, loading }: { records: AttendanceRecord[]; loading: boolean }) {
  if (loading) return <p className="py-8 text-center text-sm text-slate-400">Đang tải…</p>;
  if (!records.length) return <p className="py-8 text-center text-sm text-slate-400">Hôm nay bạn chưa chấm công.</p>;
  return (
    <ul className="divide-y divide-slate-100">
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
    <ul className="divide-y divide-slate-100">
      {data.map((r) => (
        <PendingRow key={r.id} r={r} />
      ))}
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {stats.map(([label, v]) => (
          <div key={label} className="rounded-2xl border border-slate-200 p-3">
            <p className="text-2xl font-semibold tabular-nums">{isLoading ? "–" : (v ?? 0)}</p>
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
    <div className="mt-6 rounded-2xl border border-slate-200 p-4">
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

function OutsideSheet({ open, fix, kind, distance, zoneName, sending, onClose, onSubmit }: {
  open: boolean;
  fix: Fix | null;
  kind: "in" | "out";
  distance: number | null;
  zoneName: string | null;
  sending: boolean;
  onClose: () => void;
  onSubmit: (photo: File, reason: string) => void;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [reason, setReason] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setPhoto(null);
      setReason("");
    }
  }, [open]);
  useEffect(() => {
    if (!photo) return setPreview("");
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const ready = !!photo && reason.trim().length >= 3 && !sending;

  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && !sending && onClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-md flex-col rounded-t-[2rem] bg-white outline-none">
          <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-300" />
          <div className="overflow-y-auto px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
            <Drawer.Title className="text-lg font-semibold tracking-tight">Bạn đang ngoài khu vực</Drawer.Title>
            <Drawer.Description className="mt-1 text-sm text-slate-500">
              {distance != null && zoneName
                ? `Cách “${zoneName}” khoảng ${Math.round(distance)} m. `
                : "Chưa có khu vực nào được thiết lập. "}
              Chụp ảnh tại chỗ và ghi lý do để quản lý duyệt {kind === "in" ? "giờ vào" : "giờ ra"}.
            </Drawer.Description>
            {fix && <p className="mt-2 text-[11px] text-slate-400">Độ chính xác vị trí ±{Math.round(fix.accuracy)} m</p>}

            <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="mt-4 flex h-44 w-full items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500"
            >
              {preview ? <img src={preview} alt="Ảnh chấm công" className="h-full w-full object-cover" /> : "Chạm để chụp ảnh tại chỗ"}
            </button>

            <label className="mt-4 block text-xs font-medium text-slate-600">Lý do</label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Ví dụ: Gặp khách hàng tại quận 7"
              className="input-mobile-safe mt-1 w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-black"
            />

            <div className="mt-5 flex gap-2">
              <button type="button" onClick={onClose} disabled={sending} className="touch-target-row flex-1 rounded-full border border-slate-300 py-3 text-sm font-medium disabled:opacity-50">
                Huỷ
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={() => photo && onSubmit(photo, reason.trim())}
                className="touch-target-row flex-[2] rounded-full bg-black py-3 text-sm font-semibold text-white transition-opacity motion-reduce:transition-none disabled:opacity-40"
              >
                {sending ? "Đang gửi…" : "Gửi chấm công"}
              </button>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
