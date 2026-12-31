import { expect, test } from "vitest";
import type { Deal, Stage } from "./crm";
import { beforeAt, below, daysUntil, dueOf, matches, money, moved, parseCustomers } from "./crmLogic";

const NOW = new Date("2026-12-30T03:00:00Z");
const deal = (id: string, stage_id: string, extra: Partial<Deal> = {}) =>
  ({ id, stage_id, customer: id, contact: "", title: "", phone: "", owner_id: "u1", idle_days: 0, stage_days: 3, next: null, won_at: null, lost_at: null, ...extra }) as Deal;
const ids = (l: Deal[], stage: string) => l.filter((d) => d.stage_id === stage).map((d) => d.id).join("");
const stage = (id: string, kind = "open") => ({ id, name: id, color: "blue", kind }) as Stage;

test("a card lands where it is dropped, also on a filtered board", () => {
  const all = [deal("a", "s1"), deal("b", "s1"), deal("c", "s1"), deal("x", "s2")];
  expect(beforeAt(all, all, "x", "s1", 1)).toBe("b");
  expect(ids(moved(all, "x", stage("s1"), "b"), "s1")).toBe("axbc");
  // Only "a" is shown: dropping after it means right after it, not at the very end.
  expect(beforeAt(all, [all[0], all[3]], "x", "s1", 1)).toBe("b");
  expect(beforeAt(all, all, "x", "s1", 3)).toBe("");
  expect(ids(moved(all, "x", stage("s1"), ""), "s1")).toBe("abcx");
  expect(beforeAt(all, all, "a", "s9", 0)).toBe("");
});

test("undo puts a card back exactly", () => {
  const all = [deal("a", "s1"), deal("b", "s1"), deal("c", "s1")];
  const back = below(all, "b");
  const gone = moved(all, "b", stage("won", "won"), "");
  expect(gone.find((d) => d.id === "b")?.won_at).toBeTruthy();
  expect(ids(moved(gone, "b", stage("s1"), back), "s1")).toBe("abc");
});

test("due labels go by the day in Vietnam", () => {
  const next = (due_on: string) => ({ next: { due_on, due_time: "" } }) as Partial<Deal>;
  expect(daysUntil("2026-12-31", new Date("2026-12-30T18:00:00Z"))).toBe(0);
  expect(dueOf(deal("a", "s", next("2026-12-28")), 7, NOW)).toEqual({ text: "Quá hạn 2 ngày", tone: "bad" });
  expect(dueOf(deal("a", "s", next("2026-12-31")), 7, NOW).text).toBe("Ngày mai");
  expect(dueOf(deal("a", "s", { idle_days: 9 }), 7, NOW).text).toBe("Im 9 ngày");
  expect(dueOf(deal("a", "s"), 7, NOW).text).toBe("Chưa có việc");
});

test("search ignores Vietnamese marks and finds the last digits of a phone", () => {
  const d = deal("a", "s", { customer: "Cty Đức Minh", phone: "0903 112 224" });
  const f = (q: string) => matches(d, { due: "all", owner: "", q }, 7);
  expect([f("duc minh"), f("2224"), f("12 224"), f("999"), f("hoa")]).toEqual([true, true, true, false, false]);
});

test("import reads titled CSV, pasted Excel cells and quoted text", () => {
  expect(parseCustomers('\ufeffTên khách;Số điện thoại;Giá trị\n"Hoa; Sen";903112224;30.000.000\n\n')).toEqual([
    { name: "Hoa; Sen", phone: "0903112224", contact: "", email: "", address: "", value: 30000000 },
  ]);
  const [row] = parseCustomers("Minh An\t0903112224\tAnh Minh");
  expect([row.name, row.phone, row.contact]).toEqual(["Minh An", "0903112224", "Anh Minh"]);
});

test("money is short", () => {
  expect([money(45_000_000), money(12_500_000_000), money(0), money(500_000)]).toEqual(["45 tr", "12,5 tỷ", "0 tr", "500.000 đ"]);
});
