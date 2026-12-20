import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Conversation = {
  id: string;
  type: "DIRECT" | "GROUP" | "CHANNEL";
  title: string | null;
  member_ids: string[];
  unread_count: number;
  last_message_at: string | null;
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

export function useMessages(convId: string) {
  return useQuery<Message[]>({
    queryKey: msgKey(convId),
    queryFn: async () => {
      const list = await api<Message[]>(`/conversations/${convId}/messages?limit=50`);
      // API returns newest-first; show oldest-first.
      return [...list].reverse();
    },
    enabled: !!convId,
  });
}

export function useSendMessage(convId: string) {
  return useMutation({
    mutationFn: (input: { content: string; parent_message_id?: string; file_ids?: string[] }) =>
      api<Message>(`/conversations/${convId}/messages`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    // The websocket broadcast appends the message to the cache, so no optimistic
    // update here — just let the echo land.
  });
}

export function useMarkRead(convId: string) {
  return useMutation({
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
