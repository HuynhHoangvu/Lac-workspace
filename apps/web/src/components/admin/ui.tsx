// Shared building blocks for the Admin Console pages: page header, section
// card, badges, toggle, stat tile, tabs and a promise-based confirm dialog.

import { useCallback, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { ApiError } from "../../lib/api";

export const errMsg = (e: unknown) =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Đã xảy ra lỗi";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, children, actions }: {
  title?: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-sm font-semibold text-slate-800">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

const badgeTones = {
  neutral: "bg-slate-100 text-slate-700",
  dark: "bg-slate-900 text-white",
  good: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  bad: "bg-red-50 text-red-700 ring-1 ring-red-200",
};

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof badgeTones; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${badgeTones[tone]}`}>
      {children}
    </span>
  );
}

export function Toggle({ checked, onChange, disabled, label }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="touch-target relative inline-flex shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-50 md:min-h-0 md:min-w-0"
    >
      <span
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors motion-reduce:transition-none ${
          checked ? "bg-slate-900" : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${
            checked ? "translate-x-[22px]" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-slate-400">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs }: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="no-scrollbar mb-4 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`touch-target-row -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
            value === t.value ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-slate-400">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Button({ children, variant = "secondary", ...props }: {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "ghostDanger";
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles = {
    primary: "bg-slate-900 text-white hover:bg-slate-800",
    secondary: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
    danger: "border border-red-200 bg-white text-red-600 hover:bg-red-50",
    ghost: "text-slate-600 hover:bg-slate-100",
    ghostDanger: "text-red-600 hover:bg-red-50",
  }[variant];
  return (
    <button
      type="button"
      {...props}
      className={`touch-target-row inline-flex items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 md:h-8 md:min-h-0 ${styles} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}

// selectCls sizes to content (filter rows); inputCls fills its container.
export const selectCls =
  "input-mobile-safe rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition motion-reduce:transition-none focus:border-slate-500 focus:ring-4 focus:ring-slate-100 md:h-9";
export const inputCls = `${selectCls} w-full`;

export function TableShell({ children, minWidth = 560, cards = false }: { children: ReactNode; minWidth?: number; cards?: boolean }) {
  return (
    <div
      className={
        cards
          ? "md:overflow-x-auto md:rounded-xl md:border md:border-slate-200 md:bg-white"
          : "overflow-x-auto rounded-xl border border-slate-200 bg-white"
      }
    >
      <table
        className={cards ? "table-cards w-full text-sm md:min-w-[var(--table-min-w)]" : "w-full text-sm"}
        style={cards ? ({ "--table-min-w": `${minWidth}px` } as CSSProperties) : { minWidth }}
      >
        {children}
      </table>
    </div>
  );
}

export const thCls = "px-4 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-slate-400";
export const tdCls = "px-4 py-2.5 align-middle";

export function EmptyState({ icon, title, hint }: { icon?: ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 p-10 text-center">
      {icon && <div className="text-slate-300">{icon}</div>}
      <p className="text-sm font-medium text-slate-500">{title}</p>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function SkeletonRows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="skeleton skeleton-row" />
      ))}
    </div>
  );
}

type ConfirmOpts = { title: string; body?: string; confirmLabel?: string; danger?: boolean };

/** Promise-based confirm dialog: `if (await confirm({...})) doIt()`. Render `dialog`. */
export function useConfirm() {
  const [state, setState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback(
    (opts: ConfirmOpts) => new Promise<boolean>((resolve) => setState({ ...opts, resolve })),
    [],
  );
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  const dialog = state ? (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={() => close(false)}>
      <div
        role="dialog"
        aria-modal="true"
        className="reveal safe-bottom w-full max-w-sm rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-semibold text-slate-900">{state.title}</h3>
        {state.body && <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{state.body}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button onClick={() => close(false)}>Huỷ</Button>
          <Button variant={state.danger ? "danger" : "primary"} onClick={() => close(true)} autoFocus>
            {state.confirmLabel ?? "Xác nhận"}
          </Button>
        </div>
      </div>
    </div>
  ) : null;
  return { confirm, dialog };
}

export const roleLabel: Record<string, string> = {
  OWNER: "Chủ sở hữu",
  ADMIN: "Quản trị viên",
  MEMBER: "Thành viên",
  GUEST: "Khách",
};

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${u[i]}`;
}

export const fmtDateTime = (s: string) => new Date(s).toLocaleString("vi-VN");
