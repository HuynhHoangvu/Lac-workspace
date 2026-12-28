import { expect, it } from "vitest";
import { formRows } from "./approvalForm";

it("follows the template order and formats dates and amounts", () => {
  const schema = [
    { id: "start_date", label: "Từ ngày", type: "date", required: true },
    { id: "amount", label: "Số tiền", type: "number", required: true },
  ] as Parameters<typeof formRows>[1];
  expect(formRows({ extra: "x", amount: "22000000", start_date: "2027-01-11" }, schema).map((r) => r.v)).toEqual(["11/01/2027", "22.000.000", "x"]);
});
