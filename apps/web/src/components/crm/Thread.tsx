import { toast } from "sonner";
import { crm, type Activity } from "../../lib/crm";
import { errMsg } from "../admin/ui";
import { IconFileText } from "../Icons";
import { Avatar } from "./ui";

export function when(iso: string): string {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return t;
  if (days === 1) return `hôm qua ${t}`;
  // vi-VN writes a day and month alone as 17-12.
  return `${d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) }).replace(/-/g, "/")} ${t}`;
}

/** Opens a file of a deal in a new tab. The tab is opened first, or the browser would block it. */
export async function openFile(deal: string, file: string) {
  const tab = window.open("", "_blank");
  try {
    const { url } = await crm.fileUrl(deal, file);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    toast.error(errMsg(e));
  }
}

export function Thread({ dealId, items }: { dealId: string; items: Activity[] }) {
  if (!items.length) return <p className="py-3 text-xs text-slate-500">Chưa có gì. Ghi chú đầu tiên sẽ nằm ở đây.</p>;
  return (
    <ol>
      {items.map((a, i) => (
        <li key={a.id} className="relative flex gap-2.5 py-2">
          {i < items.length - 1 && <i className="absolute -bottom-2 left-[15px] top-10 w-0.5 bg-slate-200" aria-hidden />}
          <Avatar name={a.actor_name || "Lạc"} className={a.kind === "event" ? "!bg-slate-200 !text-slate-700" : ""} />
          <div className="min-w-0 flex-1 text-[13px]">
            <b className="font-semibold text-slate-900">{a.actor_name || "Lạc"}</b> <time className="text-xs text-slate-500">{when(a.created_at)}</time>
            {a.kind === "file" ? (
              a.file_id ? (
                <button type="button" onClick={() => openFile(dealId, a.file_id!)} className="touch-target-row mt-0.5 flex max-w-full items-center gap-2 rounded-lg border border-slate-200 px-3 text-left hover:bg-slate-50 md:min-h-[34px]">
                  <IconFileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{a.body}</span>
                </button>
              ) : (
                <p className="text-slate-500">{a.body} (tệp đã bị xóa)</p>
              )
            ) : (
              <p className={`whitespace-pre-wrap break-words ${a.kind === "event" ? "text-slate-600" : "text-slate-900"}`}>{a.body}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
