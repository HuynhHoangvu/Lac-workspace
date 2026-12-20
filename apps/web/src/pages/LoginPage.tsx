import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../lib/api";
import { useLogin, useProviders } from "../lib/auth";

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080";

export function EyeIcon({ open }: { open: boolean }) {
  return open ? (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10.6 6.1A10.6 10.6 0 0 1 12 6c6 0 9.5 6 9.5 6a14.2 14.2 0 0 1-2.1 2.8M6.4 6.4C3.9 8.1 2.5 12 2.5 12s3.5 6 9.5 6c1.5 0 2.8-.4 4-1"/></svg>
  );
}

export function GoogleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285f4" d="M21.4 12.2c0-.7-.1-1.4-.2-2H12v3.7h5.3a4.5 4.5 0 0 1-2 3v2.5h3.2c1.9-1.8 2.9-4.3 2.9-7.2Z"/><path fill="#34a853" d="M12 21.8c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2H3.1v2.6a10 10 0 0 0 8.9 5.5Z"/><path fill="#fbbc05" d="M6.4 13.7A6 6 0 0 1 6.1 12c0-.6.1-1.2.3-1.7V7.7H3.1A10 10 0 0 0 2.1 12c0 1.6.4 3 1 4.3l3.3-2.6Z"/><path fill="#ea4335" d="M12 6.1c1.5 0 2.9.5 3.9 1.5l2.8-2.8A9.5 9.5 0 0 0 12 2.2a10 10 0 0 0-8.9 5.5l3.3 2.6C7.2 7.9 9.4 6.1 12 6.1Z"/></svg>;
}

