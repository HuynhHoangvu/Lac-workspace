import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api";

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
      // The answer does not say what I may do here; dropping that would lock the editor under the typist.
      qc.setQueryData<Doc>(docKey(id), (old) => ({ ...old, ...d }));
      qc.invalidateQueries({ queryKey: ["doc-tree"] });
    },
  });
}

// saveText keeps the full-text-search copy fresh; the Yjs binary is persisted by
// the realtime sidecar.
export function saveText(id: string, text: string) {
  return api(`/documents/${id}/content`, { method: "PUT", body: JSON.stringify({ text }) });
}

/** Waits out a short outage (about 15 seconds), so the editor does not stay closed until a reload. */
export async function getCollabToken(id: string, tries = 5): Promise<{ token: string; sidecar_url: string }> {
  try {
    return await api(`/documents/${id}/collab-token`, { method: "POST" });
  } catch (e) {
    const refused = e instanceof ApiError && e.status >= 400 && e.status < 500;
    if (refused || tries <= 1) throw e;
    await new Promise((done) => setTimeout(done, 1000 * 2 ** (5 - tries)));
    return getCollabToken(id, tries - 1);
  }
}

export function useSearch(query: string) {
  return useQuery<SearchHit[]>({
    queryKey: ["doc-search", query],
    queryFn: () => api<SearchHit[]>(`/search?q=${encodeURIComponent(query)}`),
    enabled: query.trim().length > 1,
  });
}
