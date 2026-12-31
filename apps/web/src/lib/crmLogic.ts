// The CRM's pure rules, kept apart from React so they can be tested on their own.
import type { Deal, Me, Stage } from "./crm";

const MILLION = 1_000_000;

/** 45000000 as "45 tr", 12500000000 as "12,5 tỷ". */
export function money(v: number): string {
  const vi = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
  if (v >= 10_000 * MILLION) return `${vi(v / 1000 / MILLION)} tỷ`;
  if (v >= MILLION || v === 0) return `${vi(v / MILLION)} tr`;
  return `${vi(Math.round(v))} đ`;
}
export const fullMoney = (v: number) => `${v.toLocaleString("vi-VN")} đ`;

/** Lower case without Vietnamese marks, for searching. */
export const plain = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
export const digits = (s: string) => s.replace(/\D/g, "");

/** A day as YYYY-MM-DD in Vietnam, `add` days from now. */
export function day(add = 0, now = new Date()): string {
  return new Date(now.getTime() + 7 * 36e5 + add * 864e5).toISOString().slice(0, 10);
}
export const daysUntil = (date: string, now = new Date()) => Math.round((Date.parse(date) - Date.parse(day(0, now))) / 864e5);
export const dm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export type Group = "late" | "today" | "idle" | "none" | "soon";

/** Where an open deal belongs in "what do I do next". */
export function groupOf(d: Deal, idleDays: number, now = new Date()): Group {
  if (!d.next) return d.idle_days >= idleDays ? "idle" : "none";
  const n = daysUntil(d.next.due_on, now);
  return n < 0 ? "late" : n === 0 ? "today" : "soon";
}

export function dueOf(d: Deal, idleDays: number, now = new Date()): { text: string; tone: "good" | "warn" | "bad" | "neutral" } {
  if (d.lost_at) return { text: "Không mua", tone: "neutral" };
  if (d.won_at) return { text: "Đã thắng", tone: "good" };
  const g = groupOf(d, idleDays, now);
  if (g === "idle") return { text: `Im ${d.idle_days} ngày`, tone: "warn" };
  if (g === "none" || !d.next) return { text: "Chưa có việc", tone: "neutral" };
  if (g === "today") return { text: `Hôm nay${d.next.due_time ? ` ${d.next.due_time}` : ""}`, tone: "warn" };
  const n = daysUntil(d.next.due_on, now);
  return g === "late" ? { text: `Quá hạn ${-n} ngày`, tone: "bad" } : { text: n === 1 ? "Ngày mai" : `${n} ngày nữa`, tone: "neutral" };
}

/** Earliest due first; deals with nothing planned come after today and before later days. */
export function byDue(a: Deal, b: Deal): number {
  const at = (d: Deal) => (d.next ? `${d.next.due_on} ${d.next.due_time || "24"}` : `${day()} 25`);
  return at(a).localeCompare(at(b)) || b.idle_days - a.idle_days;
}

export type Filter = { due: "all" | "late" | "today" | "idle"; owner: string; q: string };

export function matches(d: Deal, f: Filter, idleDays: number): boolean {
  if (f.owner === "none" ? d.owner_id : f.owner && d.owner_id !== f.owner) return false;
  if (f.due !== "all") {
    if (d.won_at) return false;
    // "Quiet" goes by the last contact, also when something is planned.
    if (f.due === "idle" ? d.idle_days < idleDays : groupOf(d, idleDays) !== f.due) return false;
  }
  const q = plain(f.q.trim());
  if (!q) return true;
  const n = digits(q);
  return plain(`${d.customer} ${d.contact} ${d.title}`).includes(q) || (n.length > 1 && n.length === q.replace(/[\s.+-]/g, "").length && digits(d.phone).includes(n));
}

/**
 * The card a dropped deal must land above ("" is the end of the column). `shown` may be a filtered
 * board, so the end of what is shown is right after its last card, not the end of the whole column.
 */
