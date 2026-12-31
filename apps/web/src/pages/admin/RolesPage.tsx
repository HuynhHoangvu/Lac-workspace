import { IconCheck } from "../../components/Icons";
import { Link } from "react-router-dom";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useMembers } from "../../lib/workspaceAdmin";
import { Badge, PageHeader, Section, SkeletonRows, TableShell, roleLabel, tdCls, thCls } from "../../components/admin/ui";

// Mirrors authz.roleMatrix in services/api/internal/authz/authz.go.
const matrix: { label: string; action: string; roles: Record<string, boolean | string> }[] = [
  { label: "Xem không gian làm việc", action: "workspace.read", roles: { OWNER: true, ADMIN: true, MEMBER: true, GUEST: true } },
  { label: "Sửa công ty, sản phẩm, chính sách", action: "workspace.update", roles: { OWNER: true, ADMIN: true } },
  { label: "Xoá không gian làm việc", action: "workspace.delete", roles: { OWNER: true } },
  { label: "Mời thành viên, quản lý lời mời", action: "member.invite", roles: { OWNER: true, ADMIN: true, MEMBER: "Nếu chính sách cho phép" } },
  { label: "Đổi vai trò, xoá, tạm khoá, phiên đăng nhập", action: "member.manage", roles: { OWNER: true, ADMIN: true } },
  { label: "Quản lý phòng ban", action: "department.manage", roles: { OWNER: true, ADMIN: true } },
  { label: "Tổng quan, nhật ký, thống kê", action: "audit.read", roles: { OWNER: true, ADMIN: true } },
  { label: "Nền tảng mở & quản lý Tự động hoá", action: "integrations", roles: { OWNER: true, ADMIN: true } },
];

const ROLES = ["OWNER", "ADMIN", "MEMBER", "GUEST"];

export function RolesPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: members, isLoading } = useMembers(wsId);
  const admins = (members ?? []).filter((m) => m.status === "active" && (m.role === "OWNER" || m.role === "ADMIN"));

  return (
    <div className="enter space-y-5">
      <PageHeader title="Vai trò quản trị" description="Ai đang quản trị không gian làm việc và mỗi vai trò được làm gì" />

      <Section
        title="Người quản trị"
        description="Đổi vai trò tại trang Thành viên."
        actions={<Link to="/admin/members" className="touch-target-row inline-flex items-center text-xs font-medium text-slate-600 hover:text-slate-900 md:min-h-0">Quản lý thành viên</Link>}
      >
        {isLoading ? (
          <SkeletonRows n={2} />
        ) : (
          <ul className="enter divide-y divide-slate-100">
            {admins.map((m) => (
              <li key={m.user_id} className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-800">{m.display_name}</div>
                  <div className="truncate text-xs text-slate-500">{m.email}</div>
                </div>
                <div className="shrink-0 self-start sm:self-auto">
                  <Badge tone={m.role === "OWNER" ? "dark" : "neutral"}>{roleLabel[m.role]}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Vai trò trong Bán hàng"
        description="Nhân viên bán, Trưởng nhóm và Chỉ xem được gán riêng, không đổi vai trò quản trị. Ở đó cũng có Kiểm tra quyền: một người thấy và làm được gì, vì sao."
        actions={<Link to="/admin/apps/sales?tab=roles" className="touch-target-row inline-flex items-center text-xs font-medium text-slate-600 hover:text-slate-900 md:min-h-0">Mở vai trò bán hàng</Link>}
      >
        <p className="text-xs text-slate-500">Người chưa được gán vai trò sẽ không thấy phần Khách hàng.</p>
      </Section>

      <div>
        <h2 className="mb-2 text-sm font-semibold text-slate-800">Ma trận quyền</h2>
        <TableShell minWidth={640} cards>
          <thead className="border-b border-slate-200">
            <tr>
              <th className={thCls}>Quyền</th>
              {ROLES.map((r) => <th key={r} className={`${thCls} text-center`}>{roleLabel[r]}</th>)}
            </tr>
          </thead>
          <tbody className="enter">
            {matrix.map((row) => (
              <tr key={row.action} className="border-b border-slate-100 last:border-0">
                <td className={tdCls}>
                  <div className="text-sm font-medium text-slate-800">{row.label}</div>
                  <code className="text-[11px] text-slate-400">{row.action}</code>
                </td>
                {ROLES.map((r) => {
                  const v = row.roles[r];
                  return (
                    <td key={r} data-label={roleLabel[r]} className={`${tdCls} text-center`}>
                      {v === true ? (
                        <IconCheck aria-label="Có" role="img" className="h-4 w-4 text-slate-900 wide:mx-auto" />
                      ) : typeof v === "string" ? (
                        <span className="text-[11px] text-slate-500">{v}</span>
                      ) : (
                        <span aria-label="Không" className="text-slate-300">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </TableShell>
        <p className="mt-2 text-xs text-slate-500">
          Chỉ Chủ sở hữu mới quản lý được Chủ sở hữu khác. Không gian làm việc luôn phải còn ít nhất một Chủ sở hữu. Vai trò quản trị tuỳ biến sẽ có ở giai đoạn sau.
        </p>
      </div>
    </div>
  );
}
