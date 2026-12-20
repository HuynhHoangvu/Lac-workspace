import { useState, useSyncExternalStore } from "react";
import { Modal } from "./motion";

type Options = { title: string; body?: string; confirmLabel?: string; danger?: boolean };
type Request = Options & { resolve: (ok: boolean) => void };

let current: Request | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** In-page replacement for window.confirm(): `if (await confirmDialog({...})) doIt()`. */
export function confirmDialog(options: Options): Promise<boolean> {
  current?.resolve(false);
  return new Promise((resolve) => {
    current = { ...options, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  current?.resolve(ok);
  current = null;
  emit();
}

/** Rendered once, in App. */
export function ConfirmHost() {
  const request = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  const [shown, setShown] = useState<Options | null>(null); // keeps the words while it fades out
  if (request && request !== shown) setShown(request);
  const btn = "touch-target-row rounded-xl px-4 py-2 text-xs font-semibold md:min-h-0";
  return (
    <Modal
      open={!!request}
      onClose={() => settle(false)}
      size="sm"
      title={shown?.title}
      description={shown?.body}
      footer={
        <>
          <button type="button" className={`${btn} text-slate-600 hover:bg-slate-100`} onClick={() => settle(false)}>Hủy</button>
          <button
            type="button"
            autoFocus
            className={`${btn} text-white ${shown?.danger ? "bg-red-600 hover:bg-red-700" : "bg-black hover:bg-slate-800"}`}
            onClick={() => settle(true)}
          >
            {shown?.confirmLabel ?? "Đồng ý"}
          </button>
        </>
      }
    />
  );
}
