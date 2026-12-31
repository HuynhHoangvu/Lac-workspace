import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateWorkspace, useWorkspaces } from "../lib/workspaces";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { ApiError } from "../lib/api";
import { plain } from "../lib/crmLogic";
import { NEEDS, productsFor } from "../lib/needs";
import { Field, SubmitButton } from "../components/Field";

/** The workspace address nobody types: the name without accents, plus a few letters to keep it unique. */
const slugOf = (name: string) =>
  `${plain(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 30).replace(/-+$/, "") || "cong-ty"}-${Math.random().toString(36).slice(2, 7).padEnd(5, "0")}`;

export function HomePage() {
  const navigate = useNavigate();
  const { data: workspaces } = useWorkspaces();
  const { set } = useActiveWorkspace();
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const [needs, setNeeds] = useState<string[]>([]);
  const [err, setErr] = useState<string>();
  const open = (id: string) => {
    set(id);
    navigate("/");
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 safe-bottom-nav">
      <div className="enter mx-auto max-w-2xl space-y-3 p-3 md:p-6">
        {!!workspaces?.length && (
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900">Không gian của bạn</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {workspaces.map((w) => (
                <button key={w.id} type="button" onClick={() => open(w.id)} className="press touch-target-row rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-900 hover:border-black md:h-9 md:min-h-0">
                  {w.name}
                </button>
              ))}
            </div>
          </section>
        )}

        <form
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault();
            setErr(undefined);
            if (!needs.length) return setErr("Chọn ít nhất một việc công ty cần làm.");
            create.mutate(
              { name: name.trim(), slug: slugOf(name), products: productsFor(needs) },
              { onSuccess: (w) => open(w.id), onError: (x) => setErr(x instanceof ApiError ? x.message : "Tạo không gian thất bại") },
            );
          }}
        >
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Tạo không gian cho công ty</h1>
          <Field label="Tên công ty" placeholder="Ví dụ: Công ty An Phát" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} pattern=".*\S.*" required />
          <fieldset>
            <legend className="text-sm font-medium text-gray-700">Công ty bạn cần làm gì?</legend>
            <p className="text-xs text-slate-500">Lạc chỉ mở ứng dụng cho những việc bạn chọn. Tin nhắn và thông báo chung luôn có sẵn.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {NEEDS.map((n) => (
                <label key={n.id} className="press flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 hover:border-slate-400 has-[:checked]:border-black has-[:checked]:bg-slate-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-slate-400">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 accent-black"
                    checked={needs.includes(n.id)}
                    onChange={(e) => {
                      setErr(undefined);
                      setNeeds((v) => (e.target.checked ? [...v, n.id] : v.filter((x) => x !== n.id)));
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                    <span className="block text-xs text-slate-500">{n.desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
          <SubmitButton loading={create.isPending}>Tạo không gian</SubmitButton>
          <p className="text-center text-xs text-slate-500">Cần thêm hoặc bớt sau này: Trang quản trị, mục ứng dụng.</p>
        </form>
      </div>
    </div>
  );
}
