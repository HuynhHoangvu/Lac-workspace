import { describe, expect, it } from "vitest";
import { describeRecurrence, fromInputs, monthGrid, overlapsDay, startOfWeek } from "./dates";

describe("calendar dates", () => {
  it("weeks start on Monday", () => {
    expect(startOfWeek(new Date(2026, 11, 13)).getDay()).toBe(1); // Sunday 13 Dec -> Monday 7 Dec
    expect(startOfWeek(new Date(2026, 11, 13)).getDate()).toBe(7);
  });

  it("month grid is 6 weeks starting on a Monday", () => {
    const g = monthGrid(new Date(2026, 11, 15));
    expect(g).toHaveLength(42);
    expect(g[0].getDay()).toBe(1);
  });

  it("an event ending at midnight does not touch the next day", () => {
    const day = new Date(2026, 11, 11);
    expect(overlapsDay(fromInputs("2026-12-11", "22:00"), fromInputs("2026-12-12", "00:00"), day)).toBe(true);
    expect(overlapsDay(fromInputs("2026-12-11", "22:00"), fromInputs("2026-12-12", "00:00"), new Date(2026, 11, 12))).toBe(false);
  });

  it("describes a weekly rule in Monday-first order", () => {
    expect(describeRecurrence({ freq: "WEEKLY", by_weekday: [0, 1] })).toBe("Hằng tuần vào T2, CN");
    expect(describeRecurrence(null)).toBe("");
  });
});
