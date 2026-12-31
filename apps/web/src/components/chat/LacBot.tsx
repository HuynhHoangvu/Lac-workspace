// The assistant pinned on top of Messenger. It is a view of the person's own day, not a member of
// any conversation: it shows what waits, clocks in and out, and answers a few plain requests.
// Other questions go to the AI assistant when the workspace has one.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { create } from "zustand";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useFeatures } from "../../lib/admin";
import { useActiveWorkspace } from "../../lib/activeWorkspace";
import { hhmm } from "../../lib/attendance";
import { getCopilotErrorInfo, useCopilotStatus, type CopilotChatResponse } from "../../lib/copilot";
import { useMe, type Deal } from "../../lib/crm";
import { understand, type Ask } from "../../lib/lacBot";
import { usePending } from "../../lib/pending";
import { fmtTime, useClockFlow } from "../attendance/clock";
import { Button } from "../admin/ui";
import { IconChevronLeft, IconSend } from "../Icons";
import { LiveList } from "../motion";
import { PendingLine } from "../PendingLine";

export const BOT_ID = "lac";

type Line = { id: number; mine: boolean; text: string; links?: { to: string; label: string }[]; ai?: boolean };
// Kept while the app is open, per person and workspace, so another person signing in starts clean.
const useTalk = create<{ owner: string; lines: Line[] }>(() => ({ owner: "", lines: [] }));
let nextId = 1;

export function BotFace({ className = "h-8 w-8" }: { className?: string }) {
  return <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-xl bg-black text-[13px] font-bold text-white ${className}`}>L</span>;
}

function Bubble({ mine, children, wide }: { mine?: boolean; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[88%] rounded-2xl text-[13px] leading-relaxed sm:max-w-md ${wide ? "w-full overflow-hidden" : "px-3.5 py-2.5"} ${mine ? "bg-slate-950 text-white" : "border border-slate-200 bg-white text-slate-900"}`}>
        {children}
      </div>
    </div>
  );
}

