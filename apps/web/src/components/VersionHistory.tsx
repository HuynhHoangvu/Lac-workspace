import { useState } from "react";
import { toast } from "sonner";
import { Modal } from "./motion";
import { confirmDialog } from "./confirm";
import { useVersions, versionState } from "../lib/doclib";
import { versionText } from "../lib/docVersions";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

/** Who saved the document when, a preview of each version, and restoring one. */
export function VersionHistory({
  docId,
  canRestore,
  onRestore,
  onClose,
}: {
  docId: string;
  /** Only while connected: the restore travels to others as a live change. */
  canRestore: boolean;
  onRestore: (state: Uint8Array) => void;
  onClose: () => void;
}) {
  const { data, isLoading, isError, refetch } = useVersions(docId, true);
  const [picked, setPicked] = useState<{ id: string; text: string; state: Uint8Array } | null>(null);
  const [loading, setLoading] = useState("");

  const open = async (id: string) => {
    setLoading(id);
    try {
      const state = await versionState(docId, id);
      setPicked({ id, state, text: versionText(state) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Không mở được bản này");
    } finally {
      setLoading("");
    }
  };

  const restore = async () => {
    if (!picked) return;
    if (!(await confirmDialog({ title: "Khôi phục bản này?", body: "Nội dung hiện tại được thay bằng bản đã chọn. Bản hiện tại vẫn còn trong lịch sử.", confirmLabel: "Khôi phục" })))
      return;
    onRestore(picked.state);
    toast.success("Đã khôi phục");
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="Lịch sử phiên bản" size="lg">
      <div className="flex flex-col gap-3">
        {isLoading && <div className="skeleton skeleton-row w-full" />}
        {isError && (
          <button type="button" onClick={() => refetch()} className="touch-target-row text-left text-xs text-red-600 underline">
            Không tải được lịch sử. Thử lại
          </button>
        )}
        {data?.length === 0 && <p className="text-xs text-slate-500">Chưa có bản lưu nào.</p>}
        {!!data?.length && (
          <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
            {data.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => open(v.id)}
                  className={`touch-target-row flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs ${
                    picked?.id === v.id ? "bg-slate-900 text-white" : "hover:bg-slate-50"
                  }`}
                >
                  <span className="truncate">{v.saved_by_name || "Không rõ"}</span>
                  <span className="shrink-0 opacity-70">{loading === v.id ? "Đang mở…" : fmt(v.created_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {picked && (
          <div className="flex flex-col gap-2">
            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 font-sans text-xs text-slate-700">
              {picked.text || "(trống)"}
            </pre>
            <button
              type="button"
              disabled={!canRestore}
              onClick={restore}
              className="touch-target-row self-end rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 md:min-h-0"
            >
              {canRestore ? "Khôi phục bản này" : "Đang kết nối lại, chưa khôi phục được"}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
