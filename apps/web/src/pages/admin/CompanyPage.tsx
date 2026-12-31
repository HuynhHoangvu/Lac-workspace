import { useEffect, useState } from "react";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { useAdminSettings, useUpdateCompany, type Company } from "../../lib/admin";
import { useUpdateWorkspace, useWorkspaces } from "../../lib/workspaces";
import { Button, PageHeader, Section, SkeletonRows, errMsg, inputCls } from "../../components/admin/ui";

const sizes: Company["size"][] = ["", "1-10", "11-50", "51-200", "201-1000", "1000+"];

export function CompanyPage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const ws = useWorkspaces().data?.find((w) => w.id === wsId);
  const { data: settings } = useAdminSettings();
  const updateWs = useUpdateWorkspace(wsId);
  const updateCompany = useUpdateCompany();
  const [name, setName] = useState("");
  const [logo, setLogo] = useState("");
  const [company, setCompany] = useState<Company | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    if (ws && !name) {
      setName(ws.name);
      setLogo(ws.logo_url ?? "");
    }
  }, [ws, name]);
  useEffect(() => {
    if (settings && !company) setCompany(settings.company);
  }, [settings, company]);

  if (!ws || !company) return <SkeletonRows />;
  const set = <K extends keyof Company>(k: K, v: Company[K]) => setCompany({ ...company, [k]: v });
  const saving = updateWs.isPending || updateCompany.isPending;

  return (
    <form
      className="enter space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await updateWs.mutateAsync({ name: name.trim(), logo_url: logo.trim() || null });
          await updateCompany.mutateAsync(company);
          setMsg({ ok: true, text: "Đã lưu thông tin công ty." });
        } catch (e) {
          setMsg({ ok: false, text: errMsg(e) });
        }
      }}
    >
      <PageHeader
        title="Thông tin công ty"
        actions={<Button type="submit" variant="primary" className="w-full sm:w-auto" disabled={saving}>{saving ? "Đang lưu…" : "Lưu thay đổi"}</Button>}
      />
      {msg && <p className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}

      <Section title="Hiển thị" description="Tên và logo xuất hiện trong bộ chọn không gian làm việc.">
        <div className="flex flex-col items-start gap-4 sm:flex-row">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-lg font-bold text-slate-400">
            {logo ? <img src={logo} alt="" className="h-full w-full object-cover" /> : name.slice(0, 2).toUpperCase()}
          </div>
          <div className="grid w-full min-w-0 flex-1 gap-3">
            <label>
              <span className="mb-1 block text-xs font-medium text-slate-600">Tên hiển thị</span>
              <input className={inputCls} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-slate-600">Liên kết logo</span>
              <input className={inputCls} type="url" value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://…" />
            </label>
            <div className="text-xs text-slate-500">
              Mã định danh: <code className="text-slate-700 break-all">{ws.slug}</code>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Hồ sơ doanh nghiệp">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Tên pháp lý</span>
            <input className={inputCls} maxLength={200} value={company.legal_name} onChange={(e) => set("legal_name", e.target.value)} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Lĩnh vực</span>
            <input className={inputCls} maxLength={120} value={company.industry} onChange={(e) => set("industry", e.target.value)} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Quy mô</span>
            <select className={inputCls} value={company.size} onChange={(e) => set("size", e.target.value as Company["size"])}>
              {sizes.map((s) => <option key={s} value={s}>{s ? `${s} người` : "Chưa chọn"}</option>)}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-slate-600">Email liên hệ</span>
            <input className={inputCls} type="email" value={company.contact_email} onChange={(e) => set("contact_email", e.target.value)} />
          </label>
        </div>
      </Section>
    </form>
  );
}

export { BillingPage } from "./BillingPage";
