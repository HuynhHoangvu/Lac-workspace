import { useEffect, useState } from "react";
import { toast } from "sonner";
import { isAdminRole, useMyRole } from "../../lib/admin";
import { useAddConversationMembers, useRemoveConversationMember, type Conversation } from "../../lib/chat";
import { confirmDialog } from "../confirm";
import { Modal } from "../motion";
import type { Person } from "./ConversationView";
import { PeoplePicker } from "./PeoplePicker";

export function MembersDialog({ open, onClose, conv, title, people, deptOf, meId, onLeft }: {
  open: boolean;
  onClose: () => void;
  conv: Conversation;
  title: string;
  people: Person[];
  deptOf: Map<string, string>;
  meId: string;
  onLeft: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const add = useAddConversationMembers(conv.id);
  const remove = useRemoveConversationMember(conv.id);
  const admin = isAdminRole(useMyRole());
  const canManage = admin || conv.created_by === meId;

  useEffect(() => {
    if (!open) return;
    setAdding(false);
    setPicked([]);
  }, [open]);

  const kick = async (p: Person) => {
    const ok = await confirmDialog({
      title: `Mời ${p.display_name} ra khỏi ${title}?`,
      body: "Người này sẽ không đọc được cuộc trò chuyện nữa.",
      confirmLabel: "Mời ra",
      danger: true,
    });
    if (ok) remove.mutate(p.user_id);
  };
  const leave = async () => {
    const ok = await confirmDialog({
      title: `Rời ${title}?`,
      body: "Bạn sẽ không đọc được cuộc trò chuyện này nữa, trừ khi có người thêm lại.",
      confirmLabel: "Rời đi",
      danger: true,
    });
    if (ok)
      remove.mutate(meId, {
        onSuccess: () => {
          onClose();
          onLeft();
        },
      });
  };
  const submit = () =>
    add.mutate(picked, {
      onSuccess: () => {
        toast.success(`Đã thêm ${picked.length} người`);
        setPicked([]);
        setAdding(false);
      },
    });

  const btn = "touch-target-row rounded-xl px-4 py-2 text-xs font-semibold md:min-h-0";
  const inside = people.filter((p) => conv.member_ids.includes(p.user_id));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={adding ? "Thêm thành viên" : "Thành viên"}
      description={title}
      footer={
        adding ? (
          <>
            <button type="button" className={`${btn} text-slate-600 hover:bg-slate-100`} onClick={() => setAdding(false)}>
              Quay lại
            </button>
            <button type="button" disabled={!picked.length || add.isPending} className={`${btn} bg-black text-white disabled:opacity-40`} onClick={submit}>
              {add.isPending ? "Đang thêm…" : picked.length ? `Thêm ${picked.length} người` : "Thêm"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`${btn} mr-auto text-red-600 hover:bg-red-50`} onClick={leave}>
              Rời đi
            </button>
            <button type="button" className={`${btn} bg-black text-white`} onClick={() => setAdding(true)}>
              Thêm người
            </button>
          </>
        )
      }
    >
      {adding ? (
        <PeoplePicker people={people.filter((p) => !conv.member_ids.includes(p.user_id))} deptOf={deptOf} value={picked} onChange={setPicked} />
      ) : (
        <ul className="divide-y divide-slate-100">
          {inside.map((p) => (
            <li key={p.user_id} className="flex min-h-[48px] items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate text-xs font-medium text-slate-900">
                  {p.display_name}
                  {p.user_id === meId && " (bạn)"}
                </span>
                <span className="block truncate text-[11px] text-slate-500">
                  {[deptOf.get(p.user_id), p.user_id === conv.created_by && "Người tạo"].filter(Boolean).join(" · ")}
                </span>
              </span>
              {canManage && p.user_id !== meId && (
                <button type="button" onClick={() => kick(p)} className="touch-target-row px-2 text-[11px] font-medium text-slate-500 hover:text-red-600 md:min-h-0">
                  Mời ra
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
