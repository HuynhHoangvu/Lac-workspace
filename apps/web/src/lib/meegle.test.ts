import { describe, expect, it } from "vitest";
import { dueGroup, todayISO } from "./meegle";

describe("dueGroup", () => {
  it("sorts due dates into overdue, today and upcoming", () => {
    expect(dueGroup("2030-01-09", "2030-01-10")).toBe("overdue");
    expect(dueGroup("2030-01-10", "2030-01-10")).toBe("today");
    expect(dueGroup("2030-01-11", "2030-01-10")).toBe("upcoming");
    expect(dueGroup(undefined, "2030-01-10")).toBe("upcoming");
  });
  it("formats today in local time", () => {
    expect(todayISO(new Date(2030, 0, 5, 23, 30))).toBe("2030-01-05");
  });
});
