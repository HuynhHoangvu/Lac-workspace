import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useApprovalAction } from "../lib/approval";
import type { Pending } from "../lib/pending";
import { Button } from "./admin/ui";
import { IconApproval, IconBell, IconChevronRight, IconClock, IconMeegle, IconMessage, IconUsers } from "./Icons";

const icons = { clock: IconClock, review: IconClock, approvals: IconApproval, customers: IconUsers, tasks: IconMeegle, notices: IconBell, chat: IconMessage };

/** One thing that still waits. It opens its place; a single request can be approved here. */
export function PendingLine({ row, onOpen }: { row: Pending; onOpen?: () => void }) {
  const go = useNavigate();
  const approve = useApprovalAction();
  const Icon = icons[row.key];
  return (
    <div className="flex items-center gap-2 pr-3">
      <button
        type="button"
        onClick={() => {
          go(row.to);
          onOpen?.();
        }}
        className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left hover:bg-slate-50"
      >
        <Icon className={`h-4 w-4 shrink-0 ${row.late ? "text-red-600" : "text-slate-500"}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-slate-900">{row.title}</span>
          {row.sub && <span className="mt-0.5 block truncate text-[11px] text-slate-500">{row.sub}</span>}
        </span>
        {!row.approve && <IconChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
      </button>
      {row.approve && (
        <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate({ id: row.approve!, action: "approve" }, { onSuccess: () => toast.success("Đã duyệt") })}>
          Duyệt
        </Button>
      )}
    </div>
  );
}
