import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../lib/api";
import { useLogin, useProviders, useRegister } from "../lib/auth";
import { API_BASE, EyeIcon, GoogleIcon } from "./LoginPage";

export function RegisterPage() {
  const nav = useNavigate();
  const register = useRegister();
  const login = useLogin();
  const providers = useProviders();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState<string>();
  const busy = register.isPending || login.isPending;

  return (
    <main className="slate-login safe-x safe-bottom">
      <section className="slate-card slate-register-card" aria-labelledby="register-title">
        <header className="slate-hero">
          <div className="slate-brand">LẠC</div>
          <p>Kết nối để cùng tiến xa.</p>
        </header>

        <div className="slate-form-wrap slate-register-wrap">
          <div className="slate-reveal slate-delay-1">
            <h1 id="register-title">Tạo tài khoản</h1>
            <p className="slate-welcome">Bắt đầu hành trình cùng LẠC.</p>
          </div>

          <form className="slate-form" onSubmit={(e) => {
            e.preventDefault();
            setErr(undefined);
            register.mutate({ name, email, password }, {
              onSuccess: () => login.mutate({ email, password }, {
                onSuccess: () => nav("/"),
                onError: () => nav("/login"),
              }),
              onError: (e) => setErr(e instanceof ApiError ? e.message : "Đã xảy ra lỗi"),
            });
          }}>
            <label className="slate-reveal slate-delay-2">
              <span>Họ và tên</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nhập họ và tên" autoComplete="name" required />
            </label>
            <label className="slate-reveal slate-delay-3">
              <span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@congty.vn" autoComplete="email" required />
            </label>
            <label className="slate-reveal slate-delay-4">
              <span>Mật khẩu</span>
              <span className="slate-password">
                <input type={showPassword ? "text" : "password"} value={password} minLength={8} onChange={(e) => setPassword(e.target.value)} placeholder="Ít nhất 8 ký tự" autoComplete="new-password" required />
                <button type="button" className="touch-target !right-0 !top-0 !h-[45px]" aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} onClick={() => setShowPassword((value) => !value)}><EyeIcon open={showPassword} /></button>
              </span>
            </label>
            {err && <p className="slate-error" role="alert">{err}</p>}
            <button className="slate-submit touch-target-row slate-reveal slate-delay-5" type="submit" disabled={busy}>{busy ? <span className="slate-spinner" /> : "Tạo tài khoản"}</button>
          </form>

          <div className="slate-after-form slate-reveal slate-delay-6">
            <div className="slate-divider"><span>hoặc đăng ký với</span></div>
            <div className="slate-socials !grid-cols-1 sm:!grid-cols-2">
              <a className={`slate-social-button touch-target-row${providers.data?.google ? "" : " is-disabled"}`} href={providers.data?.google ? `${API_BASE}/api/v1/auth/oauth/google` : undefined} aria-disabled={!providers.data?.google} title={providers.data?.google ? "Đăng ký bằng Google" : "Chưa cấu hình đăng ký Google"}><GoogleIcon /><span>Google</span></a>
              {/* Hidden until Facebook OAuth credentials are configured */}
              {providers.data?.facebook && (<a className={`slate-social-button touch-target-row facebook${providers.data?.facebook ? "" : " is-disabled"}`} href={providers.data?.facebook ? `${API_BASE}/api/v1/auth/oauth/facebook` : undefined} aria-disabled={!providers.data?.facebook} title={providers.data?.facebook ? "Đăng ký bằng Facebook" : "Chưa cấu hình đăng ký Facebook"}><b>f</b><span>Facebook</span></a>)}
            </div>
          </div>

          <p className="slate-signup slate-reveal slate-delay-7">Đã có tài khoản? <Link to="/login" className="inline-flex min-h-[44px] items-center px-1 md:min-h-0">Đăng nhập</Link></p>
        </div>
      </section>
    </main>
  );
}
