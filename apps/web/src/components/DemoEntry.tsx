import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../lib/api";
import { useEnterDemo, useProviders, type DemoRole } from "../lib/auth";

const ROLES: { role: DemoRole; label: string }[] = [
  { role: "owner", label: "Giám đốc" },
  { role: "lead", label: "Trưởng nhóm bán hàng" },
  { role: "seller", label: "Nhân viên bán hàng" },
  { role: "hr", label: "Nhân sự" },
];

/** Public demo only: one press opens the sample company as one of its people. */
export function DemoEntry() {
  const { data } = useProviders();
  const enter = useEnterDemo();
  const [err, setErr] = useState<string>();
  if (!data?.demo) return null;
  const title = "Xem thử ngay, không cần tài khoản:";
  return (
    <section aria-label={title} className="slate-reveal slate-delay-6 mt-4">
      <p className="mb-2 text-xs font-medium text-slate-600">{title}</p>
      <div className="grid grid-cols-2 gap-2">
        {ROLES.map(({ role, label }) => (
          <button
            key={role}
            type="button"
            disabled={enter.isPending || enter.isSuccess}
            onClick={() => {
              setErr(undefined);
              enter.mutate(role, { onError: (e) => setErr(e instanceof ApiError ? e.message : "Chưa vào được, hãy thử lại") });
            }}
            className="press min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 hover:border-black disabled:opacity-60"
          >
            {label}
          </button>
        ))}
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-red-600">{err}</p>}
    </section>
  );
}

/** For someone signed in who belongs to no workspace: every app would only answer with an error. */
export function NoWorkspace() {
  const { data } = useProviders();
  return (
    <div className="mx-auto w-full max-w-xl rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
      <p className="font-semibold text-slate-900">Bạn chưa thuộc không gian làm việc nào</p>
      {data?.demo && <p className="mt-1">Muốn xem công ty mẫu, hãy đăng xuất rồi chọn một vai ở trang đăng nhập.</p>}
      <p className="mt-3 flex flex-wrap items-center justify-between gap-2">
        Tạo không gian trống cho công ty bạn.
        <Link to="/onboarding" className="press touch-target-row inline-flex items-center rounded-lg bg-slate-900 px-3 text-xs font-medium text-white hover:bg-slate-800 md:h-8 md:min-h-0">Tạo không gian</Link>
      </p>
    </div>
  );
}
