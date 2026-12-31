import { useState } from "react";
import { toast } from "sonner";
import { Modal } from "./motion";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useDepartments, useMembers } from "../lib/workspaceAdmin";
import { LEVELS, atLeast, useAccess, useTreeAction, type Kind, type Level } from "../lib/doclib";

const levelLabel = (l: string) => LEVELS.find((x) => x.value === l)?.label ?? l;
const select =
  "input-mobile-safe rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 outline-none md:h-8";

/** Who can reach a folder, document or file: general access plus people and departments, 4 levels. */
export function ShareDialog({ kind, id, name, onClose }: { kind: Kind; id: string; name: string; onClose: () => void }) {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data, isLoading, isError, refetch } = useAccess(kind, id);
  const { data: members } = useMembers(ws);
  const { data: departments } = useDepartments(ws);
  const action = useTreeAction();
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState<Level>("view");
  const canManage = atLeast("manage", data?.my_access);

  const run = (path: string, method: string, body: unknown, done: string) =>
    action.mutate(
      { path: `/${kind}/${id}${path}`, method, body },
      { onSuccess: () => toast.success(done), onError: (e) => toast.error(e.message) },
    );
  const share = (subjectKey: string, lv: Level | "") => {
    const [subject_type, subject_id] = subjectKey.split(":");
    run("/access", "PUT", { subject_type, subject_id, level: lv }, lv ? "Đã chia sẻ" : "Đã gỡ quyền");
  };

  const direct = data?.grants.filter((g) => !g.from_id && g.effect === "allow") ?? [];
  const inherited = data?.grants.filter((g) => g.from_id && g.effect === "allow") ?? [];

  return (
    <Modal open onClose={onClose} title={`Chia sẻ "${name}"`} size="md">
      {isLoading && <div className="skeleton skeleton-row w-full" />}
      {isError && (
        <button type="button" onClick={() => refetch()} className="touch-target-row text-xs text-red-600 underline">
          Không tải được quyền. Thử lại
        </button>
      )}
      {data && (
        // Every choice here saves at once, so closing has nothing to warn about.
        <div onInput={(e) => e.stopPropagation()} className="flex flex-col gap-4 text-xs text-slate-700">
          <section className="flex flex-col gap-1.5">
            <h3 className="font-semibold text-slate-900">Quyền chung</h3>
            <select
              className={select}
              disabled={!canManage || action.isPending}
              value={data.visibility}
              onChange={(e) => run("/visibility", "PUT", { visibility: e.target.value }, "Đã đổi quyền chung")}
            >
              <option value="workspace">Cả công ty (theo vai trò: thành viên sửa, khách xem)</option>
              <option value="private">Giới hạn: chỉ người được chia sẻ</option>
            </select>
            {data.restricted_above && (
              <p className="text-slate-500">Một thư mục bên trên đang giới hạn, nên mục này cũng chỉ người được chia sẻ mới mở được.</p>
            )}
            <p className="text-slate-500">
              Chủ sở hữu: <span className="font-medium text-slate-800">{data.owner.name || "Không rõ"}</span>. Quản trị viên không tự mở được mục giới hạn.
            </p>
          </section>

          <section className="flex flex-col gap-1.5">
            <h3 className="font-semibold text-slate-900">Người và phòng ban</h3>
            {direct.length === 0 && <p className="text-slate-500">Chưa chia sẻ riêng cho ai.</p>}
            {direct.map((g) => (
              <div key={`${g.subject_type}:${g.subject_id}`} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  {g.name || g.subject_id}
                  {g.subject_type === "department" && <span className="text-slate-400"> (phòng ban)</span>}
                </span>
                {canManage && g.subject_type !== "role" ? (
                  <select
                    className={select}
                    value={g.level}
                    onChange={(e) => share(`${g.subject_type}:${g.subject_id}`, e.target.value as Level | "")}
                  >
                    {LEVELS.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                    <option value="">Gỡ quyền</option>
                  </select>
                ) : (
                  <span className="text-slate-500">{levelLabel(g.level)}</span>
                )}
              </div>
            ))}
            {inherited.map((g) => (
              <div key={`${g.from_id}:${g.subject_type}:${g.subject_id}`} className="flex items-center gap-2 text-slate-500">
                <span className="min-w-0 flex-1 truncate">
                  {g.name || g.subject_id} <span className="text-slate-400">từ "{g.from_name}"</span>
                </span>
                <span>{levelLabel(g.level)}</span>
              </div>
            ))}
          </section>

          {canManage && (
            <section className="flex flex-col gap-1.5">
              <h3 className="font-semibold text-slate-900">Thêm người</h3>
              <select className={select} value={subject} onChange={(e) => setSubject(e.target.value)}>
                <option value="">Chọn người hoặc phòng ban…</option>
                <optgroup label="Thành viên">
                  {members
                    ?.filter((m) => m.status === "active")
                    .map((m) => (
                      <option key={m.user_id} value={`user:${m.user_id}`}>
                        {m.display_name || m.email}
                      </option>
                    ))}
                </optgroup>
                {!!departments?.length && (
                  <optgroup label="Phòng ban">
                    {departments.map((d) => (
                      <option key={d.id} value={`department:${d.id}`}>
                        {d.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <div className="flex gap-2">
                <select className={`${select} flex-1`} value={level} onChange={(e) => setLevel(e.target.value as Level)}>
                  {LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!subject || action.isPending}
                  onClick={() => {
                    share(subject, level);
                    setSubject("");
                  }}
                  className="touch-target-row rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white disabled:opacity-40 md:min-h-0"
                >
                  Chia sẻ
                </button>
              </div>
              <p className="text-slate-500">Thư mục con và tài liệu bên trong nhận cùng quyền.</p>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
