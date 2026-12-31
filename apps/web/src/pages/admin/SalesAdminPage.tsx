import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge, Button, PageHeader, Section, SkeletonRows, Tabs, Toggle, errMsg, inputCls, selectCls } from "../../components/admin/ui";
import { confirmDialog } from "../../components/confirm";
import { MoneyInput } from "../../components/crm/ui";
import { when } from "../../components/crm/Thread";
import { Modal } from "../../components/motion";
import { IconPlus } from "../../components/Icons";
import { useMyRole } from "../../lib/admin";
import { STAGE_HEX, crm, useCrmAction, useCrmLog, useDeals, useExplain, useMe, usePolicy, useRoles, type Me, type Policy, type RoleRow, type Stage, type StageColor } from "../../lib/crm";
import { day, money } from "../../lib/crmLogic";

const TABS = [
  { value: "kind", label: "Mẫu công ty" },
  { value: "roles", label: "Vai trò" },
  { value: "stages", label: "Giai đoạn" },
  { value: "policy", label: "Chính sách" },
  { value: "remind", label: "Nhắc việc" },
  { value: "check", label: "Kiểm tra quyền" },
  { value: "log", label: "Nhật ký" },
] as const;
type Tab = (typeof TABS)[number]["value"];

export function SalesAdminPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.value === params.get("tab"))?.value ?? "roles";
  const { data: me } = useMe();
  if (!me) return <SkeletonRows />;
  return (
    <div className="enter">
      <PageHeader title="Bán hàng" description="Ai dùng phần Khách hàng, thấy gì và bán theo các bước nào. Thay đổi có hiệu lực ngay." />
      <Tabs<Tab> value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} tabs={[...TABS]} />
      {tab === "kind" && <Kind me={me} />}
      {tab === "roles" && <Roles />}
      {tab === "stages" && <Stages me={me} />}
      {(tab === "policy" || tab === "remind") && <Rules key={tab} part={tab} />}
      {tab === "check" && <Check />}
      {tab === "log" && <Log />}
    </div>
  );
}

