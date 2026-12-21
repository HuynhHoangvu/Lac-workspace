import { useState } from "react";
import { toast } from "sonner";
import { Modal } from "../motion";
import { errMsg } from "../admin/ui";
import { useAuth } from "../../lib/auth";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useMembers } from "../../lib/workspaceAdmin";
import { useDelegations, useSaveDelegation } from "../../lib/approval";

const box = "input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-black md:h-9";
const today = () => new Date().toLocaleDateString("sv-SE"); // yyyy-mm-dd in local time

/** While away, someone else decides the requests sent to you. */
export function DelegationDialog({ onClose }: { onClose: () => void }) {
  const { me } = useAuth();
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: members } = useMembers(wsId);
  const { data: list } = useDelegations();
  const save = useSaveDelegation();
  const [who, setWho] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const nameOf = (id: string) => members?.find((m) => m.user_id === id)?.display_name ?? "…";

  return (
    <Modal open onClose={onClose} title="Nhờ duyệt thay" description="Trong những ngày bạn vắng, đơn gửi tới bạn sẽ hiện cho người này duyệt.">
      <ul className="mb-4 space-y-1.5">
        {(list ?? []).map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
            <span className="min-w-0">
              {d.user_id === me?.id ? <>Bạn nhờ <b>{nameOf(d.delegate_id)}</b></> : <><b>{nameOf(d.user_id)}</b> nhờ bạn</>} · {d.from_date} → {d.to_date}
            </span>
            {d.user_id === me?.id && (
              <button type="button" className="touch-target px-2 text-slate-500 hover:text-red-600 md:min-h-0" onClick={() => save.mutate({ id: d.id })}>
                Thôi
              </button>
            )}
          </li>
        ))}
        {!list?.length && <li className="text-xs text-slate-400">Chưa nhờ ai.</li>}
      </ul>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(
            { delegate_id: who, from_date: from, to_date: to },
            { onSuccess: () => { toast.success("Đã nhờ duyệt thay"); setWho(""); }, onError: (e) => toast.error(errMsg(e)) },
          );
        }}
      >
        <select className={box} required value={who} onChange={(e) => setWho(e.target.value)} aria-label="Người duyệt thay">
          <option value="">Chọn người duyệt thay…</option>
          {members?.filter((m) => m.status === "active" && m.user_id !== me?.id).map((m) => (
            <option key={m.user_id} value={m.user_id}>{m.display_name}</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input type="date" className={box} required value={from} min={today()} onChange={(e) => setFrom(e.target.value)} aria-label="Từ ngày" />
          <input type="date" className={box} required value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="Đến ngày" />
        </div>
        <button type="submit" disabled={save.isPending} className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 md:min-h-0">
          {save.isPending ? "Đang lưu…" : "Nhờ duyệt thay"}
        </button>
      </form>
    </Modal>
  );
}
