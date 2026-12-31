import { useEffect, useState, type ReactNode } from "react";
import { IconDownload, IconShield } from "../components/Icons";
import { ListSkeleton, Modal } from "../components/motion";
import { ApiError } from "../lib/api";
import {
  useAuth,
  useMobileSessions,
  useRevokeMobileSession,
  useUpdateProfile,
} from "../lib/auth";
import { usePushDevices, useRevokePushDevice } from "../lib/notifications";
import {
  formatSecretGroups,
  useDisableTwoFA,
  useEnableTwoFA,
  useSetupTwoFA,
  useTwoFAStatus,
  type TwoFASetup,
} from "../lib/twofa";
import { toast } from "sonner";

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">
        {title}
        {hint && <span className="ml-2 text-xs font-normal text-slate-500">{hint}</span>}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function TwoFactorCard() {
  const { data: status, isLoading: statusLoading, isError: statusError, refetch } = useTwoFAStatus();
  const setup = useSetupTwoFA();
  const enable = useEnableTwoFA();
  const disable = useDisableTwoFA();

  const [setupData, setSetupData] = useState<TwoFASetup | null>(null);
  const [setupErr, setSetupErr] = useState<string>();
  const [enableCode, setEnableCode] = useState("");
  const [enableErr, setEnableErr] = useState<string>();
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableErr, setDisableErr] = useState<string>();

  const copyText = async (text: string, successTitle: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successTitle);
    } catch {
      toast.error("Không thể sao chép vào bộ nhớ tạm");
    }
  };

  const downloadRecoveryTxt = (codes: string[]) => {
    const content = [
      "LẠC — Mã khôi phục xác thực hai lớp (2FA)",
      "Mỗi mã chỉ sử dụng được một lần. Hãy lưu giữ ở nơi an toàn.",
      "",
      ...codes,
      "",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lac-ma-khoi-phuc-2fa.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("Đã tải tệp mã khôi phục");
  };

  const handleStartSetup = () => {
    setSetupErr(undefined);
    setEnableErr(undefined);
    setEnableCode("");
    setup.mutate(undefined, {
      onSuccess: (data) => {
        setSetupData(data);
        setRecoveryCodes(null);
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 501) {
          const msg = "Máy chủ chưa bật xác thực hai lớp";
          setSetupErr(msg);
          toast.error(msg);
          return;
        }
        const msg = error instanceof ApiError ? error.message : "Không thể khởi tạo xác thực hai lớp";
        setSetupErr(msg);
        toast.error(msg);
      },
    });
  };

  const handleEnableSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const code = enableCode.trim();
    if (code.length !== 6) {
      setEnableErr("Vui lòng nhập đủ 6 chữ số.");
      return;
    }
    setEnableErr(undefined);
    enable.mutate(code, {
      onSuccess: (res) => {
        setSetupData(null);
        setEnableCode("");
        setRecoveryCodes(res.recovery_codes);
        toast.success("Đã bật xác thực hai lớp");
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 422) {
          setEnableErr("Mã xác thực không đúng. Vui lòng kiểm tra lại.");
          return;
        }
        setEnableErr(error instanceof ApiError ? error.message : "Không thể kích hoạt xác thực hai lớp.");
      },
    });
  };

  const handleDisableSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setDisableErr(undefined);
    disable.mutate(
      { password: disablePassword, code: disableCode.trim() },
      {
        onSuccess: () => {
          setDisableOpen(false);
          setDisablePassword("");
          setDisableCode("");
          setRecoveryCodes(null);
          toast.success("Đã tắt xác thực hai lớp");
        },
        onError: (error) => {
          setDisableErr(error instanceof ApiError ? error.message : "Không thể tắt xác thực hai lớp.");
        },
      },
    );
  };

  return (
    <Card title="Xác thực hai lớp">
      {statusLoading ? (
        <ListSkeleton rows={1} showAvatar={false} lines={2} />
      ) : statusError || !status ? (
        <div className="flex flex-col gap-3 rounded-xl border border-black/10 bg-neutral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-neutral-600">Không thể tải trạng thái xác thực hai lớp.</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="touch-target-row rounded-lg border border-black/15 bg-white px-3 py-2 text-xs font-medium text-black hover:bg-neutral-100 md:min-h-0"
          >
            Thử lại
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-black sm:flex">
                <IconShield className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {status.enabled ? (
                    <span className="inline-flex items-center rounded-full bg-black px-2.5 py-0.5 text-[11px] font-semibold text-white">
                      Đang bật
                    </span>
                  ) : !status.available ? (
                    <span className="inline-flex items-center rounded-full border border-black/15 bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
                      Chưa khả dụng
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-black/15 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-700">
                      Đang tắt
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-neutral-600">
                  {status.enabled
                    ? "Mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng xác thực."
                    : !status.available
                      ? "Máy chủ chưa bật xác thực hai lớp."
                      : "Bật để mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng xác thực."}
                </p>
              </div>
            </div>

            {!setupData && !recoveryCodes && (
              <div className="shrink-0">
                {status.enabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDisableErr(undefined);
                      setDisablePassword("");
                      setDisableCode("");
                      setDisableOpen(true);
                    }}
                    className="touch-target-row w-full rounded-lg border border-black/20 bg-white px-4 py-2 text-xs font-semibold text-black transition-colors hover:bg-neutral-100 sm:w-auto md:min-h-0"
                  >
                    Tắt
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!status.available || setup.isPending}
                    onClick={handleStartSetup}
                    className="touch-target-row w-full rounded-lg bg-black px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto md:min-h-0"
                  >
                    {setup.isPending ? "Đang khởi tạo…" : "Bật"}
                  </button>
                )}
              </div>
            )}
          </div>

          {setupErr && (
            <p role="alert" className="rounded-lg border border-black/15 bg-neutral-100 px-3 py-2 text-xs font-medium text-black">
              {setupErr}
            </p>
          )}

          {setupData && !recoveryCodes && (
            <div className="reveal space-y-4 rounded-xl border border-black/15 bg-white p-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-black">
                  1. Nhập khóa bí mật vào ứng dụng xác thực
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <code className="flex-1 select-all break-all rounded-lg border border-black/10 bg-neutral-50 px-3 py-2.5 font-mono text-sm font-semibold tracking-wider text-black">
                    {formatSecretGroups(setupData.secret)}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(setupData.secret, "Đã sao chép khóa bí mật")}
                    className="touch-target-row shrink-0 rounded-lg border border-black/15 bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-50 md:min-h-0"
                  >
                    Sao chép khóa
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-neutral-600">Đường dẫn otpauth</p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <a
                    href={setupData.otpauth_url}
                    className="min-w-0 flex-1 break-all rounded-lg border border-black/10 bg-neutral-50 px-3 py-2 font-mono text-[11px] text-neutral-700 underline decoration-neutral-300 hover:text-black"
                  >
                    {setupData.otpauth_url}
                  </a>
                  <button
                    type="button"
                    onClick={() => copyText(setupData.otpauth_url, "Đã sao chép đường dẫn otpauth")}
                    className="touch-target-row shrink-0 rounded-lg border border-black/15 bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-50 md:min-h-0"
                  >
                    Sao chép liên kết
                  </button>
                </div>
              </div>

              <form onSubmit={handleEnableSubmit} className="space-y-3 border-t border-black/10 pt-4">
                <label className="block">
                  <span className="block text-xs font-semibold text-black">
                    2. Nhập mã 6 số từ ứng dụng xác thực
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={enableCode}
                    onChange={(event) => setEnableCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                    className="input-mobile-safe mt-1.5 w-full rounded-lg border border-black/20 bg-white px-3 py-2 font-mono text-base tracking-[0.25em] text-black outline-none transition focus:border-black focus:ring-2 focus:ring-black/10 sm:max-w-[220px]"
                    required
                  />
                </label>
                {enableErr && (
                  <p role="alert" className="rounded-lg border border-black/15 bg-neutral-100 px-3 py-2 text-xs font-medium text-black">
                    {enableErr}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={enableCode.trim().length !== 6 || enable.isPending}
                    className="touch-target-row w-full rounded-lg bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto md:min-h-0"
                  >
                    {enable.isPending ? "Đang xác nhận…" : "Xác nhận bật"}
                  </button>
                  <button
                    type="button"
                    disabled={enable.isPending}
                    onClick={() => {
                      setSetupData(null);
                      setEnableCode("");
                      setEnableErr(undefined);
                    }}
                    className="touch-target-row w-full rounded-lg border border-black/15 bg-white px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 sm:w-auto md:min-h-0"
                  >
                    Huỷ
                  </button>
                </div>
              </form>
            </div>
          )}

          {recoveryCodes && (
            <div className="reveal space-y-4 rounded-xl border border-black bg-white p-4">
              <div className="rounded-lg bg-black px-3.5 py-2.5 text-white">
                <p className="text-xs font-semibold">Lưu lại ngay, sẽ không hiện lại</p>
                <p className="mt-0.5 text-[11px] text-neutral-300">
                  Dùng các mã khôi phục dưới đây khi bạn không có quyền truy cập ứng dụng xác thực. Mỗi mã chỉ dùng được một lần.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {recoveryCodes.map((code) => (
                  <code
                    key={code}
                    className="select-all rounded-lg border border-black/15 bg-neutral-50 px-2.5 py-2 text-center font-mono text-xs font-semibold tracking-wider text-black"
                  >
                    {code}
                  </code>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(recoveryCodes.join("\n"), "Đã sao chép 8 mã khôi phục")}
                  className="touch-target-row w-full rounded-lg border border-black/20 bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-50 sm:w-auto md:min-h-0"
                >
                  Sao chép
                </button>
                <button
                  type="button"
                  onClick={() => downloadRecoveryTxt(recoveryCodes)}
                  className="touch-target-row inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-black/20 bg-white px-3.5 py-2 text-xs font-semibold text-black hover:bg-neutral-50 sm:w-auto md:min-h-0"
                >
                  <IconDownload className="h-4 w-4" />
                  <span>Tải .txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecoveryCodes(null)}
                  className="touch-target-row w-full rounded-lg bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 sm:ml-auto sm:w-auto md:min-h-0"
                >
                  Tôi đã lưu các mã này
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <Modal
        open={disableOpen}
        onClose={() => {
          if (!disable.isPending) {
            setDisableOpen(false);
            setDisableErr(undefined);
          }
        }}
        title="Tắt xác thực hai lớp"
        description="Nhập mật khẩu và mã xác thực 6 số (hoặc mã khôi phục) để tắt bảo vệ 2FA."
        footer={
          <>
            <button
              type="button"
              disabled={disable.isPending}
              onClick={() => {
                setDisableOpen(false);
                setDisableErr(undefined);
              }}
              className="touch-target-row rounded-lg border border-black/15 bg-white px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 md:min-h-0"
            >
              Huỷ
            </button>
            <button
              type="submit"
              form="disable-2fa-form"
              disabled={!disablePassword || !disableCode.trim() || disable.isPending}
              className="touch-target-row rounded-lg bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-45 md:min-h-0"
            >
              {disable.isPending ? "Đang xử lý…" : "Xác nhận tắt"}
            </button>
          </>
        }
      >
        <form id="disable-2fa-form" onSubmit={handleDisableSubmit} className="space-y-3.5">
          <label className="block">
            <span className="block text-xs font-medium text-neutral-700">Mật khẩu hiện tại</span>
            <input
              type="password"
              autoComplete="current-password"
              value={disablePassword}
              onChange={(event) => setDisablePassword(event.target.value)}
              placeholder="Nhập mật khẩu"
              className="input-mobile-safe mt-1.5 w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-black outline-none focus:border-black focus:ring-2 focus:ring-black/10"
              required
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-neutral-700">Mã xác thực hoặc mã khôi phục</span>
            <input
              type="text"
              autoComplete="one-time-code"
              value={disableCode}
              onChange={(event) => setDisableCode(event.target.value)}
              placeholder="Mã 6 số hoặc mã khôi phục"
              className="input-mobile-safe mt-1.5 w-full rounded-lg border border-black/20 bg-white px-3 py-2 font-mono text-sm text-black outline-none focus:border-black focus:ring-2 focus:ring-black/10"
              required
            />
          </label>
          {disableErr && (
            <p role="alert" className="rounded-lg border border-black/15 bg-neutral-100 px-3 py-2 text-xs font-medium text-black">
              {disableErr}
            </p>
          )}
        </form>
      </Modal>
    </Card>
  );
}

export function AccountPage() {
  const { me } = useAuth();
  const updateProfile = useUpdateProfile();
  const { data: sessions, isLoading: sessionsLoading } = useMobileSessions();
  const revokeSession = useRevokeMobileSession();
  const { data: devices, isLoading: devicesLoading } = usePushDevices();
  const revokeDevice = useRevokePushDevice();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    if (!me) return;
    setName(me.display_name);
    setAvatar(me.avatar_url ?? "");
  }, [me]);

  const activeSessions = sessions?.filter((session) => !session.revoked_at) ?? [];
  const activeDevices = devices?.filter((device) => !device.revoked_at) ?? [];

  return (
    <div className="h-full overflow-y-auto bg-slate-50 safe-bottom safe-bottom-nav">
      <div className="enter mx-auto max-w-4xl space-y-3 p-3 md:p-4">
        <h1 className="px-1 text-lg font-semibold tracking-tight text-slate-950">Hồ sơ & thiết bị</h1>

        <Card title="Hồ sơ" hint={me?.email}>
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 text-xl font-semibold text-white">
              {avatar ? <img className="h-full w-full object-cover" src={avatar} alt="Ảnh đại diện" /> : (name || me?.email || "L").slice(0, 1).toUpperCase()}
            </div>
            <form
              className="grid min-w-0 flex-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                setMessage(undefined);
                updateProfile.mutate(
                  { name: name.trim(), avatar_url: avatar.trim() || null },
                  {
                    onSuccess: () => setMessage("Đã lưu hồ sơ."),
                    onError: (error) => setMessage(error instanceof ApiError ? error.message : "Không thể lưu hồ sơ."),
                  },
                );
              }}
            >
              <label className="block text-xs font-medium text-slate-600">
                Tên hiển thị
                <input className="input-mobile-safe mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Liên kết ảnh đại diện
                <input className="input-mobile-safe mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-100" type="url" placeholder="https://..." value={avatar} onChange={(event) => setAvatar(event.target.value)} />
              </label>
                <button type="submit" disabled={!name.trim() || updateProfile.isPending} className="touch-target-row rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50 md:h-[38px] md:min-h-0">
                  {updateProfile.isPending ? "Đang lưu…" : "Lưu thay đổi"}
                </button>
                {message && <p role="status" className="text-xs font-medium text-slate-700 md:col-span-3">{message}</p>}
            </form>
          </div>
        </Card>

        <TwoFactorCard />

        <Card title="Thiết bị">
          <DeviceList title="Đăng nhập bằng ứng dụng điện thoại" loading={sessionsLoading} empty="Chưa có điện thoại nào đăng nhập.">
            {activeSessions.map((s) => (
              <DeviceRow
                key={s.id}
                name={s.device_label || "Thiết bị di động"}
                sub={`Đăng nhập ${formatDate(s.created_at)}, hết hạn ${formatDate(s.refresh_expires_at)}`}
                action="Đăng xuất"
                busy={revokeSession.isPending}
                onAction={() => revokeSession.mutate(s.id)}
              />
            ))}
          </DeviceList>
          <DeviceList title="Nhận thông báo" loading={devicesLoading} empty="Chưa có thiết bị nào. Bật ở nút chuông, mục Cài đặt.">
            {activeDevices.map((d) => (
              <DeviceRow
                key={d.id}
                name={d.device_label || "Thiết bị không tên"}
                sub={`Hoạt động ${formatDate(d.last_seen_at)}`}
                action="Gỡ"
                busy={revokeDevice.isPending}
                onAction={() => revokeDevice.mutate(d.id)}
              />
            ))}
          </DeviceList>
        </Card>
      </div>
    </div>
  );
}

function DeviceList({ title, loading, empty, children }: { title: string; loading: boolean; empty: string; children: ReactNode[] }) {
  return (
    <div className="border-t border-slate-100 py-3 first:border-t-0 first:pt-0 last:pb-0">
      <h3 className="text-xs font-medium text-slate-600">{title}</h3>
      {loading ? <ListSkeleton rows={1} showAvatar={false} lines={1} /> : children.length ? <ul className="divide-y divide-slate-100">{children}</ul> : <p className="mt-1 text-sm text-slate-500">{empty}</p>}
    </div>
  );
}

function DeviceRow({ name, sub, action, busy, onAction }: { name: string; sub: string; action: string; busy: boolean; onAction: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-slate-900">{name}</span>
        <span className="block text-xs text-slate-500">{sub}</span>
      </span>
      <button type="button" disabled={busy} onClick={onAction} aria-label={`${action} ${name}`} className="touch-target-row shrink-0 rounded-md px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 md:h-8 md:min-h-0">{action}</button>
    </li>
  );
}
