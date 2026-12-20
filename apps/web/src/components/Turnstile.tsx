import { useEffect, useRef } from "react";

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing")));
    s.onerror = () => reject(new Error("turnstile blocked"));
    document.head.append(s);
  }).catch((e) => {
    loading = null; // allow another try
    throw e;
  });
  return loading;
}

/** Cloudflare's robot check. A token works once: change `attempt` after each submit to get a new one. */
export function Turnstile({ siteKey, attempt, onToken, onFail }: {
  siteKey: string;
  attempt: number;
  onToken: (token: string) => void;
  onFail: (message: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef({ onToken, onFail });
  cb.current = { onToken, onFail };

  useEffect(() => {
    let id: string | undefined;
    let gone = false;
    cb.current.onToken("");
    const failed = () => cb.current.onFail("Không tải được bước kiểm tra của Cloudflare. Hãy tắt trình chặn quảng cáo hoặc tải lại trang.");
    loadTurnstile()
      .then((t) => {
        if (gone || !box.current) return;
        id = t.render(box.current, {
          sitekey: siteKey,
          language: "vi",
          theme: "light",
          size: "flexible",
          callback: (token: string) => cb.current.onToken(token),
          "expired-callback": () => cb.current.onToken(""),
          "error-callback": failed,
        });
      })
      .catch(failed);
    return () => {
      gone = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey, attempt]);

  return <div ref={box} className="min-h-[65px]" />;
}
