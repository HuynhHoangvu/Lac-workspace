import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { AuthShell } from "./LoginPage";
import { Field } from "../components/Field";
import { Turnstile } from "../components/Turnstile";
import { useProviders } from "../lib/auth";

// GET /verify-email?token=…  — auto-submits once.
export function VerifyEmailPage() {
  const [sp] = useSearchParams();
  const token = sp.get("token") ?? "";
  const [state, setState] = useState<"working" | "ok" | "error">("working");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) {
      setState("error");
      return;
    }
    api("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) })
      .then(() => setState("ok"))
      .catch(() => setState("error"));
  }, [token]);

  return (
    <AuthShell title="Xác minh email">
      {state === "working" && (
        <p className="reveal flex items-center gap-2 text-sm text-gray-500">
          <span className="slate-spinner" style={{ borderTopColor: "#111", borderColor: "rgba(0,0,0,.15)" }} />
          Đang xác minh…
        </p>
      )}
      {state === "ok" && (
        <p className="reveal text-sm text-green-600">
          Email của bạn đã được xác minh. <Link className="text-brand-600 inline-flex min-h-[44px] items-center px-1 md:min-h-0" to="/">Tiếp tục</Link>
        </p>
      )}
      {state === "error" && (
        <p className="reveal text-sm text-red-600">Liên kết này không hợp lệ hoặc đã hết hạn.</p>
      )}
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const siteKey = useProviders().data?.turnstile_site_key;
  const [captcha, setCaptcha] = useState("");
  const [attempt, setAttempt] = useState(0);

  return (
    <AuthShell title="Đặt lại mật khẩu">
      {sent ? (
        <p className="reveal text-sm text-gray-600">
          Nếu email này tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi.
        </p>
      ) : (
        <form
          className="space-y-4 reveal"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setErr(undefined);
            api("/auth/password/forgot", {
              method: "POST",
              body: JSON.stringify({ email, captcha: captcha || undefined }),
            })
              .then(() => setSent(true))
              .catch((e) => {
                setAttempt((n) => n + 1);
                setErr(e instanceof ApiError ? e.message : "Đã xảy ra lỗi");
              })
              .finally(() => setBusy(false));
          }}
        >
          <div className="reveal reveal-1">
            <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {siteKey && <Turnstile siteKey={siteKey} attempt={attempt} onToken={setCaptcha} onFail={setErr} />}
          {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
          <div className="reveal reveal-2">
            <button
              type="submit"
              disabled={busy || (!!siteKey && !captcha)}
              className="touch-target-row flex w-full items-center justify-center px-4 py-2.5 text-sm font-semibold text-white transition-all motion-reduce:transition-none disabled:opacity-70"
            >
              {busy ? <span className="slate-spinner" /> : "Gửi liên kết đặt lại"}
            </button>
          </div>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-gray-500 reveal reveal-3">
        <Link to="/login" className="text-brand-600 inline-flex min-h-[44px] items-center px-2 md:min-h-0">
          Quay lại đăng nhập
        </Link>
      </p>
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const token = sp.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);

  return (
    <AuthShell title="Đặt mật khẩu mới">
      <form
        className="space-y-4 reveal"
        onSubmit={(e) => {
          e.preventDefault();
          setErr(undefined);
          setBusy(true);
          api("/auth/password/reset", {
            method: "POST",
            body: JSON.stringify({ token, password }),
          })
            .then(() => nav("/login"))
            .catch((e) => setErr(e instanceof ApiError ? e.message : "Thao tác thất bại"))
            .finally(() => setBusy(false));
        }}
      >
        <div className="reveal reveal-1">
          <Field
            label="Mật khẩu mới"
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        {err && <p className="reveal text-sm text-red-600" role="alert">{err}</p>}
        <div className="reveal reveal-2">
          <button
            type="submit"
            disabled={busy}
            className="touch-target-row flex w-full items-center justify-center px-4 py-2.5 text-sm font-semibold text-white transition-all motion-reduce:transition-none disabled:opacity-70"
          >
            {busy ? <span className="slate-spinner" /> : "Cập nhật mật khẩu"}
          </button>
        </div>
      </form>
    </AuthShell>
  );
}

// POST /invitations/:token/accept — requires an authenticated session.
export function AcceptInvitationPage() {
  const { token = "" } = useParams();
  const nav = useNavigate();
  const [state, setState] = useState<"working" | "error">("working");
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    api<{ workspace_id: string }>(`/invitations/${token}/accept`, { method: "POST" })
      .then(() => nav("/"))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) {
          nav(`/login?next=/invitations/${token}/accept`);
          return;
        }
        setState("error");
      });
  }, [token, nav]);

  return (
    <AuthShell title="Đang tham gia không gian làm việc">
      {state === "working" ? (
        <p className="reveal flex items-center gap-2 text-sm text-gray-500">
          <span className="slate-spinner" style={{ borderTopColor: "#111", borderColor: "rgba(0,0,0,.15)" }} />
          Vui lòng chờ giây lát…
        </p>
      ) : (
        <p className="reveal text-sm text-red-600">Lời mời này không hợp lệ hoặc đã hết hạn.</p>
      )}
    </AuthShell>
  );
}
