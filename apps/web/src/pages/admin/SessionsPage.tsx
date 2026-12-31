import { useState } from "react";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useRevokeSession, useSessions } from "../../lib/admin";
import { useMembers } from "../../lib/workspaceAdmin";
import { Badge, Button, EmptyState, PageHeader, SkeletonRows, TableShell, errMsg, fmtDateTime, selectCls, tdCls, thCls, useConfirm } from "../../components/admin/ui";

// Collapses a raw user-agent into "Browser · OS" for the table.
function describeAgent(ua: string) {
  if (!ua) return "Không rõ thiết bị";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /Dart|okhttp/i.test(ua) ? "Ứng dụng" : "Trình duyệt";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}

export function SessionsPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const [user, setUser] = useState("");
  const { data, isLoading, error } = useSessions(user);
  const { data: members } = useMembers(wsId);
  const revoke = useRevokeSession();
  const { confirm, dialog } = useConfirm();
  const [err, setErr] = useState<string>();

  return (
    <div className="enter">
      {dialog}
      <PageHeader
        title="Phiên đăng nhập"
        description="Các phiên web và di động đang hoạt động của thành viên. Phiên thuộc về tài khoản, nên thu hồi sẽ đăng xuất khỏi mọi không gian làm việc."
      />
      <div className="mb-3">
        <select className={`${selectCls} w-full sm:w-auto`} value={user} onChange={(e) => setUser(e.target.value)} aria-label="Lọc theo thành viên">
          <option value="">Mọi thành viên</option>
          {members?.filter((m) => m.status !== "removed").map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
        </select>
      </div>
      {err && <p className="mb-2 text-xs text-red-600">{err}</p>}
      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {isLoading ? (
        <SkeletonRows />
      ) : !data?.length ? (
        <div className="rounded-xl border border-slate-200 bg-white"><EmptyState title="Không có phiên nào đang hoạt động" /></div>
      ) : (
        <TableShell minWidth={760} cards>
          <thead className="border-b border-slate-200">
            <tr>
              <th className={thCls}>Thành viên</th>
              <th className={thCls}>Thiết bị</th>
              <th className={thCls}>IP</th>
              <th className={thCls}>Đăng nhập lúc</th>
              <th className={thCls}>Hết hạn</th>
              <th className={thCls}></th>
            </tr>
          </thead>
          <tbody className="enter">
            {data.map((s) => (
              <tr key={s.id} className="border-b border-slate-100 last:border-0">
                <td className={tdCls} data-label="Thành viên">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 break-words">{s.display_name}</div>
                    <div className="text-xs text-slate-500 break-all">{s.email}</div>
                  </div>
                </td>
                <td className={tdCls} data-label="Thiết bị">
                  <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs text-slate-700 md:justify-start">
                    <Badge>{s.kind === "web" ? "Web" : "Di động"}</Badge>
                    <span title={s.user_agent}>{s.device_label || describeAgent(s.user_agent)}</span>
                    {s.current && <Badge tone="good">Phiên này</Badge>}
                  </div>
                </td>
                <td className={`${tdCls} font-mono text-xs text-slate-500`} data-label="IP">{s.ip || "—"}</td>
                <td className={`${tdCls} text-xs text-slate-500`} data-label="Đăng nhập lúc">{fmtDateTime(s.created_at)}</td>
                <td className={`${tdCls} text-xs text-slate-500`} data-label="Hết hạn">{fmtDateTime(s.expires_at)}</td>
                <td className={`${tdCls} text-right ${s.current ? "hidden wide:table-cell" : ""}`} data-label="">
                  {!s.current && (
                    <Button
                      variant="ghostDanger"
                      className="w-full md:w-auto"
                      onClick={async () => {
                        if (await confirm({ title: `Thu hồi phiên của ${s.display_name}?`, body: "Thiết bị này sẽ phải đăng nhập lại.", confirmLabel: "Thu hồi", danger: true }))
                          revoke.mutate(s.id, { onError: (e) => setErr(errMsg(e)), onSuccess: () => setErr(undefined) });
                      }}
                    >
                      Thu hồi
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}