function Kind({ me }: { me: Me }) {
  const use = useCrmAction(crm.useTemplate);
  const list = [
    ["goods", "Bán hàng có sẵn", ["Mới", "Liên hệ", "Báo giá", "Thương lượng", "Thắng"]],
    ["service", "Làm dịch vụ", ["Mới", "Khảo sát", "Gửi đề xuất", "Thương lượng", "Ký hợp đồng"]],
  ] as const;
  const now = me.stage_list.map((s) => s.name).join();
  return (
    <Section title="Công ty bạn bán gì?" description="Mẫu đặt sẵn các bước bán hàng. Khách đang có được chuyển sang bước tương ứng, không mất dữ liệu.">
      <div className="grid gap-3 sm:grid-cols-2">
        {list.map(([k, name, steps]) => {
          const on = now === steps.join();
          return (
            <div key={k} className={`rounded-xl border p-3.5 ${on ? "border-black" : "border-slate-200"}`}>
              <div className="flex items-center justify-between gap-2">
                <b className="text-sm font-semibold">{name}</b>
                {on && <Badge tone="dark">Đang dùng</Badge>}
              </div>
              <p className="my-2 text-xs leading-relaxed text-slate-600">{steps.join(", ")}</p>
              {!on && (
                <Button
                  disabled={use.isPending}
                  onClick={async () => {
                    if (await confirmDialog({ title: `Dùng mẫu ${name}?`, body: "Các bước bán hàng hiện tại được thay bằng mẫu này.", confirmLabel: "Dùng mẫu" }))
                      use.mutate(k, { onSuccess: () => toast.success(`Đã dùng mẫu ${name}`) });
                  }}
                >
                  Dùng mẫu này
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

const ROLE = [["", "Chưa có"], ["seller", "Nhân viên bán"], ["lead", "Trưởng nhóm"], ["viewer", "Chỉ xem"]] as const;

function Roles() {
  const { data, error } = useRoles();
  const set = useCrmAction(crm.setRole);
  const [goal, setGoal] = useState<RoleRow | null>(null);
  const [q, setQ] = useState("");
  if (error) return <p className="text-sm text-red-700">{errMsg(error)}</p>;
  if (!data) return <SkeletonRows />;
  const people = data.filter((r) => `${r.name} ${r.department} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Section
      title="Ai làm gì trong Bán hàng"
      description="Trưởng nhóm thấy khách của phòng mình phụ trách theo sơ đồ phòng ban. Mục tiêu tính theo tháng này."
      actions={<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm người, phòng ban" aria-label="Tìm người" className={`${selectCls} w-full sm:w-52`} />}
    >
      <ul className="enter divide-y divide-slate-100">
        {people.map((r) => (
          <li key={r.user_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
            <span className="min-w-0 flex-1 basis-[200px]">
              <b className="block truncate text-sm font-medium text-slate-900">{r.name}</b>
              <small className="block truncate text-xs text-slate-500">
                {[r.department || "Chưa có phòng ban", r.ws_role === "OWNER" ? "Chủ sở hữu" : r.ws_role === "ADMIN" ? "Quản trị viên" : "", r.customers ? `giữ ${r.customers} khách` : ""].filter(Boolean).join(", ")}
              </small>
            </span>
            {(r.role === "seller" || r.role === "lead" || r.target > 0) && (
              <Button variant="ghost" onClick={() => setGoal(r)}>{r.target ? `Mục tiêu ${money(r.target)}` : "Đặt mục tiêu"}</Button>
            )}
            <select
              aria-label={`Vai trò của ${r.name}`}
              value={r.role}
              disabled={set.isPending}
              onChange={(e) => set.mutate({ id: r.user_id, role: e.target.value }, { onSuccess: () => toast.success(`Đã đổi vai trò của ${r.name}`) })}
              className={`${selectCls} w-40`}
            >
              {ROLE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </li>
        ))}
      </ul>
      {!people.length && <p className="text-xs text-slate-500">Không có ai khớp.</p>}
      {goal && <Goal row={goal} onClose={() => setGoal(null)} />}
    </Section>
  );
}

function Goal({ row, onClose }: { row: RoleRow; onClose: () => void }) {
  const [amount, setAmount] = useState(row.target);
  const save = useCrmAction(crm.setTarget);
  const month = day().slice(0, 7);
  return (
    <Modal open onClose={onClose} size="sm" title={`Mục tiêu của ${row.name}`} description={`Số tiền cần chốt trong tháng ${month.slice(5)}/${month.slice(0, 4)}`}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ id: row.user_id, month, amount }, { onSuccess: () => (onClose(), toast.success("Đã đặt mục tiêu")) });
        }}
      >
        <label className="block">
          <span className="sr-only">Số tiền</span>
          <MoneyInput value={amount} onChange={setAmount} />
        </label>
        <Button type="submit" variant="primary" className="w-full md:h-10" disabled={save.isPending}>Lưu mục tiêu</Button>
      </form>
    </Modal>
  );
}

const COLORS: [StageColor, string][] = [["blue", "Xanh dương"], ["indigo", "Chàm"], ["violet", "Tím"], ["cyan", "Xanh ngọc"], ["slate", "Xám"]];

function Stages({ me }: { me: Me }) {
  // New stages have no id yet, so rows are told apart by a key of their own.
  const [rows, setRows] = useState<(Stage & { key: string })[]>(() => me.stage_list.map((s) => ({ ...s, key: s.id })));
  const [drop, setDrop] = useState<Stage | null>(null);
  const { data: deals } = useDeals(!!me.role);
  const save = useCrmAction(crm.saveStages);
  const remove = useCrmAction(crm.removeStage);
  const clean = (r: Stage): Stage => ({ id: r.id, name: r.name, color: r.color, kind: r.kind });
  const dirty = JSON.stringify(rows.map(clean)) !== JSON.stringify(me.stage_list.map(clean));
  const load = (list: Stage[]) => setRows(list.map((s) => ({ ...s, key: s.id })));
  const patch = (key: string, p: Partial<Stage>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const shift = (i: number, by: number) =>
    setRows((l) => {
      const n = [...l];
      [n[i], n[i + by]] = [n[i + by], n[i]];
      return n;
    });
  const held = (id: string) => (deals ?? []).filter((d) => d.stage_id === id).length;
  return (
    <Section title="Các bước bán hàng" description="Bước cuối luôn là bước thắng. Xóa bước đang có khách thì chọn chỗ chuyển khách sang.">
      <ul className="space-y-2">
        {rows.map((r, i) => {
          const won = r.kind === "won";
          return (
            <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2">
              <i className="h-7 w-3 shrink-0 rounded" style={{ background: STAGE_HEX[r.color] }} />
              <input value={r.name} maxLength={40} aria-label="Tên bước" onChange={(e) => patch(r.key, { name: e.target.value })} className={`${selectCls} min-w-0 flex-1 basis-[150px]`} />
              <span className="w-16 text-right text-xs tabular-nums text-slate-500">{r.id ? `${held(r.id)} khách` : "mới"}</span>
              {won ? (
                <Badge tone="good">Bước thắng</Badge>
              ) : (
                <>
                  <select value={r.color} aria-label={`Màu của ${r.name}`} onChange={(e) => patch(r.key, { color: e.target.value as StageColor })} className={selectCls}>
                    {COLORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <Button variant="ghost" aria-label={`Đưa ${r.name} lên trước`} disabled={i === 0} onClick={() => shift(i, -1)}>Lên</Button>
                  <Button variant="ghost" aria-label={`Đưa ${r.name} ra sau`} disabled={rows[i + 1]?.kind !== "open"} onClick={() => shift(i, 1)}>Xuống</Button>
                  <Button variant="ghostDanger" disabled={rows.length <= 2} onClick={() => (r.id ? setDrop(r) : setRows((l) => l.filter((x) => x.key !== r.key)))}>Xóa</Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap justify-between gap-2">
        <Button
          disabled={rows.length >= 12}
          onClick={() => setRows((l) => [...l.filter((x) => x.kind === "open"), { id: "", name: "", color: "blue", kind: "open", key: crypto.randomUUID() }, ...l.filter((x) => x.kind === "won")])}
        >
          <IconPlus className="h-4 w-4" />Thêm bước
        </Button>
        <span className="flex gap-2">
          {dirty && <Button onClick={() => load(me.stage_list)}>Hủy</Button>}
          <Button
            variant="primary"
            disabled={!dirty || save.isPending || rows.some((r) => !r.name.trim())}
            onClick={() => save.mutate(rows.map(clean), { onSuccess: (list) => (load(list), toast.success("Đã lưu các bước")) })}
          >
            Lưu thay đổi
          </Button>
        </span>
      </div>
      <Modal open={!!drop} onClose={() => setDrop(null)} size="sm" title={`Xóa bước ${drop?.name ?? ""}`} description="Khách ở bước này, kể cả khách đã đóng, chuyển sang:">
        <div className="grid gap-2">
          {me.stage_list.filter((s) => s.id !== drop?.id && s.kind === "open").map((s) => (
            <Button key={s.id} className="w-full !justify-start md:h-10" disabled={remove.isPending} onClick={() => remove.mutate({ id: drop!.id, to: s.id }, { onSuccess: (list) => (load(list), setDrop(null), toast.success("Đã xóa bước")) })}>
              <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: STAGE_HEX[s.color] }} />{s.name}
            </Button>
          ))}
        </div>
      </Modal>
    </Section>
  );
}

function Line({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center gap-4 border-t border-slate-100 py-2.5 first:border-t-0 first:pt-0">
      <span className="min-w-0 flex-1">
        <b className="block text-[13px] font-medium text-slate-900">{title}</b>
        <small className="block text-xs text-slate-500">{sub}</small>
      </span>
      {children}
    </div>
  );
}

function Rules({ part }: { part: "policy" | "remind" }) {
  const { data, error } = usePolicy();
  if (error) return <p className="text-sm text-red-700">{errMsg(error)}</p>;
  if (!data) return <SkeletonRows />;
  return <RulesForm part={part} saved={data} />;
}

function RulesForm({ part, saved }: { part: "policy" | "remind"; saved: Policy }) {
  const owner = useMyRole() === "OWNER";
  const [p, setP] = useState(saved);
  const [impact, setImpact] = useState<string[] | null>(null);
  const act = useCrmAction(crm.savePolicy);
  const set = (x: Partial<Policy>) => {
    setP((o) => ({ ...o, ...x }));
    setImpact(null);
  };
  const dirty = JSON.stringify(p) !== JSON.stringify(saved);
  // First press asks the server what would change, the second one saves.
  const press = () =>
    act.mutate(
      { policy: p, dry_run: impact === null },
      { onSuccess: (r) => (impact === null ? setImpact(r.impact) : (setP(r.policy), setImpact(null), toast.success("Đã lưu chính sách"))) },
    );
  const flag = (k: "lead_export" | "lead_delete" | "mask_phone" | "require_next" | "admin_sees", title: string, sub: string, off = false) => (
    <Line title={title} sub={sub}><Toggle label={title} checked={p[k]} disabled={off} onChange={(v) => set({ [k]: v })} /></Line>
  );
  return (
    <div className="space-y-4">
      {part === "policy" ? (
        <>
          <Section title="Nhân viên bán hàng xem được khách nào">
            <div role="radiogroup" aria-label="Ai xem được khách">
              {([["own", "Chỉ khách của mình"], ["dept", "Khách của cả phòng"], ["all", "Khách của cả công ty"]] as const).map(([k, l]) => (
                <label key={k} className="flex min-h-[44px] items-center gap-3 text-[13px] md:min-h-[34px]">
                  <input type="radio" name="see" checked={p.see === k} onChange={() => set({ see: k })} className="h-5 w-5 accent-black" />{l}
                </label>
              ))}
            </div>
          </Section>
          <Section title="Giới hạn">
            {flag("lead_export", "Trưởng nhóm được xuất Excel", "Mỗi lần xuất đều ghi nhật ký")}
            {flag("lead_delete", "Trưởng nhóm được xóa khách", "Khách xóa vào thùng rác 30 ngày")}
            {flag("mask_phone", "Che số điện thoại với người chỉ xem", "Hiện dạng 0903 *** 224")}
            {flag("require_next", "Phải có việc tiếp theo mới chuyển được bước", "Để không khách nào bị bỏ quên")}
            {flag("admin_sees", "Quản trị viên được xem khách", owner ? "Tắt nếu người lo hệ thống không cần thấy khách hàng" : "Chỉ chủ sở hữu đổi được", !owner)}
          </Section>
        </>
      ) : (
        <Section title="Khi nào thì nhắc">
          <Line title="Khách im bao nhiêu ngày thì báo" sub="Thẻ hiện nhãn Im và vào mục Khách im lâu">
            <input type="number" min={1} max={90} value={p.idle_days || ""} aria-label="Số ngày im" onChange={(e) => set({ idle_days: Number(e.target.value) })} className={`${selectCls} w-24 text-right`} />
          </Line>
          <Line title="Giờ nhắc việc trong ngày" sub="Việc có giờ hẹn riêng thì nhắc trước giờ đó">
            <select value={p.remind_hour} aria-label="Giờ nhắc" onChange={(e) => set({ remind_hour: Number(e.target.value) })} className={selectCls}>
              {Array.from({ length: 15 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
            </select>
          </Line>
          <Line title="Giờ yên lặng" sub="Không gửi thông báo ra máy, chuông trong Lạc vẫn có"><span className="text-[13px] tabular-nums">21:00 đến 07:00</span></Line>
        </Section>
      )}
      {dirty && (
        <div className="sticky bottom-3 rounded-xl border border-black bg-white p-3.5 shadow-lg">
          {impact && (
            <div className="mb-3 text-[13px]" role="status">
              <b className="font-semibold">Khi lưu:</b>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">{(impact.length ? impact : ["Không ai bị ảnh hưởng ngay."]).map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={() => (setP(saved), setImpact(null))}>Hủy</Button>
            <Button variant="primary" disabled={act.isPending || p.idle_days < 1 || p.idle_days > 90} onClick={press}>{impact ? "Lưu thay đổi" : "Xem ảnh hưởng"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Check() {
  const { data: people } = useRoles();
  const [picked, setPicked] = useState("");
  const id = picked || people?.find((p) => p.role)?.user_id || people?.[0]?.user_id || "";
  const { data } = useExplain(id);
  return (
    <Section title="Người này làm được gì, vì sao" description="Lấy từ đúng luật mà máy chủ dùng để chặn, không phải bảng mô tả.">
      <select value={id} onChange={(e) => setPicked(e.target.value)} aria-label="Chọn người" className={`${inputCls} mb-2`}>
        {(people ?? []).map((p) => <option key={p.user_id} value={p.user_id}>{p.name}{p.department && `, ${p.department}`}</option>)}
      </select>
      {!data ? <SkeletonRows /> : data.map((r) => (
        <Line key={r.what} title={r.what} sub={`Vì: ${r.why}`}>
          <Badge tone={r.allowed ? "good" : "neutral"}>{r.allowed ? r.detail || "Có" : "Không"}</Badge>
        </Line>
      ))}
    </Section>
  );
}

const ACTION: Record<string, string> = {
  "crm.policy_changed": "Đổi chính sách",
  "crm.stages_changed": "Đổi các bước bán",
  "crm.role_changed": "Đổi vai trò",
  "crm.target_changed": "Đặt mục tiêu",
  "crm.stage_deleted": "Xóa bước bán",
  "crm.exported": "Xuất Excel",
  "crm.imported": "Nhập khách từ tệp",
  "crm.customers_assigned": "Giao lại khách",
  "crm.customer_deleted": "Xóa khách",
};

function Log() {
  const { data, error } = useCrmLog();
  const rows = useMemo(() => data ?? [], [data]);
  if (error) return <p className="text-sm text-red-700">{errMsg(error)}</p>;
  if (!data) return <SkeletonRows />;
  return (
    <Section title="Ai đổi gì" description="Không ai trong công ty sửa hay xóa được nhật ký.">
      {!rows.length && <p className="text-xs text-slate-500">Chưa có thay đổi nào.</p>}
      {rows.map((l) => (
        <div key={l.id} className="border-t border-slate-100 py-2.5 text-[13px] first:border-t-0 first:pt-0">
          <div className="flex flex-wrap justify-between gap-x-3">
            <b className="font-medium text-slate-900">{ACTION[l.action] ?? l.action}</b>
            <span className="text-xs text-slate-500">{l.actor_name}, {when(l.created_at)}</span>
          </div>
          {l.metadata?.before && <p className="mt-0.5 break-words text-xs text-slate-500">Trước: {l.metadata.before}</p>}
          {l.metadata?.after && <p className="mt-0.5 break-words text-xs text-slate-800">Sau: {l.metadata.after}</p>}
          {l.metadata?.name && <p className="mt-0.5 break-words text-xs text-slate-800">{l.metadata.name}</p>}
          {l.metadata?.count !== undefined && <p className="mt-0.5 text-xs text-slate-600">{l.metadata.count} khách{l.metadata.to && ` sang ${l.metadata.to}`}</p>}
        </div>
      ))}
    </Section>
  );
}
