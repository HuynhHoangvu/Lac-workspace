import { expect, it } from "vitest";
import { joinOf, type Notification } from "./notifications";

const now = Date.parse("2026-12-31T09:00:00Z");
const note = (x: Partial<Notification>): Notification => ({ id: "1", type: "calendar.reminder", title: "", body: "", data: { link: "/meetings?room=m1" }, created_at: "2026-12-31T08:50:00Z", ...x });

it("offers the video room only for a fresh meeting note", () => {
  expect(joinOf(note({}), now)).toBe("/meetings?room=m1");
  expect(joinOf(note({ type: "calendar.meeting_started" }), now)).toBe("/meetings?room=m1");
  expect(joinOf(note({ data: { event_id: "e1" } }), now)).toBeUndefined();
  expect(joinOf(note({ type: "approval.pending" }), now)).toBeUndefined();
  expect(joinOf(note({ created_at: "2026-12-30T08:50:00Z" }), now)).toBeUndefined();
});
