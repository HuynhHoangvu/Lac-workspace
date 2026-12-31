// Every CRM dialog in one place. Mount <CrmDialogs /> once on a page and open one with openCrm().
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Modal } from "../motion";
import { Badge, Button, errMsg } from "../admin/ui";
import {
  crm, openCrm, useCrmAction, useCrmDialog, useDeal, useDeals, useMe, useMoveWithUndo, usePhoneCheck, useTrash,
  type CrmDialog, type Customer, type Deal, type ImportResult, type Me, type NewCustomer, type TaskInput,
} from "../../lib/crm";
import { below, day, digits, dm, fullMoney, money, parseCustomers, type ImportRow } from "../../lib/crmLogic";
import { ApiError } from "../../lib/api";
import { MoneyInput, stageVar } from "./ui";

const close = () => openCrm(null);
const field = "input-mobile-safe min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-slate-900 md:min-h-[36px]";
const chip = (on: boolean) =>
  `press touch-target-row inline-flex items-center gap-2 rounded-lg border px-3 text-[13px] font-medium md:min-h-[34px] ${on ? "border-black bg-black text-white" : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"}`;

function Label({ text, hint, children }: { text: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-slate-800">{text}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function CrmDialogs() {
  const open = useCrmDialog((s) => s.open);
  const { data: me } = useMe();
  // The last dialog stays drawn while its panel slides away; each opening starts with a fresh form.
  const [shown, setShown] = useState<{ d: CrmDialog; n: number } | null>(null);
  if (open && open !== shown?.d) setShown({ d: open, n: (shown?.n ?? 0) + 1 });
  if (!shown || !me) return null;
  const last = shown.d;
  const on = !!open;
  switch (last.kind) {
    case "new":
      return <NewDialog key={shown.n} on={on} me={me} stage={last.stage} />;
    case "import":
      return <ImportDialog key={shown.n} on={on} me={me} />;
    case "trash":
      return <TrashDialog on={on} />;
    case "call":
      return <CallDialog key={shown.n} on={on} deal={last.deal} />;
    case "task":
      return <TaskDialog key={shown.n} on={on} deal={last.deal} me={me} />;
    case "move":
      return <MoveDialog on={on} deal={last.deal} me={me} />;
    case "lose":
      return <LoseDialog key={shown.n} on={on} deal={last.deal} me={me} />;
    case "edit":
      return <EditDialog key={shown.n} on={on} deal={last.deal} />;
    case "assign":
      return <AssignDialog on={on} deals={last.deals} me={me} />;
    case "handover":
      return <HandoverDialog on={on} from={last.from} me={me} />;
  }
}

function NewDialog({ on, me, stage }: { on: boolean; me: Me; stage?: string }) {
  const go = useNavigate();
  const [f, setF] = useState<NewCustomer>({ name: "", phone: "", value: 0 });
  const [more, setMore] = useState(false);
  const set = (p: Partial<NewCustomer>) => setF((x) => ({ ...x, ...p }));
  const { data: dup } = usePhoneCheck(digits(f.phone));
  const save = useCrmAction(crm.create, { silent: true });
  const taken = dup?.found ? dup : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { ...f, stage_id: stage ?? "", force: !!taken },
      {
        onSuccess: (d) => {
          close();
          toast.success(`Đã thêm ${d.customer}`, { action: { label: "Mở", onClick: () => go(`/crm/deals/${d.id}`) } });
        },
      },
    );
  };
  return (
    <Modal open={on} onClose={close} title="Thêm khách" description="Chỉ cần tên và số điện thoại, phần còn lại điền sau.">
      <form onSubmit={submit} className="space-y-3">
        <Label text="Tên khách">
          <input autoFocus required maxLength={200} value={f.name} onChange={(e) => set({ name: e.target.value })} className={field} autoComplete="off" />
        </Label>
        <Label text="Số điện thoại">
          <input inputMode="tel" maxLength={40} value={f.phone} onChange={(e) => set({ phone: e.target.value })} className={field} autoComplete="off" />
        </Label>
        {taken && (
          <div className="rounded-lg bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
            Số này đã có{taken.name ? `: ${taken.name}` : ""}, {taken.owner_name || "chưa ai"} phụ trách.
            {taken.deal_id && (
              <button type="button" className="touch-target-row ml-1 font-semibold underline md:min-h-0" onClick={() => (close(), go(`/crm/deals/${taken.deal_id}`))}>
                Mở khách đó
              </button>
            )}
          </div>
        )}
        {more ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Label text="Người liên hệ">
                <input maxLength={200} value={f.contact ?? ""} onChange={(e) => set({ contact: e.target.value })} className={field} />
              </Label>
              <Label text="Giá trị dự kiến">
                <MoneyInput value={f.value ?? 0} onChange={(value) => set({ value })} />
              </Label>
              <Label text="Email">
                <input type="email" maxLength={200} value={f.email ?? ""} onChange={(e) => set({ email: e.target.value })} className={field} />
              </Label>
              <Label text="Nguồn">
                <input maxLength={100} value={f.source ?? ""} onChange={(e) => set({ source: e.target.value })} placeholder="Giới thiệu, Facebook" className={field} />
              </Label>
            </div>
            <Label text="Địa chỉ">
              <input maxLength={300} value={f.address ?? ""} onChange={(e) => set({ address: e.target.value })} className={field} />
            </Label>
            {me.leads && (
              <Label text="Phụ trách">
                <select value={f.owner_id ?? ""} onChange={(e) => set({ owner_id: e.target.value })} className={field}>
                  <option value="">Tôi</option>
                  <option value="none">Chưa giao cho ai</option>
                  {me.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Label>
            )}
          </>
        ) : (
          <button type="button" onClick={() => setMore(true)} className="touch-target-row text-xs font-medium text-slate-600 underline md:min-h-0">
            Thêm giá trị, người liên hệ, địa chỉ
          </button>
        )}
        {save.error && !(save.error instanceof ApiError && save.error.code === "DUPLICATE_PHONE" && taken) && <p role="alert" className="text-xs text-red-700">{errMsg(save.error)}</p>}
        <Button type="submit" variant="primary" disabled={save.isPending || !f.name.trim()} className="w-full md:h-10">
          {save.isPending ? "Đang lưu" : taken ? "Vẫn tạo khách mới" : "Lưu khách"}
        </Button>
      </form>
    </Modal>
  );
}

