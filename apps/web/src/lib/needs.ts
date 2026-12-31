import type { ProductKey } from "./admin";

/** What a company says it needs, in its own words, and the apps that answer it. */
export const NEEDS: { id: string; title: string; desc: string; apps: ProductKey[] }[] = [
  { id: "sales", title: "Bán hàng, chăm khách", desc: "Khách, cơ hội bán, việc cần gọi", apps: ["crm"] },
  { id: "meet", title: "Lịch và họp", desc: "Lịch chung, họp video, đặt phòng, biên bản", apps: ["calendar", "meetings", "rooms", "minutes"] },
  { id: "people", title: "Chấm công, duyệt đơn", desc: "Vào ra ca, nghỉ phép, tạm ứng", apps: ["attendance", "approval"] },
  { id: "projects", title: "Quản lý dự án", desc: "Giao việc, hạn chót, tiến độ", apps: ["meegle"] },
  { id: "docs", title: "Tài liệu, hồ sơ", desc: "Soạn chung, lưu tệp, hợp đồng, trình chiếu", apps: ["docs", "slides", "records"] },
  { id: "goals", title: "Mục tiêu công ty", desc: "OKR theo quý", apps: ["okr"] },
  { id: "forms", title: "Khảo sát, bảng dữ liệu", desc: "Biểu mẫu, bảng tự tạo, tự động hóa", apps: ["forms", "base", "automations"] },
];

// Typed as the full record, so a new app cannot be forgotten here.
// The assistant stays off until an admin turns it on: it needs an API key on the server.
const START: Record<ProductKey, boolean> = {
  chat: true, crm: false, calendar: false, meetings: false, rooms: false, minutes: false, attendance: false, approval: false,
  meegle: false, docs: false, slides: false, records: false, okr: false, forms: false, base: false, automations: false, copilot: false,
};

export function productsFor(needs: string[]): Record<ProductKey, boolean> {
  const out = { ...START };
  for (const n of NEEDS) if (needs.includes(n.id)) for (const a of n.apps) out[a] = true;
  return out;
}
