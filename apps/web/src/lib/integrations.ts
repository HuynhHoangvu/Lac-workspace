import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};
export type Bot = {
  id: string;
  name: string;
  avatar_url: string | null;
  scopes: string[];
  revoked_at: string | null;
  created_at: string;
};
export type Webhook = {
  id: string;
  url: string;
  secret: string;
  event_types: string[];
  status: "active" | "paused";
  created_at: string;
};
export type Delivery = {
  id: string;
  event_type: string;
  status: "pending" | "delivered" | "failed";
  attempt: number;
  response_status: number | null;
  created_at: string;
};

export const useScopes = () =>
  useQuery<string[]>({ queryKey: ["scopes"], queryFn: () => api<string[]>("/integrations/scopes") });

export const useApiKeys = () =>
  useQuery<ApiKey[]>({ queryKey: ["api-keys"], queryFn: () => api<ApiKey[]>("/integrations/api-keys") });

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; scopes: string[]; role?: string }) =>
      api<{ key: ApiKey; secret: string }>("/integrations/api-keys", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}
export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/integrations/api-keys/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  });
}

export const useBots = () =>
  useQuery<Bot[]>({ queryKey: ["bots"], queryFn: () => api<Bot[]>("/integrations/bots") });

export function useCreateBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; scopes: string[] }) =>
      api<{ bot: Bot; token: string }>("/integrations/bots", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bots"] }),
  });
}
export function useRevokeBot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/integrations/bots/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["bots"] }),
  });
}

export const useWebhooks = () =>
  useQuery<Webhook[]>({ queryKey: ["webhooks"], queryFn: () => api<Webhook[]>("/integrations/webhooks") });

export function useCreateWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { url: string; event_types: string[] }) =>
      api<Webhook>("/integrations/webhooks", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}
export function useDeleteWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/integrations/webhooks/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webhooks"] }),
  });
}
export const useDeliveries = (webhookId: string) =>
  useQuery<Delivery[]>({
    queryKey: ["deliveries", webhookId],
    queryFn: () => api<Delivery[]>(`/integrations/webhooks/${webhookId}/deliveries`),
    enabled: !!webhookId,
  });
