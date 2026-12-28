import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export type Space = { id: string; name: string; icon: string | null };

export type Doc = {
  id: string;
  space_id: string | null;
  parent_id: string | null;
  title: string;
  icon: string | null;
  visibility: "workspace" | "private";
  created_by: string;
  folder_id?: string | null;
  updated_at?: string;
  /** Only on GET /documents/{id}: the caller's level. */
  my_access?: "view" | "comment" | "edit" | "manage";
};

export type SearchHit = Doc & { rank: number };

const spacesKey = (ws: string) => ["wiki-spaces", ws] as const;
const treeKey = (ws: string, spaceId: string) => ["doc-tree", ws, spaceId] as const;
const docKey = (id: string) => ["doc", id] as const;

export function useSpaces(ws: string) {
  return useQuery<Space[]>({
    queryKey: spacesKey(ws),
    queryFn: () => api<Space[]>("/wiki/spaces"),
    enabled: !!ws,
  });
}

export function useCreateSpace(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      api<Space>("/wiki/spaces", { method: "POST", body: JSON.stringify({ name }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: spacesKey(ws) }),
  });
}

export function useDocTree(ws: string, spaceId: string) {
  return useQuery<Doc[]>({
    queryKey: treeKey(ws, spaceId),
    queryFn: () =>
      api<Doc[]>(`/documents${spaceId ? `?space_id=${encodeURIComponent(spaceId)}` : ""}`),
    enabled: !!ws,
  });
}

export function useCreateDoc(ws: string, spaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; parent_id?: string; visibility?: "workspace" | "private" }) =>
      api<Doc>("/documents", {
        method: "POST",
        body: JSON.stringify({ ...input, space_id: spaceId || undefined }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: treeKey(ws, spaceId) }),
  });
}

export function useDoc(id: string) {
  return useQuery<Doc>({
    queryKey: docKey(id),
    queryFn: () => api<Doc>(`/documents/${id}`),
    enabled: !!id,
  });
}

export function useUpdateDoc(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title?: string; visibility?: "workspace" | "private" }) =>
      api<Doc>(`/documents/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
    onSuccess: (d) => {
      qc.setQueryData(docKey(id), d);
      qc.invalidateQueries({ queryKey: ["doc-tree"] });
    },
  });
}

// saveText keeps the full-text-search copy fresh; the Yjs binary is persisted by
// the realtime sidecar.
export function saveText(id: string, text: string) {
  return api(`/documents/${id}/content`, { method: "PUT", body: JSON.stringify({ text }) });
}

export async function getCollabToken(id: string) {
  return api<{ token: string; sidecar_url: string }>(`/documents/${id}/collab-token`, {
    method: "POST",
  });
}

export function useSearch(query: string) {
  return useQuery<SearchHit[]>({
    queryKey: ["doc-search", query],
    queryFn: () => api<SearchHit[]>(`/search?q=${encodeURIComponent(query)}`),
    enabled: query.trim().length > 1,
  });
}
