import { useMemo, useState } from "react";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useAuth } from "../../lib/auth";
import { useInvitationAction, useInvitations, useMemberAction, useMyRole } from "../../lib/admin";
import { useChangeRole, useInviteMember, useMembers, useRemoveMember, useSetHR, type Member, type Role } from "../../lib/workspaceAdmin";
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  SkeletonRows,
  TableShell,
  Tabs,
  errMsg,
  fmtDateTime,
  inputCls,
  selectCls,
  roleLabel,
  tdCls,
  thCls,
  useConfirm,
} from "../../components/admin/ui";
import { IconSearch, IconUsers } from "../../components/Icons";

const ROLES: Role[] = ["OWNER", "ADMIN", "MEMBER", "GUEST"];

const statusBadge = (s: string) =>
  s === "active" ? <Badge tone="good">Hoạt động</Badge>
  : s === "suspended" ? <Badge tone="warn">Tạm khoá</Badge>
  : s === "removed" ? <Badge>Đã xoá</Badge>
  : <Badge>{s}</Badge>;

export function AdminMembersPage() {
  const [tab, setTab] = useState<"members" | "invites">("members");
  const { data: invites } = useInvitations();
  const pending = invites?.filter((i) => i.status === "pending").length;
  return (
    <div className="enter">
      <PageHeader title="Thành viên" description="Mời, phân vai trò, tạm khoá hoặc xoá thành viên của không gian làm việc" />
      <InviteForm />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "members", label: "Thành viên" },
          { value: "invites", label: "Lời mời", count: pending },
        ]}
      />
      {tab === "members" ? <MemberTable /> : <InvitationTable />}
    </div>
  );
}

function InviteForm() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const invite = useInviteMember(wsId);
  const myRole = useMyRole();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<Role, "OWNER">>("MEMBER");
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState<string>();

  return (
    <form
      className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setErr(undefined);
        setOk(undefined);
        invite.mutate(
          { email, role },
          {
            onSuccess: () => {
              setOk(`Đã gửi lời mời tới ${email}`);
              setEmail("");
            },
            onError: (e) => setErr(errMsg(e)),
          },
        );
      }}
    >
      <label className="w-full sm:min-w-[220px] sm:flex-1">
        <span className="mb-1 block text-xs font-medium text-slate-600">Mời qua email</span>
        <input className={inputCls} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@congty.vn" />
      </label>
      <label className="w-full sm:w-auto">
        <span className="mb-1 block text-xs font-medium text-slate-600">Vai trò</span>
        <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value as Exclude<Role, "OWNER">)}>
          {myRole !== "MEMBER" && <option value="ADMIN">{roleLabel.ADMIN}</option>}
          <option value="MEMBER">{roleLabel.MEMBER}</option>
          <option value="GUEST">{roleLabel.GUEST}</option>
        </select>
      </label>
      <Button type="submit" variant="primary" className="w-full sm:w-auto md:h-9" disabled={invite.isPending}>
        {invite.isPending ? "Đang gửi…" : "Gửi lời mời"}
      </Button>
      {err && <p className="w-full text-xs text-red-600">{err}</p>}
      {ok && <p className="w-full text-xs text-emerald-700">{ok}</p>}
    </form>
  );
}

