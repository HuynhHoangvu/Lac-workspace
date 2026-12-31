import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError } from "../lib/api";
import { INTRO_KEY, useAuth, useLogin, useOAuthOtp, useProviders } from "../lib/auth";
import { dropCurtain } from "../lib/curtain";
import { Turnstile } from "../components/Turnstile";
import { DemoEntry } from "../components/DemoEntry";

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

/** True when the opening has already played in this tab. Read once, so it does not stop midway. */
export function useIntroPlayed() {
  const [played] = useState(() => sessionStorage.getItem(INTRO_KEY) === "1");
  useEffect(() => sessionStorage.setItem(INTRO_KEY, "1"), []);
  return played;
}

/** Google and Facebook buttons. Shows nothing until a provider is configured on the server. */
export function SocialLogin({ label, next = "/" }: { label: string; next?: string }) {
  const { data } = useProviders();
  if (!data?.google && !data?.facebook) return null;
  const go = (provider: string) => async () => {
    await dropCurtain();
    window.location.assign(`${API_BASE}/api/v1/auth/oauth/${provider}?next=${encodeURIComponent(next)}`);
  };
  return (
    <div className="slate-after-form slate-reveal slate-delay-6">
      <div className="slate-divider"><span>{label}</span></div>
      <div className="slate-socials !grid-cols-1 sm:!grid-cols-2 sm:has-[>:only-child]:!grid-cols-1">
        {data.google && <button type="button" className="slate-social-button touch-target-row" onClick={go("google")}><GoogleIcon /><span>Google</span></button>}
        {data.facebook && <button type="button" className="slate-social-button touch-target-row facebook" onClick={go("facebook")}><b>f</b><span>Facebook</span></button>}
      </div>
    </div>
  );
}

const OAUTH_ERRORS: Record<string, string> = {
  expired: "Lượt đăng nhập đã hết hạn, hãy bấm lại.",
  cancelled: "Bạn đã hủy đăng nhập.",
  unverified: "Email này đã có tài khoản. Hãy đăng nhập bằng mật khẩu.",
  blocked: "Tài khoản này đang bị khóa. Hãy liên hệ quản trị viên.",
  failed: "Chưa đăng nhập được, hãy thử lại hoặc dùng mật khẩu.",
};

export function LoginPage() {
  const nav = useNavigate();
  const { me } = useAuth();
  const [sp] = useSearchParams();
  const wanted = sp.get("next") ?? "";
  const next = /^\/(?![/\\])/.test(wanted) ? wanted : "/"; // only paths inside this app
  const ticket = sp.get("otp_ticket"); // back from Google, second factor still owed
  const oauthError = sp.get("oauth_error");
  const played = useIntroPlayed();
  const login = useLogin();
  const oauthOtp = useOAuthOtp();
  const siteKey = useProviders().data?.turnstile_site_key;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [needOtp, setNeedOtp] = useState(!!ticket);
  const [otp, setOtp] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [needCaptcha, setNeedCaptcha] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [err, setErr] = useState<string | undefined>(oauthError ? (OAUTH_ERRORS[oauthError] ?? OAUTH_ERRORS.failed) : undefined);
  const busy = login.isPending || oauthOtp.isPending;
  const who = email || "tài khoản của bạn";

  const enter = async () => {
    await dropCurtain();
    nav(next, { replace: true });
  };

  // Already signed in, and not in the middle of signing in here.
  if (me && login.isIdle && oauthOtp.isIdle) return <Navigate to={next} replace />;

  return (
    <main className="slate-login safe-x safe-bottom">
      <section className={`slate-card${played ? " slate-played" : ""}`} aria-labelledby="login-title">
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
                login.mutate({ email, password, remember, captcha: captcha || undefined }, {
                  onSuccess: enter,
                  onError: (error) => {
                    setAttempt((n) => n + 1); // a Cloudflare token works once
                    if (error instanceof ApiError && error.code === "CAPTCHA_REQUIRED") setNeedCaptcha(true);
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
                  <label className="slate-remember touch-target-row md:min-h-0"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /><span>Ghi nhớ đăng nhập</span></label>
                  <Link to="/forgot-password" className="inline-flex min-h-[44px] items-center md:min-h-0">Quên mật khẩu?</Link>
                </div>
                {needCaptcha && siteKey && <Turnstile siteKey={siteKey} attempt={attempt} onToken={setCaptcha} onFail={setErr} />}
                {err && <p className="slate-error" role="alert">{err}</p>}
                <button className="slate-submit touch-target-row slate-reveal slate-delay-5" type="submit" disabled={busy || (needCaptcha && !!siteKey && !captcha)}>{busy ? <span className="slate-spinner" /> : "Đăng nhập"}</button>
              </form>
              <DemoEntry />
              <SocialLogin label="hoặc tiếp tục với" next={next} />
              <p className="slate-signup slate-reveal slate-delay-7">Chưa có tài khoản? <Link to="/register" className="inline-flex min-h-[44px] items-center px-1 md:min-h-0">Đăng ký</Link></p>
            </>
          ) : (
            <div className="reveal">
              <h1 id="login-title">Xác thực hai lớp</h1>
              <p className="slate-welcome">
                {recoveryMode
                  ? `Nhập một mã khôi phục dự phòng cho ${who}.`
                  : `Nhập mã xác thực 6 số từ ứng dụng bảo mật cho ${who}.`}
              </p>
              <form className="slate-form" onSubmit={(e) => {
                e.preventDefault();
                setErr(undefined);
                const code = otp.trim();
                if (!code) {
                  setErr("Vui lòng nhập mã xác thực");
                  return;
                }
                const opts = {
                  onSuccess: enter,
                  onError: (error: Error) => {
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
                };
                if (ticket) oauthOtp.mutate({ ticket, otp: code }, opts);
                else login.mutate({ email, password, remember, otp: code }, opts);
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
                      if (ticket) nav("/login", { replace: true });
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
                <button className="slate-submit touch-target-row" type="submit" disabled={busy}>
                  {busy ? <span className="slate-spinner" /> : "Xác nhận"}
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
  const played = useIntroPlayed();
  return (
    <main className="slate-login safe-x safe-bottom">
      <section className={`slate-card slate-action-card${played ? " slate-played" : ""}`}>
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
