import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

// The one "Tài liệu" tree: folders, documents and Drive files (API /doc-tree).

export type Kind = "folder" | "document" | "file";
export type Level = "view" | "comment" | "edit" | "manage";

export type TreeItem = {
  kind: Kind;
  id: string;
  name: string;
  parent_id: string | null;
  folder_id: string | null;
  visibility: "workspace" | "private";
  owner_id: string | null;
  owner_name: string;
  updated_at: string;
  size_bytes: number;
  content_type: string;
  trashed_at: string | null;
  my_access: Level;
};

export type Listing = {
  items: TreeItem[];
  breadcrumbs: { id: string; name: string }[];
  my_access: Level;
};

export type Grant = {
  subject_type: "user" | "department" | "role";
  subject_id: string;
  name: string;
  level: Level | "";
  effect: "allow" | "deny";
  from_kind?: Kind;
  from_id?: string;
  from_name?: string;
};

export type Access = {
  visibility: "workspace" | "private";
  restricted_above: boolean;
  my_access: Level;
  owner: { id: string; name: string };
  grants: Grant[];
};

export const LEVELS: { value: Level; label: string }[] = [
  { value: "view", label: "Xem" },
  { value: "comment", label: "Bình luận" },
  { value: "edit", label: "Sửa" },
  { value: "manage", label: "Quản lý" },
];

const rank: Record<string, number> = { view: 1, comment: 2, edit: 3, manage: 4 };
/** atLeast("edit", item.my_access): may the caller do an edit-level action? */
export const atLeast = (need: Level, have: string | undefined) => (rank[have ?? ""] ?? 0) >= rank[need];

const treeKey = ["doc-lib"] as const;

export function useListing(folderId: string) {
  return useQuery<Listing>({
    queryKey: [...treeKey, "list", folderId],
    queryFn: () => api<Listing>(`/doc-tree${folderId ? `?folder_id=${encodeURIComponent(folderId)}` : ""}`),
  });
}

export function useRecent(enabled: boolean) {
  return useQuery<TreeItem[]>({ queryKey: [...treeKey, "recent"], queryFn: () => api<TreeItem[]>("/doc-tree/recent"), enabled });
}

export function useTrash(enabled: boolean) {
  return useQuery<{ items: TreeItem[]; keep_days: number }>({
    queryKey: [...treeKey, "trash"],
    queryFn: () => api("/doc-tree/trash"),
    enabled,
  });
}

export function useMoveTargets(enabled: boolean) {
  return useQuery<TreeItem[]>({ queryKey: [...treeKey, "folders"], queryFn: () => api<TreeItem[]>("/doc-tree/folders"), enabled });
}

export function useAccess(kind: Kind, id: string) {
  return useQuery<Access>({
    queryKey: [...treeKey, "access", kind, id],
    queryFn: () => api<Access>(`/doc-tree/${kind}/${id}/access`),
    enabled: !!id,
  });
}

/** Every tree change refreshes every tree view; the lists are small. */
export function useTreeAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: string; body?: unknown }) =>
      api(`/doc-tree${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: treeKey });
      qc.invalidateQueries({ queryKey: ["doc"] });
    },
  });
}

export type Version = { id: string; saved_by: string | null; saved_by_name: string; created_at: string };

export function useVersions(docId: string, enabled: boolean) {
  return useQuery<Version[]>({
    queryKey: ["doc-versions", docId],
    queryFn: () => api<Version[]>(`/documents/${docId}/versions`),
    enabled: enabled && !!docId,
  });
}

export async function versionState(docId: string, versionId: string): Promise<Uint8Array> {
  const { ydoc_state_b64 } = await api<{ ydoc_state_b64: string }>(`/documents/${docId}/versions/${versionId}`);
  return Uint8Array.from(atob(ydoc_state_b64), (c) => c.charCodeAt(0));
}
