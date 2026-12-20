import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export const MAX_FILE_BYTES = 1024 * 1024 * 1024; // 1 GiB
export const MAX_BATCH_FILES = 1000;
export const MAX_FOLDER_DEPTH = 15;

export type FileRecord = {
  id: string;
  folder_id?: string | null;
  filename: string;
  content_type: string;
  size_bytes: number;
  status: "pending" | "ready";
  download_url?: string;
  created_at?: string;
  updated_at?: string;
};

export type DriveFolder = {
  id: string;
  parent_id?: string | null;
  name: string;
  created_at: string;
  updated_at: string;
};

export type DriveListing = {
  folders: DriveFolder[];
  files: FileRecord[];
  breadcrumbs: DriveFolder[];
  stats: {
    total_files: number;
    total_bytes: number;
    max_file_bytes: number;
  };
};

export type PendingUpload = {
  file: FileRecord;
  upload_url: string;
  method: string;
};

export type UploadOptions = {
  folderId?: string;
  /** A Drive file the workspace can see. Without it the file is a private attachment. */
  drive?: boolean;
  onProgress?: (percent: number) => void;
};

export type QueuedUploadItem = {
  file: File;
  pathSegments: string[];
};

/**
 * Standard multi-tenant file upload function.
 * Follows the 3-step presigned flow:
 * 1. POST /api/v1/files -> Request signed PUT URL from API (isolated by tenant_id)
 * 2. PUT <upload_url> -> Direct upload to object storage (MinIO/S3)
 * 3. POST /api/v1/files/:id/confirm -> Finalize file status to 'ready'
 */
export async function uploadFile(
  file: File,
  options?: UploadOptions,
): Promise<FileRecord> {
  if (file.size <= 0) {
    throw new Error(`Tệp "${file.name}" rỗng (0 byte) không thể tải lên.`);
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`Tệp "${file.name}" vượt quá giới hạn 1 GB (${formatFileSize(file.size)}).`);
  }

  // Step 1: Request presigned upload URL
  const pending = await api<PendingUpload>("/files", {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      content_type: file.type || "application/octet-stream",
      size_bytes: file.size,
      ...(options?.drive ? { drive: true } : {}),
      ...(options?.folderId ? { folder_id: options.folderId } : {}),
    }),
  });

  // Step 2: Upload bytes directly to storage provider
  if (options?.onProgress) {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(pending.method || "PUT", pending.upload_url);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && options.onProgress) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          options.onProgress(pct);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Tải tệp lên thất bại với mã lỗi HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => reject(new Error("Lỗi mạng khi tải tệp lên máy chủ lưu trữ"));
      xhr.send(file);
    });
  } else {
    const res = await fetch(pending.upload_url, {
      method: pending.method || "PUT",
      headers: {
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    });
    if (!res.ok) {
      throw new Error(`Tải tệp lên thất bại với mã lỗi HTTP ${res.status}`);
    }
  }

  // Step 3: Confirm file upload
  const confirmed = await api<FileRecord>(`/files/${pending.file.id}/confirm`, {
    method: "POST",
    body: JSON.stringify({ size_bytes: file.size }),
  });

  return confirmed;
}

export async function getFile(fileId: string): Promise<FileRecord> {
  return api<FileRecord>(`/files/${fileId}`);
}

export function useFile(fileId?: string | null) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<FileRecord>({
    queryKey: ["files", wsId, fileId],
    queryFn: () => getFile(fileId!),
    enabled: !!wsId && !!fileId,
    staleTime: 1000 * 60 * 30,
  });
}

export function useUploadFile() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);

  return useMutation({
    mutationFn: ({
      file,
      options,
    }: {
      file: File;
      options?: UploadOptions;
    }) => uploadFile(file, options),
    onSuccess: (record) => {
      qc.setQueryData(["files", wsId, record.id], record);
      qc.invalidateQueries({ queryKey: ["drive", wsId] });
    },
  });
}

export function useDriveListing(folderId?: string | null, search?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<DriveListing>({
    queryKey: ["drive", wsId, folderId ?? "", search ?? ""],
    queryFn: () => {
      const params = new URLSearchParams();
      if (folderId) params.set("folder_id", folderId);
      if (search?.trim()) params.set("q", search.trim());
      const qs = params.toString();
      return api<DriveListing>(`/files/drive${qs ? `?${qs}` : ""}`);
    },
    enabled: !!wsId,
  });
}

