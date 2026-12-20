import type { InputHTMLAttributes, ReactNode } from "react";
import type { Field as BaseField } from "../lib/base";

// Minimal form primitives — replaced by packages/ui once that is extracted.

export function Field({
  label,
  error,
  ...props
}: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      <input
        className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all motion-reduce:transition-none focus:border-slate-500 focus:ring-4 focus:ring-slate-100"
        {...props}
      />
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function SubmitButton({
  children,
  loading,
}: {
  children: ReactNode;
  loading?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="touch-target-row w-full rounded-full bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition-all motion-reduce:transition-none hover:-translate-y-0.5 hover:bg-slate-800 hover:shadow-lg disabled:translate-y-0 disabled:opacity-60 disabled:shadow-none"
    >
      {loading ? "…" : children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Smart Base field-type rendering
//
// These helpers cover all 13 supported field types (Text, Long Text, Number,
// Boolean, Date, DateTime, Single Select, Multi Select, User, Users, URL,
// Email, Phone) for two contexts:
//  - FieldCell: compact inline editor used in Grid/Kanban cells
//  - FieldFormInput: full-width labeled input used in the dynamic Form view
// ---------------------------------------------------------------------------

export function fieldCellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "✓" : "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

function SelectOptions({ field }: { field: BaseField }) {
  return (
    <>
      <option value="">—</option>
      {(field.config.options ?? []).map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </>
  );
}

function toMultiArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  return [];
}

/** Compact inline cell editor for a Smart Base field value (Grid/Kanban). */
export function FieldCell({
  field,
  value,
  onChange,
}: {
  field: BaseField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  switch (field.type) {
    case "BOOLEAN":
      return (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
    case "SINGLE_SELECT":
      return (
        <select
          className="w-full bg-transparent outline-none"
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <SelectOptions field={field} />
        </select>
      );
    case "MULTI_SELECT":
    case "USERS": {
      const arr = toMultiArray(value);
      const opts = field.config.options ?? [];
      if (opts.length === 0) {
        return (
          <input
            className="w-40 bg-transparent outline-none"
            type="text"
            defaultValue={arr.join(", ")}
            placeholder="a, b, c"
            onBlur={(e) =>
              onChange(
                e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
              )
            }
          />
        );
      }
      return (
        <select
          multiple
          className="w-full min-w-[8rem] bg-transparent outline-none"
          value={arr}
          onChange={(e) =>
            onChange(Array.from(e.target.selectedOptions).map((o) => o.value))
          }
        >
          {opts.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      );
    }
    case "LONG_TEXT":
      return (
        <textarea
          className="w-48 resize-none bg-transparent outline-none"
          rows={2}
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value)}
        />
      );
    case "DATE":
      return (
        <input
          className="bg-transparent outline-none"
          type="date"
          defaultValue={value ? String(value).slice(0, 10) : ""}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    case "DATETIME":
      return (
        <input
          className="bg-transparent outline-none"
          type="datetime-local"
          defaultValue={value ? String(value).slice(0, 16) : ""}
          onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)}
        />
      );
    case "NUMBER":
      return (
        <input
          className="w-24 bg-transparent outline-none"
          type="number"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      );
    case "URL":
      return (
        <input
          className="w-40 bg-transparent text-black underline outline-none"
          type="url"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value || null)}
        />
      );
    case "EMAIL":
      return (
        <input
          className="w-40 bg-transparent outline-none"
          type="email"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value || null)}
        />
      );
    case "PHONE":
      return (
        <input
          className="w-32 bg-transparent outline-none"
          type="tel"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value || null)}
        />
      );
    case "USER":
      return (
        <input
          className="w-32 bg-transparent outline-none"
          type="text"
          placeholder="user id"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value || null)}
        />
      );
    case "TEXT":
    default:
      return (
        <input
          className="w-40 bg-transparent outline-none"
          type="text"
          defaultValue={fieldCellText(value)}
          onBlur={(e) => onChange(e.target.value)}
        />
      );
  }
}

/** Full-width labeled input used by the dynamic Form view when creating a record. */
export function FieldFormInput({
  field,
  value,
  onChange,
}: {
  field: BaseField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const label = (
    <span className="mb-1 block text-sm font-medium text-gray-700">
      {field.name}
      {field.is_primary && <span className="ml-1 text-red-500">*</span>}
    </span>
  );
  const baseInputClass =
    "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-slate-500 focus:ring-4 focus:ring-slate-100";

  switch (field.type) {
    case "BOOLEAN":
      return (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => onChange(e.target.checked)}
          />
          <span className="text-sm font-medium text-gray-700">{field.name}</span>
        </label>
      );
    case "LONG_TEXT":
      return (
        <label className="block">
          {label}
          <textarea
            className={baseInputClass}
            rows={3}
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      );
    case "SINGLE_SELECT":
      return (
        <label className="block">
          {label}
          <select
            className={baseInputClass}
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value || null)}
          >
            <SelectOptions field={field} />
          </select>
        </label>
      );
    case "MULTI_SELECT":
    case "USERS": {
      const arr = toMultiArray(value);
      const opts = field.config.options ?? [];
      return (
        <label className="block">
          {label}
          {opts.length > 0 ? (
            <select
              multiple
              className={baseInputClass}
              value={arr}
              onChange={(e) =>
                onChange(Array.from(e.target.selectedOptions).map((o) => o.value))
              }
            >
              {opts.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className={baseInputClass}
              type="text"
              placeholder="a, b, c"
              value={arr.join(", ")}
              onChange={(e) =>
                onChange(
                  e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                )
              }
            />
          )}
        </label>
      );
    }
    case "DATE":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="date"
            value={value ? String(value).slice(0, 10) : ""}
            onChange={(e) => onChange(e.target.value || null)}
          />
        </label>
      );
    case "DATETIME":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="datetime-local"
            value={value ? String(value).slice(0, 16) : ""}
            onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)}
          />
        </label>
      );
    case "NUMBER":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="number"
            value={value == null ? "" : String(value)}
            onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          />
        </label>
      );
    case "URL":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="url"
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value || null)}
          />
        </label>
      );
    case "EMAIL":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="email"
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value || null)}
          />
        </label>
      );
    case "PHONE":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="tel"
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value || null)}
          />
        </label>
      );
    case "USER":
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="text"
            placeholder="user id"
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value || null)}
          />
        </label>
      );
    case "TEXT":
    default:
      return (
        <label className="block">
          {label}
          <input
            className={baseInputClass}
            type="text"
            value={(value as string) ?? ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      );
  }
}
