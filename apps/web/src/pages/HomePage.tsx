import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useCreateWorkspace, useWorkspaces } from "../lib/workspaces";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { ApiError } from "../lib/api";
import { Field, SubmitButton } from "../components/Field";
import { IconApps, IconChevronLeft } from "../components/Icons";

export function HomePage() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const { data: workspaces, isLoading, isError } = useWorkspaces();
  const { set } = useActiveWorkspace();
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [err, setErr] = useState<string>();

  return (
    <div className="h-full overflow-y-auto bg-slate-50/60 safe-bottom-nav">
      <div className="enter mx-auto max-w-2xl space-y-4 p-4 sm:space-y-6 md:p-8">
        <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Không gian làm việc</p>
          <h1 className="mt-1 break-words text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">
            Xin chào{me ? `, ${me.display_name}` : ""}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Chọn không gian làm việc để bắt đầu hoặc tạo một không gian mới cho nhóm của bạn.
          </p>
          {me && !me.email_verified && (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              Vui lòng kiểm tra hộp thư email để xác minh tài khoản của bạn.
            </div>
          )}
        </header>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-slate-900">Danh sách không gian làm việc</h2>
          <div className="mt-4 space-y-2.5">
            {isLoading && (
              <>
                <div className="skeleton skeleton-card h-14 w-full" />
                <div className="skeleton skeleton-card h-14 w-full" />
              </>
            )}
            {isError && <p className="text-xs text-red-600">Không thể tải danh sách không gian.</p>}
            {workspaces?.length === 0 && (
              <div className="reveal flex flex-col items-center gap-2 py-8 text-center">
                <IconApps className="h-10 w-10 text-slate-300" />
                <p className="text-sm font-medium text-slate-600">Chưa có không gian làm việc nào</p>
                <p className="text-xs text-slate-400">Hãy tạo không gian đầu tiên của bạn ở biểu mẫu bên dưới.</p>
              </div>
            )}
            {workspaces?.map((w, i) => (
              <button
                key={w.id}
                type="button"
                onClick={() => {
                  set(w.id);
                  navigate("/");
                }}
                className="reveal-item lift press touch-target-row flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-left transition-colors motion-reduce:transition-none hover:border-slate-400 hover:bg-slate-100/60"
                style={{ animationDelay: `${i * 45}ms` }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900">{w.name}</div>
                  <div className="truncate text-xs text-slate-400">/{w.slug}</div>
                </div>
                <IconChevronLeft className="h-4 w-4 shrink-0 rotate-180 text-slate-400" />
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-slate-900">Tạo không gian làm việc mới</h2>
          <p className="mt-0.5 text-xs text-slate-500">Mỗi không gian sẽ có bộ dữ liệu, kênh giao tiếp và tài liệu độc lập.</p>
          <form
            className="mt-4 space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              setErr(undefined);
              create.mutate(
                { name, slug },
                {
                  onSuccess: (newWs) => {
                    setName("");
                    setSlug("");
                    set(newWs.id);
                    navigate("/");
                  },
                  onError: (e) => setErr(e instanceof ApiError ? e.message : "Tạo không gian thất bại"),
                },
              );
            }}
          >
            <Field
              label="Tên không gian làm việc"
              placeholder="Ví dụ: Công ty Acme, Ban Điều Hành..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <Field
              label="Định danh đường dẫn (Slug)"
              placeholder="vi-du-acme"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              pattern="[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])"
              required
            />
            {err && <p className="text-xs text-red-600">{err}</p>}
            <SubmitButton loading={create.isPending}>Tạo không gian</SubmitButton>
          </form>
        </section>
      </div>
    </div>
  );
}
