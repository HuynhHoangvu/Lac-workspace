import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import { IconBell, IconCheck, IconInbox, IconX } from "./Icons";
import { confirmDialog } from "./confirm";

/** House easing: cubic-bezier(.16, 1, .3, 1) */
const MOTION_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

const MODAL_SIZE_CLASS: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-2xl",
};

const DRAWER_SIZE_CLASS: Record<
  DrawerSide,
  Record<NonNullable<DrawerProps["size"]>, string>
> = {
  left: { sm: "w-full sm:w-72", md: "w-full sm:w-96", lg: "w-full sm:w-[32rem]" },
  right: { sm: "w-full sm:w-72", md: "w-full sm:w-96", lg: "w-full sm:w-[32rem]" },
  top: { sm: "max-h-[35dvh]", md: "max-h-[55dvh]", lg: "max-h-[80dvh]" },
  bottom: { sm: "max-h-[35dvh]", md: "max-h-[55dvh]", lg: "max-h-[80dvh]" },
};

const DRAWER_POSITION_CLASS: Record<DrawerSide, string> = {
  left: "inset-y-0 left-0 h-[100dvh] border-0 sm:max-w-[calc(100vw-2rem)] sm:border-r",
  right: "inset-y-0 right-0 h-[100dvh] border-0 sm:max-w-[calc(100vw-2rem)] sm:border-l",
  top: "inset-x-0 top-0 w-full border-b",
  bottom: "inset-x-0 bottom-0 w-full rounded-t-2xl border-t sm:rounded-t-none",
};

