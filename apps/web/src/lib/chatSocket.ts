import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useActiveWorkspace } from "./activeWorkspace";
import { msgKey, type Message } from "./chat";
import { invalidateMeegle } from "./meegle";
import { SIGNAL_EVENT } from "./meetingSignal";
import { openRoom } from "./meetings";

// Empty VITE_API_BASE_URL = same-origin deploy (single container).
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8080") || window.location.origin;

type Envelope = {
  type:
    | "message.created"
    | "message.updated"
    | "message.deleted"
    | "reaction"
    | "typing"
    | "read"
    | "members.changed"
    | "notification.new"
    | "meeting.signal"
    | "changed";
  conversation_id: string;
  data: unknown;
};

// useChatSocket keeps one websocket open for the active workspace and folds
// incoming events into the react-query cache so open views update live.
export function useChatSocket() {
  const ws = useActiveWorkspace((s) => s.id);
  const qc = useQueryClient();

  useEffect(() => {
    if (!ws) return;
    const url = `${API_BASE.replace(/^http/, "ws")}/api/v1/ws?workspace=${encodeURIComponent(ws)}`;
    let socket: WebSocket | null = null;
    let closed = false;
    let timer = 0;
    let retry = 0;
    let dropped = false;

    const connect = () => {
      socket = new WebSocket(url);
      socket.onopen = () => {
        retry = 0;
        // Whatever was sent while we were away never reaches this socket: load it.
        if (dropped) {
          void qc.invalidateQueries({ queryKey: ["messages"] });
          void qc.invalidateQueries({ queryKey: ["conversations", ws] });
          void qc.invalidateQueries({ queryKey: ["notifications"] });
          void qc.invalidateQueries({ queryKey: ["crm", ws] });
        }
        dropped = false;
      };
      socket.onclose = () => {
        if (closed) return;
        dropped = true;
        retry = Math.min(retry + 1, 6);
        timer = window.setTimeout(connect, 500 * 2 ** retry);
      };
      socket.onmessage = (ev) => {
        let env: Envelope;
        try {
          env = JSON.parse(ev.data);
        } catch {
          return;
        }
        apply(env);
      };
    };

    const apply = (env: Envelope) => {
      if (env.type === "meeting.signal") {
        window.dispatchEvent(new CustomEvent(SIGNAL_EVENT, { detail: env.data }));
        return;
      }
      if (env.type === "changed") {
        // Another module changed something this person sees: reload that part (the API checks access).
        const topic = (env.data as { topic?: string })?.topic;
        void qc.invalidateQueries({ queryKey: ["home", ws] });
        if (topic === "approval" || topic === "attendance" || topic === "calendar") {
          void qc.invalidateQueries({ queryKey: [topic, ws] });
        } else if (topic === "crm") {
          // A change of our own reloads when it settles; reloading in the middle would flicker.
          if (!qc.isMutating({ mutationKey: ["crm"] })) void qc.invalidateQueries({ queryKey: ["crm", ws] });
        } else if (topic === "meeting") {
          void qc.invalidateQueries({ queryKey: ["meeting-room"] });
          if (openRoom.id) window.dispatchEvent(new CustomEvent(SIGNAL_EVENT, { detail: { kind: "refresh", meeting_id: openRoom.id } }));
        } else if (topic === "meegle") {
          void invalidateMeegle(qc);
        } else if (topic === "automation") {
          void qc.invalidateQueries({ queryKey: ["runs"] });
          void qc.invalidateQueries({ queryKey: ["automations"] });
        }
        return;
      }
      if (env.type === "notification.new") {
        void qc.invalidateQueries({ queryKey: ["notifications"] });
        void qc.invalidateQueries({ queryKey: ["announcements"] });
        void qc.invalidateQueries({ queryKey: ["home", ws] });
        return;
      }
      const key = msgKey(env.conversation_id);
      if (env.type === "message.created") {
        const m = env.data as Message;
        qc.setQueryData<Message[]>(key, (prev) =>
          // Not opened yet: leave it empty, so opening it loads the whole page.
          !prev || prev.some((x) => x.id === m.id) ? prev : [...prev, m],
        );
        qc.invalidateQueries({ queryKey: ["conversations", ws] });
      } else if (env.type === "members.changed") {
        qc.invalidateQueries({ queryKey: ["conversations", ws] });
      } else if (env.type === "message.updated") {
        const m = env.data as Message;
        qc.setQueryData<Message[]>(key, (prev) => prev?.map((x) => (x.id === m.id ? m : x)));
      } else if (env.type === "message.deleted") {
        const id = (env.data as { id: string }).id;
        qc.setQueryData<Message[]>(key, (prev) =>
          prev?.map((x) => (x.id === id ? { ...x, content: "", deleted_at: new Date().toISOString() } : x)),
        );
      } else if (env.type === "reaction") {
        const d = env.data as { message_id: string; emoji: string; user_id: string; added: boolean };
        qc.setQueryData<Message[]>(key, (prev) =>
          prev?.map((x) => {
            if (x.id !== d.message_id) return x;
            const rs = (x.reactions ?? []).filter(
              (r) => !(r.emoji === d.emoji && r.user_id === d.user_id),
            );
            if (d.added) rs.push({ emoji: d.emoji, user_id: d.user_id });
            return { ...x, reactions: rs };
          }),
        );
      }
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [ws, qc]);
}
