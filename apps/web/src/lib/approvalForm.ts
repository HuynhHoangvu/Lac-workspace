import type { FormField } from "./approval";

/** What a request's form holds, in the order of the template, with dates and numbers written the Vietnamese way. */
export function formRows(data: Record<string, unknown>, schema: FormField[] = []) {
  const keys = [...schema.map((f) => f.id).filter((id) => id in data), ...Object.keys(data).filter((k) => !schema.some((f) => f.id === k))];
  return keys.map((k) => {
    const f = schema.find((x) => x.id === k);
    const raw = data[k];
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw ?? ""));
    const v =
      raw == null || raw === ""
        ? "—"
        : day
          ? `${day[3]}/${day[2]}/${day[1]}`
          : f?.type === "number" && Number.isFinite(Number(raw))
            ? Number(raw).toLocaleString("vi-VN")
            : String(raw);
    return { k, label: f?.label ?? k.replace(/_/g, " "), v };
  });
}
