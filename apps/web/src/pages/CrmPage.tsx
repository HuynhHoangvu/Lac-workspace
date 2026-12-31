import { Suspense, lazy, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { downloadCustomers, openCrm, useDeals, useMe, type Deal, type Me, type Stage } from "../lib/crm";
import { byDue, matches, money, type Filter } from "../lib/crmLogic";
import { Button, errMsg } from "../components/admin/ui";
import { EmptyState, ListSkeleton, useMediaQuery } from "../components/motion";
import { IconBase, IconMeegle, IconPlus, IconSearch, IconUsers } from "../components/Icons";
import { CrmDialogs } from "../components/crm/dialogs";
import { DealRow, DueTag, StageTag, stageVar } from "../components/crm/ui";

const Board = lazy(() => import("../components/crm/Board"));

const DUE = [["all", "Tất cả"], ["late", "Quá hạn"], ["today", "Hôm nay"], ["idle", "Im lâu"]] as const;
const input = "input-mobile-safe rounded-lg border border-slate-200 bg-white px-3 text-[13px] outline-none focus:border-slate-900 min-h-[44px] md:min-h-[34px]";

export function CrmPage() {
  const { data: me, error, refetch } = useMe();
  const { data: deals, error: failed, refetch: again } = useDeals(!!me?.role);
  if (error || failed)
    return <EmptyState title="Chưa tải được khách hàng" description={errMsg(error ?? failed)} action={{ label: "Thử lại", onClick: () => (void refetch(), void again()) }} />;
  if (me && !me.role)
    return (
      <EmptyState
        icon={<IconUsers className="h-11 w-11" />}
        title={me.configure ? "Bạn không xem được khách hàng" : "Bạn chưa có vai trò bán hàng"}
        description={me.configure ? "Chủ công ty đã tắt quyền xem khách của Quản trị. Bạn vẫn chỉnh được vai trò và chính sách." : "Hãy hỏi quản trị viên để được giao vai trò trong Bán hàng."}
        action={me.configure ? <Link to="/admin/apps/sales" className="touch-target-row inline-flex items-center rounded-lg bg-black px-4 text-xs font-medium text-white">Mở thiết lập Bán hàng</Link> : undefined}
      />
    );
  if (!me || !deals) return <div className="p-4"><ListSkeleton rows={8} /></div>;
  return (
    <>
      <Sales me={me} deals={deals} />
      <CrmDialogs />
    </>
  );
}

function Sales({ me, deals }: { me: Me; deals: Deal[] }) {
  // Filters live in the address, so Back from a customer returns to the same view.
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string) =>
    setParams((p) => {
      if (v) p.set(k, v);
      else p.delete(k);
      return p;
    }, { replace: true });
  const wide = useMediaQuery("(min-width: 768px)"); // one stage at a time below this
  const due = params.get("due");
  const f: Filter = {
    due: due === "late" || due === "today" || due === "idle" ? due : "all",
    owner: params.get("owner") ?? "",
    q: params.get("q") ?? "",
  };
  const shown = useMemo(
    () => deals.filter((d) => matches(d, { due: f.due, owner: f.owner, q: f.q }, me.idle_days)),
    [deals, f.due, f.owner, f.q, me.idle_days],
  );
  const list = params.get("view") === "list";
  const open = shown.filter((d) => !d.won_at);
  const unassigned = me.leads ? deals.filter((d) => !d.owner_id).length : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50">
      <header className="flex flex-wrap items-center gap-2 px-4 pt-3">
        <h1 className="min-w-0 flex-1 text-lg font-semibold tracking-tight text-slate-900">
          Cơ hội bán hàng <span className="ml-1 whitespace-nowrap text-xs font-normal tabular-nums text-slate-500">{open.length} khách, {money(open.reduce((n, d) => n + d.value, 0))}</span>
        </h1>
        <div className="hidden gap-2 md:flex">
          {me.delete && <Button variant="ghost" onClick={() => openCrm({ kind: "trash" })}>Đã xóa</Button>}
          {me.sells && <Button onClick={() => openCrm({ kind: "import" })}>Nhập từ Excel</Button>}
          {me.export && <Button onClick={() => downloadCustomers().catch((e) => toast.error(errMsg(e)))}>Xuất Excel</Button>}
          {me.sells && <Button variant="primary" onClick={() => openCrm({ kind: "new" })}><IconPlus className="h-4 w-4" />Thêm khách</Button>}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <div className="hidden overflow-hidden rounded-lg border border-slate-200 bg-white md:flex" role="group" aria-label="Kiểu xem">
          {([["", "Bảng", IconMeegle], ["list", "Danh sách", IconBase]] as const).map(([k, l, Icon]) => (
            <button key={l} type="button" aria-pressed={list === !!k} onClick={() => set("view", k)} className={`flex min-h-[34px] items-center gap-1.5 px-3 text-[13px] font-medium ${list === !!k ? "bg-black text-white" : "text-slate-700 hover:bg-slate-50"}`}>
              <Icon className="h-4 w-4" />{l}
            </button>
          ))}
        </div>
        <label className={`${input} flex min-w-0 items-center gap-2 ${me.see === "own" ? "flex-[1_1_180px]" : "flex-[1_1_100%] sm:flex-[1_1_200px]"} md:max-w-[280px]`}>
          <IconSearch className="h-4 w-4 shrink-0 text-slate-400" />
          <input type="search" value={f.q} onChange={(e) => set("q", e.target.value)} placeholder="Tên khách hoặc số điện thoại" aria-label="Tìm khách" className="w-full min-w-0 bg-transparent outline-none" />
        </label>
        <div className="hidden gap-1.5 md:flex">
          {DUE.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={f.due === k} onClick={() => set("due", k === "all" ? "" : k)} className={`min-h-[34px] rounded-lg border px-3 text-[13px] font-medium ${f.due === k ? "border-black bg-black text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{l}</button>
          ))}
        </div>
        <select value={f.due} onChange={(e) => set("due", e.target.value === "all" ? "" : e.target.value)} aria-label="Lọc theo hạn" className={`${input} min-w-0 md:hidden ${me.see === "own" ? "w-28 shrink-0" : "flex-1"}`}>
          {DUE.map(([k, l]) => <option key={k} value={k}>{k === "all" ? "Mọi hạn" : l}</option>)}
        </select>
        {me.see !== "own" && (
          <select value={f.owner} onChange={(e) => set("owner", e.target.value)} aria-label="Lọc theo người" className={`${input} min-w-0 flex-1 md:flex-none`}>
            <option value="">{me.see === "all" ? "Cả công ty" : "Cả nhóm"}</option>
            {unassigned > 0 && <option value="none">Chưa ai nhận ({unassigned})</option>}
            {me.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>

      {!deals.length ? (
        <EmptyState
          title="Chưa có khách nào"
          description={me.sells ? "Thêm khách đầu tiên, hoặc chép danh sách đang có trong Excel vào." : "Khi nhóm có khách, họ sẽ hiện ở đây."}
          action={me.sells && (
            <span className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={() => openCrm({ kind: "new" })}>Thêm khách</Button>
              <Button onClick={() => openCrm({ kind: "import" })}>Nhập từ Excel</Button>
            </span>
          )}
        />
      ) : !wide ? (
        <PhoneList me={me} shown={shown} stage={params.get("stage") ?? ""} pick={(id) => set("stage", id)} />
      ) : list ? (
        <Table me={me} shown={shown} />
      ) : (
        <Suspense fallback={<div className="grid flex-1 grid-cols-4 gap-2.5 px-4 pb-4">{me.stage_list.slice(0, 4).map((s) => <div key={s.id} className="skeleton rounded-[10px]" />)}</div>}>
          <Board me={me} all={deals} shown={shown} />
        </Suspense>
      )}

      {me.sells && (
        <button type="button" onClick={() => openCrm({ kind: "new" })} aria-label="Thêm khách" className="press fixed bottom-[calc(var(--mobile-tab-bar-height)+var(--safe-bottom)+16px)] right-4 z-20 grid h-14 w-14 place-items-center rounded-2xl bg-black text-white shadow-xl md:hidden">
          <IconPlus className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

const kept = { y: 0 };

function PhoneList({ me, shown, stage, pick }: { me: Me; shown: Deal[]; stage: string; pick: (id: string) => void }) {
  const at: Stage | undefined = me.stage_list.find((s) => s.id === stage) ?? me.stage_list[0];
  const rows = shown.filter((d) => d.stage_id === at?.id);
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-4 pb-28"
      ref={(el) => {
        if (el && !el.dataset.placed) {
          el.dataset.placed = "1";
          el.scrollTop = kept.y;
        }
      }}
      onScroll={(e) => (kept.y = e.currentTarget.scrollTop)}
    >
      <div className="flex flex-wrap gap-2 pb-3" role="tablist" aria-label="Giai đoạn">
        {me.stage_list.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === at?.id} style={stageVar(s)} onClick={() => pick(s.id)} className={`press inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${s.id === at?.id ? "border-black bg-black text-white" : "border-slate-200 bg-white text-slate-800"}`}>
            <i className="h-2.5 w-2.5 rounded-[3px] bg-[var(--c)]" />
            {s.name} <span className="tabular-nums">{shown.filter((d) => d.stage_id === s.id).length}</span>
          </button>
        ))}
      </div>
      {rows.length ? (
        <ul key={at?.id} className="enter overflow-hidden rounded-xl border border-slate-200 bg-white [&>:last-child]:border-b-0">
          {rows.map((d) => <DealRow key={d.id} deal={d} stage={at} idle={me.idle_days} to={`/crm/deals/${d.id}`} />)}
        </ul>
      ) : (
        <p className="py-10 text-center text-[13px] text-slate-500">Không có khách nào ở bước này.</p>
      )}
    </div>
  );
}

const th = "sticky top-0 z-10 whitespace-nowrap border-b border-slate-200 bg-slate-100 px-2.5 py-2 text-left text-xs font-semibold text-slate-600";
const td = "whitespace-nowrap border-b border-slate-100 px-2.5 py-2";

function Table({ me, shown }: { me: Me; shown: Deal[] }) {
  const rows = useMemo(() => [...shown].sort(byDue), [shown]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [many, setMany] = useState(100);
  const chosen = rows.filter((d) => picked.has(d.id));
  const can = me.leads ? rows.filter((d) => d.can_edit) : [];
  return (
    <>
      {chosen.length > 0 && (
        <div className="mx-4 mb-2 flex items-center gap-3 rounded-lg bg-black px-3 py-1.5 text-[13px] text-white">
          <span className="flex-1">Đã chọn {chosen.length} khách</span>
          <button type="button" className="min-h-[34px] px-2 font-medium underline" onClick={() => setPicked(new Set())}>Bỏ chọn</button>
          <button type="button" className="min-h-[34px] rounded-md bg-white px-3 font-medium text-black" onClick={() => (openCrm({ kind: "assign", deals: chosen }), setPicked(new Set()))}>Giao cho người khác</button>
        </div>
      )}
      <div
        className="mx-4 mb-4 min-h-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (many < rows.length && el.scrollTop + el.clientHeight > el.scrollHeight - 400) setMany((n) => n + 100);
        }}
      >
        <table className="w-full text-[13px]">
          <thead>
            <tr>
              {me.leads && (
                <th className={`${th} w-10`}>
                  <input type="checkbox" aria-label="Chọn tất cả" className="h-4 w-4 accent-black" checked={!!can.length && can.every((d) => picked.has(d.id))} onChange={(e) => setPicked(new Set(e.target.checked ? can.map((d) => d.id) : []))} />
                </th>
              )}
              {["Khách", "Liên hệ", "Điện thoại", "Giai đoạn"].map((h) => <th key={h} className={`${th} ${h === "Liên hệ" || h === "Điện thoại" ? "max-xl:hidden" : ""}`}>{h}</th>)}
              <th className={`${th} !text-right`}>Giá trị</th>
              {["Việc tiếp theo", "Hạn", "Phụ trách"].map((h) => <th key={h} className={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, many).map((d) => (
              <tr key={d.id} className="hover:bg-slate-50">
                {me.leads && (
                  <td className={td}>
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${d.customer}`}
                      disabled={!d.can_edit}
                      checked={picked.has(d.id)}
                      onChange={() => setPicked((p) => {
                        const n = new Set(p);
                        if (!n.delete(d.id)) n.add(d.id);
                        return n;
                      })}
                      className="h-4 w-4 accent-black"
                    />
                  </td>
                )}
                <td className={td}><Link to={`/crm/deals/${d.id}`} className="font-semibold text-slate-900 hover:underline">{d.customer}</Link></td>
                <td className={`${td} max-xl:hidden`}>{d.contact}</td>
                <td className={`${td} tabular-nums max-xl:hidden`}>{d.phone}</td>
                <td className={td}><StageTag stage={me.stage_list.find((s) => s.id === d.stage_id)} /></td>
                <td className={`${td} text-right tabular-nums`}>{money(d.value)}</td>
                <td className={`${td} max-w-[104px] truncate lg:max-w-[260px]`}>{d.next?.title ?? <span className="text-slate-500">Chưa có</span>}</td>
                <td className={td}><DueTag deal={d} idle={me.idle_days} /></td>
                <td className={`${td} max-w-[100px] truncate lg:max-w-none`}>{d.owner_name || <span className="text-slate-500">Chưa ai nhận</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="py-10 text-center text-[13px] text-slate-500">Không có khách nào khớp bộ lọc.</p>}
      </div>
    </>
  );
}
