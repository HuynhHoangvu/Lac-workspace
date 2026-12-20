import { expect, test } from "vitest";
import { userMessage } from "./api";

test("generic English server errors are shown in Vietnamese", () => {
  expect(userMessage("INTERNAL", "Something went wrong")).toContain("chưa được lưu");
  expect(userMessage("FORBIDDEN", "You do not have access to this resource")).toContain("không có quyền");
  expect(userMessage("SOMETHING_NEW", "Odd failure")).toContain("thử lại");
});

test("messages already written for the user are kept", () => {
  expect(userMessage("BAD_REQUEST", "Phòng đã có người đặt")).toBe("Phòng đã có người đặt");
});
