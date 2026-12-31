import { Link } from "react-router-dom";
import { useOverview } from "../../lib/admin";
import { useWorkspaces } from "../../lib/workspaces";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { PageHeader, Section, SkeletonRows, StatCard, errMsg, fmtDateTime, formatBytes } from "../../components/admin/ui";
import { auditLabel } from "./auditLabels";

const shortcuts = [
  { to: "/admin/members", title: "Mời thành viên", hint: "Thêm người vào không gian làm việc" },
  { to: "/admin/products", title: "Bật/tắt sản phẩm", hint: "Tin nhắn, Tài liệu, Bảng dữ liệu, Cuộc họp…" },
  { to: "/admin/security", title: "Chính sách bảo mật", hint: "Tên miền được mời, phiên đăng nhập" },
  { to: "/admin/audit", title: "Nhật ký kiểm toán", hint: "Ai đã làm gì, khi nào" },
];

export function OverviewPage() {
  const { data, isLoading, error } = useOverview();
  const id = useActiveWorkspace((s) => s.id);
  const ws = useWorkspaces().data?.find((w) => w.id === id);
  const s = data?.stats;

  return (
    <div className="enter space-y-5">
      <PageHeader title={ws?.name ?? "Tổng quan"} description="Tổng quan tổ chức và hoạt động 7 ngày gần nhất" />
      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {isLoading && <SkeletonRows n={3} />}
      {s && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Thành viên hoạt động" value={s.members_active} hint={`${s.admins} quản trị · ${s.guests} khách`} />
            <StatCard label="Lời mời đang chờ" value={s.invites_pending} hint={s.members_suspended ? `${s.members_suspended} bị tạm khoá` : undefined} />
            <StatCard label="Phòng ban" value={s.departments} />
            <StatCard label="Dung lượng tệp" value={formatBytes(s.storage_bytes)} hint={`${s.files} tệp`} />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Tin nhắn · 7 ngày" value={s.messages_7d} />
            <StatCard label="Trang tài liệu mới · 7 ngày" value={s.docs_7d} />
            <StatCard label="Bản ghi Base mới · 7 ngày" value={s.records_7d} />
            <StatCard label="Cuộc họp · 7 ngày" value={s.meetings_7d} />
          </div>
        </>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Section title="Lối tắt">
          <div className="enter grid grid-cols-1 gap-2">
            {shortcuts.map((x) => (
              <Link key={x.to} to={x.to} className="touch-target-row block rounded-lg border border-slate-200 px-3 py-2.5 transition-colors motion-reduce:transition-none hover:bg-slate-50">
                <div className="text-sm font-medium text-slate-800">{x.title}</div>
                <div className="text-xs text-slate-500">{x.hint}</div>
              </Link>
            ))}
          </div>
        </Section>
        <Section title="Hoạt động gần đây" actions={<Link to="/admin/audit" className="inline-flex min-h-[44px] items-center text-xs font-medium text-slate-600 hover:text-slate-900 md:min-h-0">Xem tất cả</Link>}>
          {data?.recent_audit.length === 0 && <p className="text-xs text-slate-400">Chưa có sự kiện.</p>}
          <ul className="enter divide-y divide-slate-100">
            {data?.recent_audit.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm text-slate-800">{auditLabel(e.action)}</div>
                  <div className="truncate text-xs text-slate-500">{e.actor_name || "Hệ thống"}</div>
                </div>
                <time className="shrink-0 text-[11px] text-slate-400">{fmtDateTime(e.created_at)}</time>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}
