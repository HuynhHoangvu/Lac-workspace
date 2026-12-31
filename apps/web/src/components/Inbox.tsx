import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { joinOf, linkOf, useMarkNotificationRead, useNotifications, useUnreadNotifications, type Box, type Notification } from "../lib/notifications";
import { countOf, usePending } from "../lib/pending";
import { LiveList, Tabs } from "./motion";
import { Button } from "./admin/ui";
import { PendingLine } from "./PendingLine";

/** The bell's two lists: what waits for me, and what is only good to know. */
export function Inbox({ onOpen }: { onOpen: () => void }) {
  const { data: unread } = useUnreadNotifications();
  const [box, setBox] = useState<Box>("do");
  const { data, isLoading } = useNotifications(box);
  const read = useMarkNotificationRead();
  const go = useNavigate();
  // Several notes about one thing make one line: the newest, with a count.
  const lines = useMemo(() => {
    const m = new Map<string, Notification[]>();
    for (const n of data ?? []) {
      const k = n.resource_id && n.resource_type ? `${n.resource_type}:${n.resource_id}` : n.id;
      m.set(k, [...(m.get(k) ?? []), n]);
    }
    return [...m.values()];
  }, [data]);
  const markRead = (ns: Notification[]) => ns.filter((n) => !n.read_at).forEach((n) => read.mutate(n.id));
  const { rows } = usePending();
  const todo = (unread?.todo ?? 0) + countOf(rows);
  return (
    <>
      <div className="border-b border-slate-100 px-3 py-2">
        <Tabs
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          value={box}
          onChange={setBox}
          items={[{ id: "do", label: "Cần tôi xử lý", count: todo || undefined }, { id: "fyi", label: "Để biết", count: unread?.fyi || undefined }]}
        />
      </div>
      <div key={box} className="enter relative overflow-y-auto">
        {isLoading && <p className="p-4 text-xs text-slate-500">Đang tải</p>}
        {box === "do" && <LiveList items={rows} keyOf={(r) => r.key} className="border-b border-slate-100 last:border-0">{(r) => <PendingLine row={r} onOpen={onOpen} />}</LiveList>}
        {!isLoading && !lines.length && !(box === "do" && rows.length) && <p className="p-6 text-center text-xs text-slate-500">{box === "do" ? "Không có gì chờ bạn." : "Chưa có thông báo."}</p>}
        <LiveList items={lines} keyOf={(ns) => ns[0].id}>{(ns) => {
          const n = ns[0];
          const fresh = ns.some((x) => !x.read_at);
          const join = joinOf(n);
          return (
            <div className={`flex items-center gap-2 border-b border-slate-50 pr-3 ${fresh ? "bg-blue-50/50" : "bg-white"}`}>
              <button
                type="button"
                className="block min-h-[44px] min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-slate-50"
                onClick={() => {
                  markRead(ns);
                  const link = linkOf(n);
                  if (link) {
                    go(link);
                    onOpen();
                  }
                }}
              >
                <p className={`text-xs text-slate-800 ${fresh ? "font-semibold" : ""}`}>{n.title}</p>
                {n.body && <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{n.body}</p>}
                <time className="mt-1 block text-[11px] text-slate-500">{new Date(n.created_at).toLocaleString("vi-VN")}{ns.length > 1 && `, và ${ns.length - 1} tin trước`}</time>
              </button>
              {join && <Button variant="primary" onClick={() => { markRead(ns); go(join); onOpen(); }}>Vào họp</Button>}
            </div>
          );
        }}</LiveList>
      </div>
    </>
  );
}
