import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { openRoom } from "../lib/meetings";
import { joinOf, useLatestNotifications, useMarkNotificationRead } from "../lib/notifications";

const shown = new Set<string>();

/** Pops up a meeting reminder with "Vào họp" while the app is open. The server decides when to remind. */
export function MeetingAlert() {
  const { data } = useLatestNotifications();
  const { mutate: read } = useMarkNotificationRead();
  const go = useNavigate();
  useEffect(() => {
    for (const n of data ?? []) {
      const link = joinOf(n);
      if (!link || n.read_at) continue;
      if (link.endsWith(`=${openRoom.id}`)) {
        read(n.id); // already in there; unread, it would call them back after the meeting ends
        continue;
      }
      if (shown.has(n.id) || Date.now() - Date.parse(n.created_at) > 10 * 60e3) continue;
      shown.add(n.id);
      // One pop-up per room: "someone is in" replaces the earlier reminder.
      toast(n.title, {
        id: link,
        description: n.body.replace(/ · Bấm để vào họp$/, ""),
        actionButtonStyle: { background: "#fff", color: "#000", height: 36, padding: "0 12px" },
        duration: 60_000,
        closeButton: true,
        action: { label: "Vào họp", onClick: () => { read(n.id); go(link); } },
      });
    }
  }, [data, go, read]);
  return null;
}
