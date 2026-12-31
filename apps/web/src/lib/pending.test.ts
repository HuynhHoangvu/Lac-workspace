import { expect, test } from "vitest";
import type { Home } from "./home";
import { understand } from "./lacBot";
import { countOf, pendingOf } from "./pending";

const none = { messages: 0, chats: 0 };
const home = (h: Partial<Home>) => ({ date: "2026-12-30", role: { admin: false, head: false, hr: false }, ...h }) as Home;

test("only unfinished things are pending, and the badge counts each of them", () => {
  expect(pendingOf(undefined, none)).toEqual([]);
  expect(pendingOf(home({ attendance: { due: "", auto_open: false, shift: null }, tasks: { count: 4, overdue: 0, items: [] } }), none)).toEqual([]);
  const rows = pendingOf(
    home({
      attendance: { due: "in", auto_open: true, shift: null },
      approvals: { count: 1, items: [{ id: "r1", title: "Nghỉ phép" }] },
      customers: { count: 3, overdue: 1, items: [{ id: "d1", title: "A" }, { id: "d2", title: "B" }, { id: "d3", title: "C" }] },
    }),
    { messages: 5, chats: 2 },
  );
  expect(rows.map((r) => r.key)).toEqual(["clock", "approvals", "customers", "chat"]);
  expect(countOf(rows)).toBe(10);
  expect(rows[1].approve).toBe("r1");
  expect(rows[2]).toMatchObject({ late: true, to: "/crm?due=late", sub: "A, B và 1 mục khác" });
});

test("several requests are never approved in one tap", () => {
  const [r] = pendingOf(home({ approvals: { count: 2, items: [{ id: "a", title: "A" }, { id: "b", title: "B" }] } }), none);
  expect(r.approve).toBeUndefined();
});

test("the assistant understands plain requests with or without marks", () => {
  expect(understand("Vào ca").kind).toBe("in");
  expect(understand("checkin").kind).toBe("in");
  expect(understand("ra ca!").kind).toBe("out");
  expect(understand("việc hôm nay?").kind).toBe("todo");
  expect(understand("xin nghỉ phép").kind).toBe("leave");
  expect(understand("Tìm khách Minh An")).toEqual({ kind: "find", q: "Minh An" });
  expect(understand("khách Hoa Sen")).toEqual({ kind: "find", q: "Hoa Sen" });
  // A question about clocking in must not clock anybody in.
  expect(understand("vào ca trễ thì sao").kind).toBe("other");
  expect(understand("quy định check in thế nào").kind).toBe("other");
});