export function beforeAt(all: Deal[], shown: Deal[], id: string, stage: string, index: number): string {
  const col = shown.filter((d) => d.stage_id === stage && d.id !== id);
  if (index < col.length) return col[index].id;
  const whole = all.filter((d) => d.stage_id === stage && d.id !== id);
  const last = col[col.length - 1];
  return last ? (whole[whole.indexOf(last) + 1]?.id ?? "") : (whole[0]?.id ?? "");
}

/** The board after the move, as the server will store it. */
export function moved(all: Deal[], id: string, stage: Stage, before: string, top = false): Deal[] {
  const d = all.find((x) => x.id === id);
  if (!d) return all;
  const next =
    d.stage_id === stage.id
      ? d
      : { ...d, stage_id: stage.id, stage_days: 0, idle_days: 0, won_at: stage.kind === "won" ? new Date().toISOString() : null };
  const rest = all.filter((x) => x.id !== id);
  const at = top ? rest.findIndex((x) => x.stage_id === stage.id) : before ? rest.findIndex((x) => x.id === before) : -1;
  return at < 0 ? [...rest, next] : [...rest.slice(0, at), next, ...rest.slice(at)];
}

/** The card below a deal in its column, to put it back exactly where it was. */
export function below(all: Deal[], id: string): string {
  const stage = all.find((d) => d.id === id)?.stage_id;
  const col = all.filter((d) => d.stage_id === stage);
  return col[col.findIndex((d) => d.id === id) + 1]?.id ?? "";
}

export type ImportRow = { name: string; phone: string; contact: string; email: string; address: string; value: number };

const COLUMNS: [keyof ImportRow, RegExp][] = [
  ["email", /mail/],
  ["phone", /dien thoai|sdt|so dt|phone|di dong/],
  ["address", /dia chi|address/],
  ["value", /gia tri|so tien|value|doanh/],
  ["contact", /lien he|nguoi|contact/],
  ["name", /ten|khach|cong ty|name|customer/],
];

/** Splits CSV, or cells pasted from Excel (tabs), including quoted cells with line breaks. */
export function cells(text: string): string[][] {
  const src = text.replace(/^\ufeff/, "");
  const head = src.slice(0, src.search(/\r?\n|$/));
  const sep = head.includes("\t") ? "\t" : head.split(";").length > head.split(",").length ? ";" : ",";
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const row = rows[rows.length - 1];
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (src[i + 1] === '"') row[row.length - 1] += src[++i];
      else quoted = false;
    } else if (c === '"' && row[row.length - 1] === "") quoted = true;
    else if (c === sep) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

export function parseCustomers(text: string): ImportRow[] {
  const rows = cells(text);
  if (!rows.length) return [];
  const at: Partial<Record<keyof ImportRow, number>> = {};
  rows[0].forEach((h, i) => {
    const key = COLUMNS.find(([k, re]) => at[k] === undefined && re.test(plain(h)))?.[0];
    if (key && !/\d{6}|@.+\./.test(h)) at[key] = i;
  });
  const titled = at.name !== undefined && (at.phone !== undefined || Object.keys(at).length > 1);
  const cols = titled ? at : { name: 0, phone: 1, contact: 2, email: 3, address: 4, value: 5 };
  return (titled ? rows.slice(1) : rows).map((r) => {
    const get = (k: keyof ImportRow) => (cols[k] === undefined ? "" : (r[cols[k]!] ?? ""));
    const phone = get("phone");
    return {
      name: get("name"),
      // Excel drops the leading zero of a number.
      phone: /^[1-9]\d{8}$/.test(digits(phone)) ? `0${digits(phone)}` : phone,
      contact: get("contact"),
      email: get("email"),
      address: get("address"),
      value: Number(digits(get("value").replace(/[.,]\d{1,2}$/, ""))) || 0,
    };
  });
}

/** What the phone's bottom bar and the home page follow. */
export function dutyOf(me: Me | undefined): "seller" | "lead" | "director" | null {
  if (!me?.role || me.role === "viewer") return null;
  return me.role === "seller" ? "seller" : me.role === "lead" ? "lead" : "director";
}
