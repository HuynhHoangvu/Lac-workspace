import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Modal } from "../motion";
import { PeoplePicker } from "../chat/PeoplePicker";
import { errMsg } from "../admin/ui";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useDepartmentMembers, useDepartments, useMembers } from "../../lib/workspaceAdmin";
import { useSaveTemplate, type ApprovalDefinition, type ApprovalStep, type FormField } from "../../lib/approval";

const FIELD_TYPES: [FormField["type"], string][] = [
  ["text", "Chữ ngắn"],
  ["textarea", "Đoạn văn"],
  ["number", "Số"],
  ["date", "Ngày"],
  ["select", "Chọn một"],
];
const STEP_TYPES: [ApprovalStep["type"], string][] = [
  ["manager", "Trưởng phòng của người gửi"],
  ["dept_head", "Trưởng của một phòng cố định"],
  ["hr", "Nhân sự"],
  ["admin", "Quản trị viên"],
  ["users", "Người cụ thể"],
];

const box = "input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-black md:h-9";
const inline = "input-mobile-safe rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-black md:h-9";
const label = "mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500";

/** Create or change an approval template: its form and who approves, step by step. */
export function TemplateEditor({ template, onClose }: { template: ApprovalDefinition | null; onClose: () => void }) {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: members } = useMembers(wsId);
  const { data: depts } = useDepartments(wsId);
  const { data: links } = useDepartmentMembers(wsId);
  const save = useSaveTemplate();

  const [name, setName] = useState(template?.name ?? "");
  const [group, setGroup] = useState(template?.group_name ?? "Chung");
  const [desc, setDesc] = useState(template?.description ?? "");
  const [leave, setLeave] = useState(template?.kind === "leave");
  const [sla, setSla] = useState(String(template?.sla_hours ?? 0));
  const [fields, setFields] = useState<FormField[]>(template?.form_schema ?? []);
  const [steps, setSteps] = useState<ApprovalStep[]>(template?.steps?.length ? template.steps : [{ type: "manager" }]);
  const [err, setErr] = useState("");

  const people = useMemo(
    () => (members ?? []).filter((m) => m.status === "active").map((m) => ({ user_id: m.user_id, display_name: m.display_name })),
    [members],
  );
  const deptOf = useMemo(() => {
    const names = new Map((depts ?? []).map((d) => [d.id, d.name]));
    return new Map((links ?? []).map((l) => [l.user_id, names.get(l.department_id) ?? ""]));
  }, [depts, links]);
  const numberFields = fields.filter((f) => f.type === "number");
  const deptList = depts ?? [];

  const setField = (i: number, f: Partial<FormField>) => setFields((xs) => xs.map((x, j) => (j === i ? { ...x, ...f } : x)));
  const setStep = (i: number, s: Partial<ApprovalStep>) => setSteps((xs) => xs.map((x, j) => (j === i ? { ...x, ...s } : x)));

  const submit = () => {
    if (!name.trim()) return setErr("Cần đặt tên mẫu đơn.");
    if (fields.some((f) => !f.label.trim())) return setErr("Mỗi trường cần có tên.");
    if (steps.some((s) => s.type === "users" && !s.user_ids?.length)) return setErr("Bước \"Người cụ thể\" cần chọn ít nhất một người.");
    if (steps.some((s) => s.type === "dept_head" && !s.dept_id)) return setErr("Cần chọn phòng ban cho bước \"Trưởng của một phòng cố định\".");
    // A leave template must carry the two dates attendance reads.
    const form = leave
      ? [
          ...(fields.some((f) => f.id === "start_date") ? [] : [{ id: "start_date", label: "Ngày bắt đầu", type: "date", required: true } as FormField]),
          ...(fields.some((f) => f.id === "end_date") ? [] : [{ id: "end_date", label: "Ngày kết thúc", type: "date", required: true } as FormField]),
          ...fields,
        ]
      : fields;
    setErr("");
    save.mutate(
      { id: template?.id, name: name.trim(), group_name: group.trim() || "Chung", description: desc, kind: leave ? "leave" : "", form_schema: form, steps, sla_hours: Math.max(0, Math.min(720, Math.round(Number(sla) || 0))) },
      { onSuccess: () => { toast.success(template ? "Đã lưu mẫu đơn" : "Đã tạo mẫu đơn"); onClose(); }, onError: (e) => setErr(errMsg(e)) },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={template ? "Sửa mẫu đơn" : "Tạo mẫu đơn"}
      description="Đơn đã gửi giữ nguyên người duyệt lúc gửi."
      footer={
        <>
          {template && (
            <button
              type="button"
              className="touch-target-row mr-auto rounded-xl px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 md:min-h-0"
              onClick={() =>
                save.mutate(
                  { id: template.id, name: template.name, group_name: template.group_name, description: template.description, kind: template.kind, form_schema: template.form_schema, steps: template.steps, active: false },
                  { onSuccess: () => { toast.success("Đã ẩn mẫu đơn"); onClose(); }, onError: (e) => setErr(errMsg(e)) },
                )
              }
            >
              Ẩn mẫu này
            </button>
          )}
          <button type="button" className="touch-target-row rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 md:min-h-0" onClick={onClose}>
            Hủy
          </button>
          <button type="button" disabled={save.isPending} className="touch-target-row rounded-xl bg-black px-5 py-2 text-xs font-semibold text-white disabled:opacity-50 md:min-h-0" onClick={submit}>
            {save.isPending ? "Đang lưu…" : "Lưu mẫu"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={label}>Tên mẫu</span>
            <input className={box} value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Đề nghị mua sắm" autoFocus />
          </label>
          <label className="block">
            <span className={label}>Nhóm</span>
            <input className={box} value={group} onChange={(e) => setGroup(e.target.value)} placeholder="VD: Tài chính" />
          </label>
        </div>
        <label className="block">
          <span className={label}>Mô tả ngắn</span>
          <input className={box} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={leave} onChange={(e) => setLeave(e.target.checked)} />
          Đây là đơn nghỉ phép (ngày nghỉ được tính vào chấm công)
        </label>
        <label className="block">
          <span className={label}>Hạn xử lý mỗi bước (giờ, 0 là không có hạn)</span>
          <input className={box} type="number" min={0} max={720} value={sla} onChange={(e) => setSla(e.target.value)} />
          <span className="mt-1 block text-[11px] text-slate-400">Quá hạn thì người duyệt được nhắc một lần; quá thêm một hạn nữa thì đơn chuyển lên cấp trên của họ.</span>
        </label>

        <section>
          <p className={label}>Các trường trong đơn</p>
          <ul className="space-y-2">
            {fields.map((f, i) => (
              <li key={i} className="rounded-xl border border-slate-200 p-2.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input className={box} value={f.label} onChange={(e) => setField(i, { label: e.target.value })} placeholder="Tên trường" aria-label={`Tên trường ${i + 1}`} />
                  <select className={`${box} sm:w-36`} value={f.type} onChange={(e) => setField(i, { type: e.target.value as FormField["type"] })} aria-label={`Kiểu trường ${i + 1}`}>
                    {FIELD_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </div>
                {f.type === "select" && (
                  <input
                    className={`${box} mt-2`}
                    value={(f.options ?? []).join(", ")}
                    onChange={(e) => setField(i, { options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })}
                    placeholder="Các lựa chọn, cách nhau bằng dấu phẩy"
                  />
                )}
                <div className="mt-2 flex items-center justify-between text-xs">
                  <label className="flex items-center gap-1.5 text-slate-600">
                    <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} />
                    Bắt buộc
                  </label>
                  <button type="button" className="touch-target px-2 text-slate-500 hover:text-red-600 md:min-h-0" onClick={() => setFields((xs) => xs.filter((_, j) => j !== i))}>
                    Bỏ trường
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="touch-target-row mt-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-black md:min-h-0"
            onClick={() => setFields((xs) => [...xs, { id: `f${Date.now().toString(36)}`, label: "", type: "text", required: false }])}
          >
            + Thêm trường
          </button>
        </section>

        <section>
          <p className={label}>Người duyệt, lần lượt từng bước</p>
          <ol className="space-y-2">
            {steps.map((s, i) => (
              <li key={i} className="rounded-xl border border-slate-200 p-2.5">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black text-[11px] font-bold text-white">{i + 1}</span>
                  <select className={box} value={s.type} onChange={(e) => setStep(i, { type: e.target.value as ApprovalStep["type"] })} aria-label={`Người duyệt bước ${i + 1}`}>
                    {STEP_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                  {steps.length > 1 && (
                    <button type="button" className="touch-target shrink-0 px-2 text-xs text-slate-500 hover:text-red-600 md:min-h-0" onClick={() => setSteps((xs) => xs.filter((_, j) => j !== i))}>
                      Bỏ
                    </button>
                  )}
                </div>
                {s.type === "manager" && (
                  <select className={`${box} mt-2`} value={s.level ?? 1} onChange={(e) => setStep(i, { level: Number(e.target.value) })} aria-label="Cấp duyệt">
                    <option value={1}>Trưởng phòng trực tiếp</option>
                    <option value={2}>Cấp trên của trưởng phòng</option>
                    <option value={3}>Cao hơn một cấp nữa</option>
                  </select>
                )}
                {s.type === "dept_head" && (
                  <select className={`${box} mt-2`} value={s.dept_id ?? ""} onChange={(e) => setStep(i, { dept_id: e.target.value })} aria-label="Phòng ban duyệt">
                    <option value="">Chọn phòng ban…</option>
                    {deptList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                )}
                {s.type === "users" && (
                  <div className="mt-2">
                    <PeoplePicker people={people} deptOf={deptOf} value={s.user_ids ?? []} onChange={(ids) => setStep(i, { user_ids: ids })} />
                  </div>
                )}
                {s.type !== "manager" && (
                  <select className={`${box} mt-2`} value={s.mode ?? "any"} onChange={(e) => setStep(i, { mode: e.target.value as "any" | "all" })} aria-label="Cách duyệt khi có nhiều người">
                    <option value="any">Một người duyệt là đủ</option>
                    <option value="all">Tất cả phải cùng duyệt</option>
                  </select>
                )}
                {deptList.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300"
                        checked={!!s.when?.dept_ids?.length}
                        onChange={(e) => setStep(i, { when: { ...s.when, dept_ids: e.target.checked ? [deptList[0].id] : undefined } })}
                      />
                      Chỉ khi người gửi thuộc
                    </label>
                    {!!s.when?.dept_ids?.length && (
                      <select className={inline} value={s.when.dept_ids[0]} onChange={(e) => setStep(i, { when: { ...s.when, dept_ids: [e.target.value] } })} aria-label="Phòng ban của người gửi">
                        {deptList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    )}
                  </div>
                )}
                {numberFields.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300"
                        checked={!!s.when?.field}
                        onChange={(e) => setStep(i, { when: { ...s.when, ...(e.target.checked ? { field: numberFields[0].id, min: 0 } : { field: undefined, min: undefined }) } })}
                      />
                      Chỉ khi số tiền
                    </label>
                    {s.when?.field && (
                      <>
                        <select className={inline} value={s.when.field} onChange={(e) => setStep(i, { when: { ...s.when!, field: e.target.value } })}>
                          {numberFields.map((f) => <option key={f.id} value={f.id}>{f.label || "Trường số"}</option>)}
                        </select>
                        <span>từ</span>
                        <input type="number" className={`${inline} w-36`} value={s.when.min} onChange={(e) => setStep(i, { when: { ...s.when!, min: Number(e.target.value) } })} />
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {steps.length < 6 && (
            <button
              type="button"
              className="touch-target-row mt-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:border-black md:min-h-0"
              onClick={() => setSteps((xs) => [...xs, { type: "admin" }])}
            >
              + Thêm bước duyệt
            </button>
          )}
          <p className="mt-2 text-[11px] text-slate-500">
            Phòng không có trưởng phòng thì đơn lên phòng cấp trên, cuối cùng tới quản trị viên. Không ai duyệt đơn của chính mình.
          </p>
        </section>
        {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}
