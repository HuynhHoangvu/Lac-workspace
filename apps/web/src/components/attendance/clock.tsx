// Clocking in and out: position, zone check, and the photo sheet when the person is elsewhere.
// Used by the attendance page and by the assistant in Messenger.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "vaul";
import { toast } from "sonner";
import { ApiError } from "../../lib/api";
import { getFix, nearestZone, uploadPhoto, useClock, useToday, type Fix } from "../../lib/attendance";

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });

type Tell = { done: (text: string) => void; fail: (text: string) => void };
const toasts: Tell = { done: (m) => void toast.success(m), fail: (m) => void toast.error(m) };

export function useClockFlow(tell: Tell = toasts) {
  const { data: today, isLoading } = useToday();
  const { mutateAsync: clock } = useClock();
  const [phase, setPhase] = useState<"idle" | "locating" | "sending">("idle");
  const [pendingFix, setPendingFix] = useState<{ kind: "in" | "out"; fix: Fix } | null>(null);
  const say = useRef(tell);
  say.current = tell;
  const nextKind: "in" | "out" = today?.records.at(-1)?.kind === "in" ? "out" : "in";
  const zones = useMemo(() => today?.zones ?? [], [today]);

  const submit = async (kind: "in" | "out", fix: Fix, extra?: { photo_file_id: string; reason: string }) => {
    setPhase("sending");
    try {
      const rec = await clock({ kind, lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy, ...extra });
      setPendingFix(null);
      say.current.done(
        rec.status === "pending"
          ? "Đã ghi nhận, chờ quản lý duyệt"
          : `${kind === "in" ? "Đã chấm công vào lúc" : "Đã chấm công ra lúc"} ${fmtTime(rec.at)}`,
      );
    } catch (e) {
      // Server is authoritative about the zone: if it wants a photo/reason, ask for it.
      if (e instanceof ApiError && e.fields && ("reason" in e.fields || "photo_file_id" in e.fields) && !extra) {
        setPendingFix({ kind, fix });
      } else {
        say.current.fail(e instanceof Error ? e.message : "Chấm công thất bại");
      }
    } finally {
      setPhase("idle");
    }
  };

  const tap = async () => {
    if (phase !== "idle") return;
    setPhase("locating");
    let fix: Fix;
    try {
      fix = await getFix();
    } catch (e) {
      setPhase("idle");
      say.current.fail(e instanceof Error ? e.message : "Không lấy được vị trí");
      return;
    }
    if (nearestZone(zones, fix)?.inside) await submit(nextKind, fix);
    else {
      setPhase("idle");
      setPendingFix({ kind: nextKind, fix });
    }
  };

  // An office code, scanned in the app or opened from the phone camera (/attendance?qr=…).
  const byQr = useCallback(
    async (qr: string) => {
      setPhase("sending");
      try {
        const rec = await clock({ kind: nextKind, lat: 0, lng: 0, accuracy_m: 0, qr });
        say.current.done(`${rec.kind === "in" ? "Đã vào ca" : "Đã ra ca"} lúc ${fmtTime(rec.at)} bằng mã QR`);
      } catch (e) {
        say.current.fail(e instanceof ApiError && e.fields && "qr" in e.fields ? "Mã đã hết hạn hoặc đã dùng, hãy quét mã mới" : e instanceof Error ? e.message : "Chấm công thất bại");
      } finally {
        setPhase("idle");
      }
    },
    [clock, nextKind],
  );

  const near = pendingFix ? nearestZone(zones, pendingFix.fix) : null;
  const sheet = (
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
            say.current.fail(e instanceof Error ? e.message : "Tải ảnh thất bại");
          }
        })();
      }}
    />
  );
  return { today, isLoading, phase, nextKind, zones, tap, byQr, sheet };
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