function MemberTable() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { me } = useAuth();
  const myRole = useMyRole();
  const { data: members, isLoading, error } = useMembers(wsId);
  const changeRole = useChangeRole(wsId);
  const setHR = useSetHR(wsId);
  const remove = useRemoveMember(wsId);
  const action = useMemberAction(wsId);
  const { confirm, dialog } = useConfirm();
  const [q, setQ] = useState("");
  const [roleF, setRoleF] = useState("");
  const [statusF, setStatusF] = useState("active,suspended");
  const [err, setErr] = useState<string>();

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (members ?? []).filter(
      (m) =>
        (!needle || m.display_name.toLowerCase().includes(needle) || m.email.toLowerCase().includes(needle)) &&
        (!roleF || m.role === roleF) &&
        (!statusF || statusF.split(",").includes(m.status)),
    );
  }, [members, q, roleF, statusF]);

  const onErr = { onError: (e: unknown) => setErr(errMsg(e)), onSuccess: () => setErr(undefined) };
  // Only an OWNER may manage another OWNER; nobody manages themselves here.
  const canManage = (m: Member) => m.user_id !== me?.id && (m.role !== "OWNER" || myRole === "OWNER");

  return (
    <>
      {dialog}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <div className="relative w-full sm:min-w-[200px] sm:flex-1">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input className={`${inputCls} pl-9`} placeholder="Tìm theo tên hoặc email" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className={`${selectCls} w-full sm:w-auto`} value={roleF} onChange={(e) => setRoleF(e.target.value)} aria-label="Lọc vai trò">
          <option value="">Mọi vai trò</option>
          {ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
        </select>
        <select className={`${selectCls} w-full sm:w-auto`} value={statusF} onChange={(e) => setStatusF(e.target.value)} aria-label="Lọc trạng thái">
          <option value="active,suspended">Hoạt động & tạm khoá</option>
          <option value="active">Đang hoạt động</option>
          <option value="suspended">Tạm khoá</option>
          <option value="removed">Đã xoá</option>
          <option value="">Tất cả</option>
        </select>
      </div>
      {err && <p className="mb-2 text-xs text-red-600">{err}</p>}
      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {isLoading ? (
        <SkeletonRows n={5} />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState icon={<IconUsers width={40} height={40} />} title="Không có thành viên phù hợp" />
        </div>
      ) : (
        <TableShell minWidth={720} cards>
          <thead className="border-b border-slate-200">
            <tr>
              <th className={thCls}>Thành viên</th>
              <th className={thCls}>Vai trò</th>
              <th className={thCls}>Trạng thái</th>
              <th className={thCls}>Tham gia</th>
              <th className={thCls}></th>
            </tr>
          </thead>
          <tbody className="enter">
            {rows.map((m) => {
              const manage = canManage(m) && m.status !== "removed";
              return (
                <tr key={m.user_id} className="border-b border-slate-100 last:border-0">
                  <td className={tdCls} data-label="Thành viên">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 break-words">
                        {m.display_name}
                        {m.user_id === me?.id && <span className="ml-1.5 text-xs font-normal text-slate-400">(bạn)</span>}
                      </div>
                      <div className="text-xs text-slate-500 break-all">{m.email}</div>
                    </div>
                  </td>
                  <td className={`${tdCls} text-xs`} data-label="Vai trò">
                    <select
                      className="input-mobile-safe rounded-md border border-slate-200 bg-white px-2 disabled:bg-slate-50 disabled:text-slate-500 md:h-8"
                      value={m.role}
                      disabled={!manage || m.status !== "active"}
                      aria-label={`Vai trò của ${m.display_name}`}
                      onChange={(e) => changeRole.mutate({ userId: m.user_id, role: e.target.value as Role }, onErr)}
                    >
                      {ROLES.filter((r) => r !== "OWNER" || myRole === "OWNER" || m.role === "OWNER").map((r) => (
                        <option key={r} value={r}>{roleLabel[r]}</option>
                      ))}
                    </select>
                    <label className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600" title="Xem và duyệt chấm công, đơn nghỉ của cả công ty. Không có quyền cài đặt.">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300"
                        checked={m.is_hr}
                        disabled={!manage || m.status !== "active"}
                        onChange={(e) => setHR.mutate({ userId: m.user_id, isHR: e.target.checked }, onErr)}
                      />
                      Nhân sự
                    </label>
                  </td>
                  <td className={tdCls} data-label="Trạng thái">{statusBadge(m.status)}</td>
                  <td className={`${tdCls} text-xs text-slate-500`} data-label="Tham gia">{m.joined_at ? new Date(m.joined_at).toLocaleDateString("vi-VN") : "—"}</td>
                  <td className={`${tdCls} text-right ${!manage ? "hidden wide:table-cell" : ""}`} data-label="">
                    {manage && (
                      <div className="flex flex-wrap justify-end gap-1 w-full md:w-auto">
                        {m.status === "active" ? (
                          <Button
                            variant="ghost"
                            onClick={async () => {
                              if (await confirm({ title: `Tạm khoá ${m.display_name}?`, body: "Người này sẽ không truy cập được không gian làm việc cho tới khi được mở khoá. Dữ liệu và vai trò được giữ nguyên.", confirmLabel: "Tạm khoá", danger: true }))
                                action.mutate({ userId: m.user_id, action: "suspend" }, onErr);
                            }}
                          >
                            Tạm khoá
                          </Button>
                        ) : (
                          <Button variant="ghost" onClick={() => action.mutate({ userId: m.user_id, action: "reactivate" }, onErr)}>
                            Mở khoá
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          onClick={async () => {
                            if (await confirm({ title: `Đăng xuất ${m.display_name} khỏi mọi thiết bị?`, body: "Mọi phiên web và di động của tài khoản này sẽ bị kết thúc (ở tất cả không gian làm việc).", confirmLabel: "Đăng xuất" }))
                              action.mutate({ userId: m.user_id, action: "sign-out" }, onErr);
                          }}
                        >
                          Đăng xuất
                        </Button>
                        <Button
                          variant="ghostDanger"
                          onClick={async () => {
                            if (await confirm({ title: `Xoá ${m.display_name} khỏi không gian làm việc?`, body: "Người này sẽ mất quyền truy cập. Có thể mời lại sau.", confirmLabel: "Xoá", danger: true }))
                              remove.mutate(m.user_id, onErr);
                          }}
                        >
                          Xoá
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </>
  );
}

function InvitationTable() {
  const { data, isLoading, error } = useInvitations();
  const act = useInvitationAction();
  const { confirm, dialog } = useConfirm();
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const rows = (data ?? []).filter((i) => show === "all" || i.status === "pending");

  const tone = { pending: "warn", accepted: "good", revoked: "neutral", expired: "bad" } as const;
  const label = { pending: "Đang chờ", accepted: "Đã chấp nhận", revoked: "Đã thu hồi", expired: "Hết hạn" };

  return (
    <>
      {dialog}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <select className={`${selectCls} w-full sm:w-auto`} value={show} onChange={(e) => setShow(e.target.value as "pending" | "all")} aria-label="Lọc lời mời">
          <option value="pending">Đang chờ</option>
          <option value="all">Tất cả lời mời</option>
        </select>
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      </div>
      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      {isLoading ? (
        <SkeletonRows />
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState title="Không có lời mời nào" hint="Lời mời mới sẽ xuất hiện ở đây." />
        </div>
      ) : (
        <TableShell minWidth={680} cards>
          <thead className="border-b border-slate-200">
            <tr>
              <th className={thCls}>Email</th>
              <th className={thCls}>Vai trò</th>
              <th className={thCls}>Trạng thái</th>
              <th className={thCls}>Người mời</th>
              <th className={thCls}>Hết hạn</th>
              <th className={thCls}></th>
            </tr>
          </thead>
          <tbody className="enter">
            {rows.map((i) => {
              const hasActions = i.status === "pending" || i.status === "expired";
              return (
                <tr key={i.id} className="border-b border-slate-100 last:border-0">
                  <td className={`${tdCls} font-medium text-slate-800`} data-label="Email">
                    <span className="min-w-0 break-all">{i.email}</span>
                  </td>
                  <td className={`${tdCls} text-xs`} data-label="Vai trò">{roleLabel[i.role]}</td>
                  <td className={tdCls} data-label="Trạng thái"><Badge tone={tone[i.status]}>{label[i.status]}</Badge></td>
                  <td className={`${tdCls} text-xs text-slate-500`} data-label="Người mời">{i.inviter_name}</td>
                  <td className={`${tdCls} text-xs text-slate-500`} data-label="Hết hạn">{fmtDateTime(i.expires_at)}</td>
                  <td className={`${tdCls} text-right ${!hasActions ? "hidden wide:table-cell" : ""}`} data-label="">
                    {hasActions && (
                      <div className="flex flex-wrap justify-end gap-1 w-full md:w-auto">
                        <Button
                          variant="ghost"
                          onClick={() =>
                            act.mutate(
                              { id: i.id, action: "resend" },
                              {
                                onSuccess: () => setMsg({ ok: true, text: `Đã gửi lại lời mời tới ${i.email}` }),
                                onError: (e) => setMsg({ ok: false, text: errMsg(e) }),
                              },
                            )
                          }
                        >
                          Gửi lại
                        </Button>
                        {i.status === "pending" && (
                          <Button
                            variant="ghostDanger"
                            onClick={async () => {
                              if (await confirm({ title: `Thu hồi lời mời gửi ${i.email}?`, body: "Liên kết mời sẽ không dùng được nữa.", confirmLabel: "Thu hồi", danger: true }))
                                act.mutate({ id: i.id, action: "revoke" }, { onError: (e) => setMsg({ ok: false, text: errMsg(e) }) });
                            }}
                          >
                            Thu hồi
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableShell>
      )}
    </>
  );
}
