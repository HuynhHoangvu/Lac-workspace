import type { Step, TriggerType } from "./automations";

export type AutomationTemplate = {
  id: string;
  name: string;
  hint: string;
  trigger_type: TriggerType;
  trigger_config: Record<string, unknown>;
  steps: Step[];
};

/** Ready-made automations. Values in <...> are what the person still fills in. */
export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: "leave-approved",
    name: "Đơn nghỉ được duyệt → nhắn kênh phòng ban",
    hint: "Thay <id_kênh> bằng mã kênh chat của phòng.",
    trigger_type: "event",
    trigger_config: { event_type: "approval.approved" },
    steps: [
      { kind: "condition", config: { field: "event.definition_name", op: "contains", value: "Nghỉ" } },
      {
        kind: "action",
        config: { type: "send_message", conversation_id: "<id_kênh>", content: "{{event.applicant_name}} đã được duyệt: {{event.title}}" },
      },
    ],
  },
  {
    id: "form-to-base",
    name: "Biểu mẫu mới → tạo bản ghi Base",
    hint: "Thay <id_bảng> và <id_cột>. Muốn chép từng câu trả lời thành cột, nối biểu mẫu với bảng ngay trong màn Biểu mẫu.",
    trigger_type: "event",
    trigger_config: { event_type: "form.submitted" },
    steps: [
      { kind: "action", config: { type: "create_record", table_id: "<id_bảng>", data: { "<id_cột>": "{{event.form_title}}: {{event.summary}}" } } },
    ],
  },
  {
    id: "form-to-chat",
    name: "Biểu mẫu mới → báo vào nhóm chat",
    hint: "Thay <id_kênh> bằng mã kênh chat nhận tin.",
    trigger_type: "event",
    trigger_config: { event_type: "form.submitted" },
    steps: [
      {
        kind: "action",
        config: { type: "send_message", conversation_id: "<id_kênh>", content: "Có câu trả lời mới cho {{event.form_title}}:\n{{event.summary}}" },
      },
    ],
  },
  {
    id: "weekly-reminder",
    name: "Hằng tuần gửi nhắc",
    hint: "Chạy 7 ngày một lần kể từ lúc tạo. Thay <id_kênh> và lời nhắc.",
    trigger_type: "schedule",
    trigger_config: { every_minutes: 10080 },
    steps: [
      {
        kind: "action",
        config: { type: "send_message", conversation_id: "<id_kênh>", content: "Nhắc tuần: cập nhật tiến độ công việc và OKR trước 17:00 thứ Sáu." },
      },
    ],
  },
  {
    id: "record-to-chat",
    name: "Bản ghi Base mới → báo vào nhóm chat",
    hint: "Thay <id_bảng> và <id_kênh>.",
    trigger_type: "event",
    trigger_config: { event_type: "record.created" },
    steps: [
      { kind: "condition", config: { field: "event.table_id", op: "eq", value: "<id_bảng>" } },
      { kind: "action", config: { type: "send_message", conversation_id: "<id_kênh>", content: "Có bản ghi mới trong bảng." } },
    ],
  },
  {
    id: "doc-to-chat",
    name: "Tài liệu mới → báo vào nhóm chat",
    hint: "Thay <id_kênh>.",
    trigger_type: "event",
    trigger_config: { event_type: "document.created" },
    steps: [
      { kind: "action", config: { type: "send_message", conversation_id: "<id_kênh>", content: "Tài liệu mới: {{event.title}}" } },
    ],
  },
  {
    id: "deal-won",
    name: "Chốt được khách → báo nhóm bán hàng",
    hint: "Thay <id_kênh> bằng mã kênh chat của nhóm bán hàng.",
    trigger_type: "event",
    trigger_config: { event_type: "deal.won" },
    steps: [
      { kind: "action", config: { type: "send_message", conversation_id: "<id_kênh>", content: "{{event.owner}} vừa chốt {{event.customer}}, {{event.value}} đồng." } },
    ],
  },
  {
    id: "deal-lost",
    name: "Mất khách lớn → báo trưởng nhóm",
    hint: "Thay <id_kênh>. Đổi 100000000 thành mức tiền bạn muốn được báo.",
    trigger_type: "event",
    trigger_config: { event_type: "deal.lost" },
    steps: [
      { kind: "condition", config: { field: "event.value", op: "gt", value: 100000000 } },
      { kind: "action", config: { type: "send_message", conversation_id: "<id_kênh>", content: "{{event.customer}} không mua. Lý do: {{event.reason}}. {{event.owner}} phụ trách." } },
    ],
  },
];

/** Sample trigger data for a dry run, by event type. */
export const SAMPLE_EVENT: Record<string, Record<string, unknown>> = {
  "approval.approved": { title: "Nghỉ phép 2 ngày", definition_name: "Nghỉ phép", applicant_name: "Nguyễn Lan" },
  "approval.rejected": { title: "Tạm ứng", definition_name: "Tạm ứng", applicant_name: "Nguyễn Lan" },
  "form.submitted": { form_title: "Đăng ký dã ngoại", respondent_name: "Nguyễn Lan", summary: "Số người: 3\nBữa ăn: Chay" },
  "record.created": { id: "rec_mau", table_id: "<id_bảng>" },
  "document.created": { id: "doc_mau", title: "Biên bản họp tuần" },
  "deal.won": { customer: "Cty Minh An", from: "Thương lượng", to: "Thắng", value: 45000000, owner: "Nguyễn Văn An" },
  "deal.lost": { customer: "Hoa Sen Spa", reason: "Giá cao", value: 30000000, owner: "Nguyễn Văn An" },
  "deal.created": { stage: "Mới", value: 45000000 },
  "deal.stage_changed": { customer: "Cty Minh An", from: "Liên hệ", to: "Báo giá", value: 45000000, owner: "Nguyễn Văn An" },
  "message.created": { content: "Xin chào", sender_id: "usr_mau" },
};
