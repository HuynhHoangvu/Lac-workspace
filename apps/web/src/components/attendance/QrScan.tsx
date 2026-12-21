import { useEffect, useRef } from "react";
import { Drawer } from "vaul";

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

export const canScanQr = () => "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

/** The token inside an office code: the code is a link to /attendance?qr=… */
export function qrToken(raw: string): string | null {
  try {
    return new URL(raw, window.location.origin).searchParams.get("qr");
  } catch {
    return null;
  }
}

/** Camera sheet that reads the office code (browsers with BarcodeDetector; others use the phone camera). */
export function QrScanSheet({ open, onClose, onToken }: { open: boolean; onClose: () => void; onToken: (t: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const detector = new Ctor({ formats: ["qr_code"] });
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          const found = await detector.detect(video.current).catch(() => []);
          const token = found.map((f) => qrToken(f.rawValue)).find(Boolean);
          if (token) return onToken(token);
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      } catch {
        onClose();
      }
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onToken]);

  return (
    <Drawer.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-md flex-col rounded-t-[2rem] bg-white outline-none">
          <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-300" />
          <div className="px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
            <Drawer.Title className="text-lg font-semibold tracking-tight">Quét mã ở quầy lễ tân</Drawer.Title>
            <Drawer.Description className="mt-1 text-sm text-slate-500">Đưa mã vào khung hình. Mã đổi mỗi 30 giây.</Drawer.Description>
            <video ref={video} muted playsInline className="mt-4 aspect-square w-full rounded-2xl bg-black object-cover" />
            <button type="button" onClick={onClose} className="touch-target-row mt-4 w-full rounded-full border border-slate-300 py-3 text-sm font-medium">
              Huỷ
            </button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