// Open overlays, last one on top. Only the top one listens to the keyboard.
const overlays: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useOverlayEffects(
  open: boolean,
  closeOnEscape: boolean,
  onClose: () => void,
) {
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef({ closeOnEscape, onClose });
  latest.current = { closeOnEscape, onClose };

  useEffect(() => {
    if (!open) return;
    const me = Symbol("overlay");
    overlays.push(me);
    const before = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // A field with autoFocus has the cursor already. On phones do not open the keyboard unasked.
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (overlays[overlays.length - 1] !== me) return;
      if (e.key === "Escape" && latest.current.closeOnEscape) latest.current.onClose();
      if (e.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent);
      if (!items.length) return e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const edge = e.shiftKey ? at <= 0 : at === -1 || at === items.length - 1;
      if (!edge) return;
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0].focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      overlays.splice(overlays.indexOf(me), 1);
      document.body.style.overflow = prevOverflow;
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  return panel;
}

function OverlayHeader({
  title,
  description,
  showCloseButton,
  onClose,
}: {
  title?: ReactNode;
  description?: ReactNode;
  showCloseButton: boolean;
  onClose: () => void;
}) {
  if (!title && !description && !showCloseButton) return null;
  return (
    <div className="flex shrink-0 items-start justify-between gap-3 border-b border-black/10 px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
      <div className="min-w-0">
        {title && (
          <h2 className="text-sm font-semibold tracking-tight text-black">
            {title}
          </h2>
        )}
        {description && (
          <p className="mt-1 text-xs leading-relaxed text-neutral-500">
            {description}
          </p>
        )}
      </div>
      {showCloseButton && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          className="press -mr-2 -my-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-black sm:-mr-1 sm:-mt-0.5 sm:mb-0 sm:h-7 sm:w-7"
        >
          <IconX className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

/** Monochrome bottom-sheet on mobile (< sm) and centered dialog from sm up. */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  className = "",
}: ModalProps) {
  const reduced = useReducedMotion() ?? false;
  const isMobile = useMediaQuery("(max-width: 639px)");
  const [typed, setTyped] = useState(false);
  useEffect(() => setTyped(false), [open]);
  // Leaving by accident (backdrop, Esc, X) must not throw away what was typed.
  const dismiss = async () => {
    if (
      typed &&
      !(await confirmDialog({ title: "Bỏ nội dung đang nhập?", body: "Những gì bạn vừa nhập chưa được lưu.", confirmLabel: "Bỏ nội dung", danger: true }))
    )
      return;
    onClose();
  };
  const panel = useOverlayEffects(open, closeOnEscape, dismiss);

  if (typeof document === "undefined") return null;

  const panelInitial = reduced
    ? { opacity: 1 }
    : isMobile
      ? { opacity: 0.95, y: "100%" }
      : { opacity: 0, scale: 0.97, y: 10 };

  const panelAnimate = isMobile
    ? { opacity: 1, y: 0 }
    : { opacity: 1, scale: 1, y: 0 };

  const panelExit = reduced
    ? { opacity: 0 }
    : isMobile
      ? {
          opacity: 0.95,
          y: "100%",
          transition: { duration: 0.2, ease: MOTION_EASE },
        }
      : {
          opacity: 0,
          scale: 0.98,
          y: 6,
          transition: { duration: 0.16, ease: MOTION_EASE },
        };

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            aria-hidden="true"
            onClick={closeOnBackdrop ? dismiss : undefined}
            initial={reduced ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0 }}
            transition={{
              duration: reduced ? 0 : 0.2,
              ease: MOTION_EASE,
            }}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />

          <motion.div
            ref={panel}
            tabIndex={-1}
            onInput={(e) => {
              // Search boxes inside a dialog are not content.
              if ((e.target as HTMLInputElement).type !== "search") setTyped(true);
            }}
            initial={panelInitial}
            animate={panelAnimate}
            exit={panelExit}
            transition={{
              duration: reduced ? 0 : isMobile ? 0.28 : 0.26,
              ease: MOTION_EASE,
            }}
            className={`relative z-10 flex outline-none max-h-[90dvh] w-full ${MODAL_SIZE_CLASS[size]} flex-col overflow-hidden rounded-t-2xl rounded-b-none border border-b-0 border-black/10 bg-white text-black shadow-2xl sm:rounded-2xl sm:border-b ${className}`}
          >
            {/* Mobile bottom-sheet drag handle */}
            <div
              className="flex shrink-0 justify-center pt-2.5 pb-1 sm:hidden"
              aria-hidden="true"
            >
              <span className="h-1 w-10 rounded-full bg-neutral-300" />
            </div>
            <OverlayHeader
              title={title}
              description={description}
              showCloseButton={showCloseButton}
              onClose={dismiss}
            />
            {children && (
              <div
                className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm sm:px-5 ${
                  footer
                    ? ""
                    : "pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4"
                }`}
              >
                {children}
              </div>
            )}
            {footer && (
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-black/10 bg-neutral-50/70 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:py-3">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Drawer                                                                     */
/* -------------------------------------------------------------------------- */

export type DrawerSide = "left" | "right" | "top" | "bottom";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  side?: DrawerSide;
  size?: "sm" | "md" | "lg";
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

function getDrawerOffset(side: DrawerSide): { x?: string; y?: string } {
  switch (side) {
    case "left":
      return { x: "-100%" };
    case "right":
      return { x: "100%" };
    case "top":
      return { y: "-100%" };
    case "bottom":
      return { y: "100%" };
  }
}

/** Monochrome edge-anchored slide-over panel. */
export function Drawer({
  open,
  onClose,
  side = "right",
  size = "md",
  title,
  description,
  children,
  footer,
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  className = "",
}: DrawerProps) {
  const reduced = useReducedMotion() ?? false;
  const panel = useOverlayEffects(open, closeOnEscape, onClose);

  if (typeof document === "undefined") return null;

  const hiddenOffset = getDrawerOffset(side);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            aria-hidden="true"
            onClick={closeOnBackdrop ? onClose : undefined}
            initial={reduced ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduced ? 0 : 0.22,
              ease: MOTION_EASE,
            }}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
          />

          <motion.aside
            ref={panel}
            tabIndex={-1}
            initial={reduced ? { opacity: 1 } : { ...hiddenOffset, opacity: 0.9 }}
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={
              reduced
                ? { opacity: 0 }
                : {
                    ...hiddenOffset,
                    opacity: 0.9,
                    transition: { duration: 0.2, ease: MOTION_EASE },
                  }
            }
            transition={{
              duration: reduced ? 0 : 0.3,
              ease: MOTION_EASE,
            }}
            className={`fixed z-10 flex flex-col outline-none overflow-hidden border-black/10 bg-white text-black shadow-2xl ${
              side !== "bottom" ? "pt-[env(safe-area-inset-top,0px)]" : ""
            } ${DRAWER_POSITION_CLASS[side]} ${DRAWER_SIZE_CLASS[side][size]} ${className}`}
          >
            {side === "bottom" && (
              <div
                className="flex shrink-0 justify-center pt-2.5 pb-1 sm:hidden"
                aria-hidden="true"
              >
                <span className="h-1 w-10 rounded-full bg-neutral-300" />
              </div>
            )}
            <OverlayHeader
              title={title}
              description={description}
              showCloseButton={showCloseButton}
              onClose={onClose}
            />
            <div
              className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm sm:px-5 ${
                !footer && side !== "top"
                  ? "pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4"
                  : ""
              }`}
            >
              {children}
            </div>
            {footer && (
              <div
                className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-black/10 bg-neutral-50/70 px-4 pt-3 sm:px-5 sm:py-3 ${
                  side !== "top"
                    ? "pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3"
                    : "pb-3"
                }`}
              >
                {footer}
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Tabs (layoutId)                                                            */
/* -------------------------------------------------------------------------- */

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  icon?: ReactNode;
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  variant?: "pill" | "underline";
  size?: "sm" | "md";
  className?: string;
}

/** Monochrome tab bar with a shared `layoutId` active indicator. */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  layoutId,
  variant = "pill",
  size = "md",
  className = "",
}: TabsProps<T>) {
  const autoId = useId();
  const indicatorId = layoutId ?? `tabs-indicator-${autoId}`;
  const reduced = useReducedMotion() ?? false;

  const isPill = variant === "pill";
  const padClass = size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-xs";

  return (
    <div
      role="tablist"
      className={
        isPill
          ? `inline-flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-black/10 bg-neutral-100 p-1 ${className}`
          : `inline-flex max-w-full items-center gap-4 overflow-x-auto no-scrollbar border-b border-black/10 ${className}`
      }
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => {
              if (!item.disabled && item.id !== value) onChange(item.id);
            }}
            className={`press relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/20 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0 ${padClass} ${
              isPill
                ? `rounded-lg ${active ? "text-white" : "text-neutral-600 hover:text-black"}`
                : `pb-2.5 ${active ? "text-black" : "text-neutral-500 hover:text-black"}`
            }`}
          >
            {active && (
              <motion.span
                layoutId={indicatorId}
                transition={{
                  duration: reduced ? 0 : 0.24,
                  ease: MOTION_EASE,
                }}
                className={
                  isPill
                    ? "absolute inset-0 z-0 rounded-lg bg-black shadow-sm"
                    : "absolute inset-x-0 -bottom-px z-0 h-0.5 bg-black"
                }
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon && <span className="shrink-0">{item.icon}</span>}
              <span>{item.label}</span>
              {typeof item.count === "number" && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none ${
                    isPill
                      ? active
                        ? "bg-white/20 text-white"
                        : "bg-black/10 text-neutral-700"
                      : active
                        ? "bg-black text-white"
                        : "bg-neutral-200 text-neutral-700"
                  }`}
                >
                  {item.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* CountUp                                                                    */
/* -------------------------------------------------------------------------- */

export interface CountUpProps {
  value: number;
  from?: number;
  /** Animation duration in milliseconds (clamped to 150–550ms). */
  durationMs?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  format?: (value: number) => string;
  className?: string;
}

/** Animated numeric counter respecting cubic-bezier(.16,1,.3,1) and reduced motion. */
export function CountUp({
  value,
  from = 0,
  durationMs = 450,
  decimals = 0,
  prefix = "",
  suffix = "",
  format,
  className = "",
}: CountUpProps) {
  const reduced = useReducedMotion() ?? false;
  const clampedDurationSec =
    Math.min(550, Math.max(150, durationMs)) / 1000;

  const mountedRef = useRef(false);
  const currentRef = useRef(reduced ? value : from);
  const [display, setDisplay] = useState<number>(reduced ? value : from);

  useEffect(() => {
    if (reduced) {
      mountedRef.current = true;
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    const start = mountedRef.current ? currentRef.current : from;
    mountedRef.current = true;

    if (start === value) {
      setDisplay(value);
      return;
    }

    const controls = animate(start, value, {
      duration: clampedDurationSec,
      ease: MOTION_EASE,
      onUpdate(latest) {
        currentRef.current = latest;
        setDisplay(latest);
      },
    });

    return () => controls.stop();
  }, [value, from, clampedDurationSec, reduced]);

  const formatted = format
    ? format(display)
    : display.toLocaleString("vi-VN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* ToastProvider + useToast                                                   */
/* -------------------------------------------------------------------------- */

export type ToastVariant = "default" | "success" | "error" | "info";
export type ToastPosition =
  | "top-right"
  | "top-center"
  | "bottom-right"
  | "bottom-center";

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
}

interface ToastRecord extends ToastInput {
  id: string;
  variant: ToastVariant;
}

export interface ToastContextValue {
  toast: (input: ToastInput | string) => string;
  success: (title: string, description?: string) => string;
  error: (title: string, description?: string) => string;
  info: (title: string, description?: string) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_POSITION_CLASS: Record<ToastPosition, string> = {
  "top-right":
    "top-[calc(env(safe-area-inset-top,0px)+0.75rem)] inset-x-0 mx-auto items-center sm:inset-x-auto sm:mx-0 sm:right-4 sm:items-end md:top-4",
  "top-center":
    "top-[calc(env(safe-area-inset-top,0px)+0.75rem)] left-1/2 -translate-x-1/2 items-center md:top-4",
  "bottom-right":
    "bottom-[calc(var(--mobile-tab-bar-height,3.5rem)+env(safe-area-inset-bottom,0px)+0.75rem)] inset-x-0 mx-auto items-center sm:inset-x-auto sm:mx-0 sm:right-4 sm:items-end md:bottom-4",
  "bottom-center":
    "bottom-[calc(var(--mobile-tab-bar-height,3.5rem)+env(safe-area-inset-bottom,0px)+0.75rem)] left-1/2 -translate-x-1/2 items-center md:bottom-4",
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === "success") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-black">
        <IconCheck className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (variant === "error") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/40 bg-black text-white">
        <IconX className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15 text-white">
      <IconBell className="h-3.5 w-3.5" />
    </span>
  );
}

export interface ToastProviderProps {
  children: ReactNode;
  position?: ToastPosition;
  maxToasts?: number;
}

/** Monochrome toast notification provider backed by Framer Motion. */
export function ToastProvider({
  children,
  position = "bottom-right",
  maxToasts = 5,
}: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const seqRef = useRef(0);
  const reduced = useReducedMotion() ?? false;

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clear = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const toast = useCallback(
    (input: ToastInput | string): string => {
      const normalized: ToastInput =
        typeof input === "string" ? { title: input } : input;
      const id = `toast-${++seqRef.current}`;
      const record: ToastRecord = {
        ...normalized,
        id,
        variant: normalized.variant ?? "default",
      };

      setToasts((prev) => {
        const next = [...prev, record];
        if (next.length > maxToasts) {
          const overflow = next.slice(0, next.length - maxToasts);
          overflow.forEach((item) => {
            const t = timersRef.current.get(item.id);
            if (t !== undefined) {
              window.clearTimeout(t);
              timersRef.current.delete(item.id);
            }
          });
          return next.slice(next.length - maxToasts);
        }
        return next;
      });

      const delay = normalized.durationMs ?? 3600;
      if (delay > 0 && typeof window !== "undefined") {
        const timer = window.setTimeout(() => dismiss(id), delay);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismiss, maxToasts],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (title, description) =>
        toast({ title, description, variant: "success" }),
      error: (title, description) =>
        toast({ title, description, variant: "error" }),
      info: (title, description) =>
        toast({ title, description, variant: "info" }),
      dismiss,
      clear,
    }),
    [toast, dismiss, clear],
  );

  const slideY = position.startsWith("top") ? -12 : 12;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {typeof document !== "undefined" &&
        createPortal(
          <div
            aria-live="polite"
            className={`pointer-events-none fixed z-[60] flex w-full max-w-sm flex-col gap-2 px-3 sm:px-0 ${TOAST_POSITION_CLASS[position]}`}
          >
            <AnimatePresence initial={false}>
              {toasts.map((item) => (
                <motion.div
                  key={item.id}
                  layout={!reduced}
                  initial={
                    reduced
                      ? { opacity: 1 }
                      : { opacity: 0, y: slideY, scale: 0.97 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reduced
                      ? { opacity: 0 }
                      : {
                          opacity: 0,
                          y: slideY / 2,
                          scale: 0.97,
                          transition: { duration: 0.16, ease: MOTION_EASE },
                        }
                  }
                  transition={{
                    duration: reduced ? 0 : 0.24,
                    ease: MOTION_EASE,
                  }}
                  role="status"
                  className="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-white/15 bg-black px-3.5 py-3 text-white shadow-2xl"
                >
                  <div className="mt-0.5">
                    <ToastIcon variant={item.variant} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-snug text-white">
                      {item.title}
                    </p>
                    {item.description && (
                      <p className="mt-0.5 text-[11px] leading-relaxed text-neutral-300">
                        {item.description}
                      </p>
                    )}
                    {item.action && (
                      <button
                        type="button"
                        onClick={() => {
                          item.action?.onClick();
                          dismiss(item.id);
                        }}
                        className="press mt-2 inline-flex min-h-[44px] items-center rounded-md border border-white/25 bg-white/10 px-3 py-2 text-[11px] font-medium text-white transition-colors hover:bg-white/20 sm:min-h-0 sm:px-2.5 sm:py-1"
                      >
                        {item.action.label}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng thông báo"
                    onClick={() => dismiss(item.id)}
                    className="press -mr-2 -my-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/10 hover:text-white sm:-mr-1 sm:-mt-0.5 sm:mb-0 sm:h-6 sm:w-6"
                  >
                    <IconX className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

/** Access toast triggers inside a `<ToastProvider>`. */
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}

/* -------------------------------------------------------------------------- */
/* EmptyState                                                                 */
/* -------------------------------------------------------------------------- */

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: EmptyStateAction | ReactNode;
  compact?: boolean;
  className?: string;
}

function isEmptyStateAction(
  action: EmptyStateProps["action"],
): action is EmptyStateAction {
  return (
    typeof action === "object" &&
    action !== null &&
    "label" in action &&
    "onClick" in action &&
    typeof (action as EmptyStateAction).onClick === "function"
  );
}

/** Monochrome empty state following the house `.reveal` + `.lift` convention. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className = "",
}: EmptyStateProps) {
  const reduced = useReducedMotion() ?? false;

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.32, ease: MOTION_EASE }}
      className={`reveal flex flex-col items-center justify-center text-center ${
        compact ? "px-4 py-8" : "px-6 py-14"
      } ${className}`}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center text-gray-300">
        {icon ?? <IconInbox className="h-11 w-11" />}
      </div>
      <h3 className="text-sm font-semibold text-neutral-900">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-neutral-500">
          {description}
        </p>
      )}
      {action && (
        <div className="mt-4">
          {isEmptyStateAction(action) ? (
            <button
              type="button"
              onClick={action.onClick}
              className="lift press inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-black px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800 sm:min-h-0 sm:px-3.5"
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          ) : (
            action
          )}
        </div>
      )}
    </motion.div>
  );
}

/* -------------------------------------------------------------------------- */
/* ListSkeleton                                                               */
/* -------------------------------------------------------------------------- */

export interface ListSkeletonProps {
  rows?: number;
  variant?: "row" | "card" | "compact";
  showAvatar?: boolean;
  lines?: 1 | 2 | 3;
  className?: string;
}

/** Monochrome skeleton list powered by `.skeleton` utilities from `src/index.css`. */
export function ListSkeleton({
  rows = 5,
  variant = "row",
  showAvatar = true,
  lines = 2,
  className = "",
}: ListSkeletonProps) {
  const reduced = useReducedMotion() ?? false;
  const count = Math.max(1, rows);

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Đang tải"
      className={`flex flex-col ${
        variant === "card" ? "gap-3" : "divide-y divide-black/5"
      } ${className}`}
    >
      <span className="sr-only">Đang tải...</span>
      {Array.from({ length: count }, (_, idx) => {
        const delay = reduced ? 0 : Math.min(idx * 0.04, 0.24);
        const isCard = variant === "card";
        const isCompact = variant === "compact";

        return (
          <motion.div
            key={idx}
            initial={reduced ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reduced ? 0 : 0.24,
              delay,
              ease: MOTION_EASE,
            }}
            className={
              isCard
                ? "skeleton-card flex items-center gap-3 border border-black/10 bg-white p-3.5"
                : `flex items-center gap-3 ${isCompact ? "py-2" : "py-3"}`
            }
          >
            {showAvatar && (
              <div
                className={`skeleton skeleton-avatar shrink-0 ${
                  isCompact ? "h-7 w-7" : "h-9 w-9"
                }`}
              />
            )}
            <div className="min-w-0 flex-1 space-y-2">
              {lines === 1 ? (
                <div className="skeleton skeleton-row w-full" />
              ) : (
                <>
                  <div
                    className="skeleton skeleton-text"
                    style={{ width: idx % 2 === 0 ? "58%" : "44%" }}
                  />
                  <div
                    className="skeleton skeleton-text"
                    style={{ width: idx % 2 === 0 ? "82%" : "70%" }}
                  />
                  {lines === 3 && (
                    <div className="skeleton skeleton-text w-1/3" />
                  )}
                </>
              )}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
