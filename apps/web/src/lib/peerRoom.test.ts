import { expect, it } from "vitest";
import { allowed } from "./peerRoom";

it("uses only the media a person has the right to send", () => {
  const all: [boolean, boolean, boolean] = [true, true, true];
  expect(allowed(all, { can_speak: true, can_share: true })).toEqual([true, true, true]);
  expect(allowed(all, { can_speak: true, can_share: false })).toEqual([true, true, false]);
  expect(allowed(all, { can_speak: false, can_share: true })).toEqual([false, false, false]);
  expect(allowed([true, false, false], { can_speak: true, can_share: true })).toEqual([true, false, false]);
});