export function LoginPage() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const wanted = sp.get("next") ?? "";
  const next = /^\/(?![/\\])/.test(wanted) ? wanted : "/"; // only paths inside this app
  const login = useLogin();
  const providers = useProviders();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [needOtp, setNeedOtp] = useState(false);
  const [otp, setOtp] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [err, setErr] = useState<string>();

  return (
    <main className="slate-login safe-x safe-bottom">
      <section className="slate-card" aria-labelledby="login-title">
        <header className="slate-hero">
          <div className="slate-brand">LẠC</div>
          <p>Kết nối để cùng tiến xa.</p>
        </header>
        <div className="slate-form-wrap">
          {!needOtp ? (
            <>
              <div className="slate-reveal slate-delay-1">
                <h1 id="login-title">Đăng nhập</h1>
                <p className="slate-welcome">Chào mừng trở lại. Vui lòng nhập thông tin của bạn.</p>
              </div>
              <form className="slate-form" onSubmit={(e) => {
                e.preventDefault();
                setErr(undefined);
                login.mutate({ email, password }, {
                  onSuccess: () => nav(next),
                  onError: (error) => {
                    if (error instanceof ApiError && error.status === 401 && error.fields?.otp === "required") {
                      setNeedOtp(true);
                      setOtp("");
                      setRecoveryMode(false);
                      setErr(undefined);
                      return;
                    }
                    setErr(error instanceof ApiError ? error.message : "Đã xảy ra lỗi");
                  },
                });
              }}>
                <label className="slate-reveal slate-delay-2">
                  <span>Email</span>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@congty.vn" autoComplete="email" required />
                </label>
                <label className="slate-reveal slate-delay-3">
                  <span>Mật khẩu</span>
                  <span className="slate-password">
                    <input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Nhập mật khẩu" autoComplete="current-password" required />
                    <button type="button" className="touch-target !right-0 !top-0 !h-[45px]" aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} onClick={() => setShowPassword((value) => !value)}><EyeIcon open={showPassword} /></button>
                  </span>
                </label>
                <div className="slate-options slate-reveal slate-delay-4 flex-wrap gap-2">
                  <label className="slate-remember touch-target-row md:min-h-0"><input type="checkbox" /><span>Ghi nhớ đăng nhập</span></label>
                  <Link to="/forgot-password" className="inline-flex min-h-[44px] items-center md:min-h-0">Quên mật khẩu?</Link>
                </div>
                {err && <p className="slate-error" role="alert">{err}</p>}
                <button className="slate-submit touch-target-row slate-reveal slate-delay-5" type="submit" disabled={login.isPending}>{login.isPending ? <span className="slate-spinner" /> : "Đăng nhập"}</button>
              </form>
              <div className="slate-after-form slate-reveal slate-delay-6">
                <div className="slate-divider"><span>hoặc tiếp tục với</span></div>
                <div className="slate-socials !grid-cols-1 sm:!grid-cols-2">
                  <a className={`slate-social-button touch-target-row${providers.data?.google ? "" : " is-disabled"}`} href={providers.data?.google ? `${API_BASE}/api/v1/auth/oauth/google` : undefined} aria-disabled={!providers.data?.google} title={providers.data?.google ? "Đăng nhập bằng Google" : "Chưa cấu hình đăng nhập Google"}><GoogleIcon /><span>Google</span></a>
                  {/* Hidden until Facebook OAuth credentials are configured */}
                  {providers.data?.facebook && (<a className={`slate-social-button touch-target-row facebook${providers.data?.facebook ? "" : " is-disabled"}`} href={providers.data?.facebook ? `${API_BASE}/api/v1/auth/oauth/facebook` : undefined} aria-disabled={!providers.data?.facebook} title={providers.data?.facebook ? "Đăng nhập bằng Facebook" : "Chưa cấu hình đăng nhập Facebook"}><b>f</b><span>Facebook</span></a>)}
                </div>
              </div>
              <p className="slate-signup slate-reveal slate-delay-7">Chưa có tài khoản? <Link to="/register" className="inline-flex min-h-[44px] items-center px-1 md:min-h-0">Đăng ký</Link></p>
            </>
          ) : (
            <div className="reveal">
              <h1 id="login-title">Xác thực hai lớp</h1>
              <p className="slate-welcome">
                {recoveryMode
                  ? `Nhập một mã khôi phục dự phòng cho ${email}.`
                  : `Nhập mã xác thực 6 số từ ứng dụng bảo mật cho ${email}.`}
              </p>
              <form className="slate-form" onSubmit={(e) => {
                e.preventDefault();
                setErr(undefined);
                const code = otp.trim();
                if (!code) {
                  setErr("Vui lòng nhập mã xác thực");
                  return;
                }
                login.mutate({ email, password, otp: code }, {
                  onSuccess: () => nav(next),
                  onError: (error) => {
                    if (error instanceof ApiError && error.fields?.otp === "invalid") {
                      setErr("Mã không đúng");
                      return;
                    }
                    if (error instanceof ApiError && error.status === 401 && error.fields?.otp === "required") {
                      setErr("Vui lòng nhập mã xác thực");
                      return;
                    }
                    setErr(error instanceof ApiError ? error.message : "Đã xảy ra lỗi");
                  },
                });
              }}>
                <label>
                  <span>{recoveryMode ? "Mã khôi phục" : "Mã xác thực (6 số)"}</span>
                  <input
                    className="input-mobile-safe font-mono tracking-widest"
                    type="text"
                    inputMode={recoveryMode ? "text" : "numeric"}
                    autoComplete={recoveryMode ? "off" : "one-time-code"}
                    maxLength={recoveryMode ? 32 : 6}
                    value={otp}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOtp(recoveryMode ? val : val.replace(/\D/g, "").slice(0, 6));
                    }}
                    placeholder={recoveryMode ? "Nhập mã khôi phục" : "000000"}
                    autoFocus
                    required
                  />
                </label>
                <div className="slate-options flex-wrap gap-2">
                  <button
                    type="button"
                    className="touch-target-row inline-flex items-center text-[11px] font-semibold text-[#111] hover:underline md:min-h-0"
                    onClick={() => {
                      setRecoveryMode((prev) => !prev);
                      setOtp("");
                      setErr(undefined);
                    }}
                  >
                    {recoveryMode ? "Dùng mã 6 số" : "Dùng mã khôi phục"}
                  </button>
                  <button
                    type="button"
                    className="touch-target-row inline-flex items-center text-[11px] font-medium text-[#666] hover:text-[#111] hover:underline md:min-h-0"
                    onClick={() => {
                      setNeedOtp(false);
                      setOtp("");
                      setRecoveryMode(false);
                      setErr(undefined);
                    }}
                  >
                    Quay lại đăng nhập
                  </button>
                </div>
                {err && <p className="slate-error" role="alert">{err}</p>}
                <button className="slate-submit touch-target-row" type="submit" disabled={login.isPending}>
                  {login.isPending ? <span className="slate-spinner" /> : "Xác nhận"}
                </button>
              </form>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="slate-login safe-x safe-bottom">
      <section className="slate-card slate-action-card">
        <header className="slate-hero">
          <div className="slate-brand">LẠC</div>
          <p>Kết nối để cùng tiến xa.</p>
        </header>
        <div className="slate-form-wrap slate-action-wrap">
          <div className="slate-reveal slate-delay-1">
            <h1>{title}</h1>
            <p className="slate-welcome">Không gian làm việc LẠC</p>
          </div>
          <div className="slate-action-content slate-reveal slate-delay-2">{children}</div>
        </div>
      </section>
    </main>
  );
}