/** Quick days for the next task, plus any other day. */
function Plan({ value, onChange, presets }: { value: TaskInput; onChange: (v: TaskInput) => void; presets: string[] }) {
  const monday = (8 - new Date(day()).getUTCDay()) % 7 || 7;
  const days = [
    ["Hôm nay", day()],
    ["Ngày mai", day(1)],
    [monday === 1 ? "Tuần sau" : "Thứ Hai", day(monday === 1 ? 7 : monday)],
  ];
  return (
    <div className="space-y-3">
      <Label text="Việc cần làm">
        <input required maxLength={200} value={value.title} onChange={(e) => onChange({ ...value, title: e.target.value })} className={field} />
      </Label>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button key={p} type="button" className={chip(value.title === p)} onClick={() => onChange({ ...value, title: p })}>{p}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {days.map(([l, d]) => (
          <button key={l} type="button" className={chip(value.due_on === d)} onClick={() => onChange({ ...value, due_on: d })}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Label text="Ngày">
          <input type="date" required value={value.due_on} onChange={(e) => onChange({ ...value, due_on: e.target.value })} className={field} />
        </Label>
        <Label text="Giờ">
          <input type="time" value={value.due_time} onChange={(e) => onChange({ ...value, due_time: e.target.value })} className={field} />
        </Label>
      </div>
    </div>
  );
}

function CallDialog({ on, deal }: { on: boolean; deal: Deal }) {
  const [result, setResult] = useState<"talked" | "no_answer" | "callback" | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState<TaskInput>({ title: "Gọi lại", due_on: day(1), due_time: "" });
  const [plan, setPlan] = useState(true);
  const save = useCrmAction(crm.call);
  const pick = (r: "talked" | "no_answer" | "callback") => {
    setResult(r);
    setNext({ title: r === "talked" ? "Gọi lại chốt" : "Gọi lại", due_on: day(r === "talked" ? 3 : 1), due_time: "" });
  };
  return (
    <Modal open={on} onClose={close} title="Cuộc gọi thế nào?" description={`${deal.customer}, ${deal.phone}`}>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          {([["talked", "Đã nói chuyện"], ["no_answer", "Không nghe máy"], ["callback", "Khách hẹn gọi lại"]] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={result === k} onClick={() => pick(k)} className={`${chip(result === k)} justify-center`}>{l}</button>
          ))}
        </div>
        {result && (
          <>
            <Label text="Khách nói gì (không bắt buộc)">
              <textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} py-2`} />
            </Label>
            <label className="touch-target-row flex items-center gap-2.5 text-[13px] font-medium md:min-h-0">
              <input type="checkbox" checked={plan} onChange={(e) => setPlan(e.target.checked)} className="h-5 w-5 accent-black" />
              Đặt việc tiếp theo
            </label>
            {plan && <Plan value={next} onChange={setNext} presets={["Gọi lại", "Gửi báo giá", "Gặp trực tiếp"]} />}
            <Button
              variant="primary"
              className="w-full md:h-10"
              disabled={save.isPending || (plan && (!next.title.trim() || !next.due_on))}
              onClick={() => save.mutate({ id: deal.id, result, note, next: plan ? next : undefined }, { onSuccess: () => (close(), toast.success("Đã ghi cuộc gọi")) })}
            >
              {save.isPending ? "Đang lưu" : "Lưu"}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

function TaskDialog({ on, deal, me }: { on: boolean; deal: Deal; me: Me }) {
  const [t, setT] = useState<TaskInput>({ title: deal.next?.title ?? "Gọi lại", due_on: deal.next && deal.next.due_on >= day() ? deal.next.due_on : day(), due_time: deal.next?.due_time ?? "", assignee_id: "" });
  const [meet, setMeet] = useState(false);
  const [place, setPlace] = useState("");
  const [minutes, setMinutes] = useState(60);
  const task = useCrmAction(crm.task);
  const book = useCrmAction(crm.meet);
  const busy = task.isPending || book.isPending;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const done = { onSuccess: () => (close(), toast.success(meet ? "Đã đặt lịch hẹn, xem trong Lịch" : "Đã đặt việc tiếp theo")) };
    if (meet) book.mutate({ id: deal.id, title: t.title, location: place, on: t.due_on, at: t.due_time, minutes }, done);
    else task.mutate({ id: deal.id, ...t, replace: deal.next?.id ?? "" }, done);
  };
  return (
    <Modal open={on} onClose={close} title="Việc tiếp theo" description={deal.next ? `${deal.customer}. Thay cho "${deal.next.title}", ${dm(deal.next.due_on)}.` : deal.customer}>
      <form onSubmit={submit} className="space-y-3">
        <Plan value={t} onChange={setT} presets={["Gọi lại", "Gửi báo giá", "Gặp trực tiếp"]} />
        <label className="touch-target-row flex items-center gap-2.5 text-[13px] font-medium md:min-h-0">
          <input type="checkbox" checked={meet} onChange={(e) => (setMeet(e.target.checked), !t.due_time && setT({ ...t, due_time: "14:00" }))} className="h-5 w-5 accent-black" />
          Đây là lịch hẹn, đưa vào Lịch của tôi
        </label>
        {meet && (
          <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
            <Label text="Địa điểm">
              <input maxLength={300} value={place} onChange={(e) => setPlace(e.target.value)} className={field} />
            </Label>
            <Label text="Thời lượng">
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field}>
                {[30, 60, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}
              </select>
            </Label>
          </div>
        )}
        {!meet && me.leads && (
          <Label text="Ai làm">
            <select value={t.assignee_id} onChange={(e) => setT({ ...t, assignee_id: e.target.value })} className={field}>
              <option value="">Người phụ trách khách</option>
              {me.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Label>
        )}
        <Button type="submit" variant="primary" className="w-full md:h-10" disabled={busy || !t.title.trim() || !t.due_on || (meet && !t.due_time)}>
          {busy ? "Đang lưu" : meet ? "Đặt lịch hẹn" : "Lưu việc"}
        </Button>
      </form>
    </Modal>
  );
}

function MoveDialog({ on, deal, me }: { on: boolean; deal: Deal; me: Me }) {
  const move = useMoveWithUndo();
  const { data: all } = useDeals(on);
  return (
    <Modal open={on} onClose={close} title={`Chuyển ${deal.customer} sang`} size="sm">
      <div className="grid gap-2">
        {me.stage_list.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={s.id === deal.stage_id}
            style={stageVar(s)}
            onClick={() => {
              move(deal, s, me.stage_list.find((x) => x.id === deal.stage_id), { top: true }, below(all ?? [], deal.id));
              close();
            }}
            className={`${chip(s.id === deal.stage_id)} w-full md:min-h-[40px]`}
          >
            <i className="h-2.5 w-2.5 rounded-[3px] bg-[var(--c)]" />
            {s.name}
            {s.id === deal.stage_id && <span className="ml-auto text-xs font-normal">đang ở đây</span>}
          </button>
        ))}
        <Button variant="danger" className="mt-1 w-full md:h-10" onClick={() => openCrm({ kind: "lose", deal })}>Khách không mua</Button>
      </div>
    </Modal>
  );
}

function LoseDialog({ on, deal, me }: { on: boolean; deal: Deal; me: Me }) {
  const [reason, setReason] = useState("");
  const [again, setAgain] = useState(day(90));
  const lose = useCrmAction(crm.lose);
  const reopen = useCrmAction(crm.reopen);
  return (
    <Modal open={on} onClose={close} title="Vì sao khách không mua?" description={`${deal.customer}, ${money(deal.value)}`} size="sm">
      <div className="space-y-3">
        <div className="grid gap-2">
          {me.lost_reasons.map((r) => (
            <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={`${chip(reason === r)} w-full`}>{r}</button>
          ))}
        </div>
        <Label text="Nhắc liên hệ lại ngày" hint="Để trống nếu không cần nhắc.">
          <input type="date" min={day(1)} value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
        </Label>
        <Button
          variant="primary"
          className="w-full md:h-10"
          disabled={!reason || lose.isPending}
          onClick={() =>
            lose.mutate(
              { id: deal.id, version: deal.version, reason, follow_up: again },
              {
                onSuccess: (d) => {
                  close();
                  toast(`Đã đóng ${deal.customer}`, { duration: 6000, action: { label: "Hoàn tác", onClick: () => reopen.mutate({ id: d.id, version: d.version }) } });
                },
              },
            )
          }
        >
          {lose.isPending ? "Đang lưu" : "Đóng cơ hội"}
        </Button>
      </div>
    </Modal>
  );
}

function EditDialog({ on, deal }: { on: boolean; deal: Deal }) {
  const { data: page } = useDeal(on ? deal.id : undefined);
  return (
    <Modal open={on} onClose={close} title="Sửa thông tin" size="lg">
      {page ? <EditForm customer={page.customer} deal={page.deal} /> : <div className="skeleton h-60 rounded-lg" />}
    </Modal>
  );
}

function EditForm({ customer, deal }: { customer: Customer; deal: Deal }) {
  // The versions of when the form opened: if someone else saved since, the server says so.
  const [c, setC] = useState(customer);
  const [d, setD] = useState(deal);
  const saveC = useCrmAction(crm.updateCustomer);
  const saveD = useCrmAction(crm.updateDeal);
  const text = (k: "name" | "phone" | "email" | "tax_code" | "address" | "source", label: string, max: number, extra?: object) => (
    <Label text={label}>
      <input value={c[k]} maxLength={max} onChange={(e) => setC({ ...c, [k]: e.target.value })} className={field} {...extra} />
    </Label>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (JSON.stringify(c) !== JSON.stringify(customer)) await saveC.mutateAsync(c);
      if (d.value !== deal.value || d.title !== deal.title || d.expected_close !== deal.expected_close)
        await saveD.mutateAsync({ id: d.id, version: d.version, title: d.title, value: d.value, expected_close: d.expected_close });
      close();
      toast.success("Đã lưu");
    } catch {
      /* the global handler shows why; what was typed stays */
    }
  };
  const busy = saveC.isPending || saveD.isPending;
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {text("name", "Tên khách", 200, { required: true })}
        {text("phone", "Điện thoại", 40, { inputMode: "tel" })}
        {text("email", "Email", 200, { type: "email" })}
        {text("tax_code", "Mã số thuế", 20)}
        {text("source", "Nguồn", 100)}
        <Label text="Loại khách">
          <select value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as Customer["kind"] })} className={field}>
            <option value="company">Công ty</option>
            <option value="person">Cá nhân</option>
          </select>
        </Label>
      </div>
      {text("address", "Địa chỉ", 300)}
      <div className="grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
        <Label text="Cơ hội">
          <input value={d.title} maxLength={200} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Ví dụ: Máy in văn phòng" className={field} />
        </Label>
        <Label text="Dự kiến chốt ngày">
          <input type="date" value={d.expected_close} onChange={(e) => setD({ ...d, expected_close: e.target.value })} className={field} />
        </Label>
        <Label text="Giá trị">
          <MoneyInput value={d.value} onChange={(value) => setD({ ...d, value })} />
        </Label>
      </div>
      <Button type="submit" variant="primary" className="w-full md:h-10" disabled={busy || !c.name.trim()}>{busy ? "Đang lưu" : "Lưu"}</Button>
    </form>
  );
}

function AssignDialog({ on, deals, me }: { on: boolean; deals: Deal[]; me: Me }) {
  const assign = useCrmAction(crm.assign);
  const { data: all } = useDeals(on);
  const ids = [...new Set(deals.map((d) => d.customer_id))];
  const only = ids.length === 1 ? deals[0] : null;
  return (
    <Modal open={on} onClose={close} size="sm" title={only ? `Giao ${only.customer} cho` : `Giao ${ids.length} khách cho`} description="Dòng việc và ghi chú cũ giữ nguyên.">
      <div className="grid gap-2">
        {me.people.filter((p) => p.id !== only?.owner_id).map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={assign.isPending}
            className={`${chip(false)} w-full justify-between md:min-h-[40px]`}
            onClick={() => assign.mutate({ customer_ids: ids, owner_id: p.id }, { onSuccess: (r) => (close(), toast.success(`Đã giao ${r.moved} khách cho ${p.name}`)) })}
          >
            {p.name}
            <span className="text-xs font-normal text-slate-500">đang giữ {(all ?? []).filter((d) => d.owner_id === p.id && !d.won_at).length}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function HandoverDialog({ on, from, me }: { on: boolean; from: { id: string; name: string }; me: Me }) {
  const hand = useCrmAction(crm.handOver);
  return (
    <Modal open={on} onClose={close} size="sm" title={`Giao lại việc của ${from.name}`} description={`Chỉ việc quá hạn và hôm nay. Khách vẫn thuộc về ${from.name}.`}>
      <div className="grid gap-2">
        {me.people.filter((p) => p.id !== from.id).map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={hand.isPending}
            className={`${chip(false)} w-full md:min-h-[40px]`}
            onClick={() => hand.mutate({ from: from.id, to: p.id }, { onSuccess: (r) => (close(), toast.success(`Đã giao ${r.moved} việc cho ${p.name}`)) })}
          >
            {p.name}
          </button>
        ))}
      </div>
    </Modal>
  );
}

function TrashDialog({ on }: { on: boolean }) {
  const { data } = useTrash(on);
  const restore = useCrmAction(crm.restore);
  return (
    <Modal open={on} onClose={close} title="Khách đã xóa" description="Giữ 30 ngày, sau đó xóa hẳn.">
      {!data ? <div className="skeleton h-24 rounded-lg" /> : !data.length ? <p className="py-4 text-slate-500">Thùng rác đang trống.</p> : (
        <ul className="divide-y divide-slate-100">
          {data.map((c) => (
            <li key={c.id} className="flex min-h-[52px] items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[13px] font-semibold">{c.name}</b>
                <small className="text-slate-500">Xóa ngày {new Date(c.deleted_at).toLocaleDateString("vi-VN")}{c.owner_name && `, ${c.owner_name} phụ trách`}</small>
              </span>
              <Button disabled={restore.isPending} onClick={() => restore.mutate(c.id, { onSuccess: () => toast.success(`Đã khôi phục ${c.name}`) })}>Khôi phục</Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

const STATUS = { new: ["Mới", "good"], duplicate: ["Trùng, bỏ qua", "warn"], error: ["Lỗi, bỏ qua", "bad"] } as const;

function ImportDialog({ on, me }: { on: boolean; me: Me }) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [seen, setSeen] = useState<ImportResult | null>(null);
  const [owner, setOwner] = useState("");
  const [err, setErr] = useState("");
  const run = useCrmAction(crm.import, { silent: true });
  const fresh = useMemo(() => seen?.rows.filter((r) => r.status === "new").length ?? 0, [seen]);

  const read = async (text: string) => {
    const list = parseCustomers(text);
    setErr("");
    setSeen(null);
    setRows(list);
    if (!list.length) return setErr("Không thấy dòng nào. Mỗi dòng cần ít nhất tên khách.");
    if (list.length > 1000) return setErr(`Có ${list.length} dòng. Mỗi lần nhập tối đa 1.000 dòng, hãy chia nhỏ.`);
    try {
      setSeen(await run.mutateAsync({ rows: list, owner_id: owner, dry_run: true }));
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal open={on} onClose={close} title="Nhập từ Excel" size="xl" description="Chép các cột trong Excel rồi dán vào đây, hoặc chọn tệp CSV. Cột: Tên khách, Điện thoại, Liên hệ, Email, Địa chỉ, Giá trị.">
      <div className="space-y-3">
        <textarea
          rows={3}
          aria-label="Dán từ Excel"
          placeholder="Bấm vào đây rồi dán (Ctrl V)"
          className={`${field} py-2`}
          onPaste={(e) => {
            e.preventDefault();
            void read(e.clipboardData.getData("text/plain"));
          }}
          onChange={(e) => void read(e.target.value)}
          value=""
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${chip(false)} cursor-pointer`}>
            Chọn tệp CSV
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (/\.xlsx?$/i.test(f.name)) return setErr("Tệp Excel: hãy mở tệp, chép các cột rồi dán vào ô trên, hoặc lưu lại dạng CSV UTF-8.");
                void read(await f.text());
              }}
            />
          </label>
          {me.leads && (
            <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Giao khách mới cho" className={`${field} !w-auto`}>
              <option value="">Giao cho tôi</option>
              <option value="none">Chưa giao cho ai</option>
              {me.people.map((p) => <option key={p.id} value={p.id}>Giao cho {p.name}</option>)}
            </select>
          )}
        </div>
        {err && <p role="alert" className="text-xs text-red-700">{err}</p>}
        {run.isPending && !seen && <p className="text-xs text-slate-500">Đang kiểm tra {rows.length} dòng</p>}
        {seen && (
          <>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {seen.rows.map((r, i) => (
                <li key={i} className="flex min-h-[44px] items-center gap-3 px-3 py-1.5">
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[13px] font-semibold">{rows[i].name || "(không tên)"}</b>
                    <small className="block truncate text-slate-500">
                      {[rows[i].phone, rows[i].contact, rows[i].value ? fullMoney(rows[i].value) : ""].filter(Boolean).join(", ")}
                      {r.note && `. ${r.note}`}
                    </small>
                  </span>
                  <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                </li>
              ))}
            </ul>
            <Button
              variant="primary"
              className="w-full md:h-10"
              disabled={!fresh || run.isPending}
              onClick={() =>
                run.mutate(
                  { rows, owner_id: owner, dry_run: false },
                  { onSuccess: (r) => (close(), toast.success(`Đã nhập ${r.created} khách mới`)), onError: (e) => setErr(errMsg(e)) },
                )
              }
            >
              {fresh ? `Nhập ${fresh} khách mới` : "Không có khách mới để nhập"}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
