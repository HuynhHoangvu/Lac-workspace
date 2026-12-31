import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../lib/api";
import { useLogin, useProviders, useRegister } from "../lib/auth";
import { dropCurtain } from "../lib/curtain";
import { Turnstile } from "../components/Turnstile";
import { DemoEntry } from "../components/DemoEntry";
import { EyeIcon, SocialLogin, useIntroPlayed } from "./LoginPage";

export function RegisterPage() {
  const nav = useNavigate();
  const register = useRegister();
  const login = useLogin();
  const siteKey = useProviders().data?.turnstile_site_key;
  const played = useIntroPlayed();
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState<string>();
  const busy = register.isPending || login.isPending;

  return (
    <main className="slate-login safe-x safe-bottom">
      <section className={`slate-card slate-register-card${played ? " slate-played" : ""}`} aria-labelledby="register-title">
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
            register.mutate({ name, email, password, captcha: captcha || undefined }, {
              onSuccess: () => login.mutate({ email, password }, {
                onSuccess: async () => {
                  await dropCurtain();
                  nav("/", { replace: true });
                },
                onError: () => nav("/login"),
              }),
              onError: (e) => {
                setAttempt((n) => n + 1); // a Cloudflare token works once
                if (e instanceof ApiError && e.code === "CONFLICT") setErr("Email này đã có tài khoản. Hãy đăng nhập.");
                else setErr(e instanceof ApiError ? e.message : "Đã xảy ra lỗi");
              },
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
            {siteKey && <Turnstile siteKey={siteKey} attempt={attempt} onToken={setCaptcha} onFail={setErr} />}
            {err && <p className="slate-error" role="alert">{err}</p>}
            <button className="slate-submit touch-target-row slate-reveal slate-delay-5" type="submit" disabled={busy || (!!siteKey && !captcha)}>{busy ? <span className="slate-spinner" /> : "Tạo tài khoản"}</button>
          </form>

          <DemoEntry />
          <SocialLogin label="hoặc đăng ký với" />

          <p className="slate-signup slate-reveal slate-delay-7">Đã có tài khoản? <Link to="/login" className="inline-flex min-h-[44px] items-center px-1 md:min-h-0">Đăng nhập</Link></p>
        </div>
      </section>
    </main>
  );
}
