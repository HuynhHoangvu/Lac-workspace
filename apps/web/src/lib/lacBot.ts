// What the assistant in Messenger understands without any AI: a few everyday requests in
// Vietnamese, typed with or without marks.
import { plain } from "./crmLogic";

export type Ask =
  | { kind: "clock" | "in" | "out" | "todo" | "calendar" | "customers" | "approvals" | "unread" | "leave" | "help" }
  | { kind: "find"; q: string }
  | { kind: "other" };

const RULES: [RegExp, Exclude<Ask["kind"], "find" | "other">][] = [
  [/^cham cong$/, "clock"], // whichever comes next
  [/^(cham cong )?(vao ca|cham vao|check ?in|cham cong vao)$/, "in"],
  [/^(cham cong )?(ra ca|cham ra|check ?out|cham cong ra|tan ca)$/, "out"],
  [/^(xin nghi|nghi phep|xin nghi phep|don nghi phep)$/, "leave"],
  [/^(don|don can duyet|don cho duyet|duyet|duyet don)$/, "approvals"],
  [/^(lich|lich hom nay|lich hop|hop|hom nay hop gi)$/, "calendar"],
  [/^(khach|khach hom nay|khach can goi|goi ai|hom nay goi ai)$/, "customers"],
  [/^(tin nhan|tin chua doc|tin nhan chua doc)$/, "unread"],
  [/^(viec|viec hom nay|viec can lam|viec cua toi|hom nay|hom nay lam gi|hom nay co gi|con viec gi)$/, "todo"],
  [/^(giup|help|huong dan|ban lam duoc gi)$/, "help"],
];

export function understand(text: string): Ask {
  const t = plain(text).replace(/[?!.,]+/g, " ").replace(/\s+/g, " ").trim();
  for (const [re, kind] of RULES) if (re.test(t)) return { kind };
  const find = /^(?:tim khach|tim|khach)\s+(.{2,})$/.exec(t);
  if (find) return { kind: "find", q: text.trim().split(/\s+/).slice(t.startsWith("tim khach ") ? 2 : 1).join(" ") };
  return { kind: "other" };
}
