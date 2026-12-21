import { useCallback, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Conversation = {
  id: string;
  type: "DIRECT" | "GROUP" | "CHANNEL";
  title: string | null;
  member_ids: string[];
  unread_count: number;
  last_message_at: string | null;
  last_message?: string;
  last_message_by?: string;
  created_by: string;
  created_at: string;
};

export type Reaction = { emoji: string; user_id: string };

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  parent_message_id?: string;
  type: string;
  content: string;
  attachment_file_ids?: string[];
  reactions?: Reaction[];
  edited_at?: string;
  deleted_at?: string;
  created_at: string;
};

const convKey = (ws: string) => ["conversations", ws] as const;
export const msgKey = (convId: string) => ["messages", convId] as const;

export function useConversations(ws: string) {
  return useQuery<Conversation[]>({
    queryKey: convKey(ws),
    queryFn: () => api<Conversation[]>("/conversations"),
    enabled: !!ws,
  });
}

export function useCreateConversation(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input:
      | { type: "DIRECT"; user_id: string }
      | { type: "GROUP" | "CHANNEL"; title: string; member_ids?: string[] }) =>
      api<Conversation>("/conversations", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: (newConv) => {
      qc.setQueryData<Conversation[]>(convKey(ws), (old) =>
        old ? [newConv, ...old.filter((x) => x.id !== newConv.id)] : [newConv],
      );
      qc.invalidateQueries({ queryKey: convKey(ws) });
    },
  });
}

const PAGE = 50;

export function useMessages(convId: string) {
  return useQuery<Message[]>({
    queryKey: msgKey(convId),
    queryFn: async () => {
      const list = await api<Message[]>(`/conversations/${convId}/messages?limit=${PAGE}`);
      // API returns newest-first; show oldest-first.
      return [...list].reverse();
    },
    enabled: !!convId,
  });
}

/** Puts the page before the oldest loaded message in front of it. */
export function useLoadOlder(convId: string) {
  const qc = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [end, setEnd] = useState(false);
  const loaded = qc.getQueryData<Message[]>(msgKey(convId))?.length ?? 0;
  const load = useCallback(async () => {
    const oldest = qc.getQueryData<Message[]>(msgKey(convId))?.[0];
    if (!oldest) return;
    setLoading(true);
    try {
      const page = await api<Message[]>(`/conversations/${convId}/messages?limit=${PAGE}&before=${oldest.id}`);
      if (page.length < PAGE) setEnd(true);
      qc.setQueryData<Message[]>(msgKey(convId), (cur) =>
        cur?.[0]?.id === oldest.id ? [...page.reverse(), ...cur] : cur,
      );
    } catch {
      setEnd(true); // stop asking on every scroll; reopening the conversation tries again
    } finally {
      setLoading(false);
    }
  }, [convId, qc]);
  return { load, loading, hasMore: !end && loaded >= PAGE };
}

export function useSearchMessages(q: string) {
  const term = q.trim();
  return useQuery<Message[]>({
    queryKey: ["message-search", term],
    queryFn: () => api<Message[]>(`/messages/search?q=${encodeURIComponent(term)}`),
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
}

// The websocket event updates the open view after these three.
export function useEditMessage() {
  return useMutation({
    mutationFn: (input: { id: string; content: string }) =>
      api<Message>(`/messages/${input.id}`, { method: "PATCH", body: JSON.stringify({ content: input.content }) }),
  });
}

export function useDeleteMessage() {
  return useMutation({ mutationFn: (id: string) => api<void>(`/messages/${id}`, { method: "DELETE" }) });
}

export function useAddConversationMembers(convId: string) {
  return useMutation({
    mutationFn: (user_ids: string[]) =>
      api<void>(`/conversations/${convId}/members`, { method: "POST", body: JSON.stringify({ user_ids }) }),
  });
}

export function useRemoveConversationMember(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api<void>(`/conversations/${convId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversations"] }),
  });
}

export function useSendMessage(convId: string) {
  return useMutation({
    mutationFn: (input: { content: string; parent_message_id?: string; file_ids?: string[]; mentions?: string[] }) =>
      api<Message>(`/conversations/${convId}/messages`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    // The websocket broadcast appends the message to the cache, so no optimistic
    // update here — just let the echo land.
  });
}

export function useMarkRead(convId: string) {
  const qc = useQueryClient();
  return useMutation({
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversations"] }),
    meta: { silent: true },
    mutationFn: (messageId: string) =>
      api(`/conversations/${convId}/read`, {
        method: "POST",
        body: JSON.stringify({ message_id: messageId }),
      }),
  });
}

export function useReact() {
  return useMutation({
    mutationFn: (input: { messageId: string; emoji: string; add: boolean }) =>
      api(`/messages/${input.messageId}/reactions`, {
        method: input.add ? "POST" : "DELETE",
        body: JSON.stringify({ emoji: input.emoji }),
      }),
  });
}

// Who in the workspace has the app open now (the server forgets a person ~90 s after they leave).
export function usePresence() {
  const { data } = useQuery({
    queryKey: ["presence"],
    queryFn: () => api<{ online: string[] }>("/presence"),
    refetchInterval: 60_000,
  });
  return new Set(data?.online ?? []);
}
