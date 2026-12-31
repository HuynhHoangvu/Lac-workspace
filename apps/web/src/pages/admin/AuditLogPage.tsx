import { Fragment, useEffect, useState } from "react";
import { IconDownload } from "../../components/Icons";
import { EmptyState, ListSkeleton } from "../../components/motion";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { fetchAuditPage, type AuditEntry, type AuditQuery } from "../../lib/admin";
import { useMembers } from "../../lib/workspaceAdmin";
import { Button, PageHeader, TableShell, errMsg, fmtDateTime, inputCls, tdCls, thCls } from "../../components/admin/ui";
import { auditGroups, auditLabel } from "./auditLabels";
import { toast } from "sonner";

// "to" is exclusive on the API; make the picked end date inclusive.
const apiQuery = (f: AuditQuery): AuditQuery => {
  if (!f.to) return f;
  const d = new Date(f.to);
  d.setDate(d.getDate() + 1);
  return { ...f, to: d.toISOString().slice(0, 10) };
};

function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function formatActorCsv(entry: AuditEntry): string {
  const name = entry.actor_name || "Hệ thống";
  return entry.actor_email ? `${name} (${entry.actor_email})` : name;
}

function formatTargetCsv(entry: AuditEntry): string {
  if (!entry.resource_type && !entry.resource_id) return "—";
  if (entry.resource_type && entry.resource_id) return `${entry.resource_type}: ${entry.resource_id}`;
  return entry.resource_type ?? entry.resource_id ?? "—";
}

export function AuditLogPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: members } = useMembers(wsId);
  const [filter, setFilter] = useState<AuditQuery>({});
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [next, setNext] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string>();
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    fetchAuditPage(apiQuery(filter))
      .then((p) => {
        if (!live) return;
        setRows(p.entries);
        setNext(p.next);
        setErr(undefined);
      })
      .catch((e) => live && setErr(errMsg(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [filter, wsId]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const p = await fetchAuditPage(apiQuery(filter), next);
      setRows((r) => [...r, ...p.entries]);
      setNext(p.next);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = () => {
    if (rows.length === 0) return;
    const headers = ["Thời gian", "Người thực hiện", "Hành động", "Đối tượng"];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((entry) =>
        [
          fmtDateTime(entry.created_at),
          formatActorCsv(entry),
          auditLabel(entry.action),
          formatTargetCsv(entry),
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];
    const csv = `\uFEFF${lines.join("\r\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `nhat-ky-kiem-toan-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("Đã xuất tệp CSV");
  };

  const set = (k: keyof AuditQuery, v: string) => setFilter((f) => ({ ...f, [k]: v || undefined }));

  return (
    <div className="enter safe-bottom">
      <PageHeader
        title="Nhật ký kiểm toán"
        description="Mọi thao tác nhạy cảm trong không gian làm việc: ai, làm gì, khi nào, từ đâu"
        actions={
          <Button onClick={exportCsv} disabled={rows.length === 0} className="w-full sm:w-auto">
            <IconDownload className="h-4 w-4" />
            <span>Xuất CSV</span>
          </Button>
        }
      />

      <div className="mb-3 grid gap-2 sm:grid-cols-2 wide:grid-cols-4">
        <select className={inputCls} value={filter.action ?? ""} onChange={(e) => set("action", e.target.value)} aria-label="Loại hành động">
          {auditGroups.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
        <select className={inputCls} value={filter.actor ?? ""} onChange={(e) => set("actor", e.target.value)} aria-label="Người thực hiện">
          <option value="">Mọi người thực hiện</option>
          {members?.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          <span className="shrink-0">Từ</span>
          <input type="date" className={inputCls} value={filter.from ?? ""} onChange={(e) => set("from", e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          <span className="shrink-0">Đến</span>
          <input type="date" className={inputCls} value={filter.to ?? ""} onChange={(e) => set("to", e.target.value)} />
        </label>
      </div>

      {err && <p className="mb-2 text-sm text-red-600">{err}</p>}
      {loading && rows.length === 0 ? (
        <ListSkeleton rows={6} variant="card" showAvatar={false} lines={2} />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-black/10 bg-white">
          <EmptyState title="Không có sự kiện phù hợp bộ lọc" description="Thử thay đổi bộ lọc hành động hoặc khoảng thời gian." />
        </div>
      ) : (
        <TableShell minWidth={760} cards>
          <thead className="border-b border-slate-200">
            <tr>
              <th className={thCls}>Thời gian</th>
              <th className={thCls}>Người thực hiện</th>
              <th className={thCls}>Hành động</th>
              <th className={thCls}>Đối tượng</th>
              <th className={thCls}>IP</th>
            </tr>
          </thead>
          <tbody className="enter">
            {rows.map((e) => {
              const hasMeta = e.metadata && Object.keys(e.metadata).length > 0;
              return (
                <Fragment key={e.id}>
                  <tr
                    className={`border-b border-slate-100 ${hasMeta ? "cursor-pointer hover:bg-slate-50" : ""}`}
                    onClick={() => hasMeta && setOpen(open === e.id ? null : e.id)}
                  >
                    <td data-label="Thời gian" className={`${tdCls} whitespace-nowrap text-xs text-slate-500`}>{fmtDateTime(e.created_at)}</td>
                    <td data-label="Người thực hiện" className={tdCls}>
                      <div className="text-right md:text-left">
                        <div className="text-sm text-slate-800">{e.actor_name || "Hệ thống"}</div>
                        {e.actor_email && <div className="text-xs text-slate-400">{e.actor_email}</div>}
                      </div>
                    </td>
                    <td data-label="Hành động" className={tdCls}>
                      <div className="text-right md:text-left">
                        <div className="text-sm text-slate-800">{auditLabel(e.action)}</div>
                        <code className="text-[11px] text-slate-400">{e.action}</code>
                      </div>
                    </td>
                    <td data-label="Đối tượng" className={`${tdCls} text-xs text-slate-500`}>
                      <div className="text-right md:text-left">
                        {e.resource_type ?? "—"}
                        {e.resource_id && <div className="max-w-[160px] truncate font-mono text-[11px] text-slate-400">{e.resource_id}</div>}
                      </div>
                    </td>
                    <td data-label="IP" className={`${tdCls} font-mono text-xs text-slate-500`}>{e.ip ?? "—"}</td>
                  </tr>
                  {open === e.id && (
                    <tr className="border-b border-slate-100 bg-slate-50">
                      <td colSpan={5} data-label="" className="px-0 py-1 md:px-4 md:py-2">
                        <pre className="w-full overflow-x-auto whitespace-pre-wrap break-all text-left text-[11px] text-slate-600">{JSON.stringify(e.metadata, null, 2)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </TableShell>
      )}
      {next && (
        <div className="mt-3 flex justify-center">
          <Button onClick={loadMore} disabled={loading}>{loading ? "Đang tải…" : "Tải thêm"}</Button>
        </div>
      )}
    </div>
  );
}