export function useCreateFolder() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (input: { name: string; parent_id?: string | null }) =>
      api<DriveFolder>("/files/folders", {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          ...(input.parent_id ? { parent_id: input.parent_id } : {}),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

export function useEnsureFolderPath() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (input: { parent_id?: string | null; path_segments: string[] }) =>
      api<DriveFolder>("/files/folders/ensure-path", {
        method: "POST",
        body: JSON.stringify({
          ...(input.parent_id ? { parent_id: input.parent_id } : {}),
          path_segments: input.path_segments,
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

export function useUpdateFolder() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (input: { id: string; name?: string; parent_id?: string | null; clear_parent?: boolean }) =>
      api<DriveFolder>(`/files/folders/${input.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.parent_id ? { parent_id: input.parent_id } : {}),
          ...(input.clear_parent ? { clear_parent: true } : {}),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

export function useDeleteFolder() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (folderId: string) =>
      api<void>(`/files/folders/${folderId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

export function useUpdateFile() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (input: { id: string; filename?: string; folder_id?: string | null; clear_folder?: boolean }) =>
      api<FileRecord>(`/files/${input.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          ...(input.filename !== undefined ? { filename: input.filename } : {}),
          ...(input.folder_id ? { folder_id: input.folder_id } : {}),
          ...(input.clear_folder ? { clear_folder: true } : {}),
        }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

export function useDeleteFile() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (fileId: string) =>
      api<void>(`/files/${fileId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["drive", wsId] }),
  });
}

type WebkitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (cb: (entries: WebkitEntry[]) => void, err?: (e: unknown) => void) => void };
};

async function readAllEntries(reader: NonNullable<WebkitEntry["createReader"]>): Promise<WebkitEntry[]> {
  const r = reader();
  const all: WebkitEntry[] = [];
  let batch: WebkitEntry[] = [];
  do {
    batch = await new Promise<WebkitEntry[]>((resolve, reject) => r.readEntries(resolve, reject));
    all.push(...batch);
  } while (batch.length > 0);
  return all;
}

/**
 * Recursively extracts dropped files & folder trees via webkitGetAsEntry().
 * Preserves relative folder segments up to MAX_FOLDER_DEPTH and MAX_BATCH_FILES.
 */
export async function extractDroppedItems(dataTransfer: DataTransfer): Promise<{
  items: QueuedUploadItem[];
  truncated: boolean;
}> {
  const items: QueuedUploadItem[] = [];
  let truncated = false;

  const walk = async (entry: WebkitEntry, segments: string[], depth: number) => {
    if (items.length >= MAX_BATCH_FILES) {
      truncated = true;
      return;
    }
    if (entry.isFile && entry.file) {
      const f = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
      items.push({ file: f, pathSegments: segments });
      return;
    }
    if (entry.isDirectory && entry.createReader) {
      if (depth >= MAX_FOLDER_DEPTH) return;
      const children = await readAllEntries(entry.createReader);
      for (const child of children) {
        if (items.length >= MAX_BATCH_FILES) {
          truncated = true;
          break;
        }
        await walk(child, [...segments, entry.name], depth + 1);
      }
    }
  };

  const dtItems = Array.from(dataTransfer.items ?? []);
  const entries = dtItems
    .map((it) => ((it as DataTransferItem & { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry?.() ?? null) as WebkitEntry | null)
    .filter((e): e is WebkitEntry => e !== null);

  if (entries.length > 0) {
    for (const entry of entries) {
      await walk(entry, [], 0);
    }
    return { items, truncated };
  }

  // Fallback for browsers without webkitGetAsEntry
  for (const file of Array.from(dataTransfer.files ?? [])) {
    if (items.length >= MAX_BATCH_FILES) {
      truncated = true;
      break;
    }
    items.push({ file, pathSegments: [] });
  }
  return { items, truncated };
}

export function extractDirectoryInputFiles(fileList: FileList): {
  items: QueuedUploadItem[];
  truncated: boolean;
} {
  const all = Array.from(fileList);
  const truncated = all.length > MAX_BATCH_FILES;
  const items = all.slice(0, MAX_BATCH_FILES).map((file) => {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
    const parts = rel.split("/").filter(Boolean);
    const pathSegments = parts.length > 1 ? parts.slice(0, -1).slice(0, MAX_FOLDER_DEPTH) : [];
    return { file, pathSegments };
  });
  return { items, truncated };
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}