export function LacBot({ onBack }: { onBack: () => void }) {
  const { me } = useAuth();
  const ws = useActiveWorkspace((s) => s.id);
  const { data: features } = useFeatures();
  const { data: sales } = useMe();
  const { data: ai } = useCopilotStatus();
  const { home, rows } = usePending();
  const go = useNavigate();
  const on = (p: "attendance" | "calendar" | "approval") => !!features && features.products[p] !== false;

  const owner = `${me?.id}:${ws}`;
  const talk = useTalk();
  const lines = talk.owner === owner ? talk.lines : [];
  const add = (l: Omit<Line, "id">) =>
    useTalk.setState((s) => ({ owner, lines: [...(s.owner === owner ? s.lines : []), { ...l, id: nextId++ }].slice(-60) }));
  const say = (text: string, links?: Line["links"], byAi?: boolean) => add({ mine: false, text, links, ai: byAi });

  const clock = useClockFlow({
    done: (t) => say(`${t}.`),
    fail: (t) => say(t, [{ to: "/attendance", label: "Quét mã QR ở trang Chấm công" }]),
  });
  const last = clock.today?.records.at(-1);
  const shift = clock.today?.shift;
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);

  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lines.length || thinking) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [lines.length, thinking]);

  const answer = async (ask: Ask, typed: string) => {
    switch (ask.kind) {
      case "clock":
      case "in":
      case "out":
        if (!on("attendance")) return say("Công ty chưa bật Chấm công.");
        if (!clock.today) return say("Đang tải chấm công, thử lại sau vài giây.");
        if (ask.kind !== "clock" && ask.kind !== clock.nextKind)
          return say(ask.kind === "in" ? `Bạn đang trong ca từ ${fmtTime(last!.at)}. Muốn kết thúc thì bấm Ra ca.` : "Bạn chưa vào ca nên chưa ra ca được.");
        return clock.tap();
      case "todo":
        return rows.length
          ? say("Các việc đang chờ bạn:", rows.map((r) => ({ to: r.to, label: r.title })))
          : say("Không còn việc nào chờ bạn.");
      case "calendar": {
        if (!on("calendar")) return say("Công ty chưa bật Lịch.");
        const ev = home?.events?.items ?? [];
        return ev.length
          ? say("Lịch hôm nay:", ev.map((e) => ({ to: `/calendar?event=${e.id}`, label: `${e.at ? fmtTime(e.at) : ""} ${e.title}` })))
          : say("Hôm nay bạn không có lịch.", [{ to: "/calendar", label: "Mở Lịch" }]);
      }
      case "customers": {
        if (!sales?.role) return say("Bạn chưa được giao vai trò bán hàng.");
        const c = home?.customers;
        return c?.count
          ? say(`${c.count} khách cần liên hệ:`, [...c.items.map((i) => ({ to: `/crm/deals/${i.id}`, label: `${i.title}: ${i.sub ?? ""}${i.flag ? " (quá hạn)" : ""}` })), ...(c.count > c.items.length ? [{ to: "/crm", label: "Xem tất cả" }] : [])])
          : say("Hôm nay không có khách nào tới hạn.", [{ to: "/crm", label: "Mở Khách hàng" }]);
      }
      case "approvals": {
        if (!on("approval")) return say("Công ty chưa bật Phê duyệt.");
        const a = home?.approvals;
        return a?.count
          ? say(`${a.count} đơn chờ bạn duyệt:`, a.items.map((i) => ({ to: `/approval?request=${i.id}`, label: `${i.title}${i.sub ? `, ${i.sub}` : ""}` })))
          : say("Không có đơn nào chờ bạn duyệt.");
      }
      case "unread": {
        const c = rows.find((r) => r.key === "chat");
        return say(c ? `Bạn có ${c.title} ${c.sub}.` : "Không có tin nhắn chưa đọc.");
      }
      case "leave":
        return on("approval") ? say("Bạn tạo đơn nghỉ ở trang Phê duyệt.", [{ to: "/approval", label: "Mở Phê duyệt" }]) : say("Công ty chưa bật Phê duyệt.");
      case "find": {
        if (!sales?.role) return say("Bạn chưa được giao vai trò bán hàng nên không tra được khách.");
        const found = await api<Deal[]>(`/crm/search?q=${encodeURIComponent(ask.q)}`);
        return found.length
          ? say(`Tìm thấy ${found.length} cơ hội:`, found.slice(0, 5).map((d) => ({ to: `/crm/deals/${d.id}`, label: `${d.customer}${d.phone ? `, ${d.phone}` : ""}` })))
          : say(`Không thấy khách nào tên "${ask.q}".`);
      }
      case "help":
        return say(HELP);
      default: {
        if (!ai?.available) return say(`Tôi chưa hiểu câu này. ${HELP}`);
        const past = lines.filter((l) => l.ai).slice(-8).map((l) => ({ role: l.mine ? "user" : "assistant", content: l.text }));
        const r = await api<CopilotChatResponse>("/copilot/chat", { method: "POST", body: JSON.stringify({ messages: [...past, { role: "user", content: typed }] }) });
        return say(r.reply, r.sources.map((s) => ({ to: `/docs/${s.id}`, label: s.title })), true);
      }
    }
  };

  const send = async (typed: string) => {
    const t = typed.trim().slice(0, 500);
    if (!t || thinking) return;
    const ask = understand(t);
    add({ mine: true, text: t, ai: ask.kind === "other" && ai?.available });
    setText("");
    setThinking(true);
    try {
      await answer(ask, t);
    } catch (e) {
      say(ask.kind === "other" ? getCopilotErrorInfo(e).message : "Chưa làm được, bạn thử lại sau ít phút.");
    } finally {
      setThinking(false);
    }
  };

  const waiting = rows.filter((r) => r.key !== "clock"); // clocking has its own card
  const busy = clock.phase !== "idle";
  const clockLabel = clock.phase === "locating" ? "Đang định vị…" : clock.phase === "sending" ? "Đang gửi…" : clock.nextKind === "in" ? "Vào ca" : "Ra ca";
  const chips = [
    "Việc hôm nay",
    ...(on("calendar") ? ["Lịch hôm nay"] : []),
    ...(sales?.role ? ["Khách cần gọi"] : []),
    ...(home?.approvals?.count ? ["Đơn chờ duyệt"] : []),
    ...(on("approval") ? ["Xin nghỉ"] : []),
  ];
  const first = (me?.display_name ?? "").trim().split(/\s+/).at(-1);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 px-2 sm:gap-3 sm:px-4">
        <button type="button" onClick={onBack} aria-label="Quay lại" className="touch-target flex shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 md:hidden">
          <IconChevronLeft className="h-5 w-5" />
        </button>
        <BotFace />
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-slate-900">Trợ lý Lạc</p>
          <p className="truncate text-[11px] text-slate-500">Nhắc việc và chấm công. Chỉ bạn thấy cuộc trò chuyện này.</p>
        </div>
      </header>

      <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-3 sm:p-4 md:p-6" role="log" aria-label="Trò chuyện với Trợ lý Lạc">
        <Bubble>
          Chào {first || "bạn"}. Hôm nay {new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit" })}
          {shift ? `, ca ${hhmm(shift.start_min)} đến ${hhmm(shift.end_min)}.` : "."}
        </Bubble>

        {on("attendance") && clock.today && (
          <Bubble wide>
            <div className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">
                  {!last ? "Bạn chưa vào ca" : last.kind === "in" ? `Đang trong ca từ ${fmtTime(last.at)}` : `Đã ra ca lúc ${fmtTime(last.at)}`}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {last?.status === "pending" ? "Lần chấm này đang chờ quản lý duyệt" : last?.zone_name || (last ? "" : "Lạc lấy vị trí một lần khi bạn bấm")}
                </p>
              </div>
              <Button variant={!last || clock.today.due ? "primary" : "secondary"} className="shrink-0 px-5" disabled={busy} onClick={() => void clock.tap()}>
                {clockLabel}
              </Button>
            </div>
          </Bubble>
        )}

        {waiting.length > 0 ? (
          <Bubble wide>
            <p className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">Đang chờ bạn</p>
            <div className="relative"><LiveList items={waiting} keyOf={(r) => r.key} className="border-b border-slate-100 last:border-0">{(r) => <PendingLine row={r} onOpen={r.key === "chat" ? onBack : undefined} />}</LiveList></div>
          </Bubble>
        ) : (
          home && <Bubble>Không còn việc nào khác chờ bạn.</Bubble>
        )}

        {lines.map((l) => (
          <Bubble key={l.id} mine={l.mine}>
            <span className="whitespace-pre-wrap break-words">{l.text}</span>
            {!!l.links?.length && (
              <span className="mt-1.5 block">
                {l.links.map((k) => (
                  <Link key={k.to + k.label} to={k.to} className="flex min-h-[44px] items-center border-t border-slate-100 text-xs font-medium underline decoration-slate-300 underline-offset-4 hover:decoration-black md:min-h-[34px]">
                    {k.label}
                  </Link>
                ))}
              </span>
            )}
          </Bubble>
        ))}
        {thinking && <Bubble><span className="text-slate-500">Đang xem…</span></Bubble>}
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-white p-2.5 sm:p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c} type="button" onClick={() => (c === "Xin nghỉ" ? go("/approval") : void send(c))} className="touch-target-row rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 md:min-h-[30px]">
              {c}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Nhắn cho Trợ lý Lạc"
            placeholder="Thử: vào ca, việc hôm nay, tìm khách Minh"
            className="input-mobile-safe min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-black focus:bg-white"
          />
          <button type="submit" aria-label="Gửi" disabled={!text.trim() || thinking} className="touch-target flex shrink-0 items-center justify-center rounded-xl bg-slate-950 text-white hover:bg-black disabled:opacity-30">
            <IconSend className="h-4 w-4" />
          </button>
        </form>
      </div>
      {clock.sheet}
    </div>
  );
}

const HELP = 'Bạn có thể nhắn: "vào ca", "ra ca", "việc hôm nay", "lịch hôm nay", "khách cần gọi", "tìm khách Minh An", "đơn chờ duyệt".';
