import { useEffect, useState } from "react";
import { useAdminSettings, useUpdateSecurity, type Security } from "../../lib/admin";
import { Button, PageHeader, Section, SkeletonRows, Toggle, errMsg, inputCls, selectCls } from "../../components/admin/ui";

export function SecurityPage() {
  const { data, isLoading, error } = useAdminSettings();
  const update = useUpdateSecurity();
  const [form, setForm] = useState<Security | null>(null);
  const [domains, setDomains] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    if (data && !form) {
      setForm(data.security);
      setDomains(data.security.invite_domains.join(", "));
    }
  }, [data, form]);

  if (error) return <p className="text-sm text-red-600">{errMsg(error)}</p>;
  if (isLoading || !form) return <SkeletonRows />;

  const set = <K extends keyof Security>(k: K, v: Security[K]) => setForm({ ...form, [k]: v });

  return (
    <form
      className="enter space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const invite_domains = domains.split(/[\s,;]+/).map((d) => d.trim()).filter(Boolean);
        update.mutate(
          { ...form, invite_domains },
          {
            onSuccess: (s) => {
              setForm(s.security);
              setDomains(s.security.invite_domains.join(", "));
              setMsg({ ok: true, text: "Đã lưu chính sách." });
            },
            onError: (e) => setMsg({ ok: false, text: errMsg(e) }),
          },
        );
      }}
    >
      <PageHeader
        title="Chính sách bảo mật"
        description="Áp dụng cho mọi thành viên của không gian làm việc này"
        actions={<Button type="submit" variant="primary" className="w-full sm:w-auto" disabled={update.isPending}>{update.isPending ? "Đang lưu…" : "Lưu thay đổi"}</Button>}
      />
      {msg && <p className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}

      <Section title="Đăng nhập" description="Buộc đăng nhập lại khi phiên quá cũ.">
        <label className="flex flex-wrap items-center gap-2 sm:gap-3">
          <span className="text-sm text-slate-700">Thời hạn phiên tối đa</span>
          <input
            type="number"
            min={0}
            max={8760}
            className={`${selectCls} w-full sm:w-28`}
            value={form.session_ttl_hours}
            onChange={(e) => set("session_ttl_hours", Math.max(0, Number(e.target.value) || 0))}
          />
          <span className="text-xs text-slate-500">giờ (0 = không giới hạn thêm)</span>
        </label>
      </Section>

      <Section title="Lời mời" description="Kiểm soát ai có thể được mời và ai được phép mời.">
        <label className="block">
          <span className="mb-1 block text-sm text-slate-700">Tên miền email được phép mời</span>
          <input className={inputCls} value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="congty.vn, chinhanh.congty.vn" />
          <span className="mt-1 block text-xs text-slate-500">Để trống để cho phép mọi tên miền. Phân cách bằng dấu phẩy.</span>
        </label>
        <div className="mt-4 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-slate-700">Thành viên được mời người khác</div>
            <div className="text-xs text-slate-500">Thành viên thường chỉ mời được vai trò Thành viên hoặc Khách.</div>
          </div>
          <Toggle label="Thành viên được mời" checked={form.members_can_invite} onChange={(v) => set("members_can_invite", v)} />
        </div>
      </Section>

      <Section title="Kênh trò chuyện">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-slate-700">Ai cũng được tạo kênh</div>
            <div className="text-xs text-slate-500">Tắt thì chỉ quản trị và trưởng phòng tạo được kênh. Nhóm trò chuyện thì ai cũng tạo được, trừ Khách.</div>
          </div>
          <Toggle label="Ai cũng được tạo kênh" checked={form.members_can_create_channels} onChange={(v) => set("members_can_create_channels", v)} />
        </div>
      </Section>

      <Section title="Khách">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-slate-700">Cho phép khách truy cập</div>
            <div className="text-xs text-slate-500">Tắt sẽ chặn ngay mọi tài khoản có vai trò Khách và không cho mời Khách mới.</div>
          </div>
          <Toggle label="Cho phép khách" checked={form.guest_allowed} onChange={(v) => set("guest_allowed", v)} />
        </div>
      </Section>

      <p className="text-xs text-slate-400">Xác thực 2 bước bắt buộc, SSO doanh nghiệp và danh sách IP được phép sẽ có ở giai đoạn sau.</p>
    </form>
  );
}
