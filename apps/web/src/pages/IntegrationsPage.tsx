import { confirmDialog } from "../components/confirm";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError } from "../lib/api";
import {
  useApiKeys,
  useBots,
  useCreateApiKey,
  useCreateBot,
  useCreateWebhook,
  useDeleteWebhook,
  useDeliveries,
  useRevokeApiKey,
  useRevokeBot,
  useScopes,
  useWebhooks,
} from "../lib/integrations";

import { IconCheck, IconCopilot, IconPause, IconRadio } from "../components/Icons";

export function IntegrationsPage() {
  const [tab, setTab] = useState<"keys" | "bots" | "webhooks">("keys");

  return (
    <div className="h-full overflow-y-auto bg-slate-50/60 p-4 pb-10 safe-bottom-nav md:p-8">
      <div className="enter mx-auto max-w-4xl space-y-6">
        <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Nền tảng mở & Tích hợp</p>
          <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-slate-950">Ứng dụng & Tích hợp (Open Platform)</h1>
          <p className="mt-1 text-xs text-slate-500">
            Quản lý mã truy cập API, tài khoản Bot tự động và Webhook phục vụ kết nối hệ thống ngoài hoặc Anthropic MCP Agents.
          </p>

          <div className="no-scrollbar mt-5 flex w-full sm:w-fit gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              className={`touch-target-row md:min-h-0 shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 md:py-1.5 text-xs font-semibold transition-all ${
                tab === "keys" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
              onClick={() => setTab("keys")}
            >
              Khóa API (API Keys)
            </button>
            <button
              type="button"
              className={`touch-target-row md:min-h-0 shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 md:py-1.5 text-xs font-semibold transition-all ${
                tab === "bots" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
              onClick={() => setTab("bots")}
            >
              Tài khoản Bot
            </button>
            <button
              type="button"
              className={`touch-target-row md:min-h-0 shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 md:py-1.5 text-xs font-semibold transition-all ${
                tab === "webhooks" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
              onClick={() => setTab("webhooks")}
            >
              Webhooks
            </button>
          </div>
        </header>

        {tab === "keys" && <ApiKeys />}
        {tab === "bots" && <Bots />}
        {tab === "webhooks" && <Webhooks />}
      </div>
    </div>
  );
}

function ScopePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { data: scopes } = useScopes();
  return (
    <div>
      <span className="mb-1.5 block text-xs font-medium text-slate-700">Phạm vi quyền (Scopes):</span>
      <div className="flex flex-wrap gap-2">
        {scopes?.map((s) => {
          const checked = value.includes(s);
          return (
            <label
              key={s}
              className={`touch-target-row md:min-h-0 flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 md:py-1 text-xs transition-colors ${
                checked
                  ? "border-slate-900 bg-slate-900 text-white font-medium shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <input
                type="checkbox"
                className="hidden"
                checked={checked}
                onChange={(e) => onChange(e.target.checked ? [...value, s] : value.filter((x) => x !== s))}
              />
              <span>{s}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  const copy = () => {
    navigator.clipboard.writeText(value);
    toast.success("Đã sao chép mã bí mật vào bộ nhớ tạm");
  };

  return (
    <div className="mt-4 rounded-2xl border border-slate-900 bg-slate-950 p-4 text-white shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
          <IconCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{label} đã được tạo thành công</span>
        </p>
        <button
          type="button"
          onClick={copy}
          className="touch-target-row md:min-h-0 rounded-full bg-white px-3 py-1.5 md:py-1 text-xs font-semibold text-slate-950 hover:bg-slate-100 active:scale-95 transition-all"
        >
          Sao chép mã
        </button>
      </div>
      <p className="mt-1 text-[11px] text-white/60">
        Hãy sao chép và lưu giữ mã này ngay bây giờ. Vì lý do bảo mật, mã bí mật sẽ không hiển thị lại sau khi bạn đóng trang này.
      </p>
      <code className="mt-2 block break-all rounded-xl bg-white/10 p-2.5 font-mono text-xs text-white">
        {value}
      </code>
    </div>
  );
}

function ApiKeys() {
  const { data: keys, isLoading } = useApiKeys();
  const create = useCreateApiKey();
  const revoke = useRevokeApiKey();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [secret, setSecret] = useState<string>();
  const [err, setErr] = useState<string>();

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Tạo khóa API mới</h2>
        <p className="mt-0.5 text-xs text-slate-500">Khóa API dùng để xác thực các yêu cầu gửi tới REST API của Lạc.</p>

        <form
          className="mt-4 space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || scopes.length === 0) return;
            setErr(undefined);
            create.mutate(
              { name: name.trim(), scopes, role: "MEMBER" },
              {
                onSuccess: (r) => {
                  setSecret(r.secret);
                  setName("");
                  setScopes([]);
                  toast.success("Tạo khóa API thành công");
                },
                onError: (e) => setErr(e instanceof ApiError ? e.message : "Tạo thất bại"),
              },
            );
          }}
        >
          <input
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-800 outline-none transition-all focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
            placeholder="Tên khóa (ví dụ: Khóa đồng bộ dữ liệu, Khóa tích hợp CRM...)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <ScopePicker value={scopes} onChange={setScopes} />
          {err && <p className="text-xs font-medium text-slate-900">{err}</p>}
          <button
            type="submit"
            className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-50"
            disabled={!name.trim() || scopes.length === 0 || create.isPending}
          >
            Tạo khóa API
          </button>
        </form>
        {secret && <Secret label="Khóa API" value={secret} />}
      </div>

      <div className="border-t border-slate-100 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Danh sách khóa API đã cấp</h3>
        <div className="enter mt-3 divide-y divide-slate-100">
          {isLoading && (
            <div className="space-y-2 py-2">
              <div className="skeleton skeleton-row w-full" />
              <div className="skeleton skeleton-row w-full" />
            </div>
          )}
          {keys?.map((k) => (
            <div key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-900 break-words">{k.name}</span>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">{k.prefix}…</code>
                  {k.revoked_at ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                      Đã thu hồi
                    </span>
                  ) : (
                    <span className="rounded-full bg-black px-2 py-0.5 text-[10px] font-semibold text-white">
                      Hoạt động
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {k.scopes.map((s) => (
                    <span key={s} className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500 border border-slate-100">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
              {!k.revoked_at && (
                <button
                  type="button"
                  className="touch-target-row md:min-h-0 rounded-lg border border-slate-200 px-3 py-1.5 md:py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-black transition-colors"
                  onClick={async () => {
                    if (await confirmDialog({ title: `Thu hồi khóa API "${k.name}"?`, confirmLabel: "Thu hồi", danger: true })) {
                      revoke.mutate(k.id, { onSuccess: () => toast.success("Đã thu hồi khóa API") });
                    }
                  }}
                >
                  Thu hồi
                </button>
              )}
            </div>
          ))}
          {keys?.length === 0 && !isLoading && (
            <div className="py-6 text-center text-xs text-slate-400">Chưa có khóa API nào.</div>
          )}
        </div>
      </div>
    </section>
  );
}

function Bots() {
  const { data: bots, isLoading } = useBots();
  const create = useCreateBot();
  const revoke = useRevokeBot();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [token, setToken] = useState<string>();

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Tạo tài khoản Bot nội bộ</h2>
        <p className="mt-0.5 text-xs text-slate-500">Tài khoản Bot hoạt động như một thành viên tự động để gửi tin nhắn hoặc ghi nhận công việc.</p>

        <form
          className="mt-4 space-y-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || scopes.length === 0) return;
            create.mutate(
              { name: name.trim(), scopes },
              {
                onSuccess: (r) => {
                  setToken(r.token);
                  setName("");
                  setScopes([]);
                  toast.success("Tạo bot thành công");
                },
                onError: (e) => toast.error(e instanceof ApiError ? e.message : "Tạo thất bại"),
              },
            );
          }}
        >
          <input
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-800 outline-none transition-all focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
            placeholder="Tên Bot (ví dụ: Bot Thông báo tuyển dụng, Bot Nhắc lịch họp...)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <ScopePicker value={scopes} onChange={setScopes} />
          <button
            type="submit"
            className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-50"
            disabled={!name.trim() || scopes.length === 0 || create.isPending}
          >
            Tạo Bot
          </button>
        </form>
        {token && <Secret label="Bot Token" value={token} />}
      </div>

      <div className="border-t border-slate-100 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Danh sách Bot</h3>
        <div className="enter mt-3 divide-y divide-slate-100">
          {isLoading && (
            <div className="space-y-2 py-2">
              <div className="skeleton skeleton-row w-full" />
            </div>
          )}
          {bots?.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs text-white">
                    <IconCopilot className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-xs font-semibold text-slate-900 break-words">{b.name}</span>
                  {b.revoked_at ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                      Đã thu hồi
                    </span>
                  ) : (
                    <span className="rounded-full bg-black px-2 py-0.5 text-[10px] font-semibold text-white">
                      Hoạt động
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {b.scopes.map((s) => (
                    <span key={s} className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500 border border-slate-100">
                      {s}
                    </span>
                  ))}
                </div>
              </div>
              {!b.revoked_at && (
                <button
                  type="button"
                  className="touch-target-row md:min-h-0 rounded-lg border border-slate-200 px-3 py-1.5 md:py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-black transition-colors"
                  onClick={async () => {
                    if (await confirmDialog({ title: `Thu hồi quyền Bot "${b.name}"?`, confirmLabel: "Thu hồi", danger: true })) {
                      revoke.mutate(b.id, { onSuccess: () => toast.success("Đã thu hồi Bot") });
                    }
                  }}
                >
                  Thu hồi
                </button>
              )}
            </div>
          ))}
          {bots?.length === 0 && !isLoading && (
            <div className="py-6 text-center text-xs text-slate-400">Chưa có Bot nào.</div>
          )}
        </div>
      </div>
    </section>
  );
}

function Webhooks() {
  const { data: hooks, isLoading } = useWebhooks();
  const create = useCreateWebhook();
  const del = useDeleteWebhook();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState("message.created");
  const [open, setOpen] = useState<string>();

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-6">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Đăng ký Webhook gửi sự kiện</h2>
        <p className="mt-0.5 text-xs text-slate-500">Hệ thống sẽ gửi yêu cầu HTTP POST tới URL của bạn khi có sự kiện xảy ra.</p>

        <form
          className="mt-4 flex flex-col items-stretch sm:flex-row sm:flex-wrap sm:items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!url.trim()) return;
            create.mutate(
              { url: url.trim(), event_types: events.split(",").map((s) => s.trim()).filter(Boolean) },
              {
                onSuccess: () => {
                  setUrl("");
                  toast.success("Đã thêm Webhook mới");
                },
                onError: (e) => toast.error(e instanceof ApiError ? e.message : "Thêm thất bại"),
              },
            );
          }}
        >
          <input
            className="input-mobile-safe w-full min-w-0 sm:min-w-[240px] sm:flex-1 rounded-xl border border-slate-200 px-3 py-2 text-slate-800 outline-none transition-all focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
            placeholder="URL nhận Webhook (https://api.yourdomain.com/webhook)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <input
            className="input-mobile-safe w-full sm:w-64 rounded-xl border border-slate-200 px-3 py-2 text-slate-800 outline-none transition-all focus:border-slate-500 focus:ring-2 focus:ring-slate-100"
            placeholder="Loại sự kiện (phân tách dấu phẩy)"
            value={events}
            onChange={(e) => setEvents(e.target.value)}
          />
          <button
            type="submit"
            className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-slate-800 active:scale-95 disabled:opacity-50"
            disabled={!url.trim() || create.isPending}
          >
            Thêm Webhook
          </button>
        </form>
      </div>

      <div className="border-t border-slate-100 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Danh sách Webhooks</h3>
        <div className="enter mt-3 space-y-3">
          {isLoading && (
            <div className="space-y-2 py-2">
              <div className="skeleton skeleton-row w-full" />
            </div>
          )}
          {hooks?.map((h) => (
            <div key={h.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {h.status === "paused" ? <IconPause aria-label="Tạm dừng" role="img" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /> : <IconRadio aria-label="Đang chạy" role="img" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                    <span className="font-semibold text-xs text-slate-900 break-all">{h.url}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Sự kiện: {h.event_types.length ? h.event_types.join(", ") : "Tất cả sự kiện"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="touch-target-row md:min-h-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 md:py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    onClick={() => setOpen(open === h.id ? undefined : h.id)}
                  >
                    {open === h.id ? "Ẩn nhật ký" : "Nhật ký gửi"}
                  </button>
                  <button
                    type="button"
                    className="touch-target-row md:min-h-0 rounded-lg px-2.5 py-1.5 md:py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-black"
                    onClick={async () => {
                      if (await confirmDialog({ title: "Xoá Webhook này?", confirmLabel: "Xoá", danger: true })) {
                        del.mutate(h.id, { onSuccess: () => toast.success("Đã xoá Webhook") });
                      }
                    }}
                  >
                    Xoá
                  </button>
                </div>
              </div>
              <code className="mt-2 block break-all text-[10px] text-slate-400">Mã bí mật HMAC: {h.secret}</code>
              {open === h.id && <Deliveries webhookId={h.id} />}
            </div>
          ))}
          {hooks?.length === 0 && !isLoading && (
            <div className="py-6 text-center text-xs text-slate-400">Chưa có Webhook nào.</div>
          )}
        </div>
      </div>
    </section>
  );
}

function Deliveries({ webhookId }: { webhookId: string }) {
  const { data } = useDeliveries(webhookId);
  return (
    <div className="mt-3 wide:overflow-x-auto wide:rounded-xl wide:border wide:border-slate-200 wide:bg-white wide:p-2">
      <table className="table-cards w-full text-left text-xs">
        <thead>
          <tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400">
            <th className="py-1.5 px-2">Sự kiện</th>
            <th className="py-1.5 px-2">Trạng thái</th>
            <th className="py-1.5 px-2">Lần thử</th>
            <th className="py-1.5 px-2">Mã phản hồi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {data?.map((d) => (
            <tr key={d.id}>
              <td data-label="Sự kiện" className="py-1.5 px-2 font-medium text-slate-800">{d.event_type}</td>
              <td data-label="Trạng thái" className="py-1.5 px-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    d.status === "delivered"
                      ? "bg-black text-white"
                      : d.status === "failed"
                        ? "bg-slate-200 text-slate-800"
                        : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {d.status === "delivered" ? "Thành công" : d.status === "failed" ? "Thất bại" : d.status}
                </span>
              </td>
              <td data-label="Lần thử" className="py-1.5 px-2 text-slate-500">Lần {d.attempt}</td>
              <td data-label="Mã phản hồi" className="py-1.5 px-2 font-mono text-slate-500">{d.response_status ?? "—"}</td>
            </tr>
          ))}
          {data?.length === 0 && (
            <tr>
              <td colSpan={4} className="py-3 text-center text-slate-400">
                Chưa có lịch sử gửi nào.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
