import { useMemo, useState } from "react";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import {
  useAssignToDepartment,
  useCreateDepartment,
  useDeleteDepartment,
  useDepartmentMembers,
  useDepartments,
  useMembers,
  useRemoveFromDepartment,
  useSetDepartmentRole,
  type DeptRole,
  useUpdateDepartment,
  type Department,
} from "../../lib/workspaceAdmin";
import { usePrompt } from "../../components/PromptModal";
import { Button, EmptyState, PageHeader, SkeletonRows, errMsg, inputCls, useConfirm } from "../../components/admin/ui";
import { IconBuilding } from "../../components/Icons";

// The path a department's own children carry ("" root -> id, "a" -> "a/id").
const pathOf = (d: Department) => (d.path === "" ? d.id : `${d.path}/${d.id}`);
const depth = (d: Department) => (d.path === "" ? 0 : d.path.split("/").length);

export function AdminDepartmentsPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const { data: depts, isLoading, error } = useDepartments(wsId);
  const { data: members } = useMembers(wsId);
  const { data: links } = useDepartmentMembers(wsId);
  const create = useCreateDepartment(wsId);
  const update = useUpdateDepartment(wsId);
  const assign = useAssignToDepartment(wsId);
  const unassign = useRemoveFromDepartment(wsId);
  const del = useDeleteDepartment(wsId);
  const setRole = useSetDepartmentRole(wsId);
  const { ask, modal } = usePrompt();
  const { confirm, dialog } = useConfirm();

  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [err, setErr] = useState<string>();
  const [open, setOpen] = useState<string | null>(null);

  // Depth-first order so children render right under their parent.
  const ordered = useMemo(() => {
    const list = depts ?? [];
    const kids = new Map<string | null, Department[]>();
    list.forEach((d) => kids.set(d.parent_id, [...(kids.get(d.parent_id) ?? []), d]));
    const out: Department[] = [];
    const walk = (p: string | null) =>
      (kids.get(p) ?? []).sort((a, b) => a.name.localeCompare(b.name)).forEach((d) => {
        out.push(d);
        walk(d.id);
      });
    walk(null);
    return out;
  }, [depts]);

  const memberName = (uid: string) => members?.find((m) => m.user_id === uid)?.display_name ?? uid;
  const linksIn = (id: string) => (links ?? []).filter((l) => l.department_id === id);
  const peopleIn = (id: string) => linksIn(id).map((l) => l.user_id);
  const headOf = (id: string) => linksIn(id).filter((l) => l.role === "HEAD").map((l) => memberName(l.user_id)).join(", ");
  const hasChildren = (id: string) => (depts ?? []).some((d) => d.parent_id === id);
  const onErr = { onError: (e: unknown) => setErr(errMsg(e)), onSuccess: () => setErr(undefined) };

  return (
    <div className="enter">
      {modal}
      {dialog}
      <PageHeader title="Phòng ban" description="Cây tổ chức. Đơn từ của nhân viên tự chuyển tới trưởng, phó phòng; phòng không có thì lên phòng cấp trên, cuối cùng là quản trị viên." />

      <form
        className="mb-5 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-end sm:gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { name, parent_id: parent || null },
            { onSuccess: () => { setName(""); setErr(undefined); }, onError: (e) => setErr(errMsg(e)) },
          );
        }}
      >
        <label className="w-full sm:min-w-[200px] sm:flex-1">
          <span className="mb-1 block text-xs font-medium text-slate-600">Phòng ban mới</span>
          <input className={inputCls} required value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Kinh doanh" />
        </label>
        <label className="w-full sm:w-auto">
          <span className="mb-1 block text-xs font-medium text-slate-600">Thuộc</span>
          <select className={inputCls} value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">— Cấp cao nhất —</option>
            {ordered.map((d) => (
              <option key={d.id} value={d.id}>{"— ".repeat(depth(d))}{d.name}</option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="primary" className="w-full sm:w-auto md:h-9" disabled={create.isPending}>Thêm</Button>
      </form>

      {err && <p className="mb-2 text-xs text-red-600">{err}</p>}
      {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}

      <div className="rounded-xl border border-slate-200 bg-white">
        {isLoading && <SkeletonRows />}
        {depts?.length === 0 && <EmptyState icon={<IconBuilding width={40} height={40} />} title="Chưa có phòng ban" hint="Tạo phòng ban đầu tiên bằng biểu mẫu phía trên." />}
        <ul className="enter">
          {ordered.map((d) => {
            const people = peopleIn(d.id);
            const expanded = open === d.id;
            const indent = Math.min(depth(d), 4) * 16;
            return (
              <li key={d.id} className="border-b border-slate-100 last:border-0">
                <div className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:flex-wrap sm:items-center" style={{ paddingLeft: 16 + indent }}>
                  <button type="button" className="touch-target-row flex min-w-0 flex-1 items-center gap-2 text-left md:min-h-0" onClick={() => setOpen(expanded ? null : d.id)} aria-expanded={expanded}>
                    <span className={`text-slate-400 transition-transform motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}>›</span>
                    <span className="truncate text-sm font-medium text-slate-800">{d.name}</span>
                    <span className="shrink-0 text-xs text-slate-400">{people.length} người</span>
                    {headOf(d.id) && <span className="hidden truncate text-xs text-slate-500 sm:inline">· Trưởng phòng: {headOf(d.id)}</span>}
                  </button>
                  <div className="flex w-full flex-wrap items-center gap-1.5 sm:ml-auto sm:w-auto">
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        const v = await ask({ title: "Đổi tên phòng ban", defaultValue: d.name });
                        if (v && v.trim() && v !== d.name) update.mutate({ deptId: d.id, name: v.trim() }, onErr);
                      }}
                    >
                      Đổi tên
                    </Button>
                    <select
                      className="input-mobile-safe w-0 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-xs sm:w-auto sm:flex-initial md:h-8"
                      value=""
                      aria-label={`Chuyển ${d.name}`}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v) update.mutate({ deptId: d.id, name: d.name, reparent: true, parent_id: v === "__root" ? null : v }, onErr);
                      }}
                    >
                      <option value="">Chuyển tới…</option>
                      {d.parent_id && <option value="__root">Cấp cao nhất</option>}
                      {ordered
                        .filter((x) => x.id !== d.id && x.id !== d.parent_id && !x.path.startsWith(pathOf(d)))
                        .map((x) => <option key={x.id} value={x.id}>Dưới {x.name}</option>)}
                    </select>
                    <Button
                      variant="ghostDanger"
                      disabled={hasChildren(d.id)}
                      title={hasChildren(d.id) ? "Hãy chuyển hoặc xoá phòng ban con trước" : undefined}
                      onClick={async () => {
                        if (await confirm({ title: `Xoá phòng ban “${d.name}”?`, body: "Thành viên không bị xoá khỏi không gian làm việc, chỉ bị gỡ khỏi phòng ban này.", confirmLabel: "Xoá", danger: true }))
                          del.mutate(d.id, onErr);
                      }}
                    >
                      Xoá
                    </Button>
                  </div>
                </div>
                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3" style={{ paddingLeft: 24 + indent }}>
                    <div className="flex flex-wrap gap-1.5">
                      {people.length === 0 && <span className="text-xs text-slate-400">Chưa có ai trong phòng ban này.</span>}
                      {linksIn(d.id).map(({ user_id: uid, role }) => (
                        <span key={uid} className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-slate-200 bg-white py-0.5 pl-3 pr-1 text-xs text-slate-700 md:min-h-0 md:pl-2.5">
                          {memberName(uid)}
                          <select
                            className="rounded border-0 bg-transparent py-0 pl-1 pr-5 text-xs text-slate-500 focus:ring-1"
                            value={role}
                            aria-label={`Vai trò của ${memberName(uid)} trong ${d.name}`}
                            onChange={(e) => setRole.mutate({ deptId: d.id, userId: uid, role: e.target.value as DeptRole }, onErr)}
                          >
                            <option value="MEMBER">Nhân viên</option>
                            <option value="DEPUTY">Phó phòng</option>
                            <option value="HEAD">Trưởng phòng</option>
                          </select>
                          <button
                            type="button"
                            className="touch-target flex items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 md:h-4 md:w-4 md:min-h-0 md:min-w-0"
                            aria-label={`Gỡ ${memberName(uid)}`}
                            onClick={() => unassign.mutate({ deptId: d.id, userId: uid }, onErr)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <select
                      className="input-mobile-safe mt-2 w-full rounded-md border border-slate-200 bg-white px-2 text-xs sm:w-auto md:h-8"
                      value=""
                      aria-label="Thêm người vào phòng ban"
                      onChange={(e) => e.target.value && assign.mutate({ deptId: d.id, userId: e.target.value }, onErr)}
                    >
                      <option value="">Thêm người…</option>
                      {members
                        ?.filter((m) => m.status === "active" && !people.includes(m.user_id))
                        .map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
                    </select>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
