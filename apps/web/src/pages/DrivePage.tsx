import { confirmDialog } from "../components/confirm";
import { useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { toast } from "sonner";
import {
  IconDownload,
  IconEdit,
  IconFolder,
  IconSearch,
  IconTrash,
  IconUpload,
  IconX,
  IconPlus,
} from "../components/Icons";
import { Modal } from "../components/motion";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import {
  MAX_BATCH_FILES,
  MAX_FILE_BYTES,
  extractDirectoryInputFiles,
  extractDroppedItems,
  formatFileSize,
  getFile,
  uploadFile,
  useCreateFolder,
  useDeleteFile,
  useDeleteFolder,
  useDriveListing,
  useEnsureFolderPath,
  useUpdateFile,
  useUpdateFolder,
  type DriveFolder,
  type FileRecord,
  type QueuedUploadItem,
} from "../lib/files";
import { useQueryClient } from "@tanstack/react-query";

type UploadTask = {
  id: string;
  name: string;
  folderLabel: string;
  size: number;
  progress: number;
  status: "queued" | "uploading" | "done" | "error";
  error?: string;
};

function fileBadge(filename: string, contentType: string): { label: string; style: string } {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf" || contentType.includes("pdf")) return { label: "PDF", style: "bg-black text-white" };
  if (["doc", "docx"].includes(ext) || contentType.includes("word")) return { label: "DOC", style: "bg-slate-800 text-white" };
  if (["xls", "xlsx", "csv"].includes(ext) || contentType.includes("sheet")) return { label: "XLS", style: "bg-slate-700 text-white" };
  if (["ppt", "pptx"].includes(ext)) return { label: "PPT", style: "bg-slate-600 text-white" };
  if (contentType.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "svg"].includes(ext)) {
    return { label: "IMG", style: "bg-slate-200 text-slate-900" };
  }
  if (contentType.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext)) {
    return { label: "VID", style: "bg-slate-900 text-white" };
  }
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return { label: "ZIP", style: "bg-slate-300 text-slate-900" };
  return { label: ext ? ext.slice(0, 4).toUpperCase() : "FILE", style: "bg-slate-100 text-slate-700" };
}

export function DrivePage() {
  const wsId = useActiveWorkspace((s) => s.id) ?? "";
  const qc = useQueryClient();

  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [isDragging, setIsDragging] = useState(false);

  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");

  const [renameTarget, setRenameTarget] = useState<
    { kind: "folder"; item: DriveFolder } | { kind: "file"; item: FileRecord } | null
  >(null);
  const [renameValue, setRenameValue] = useState("");

  const [moveFileTarget, setMoveFileTarget] = useState<FileRecord | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadTask[]>([]);
  const [showQueue, setShowQueue] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const { data, isLoading } = useDriveListing(currentFolderId, search);
  const createFolder = useCreateFolder();
  const ensurePath = useEnsureFolderPath();
  const updateFolder = useUpdateFolder();
  const deleteFolder = useDeleteFolder();
  const updateFile = useUpdateFile();
  const deleteFile = useDeleteFile();

  const folders = data?.folders ?? [];
  const files = data?.files ?? [];
  const breadcrumbs = data?.breadcrumbs ?? [];
  const stats = data?.stats ?? { total_files: 0, total_bytes: 0, max_file_bytes: MAX_FILE_BYTES };

  const runUploadBatch = async (items: QueuedUploadItem[], truncated: boolean) => {
    if (items.length === 0) return;
    if (truncated) {
      toast.warning(`Mỗi lượt kéo chỉ xử lý tối đa ${MAX_BATCH_FILES} tệp. Các tệp vượt quá đã được bỏ qua.`);
    }

    const tasks: UploadTask[] = items.map((it, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      name: it.file.name,
      folderLabel: it.pathSegments.length > 0 ? it.pathSegments.join(" / ") : "Thư mục hiện tại",
      size: it.file.size,
      progress: 0,
      status: "queued",
    }));

    setShowQueue(true);
    setUploadQueue((prev) => [...tasks, ...prev].slice(0, 60));

    // Cache ensured folder IDs across concurrent workers to prevent duplicate folder creation
    const pathCache = new Map<string, Promise<string>>();
    const resolveFolderId = async (segments: string[]): Promise<string | undefined> => {
      if (segments.length === 0) return currentFolderId ?? undefined;
      const key = `${currentFolderId ?? "root"}::${segments.join("/")}`;
      let p = pathCache.get(key);
      if (!p) {
        p = ensurePath
          .mutateAsync({ parent_id: currentFolderId, path_segments: segments })
          .then((res) => res.id);
        pathCache.set(key, p);
      }
      return p;
    };

    const updateTask = (id: string, patch: Partial<UploadTask>) => {
      setUploadQueue((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    };

    let cursor = 0;
    const workerCount = Math.min(4, items.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        const item = items[idx];
        const task = tasks[idx];
        updateTask(task.id, { status: "uploading", progress: 2 });
        try {
          const targetFolderId = await resolveFolderId(item.pathSegments);
          await uploadFile(item.file, {
            drive: true,
            folderId: targetFolderId,
            onProgress: (pct) => updateTask(task.id, { progress: pct }),
          });
          updateTask(task.id, { status: "done", progress: 100 });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Tải lên thất bại";
          updateTask(task.id, { status: "error", error: msg });
        }
      }
    });

    await Promise.all(workers);
    qc.invalidateQueries({ queryKey: ["drive", wsId] });
    toast.success(`Hoàn tất xử lý ${items.length} tệp.`);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    try {
      const { items, truncated } = await extractDroppedItems(e.dataTransfer);
      if (items.length === 0) {
        toast.info("Không tìm thấy tệp hợp lệ để tải lên.");
        return;
      }
      await runUploadBatch(items, truncated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể đọc thư mục được kéo thả");
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await createFolder.mutateAsync({ name: newFolderName.trim(), parent_id: currentFolderId });
      toast.success(`Đã tạo thư mục "${newFolderName.trim()}"`);
      setNewFolderName("");
      setShowNewFolderModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo thư mục");
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    try {
      if (renameTarget.kind === "folder") {
        await updateFolder.mutateAsync({ id: renameTarget.item.id, name: renameValue.trim() });
        toast.success("Đã đổi tên thư mục");
      } else {
        await updateFile.mutateAsync({ id: renameTarget.item.id, filename: renameValue.trim() });
        toast.success("Đã đổi tên tệp");
      }
      setRenameTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Đổi tên thất bại");
    }
  };

  const handleDownload = async (file: FileRecord) => {
    try {
      const fresh = await getFile(file.id);
      if (!fresh.download_url) {
        toast.error("Không lấy được đường dẫn tải xuống");
        return;
      }
      window.open(fresh.download_url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tải xuống thất bại");
    }
  };

  if (!wsId) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">
        Vui lòng chọn Không gian làm việc
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div
      className="relative flex h-full flex-col bg-slate-50 overflow-y-auto safe-bottom-nav"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden file & directory inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length > 0) {
            const items = Array.from(list).map((file) => ({ file, pathSegments: [] }));
            void runUploadBatch(items.slice(0, MAX_BATCH_FILES), items.length > MAX_BATCH_FILES);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is supported on Chromium/WebKit/Firefox
        webkitdirectory=""
        directory=""
        className="hidden"
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length > 0) {
            const { items, truncated } = extractDirectoryInputFiles(list);
            void runUploadBatch(items, truncated);
          }
          e.target.value = "";
        }}
      />

      {/* Full-screen Drag & Drop Overlay */}
      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-6 pointer-events-none"
          >
            <motion.div
              initial={{ scale: 0.95 }}
              animate={{ scale: 1 }}
              className="w-full max-w-md rounded-3xl border-2 border-dashed border-white/60 bg-black/90 p-10 text-center text-white shadow-2xl"
            >
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-black">
                <IconUpload className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-lg font-semibold">Thả tệp hoặc cả thư mục vào đây</h2>
              <p className="mt-1.5 text-xs text-white/70">
                Tự động giữ nguyên cấu trúc thư mục con · Tối đa 1 GB/tệp · Tối đa {MAX_BATCH_FILES} tệp/lượt
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Signature Curved Black Header */}
      <div className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-black px-4 pt-6 pb-7 sm:px-6 sm:pt-7 sm:pb-8 text-white shadow-md">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium tracking-wide uppercase text-white/80">
                <IconFolder className="h-3.5 w-3.5 shrink-0" />
                LẠC Drive · Kho Lưu Trữ Tệp & Thư Mục
              </span>
              <h1 className="mt-2 text-xl sm:text-3xl font-light tracking-tight text-white">
                Quản lý Tài liệu & Thư mục
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-white/60">
                Kéo thả trực tiếp tệp hoặc cả thư mục từ máy tính · Giữ nguyên tên tiếng Việt · Tối đa 1 GB/tệp.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setNewFolderName("");
                  setShowNewFolderModal(true);
                }}
                className="press touch-target-row md:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
              >
                <IconPlus className="h-4 w-4" />
                <span>Thư mục mới</span>
              </button>
              <button
                onClick={() => folderInputRef.current?.click()}
                className="press touch-target-row md:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
              >
                <IconFolder className="h-3.5 w-3.5 shrink-0" />
                <span>Tải thư mục lên</span>
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="press touch-target-row md:min-h-0 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-slate-200 transition-colors shadow-sm"
              >
                <IconUpload className="h-3.5 w-3.5 shrink-0" />
                <span>Tải tệp lên</span>
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <span className="text-[11px] text-white/50 uppercase tracking-wider">Tổng số tệp</span>
              <p className="mt-1 text-xl font-light text-white">{stats.total_files} <span className="text-xs text-white/40">tệp</span></p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <span className="text-[11px] text-white/50 uppercase tracking-wider">Dung lượng đã dùng</span>
              <p className="mt-1 text-xl font-light text-white">{formatFileSize(stats.total_bytes)}</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <span className="text-[11px] text-white/50 uppercase tracking-wider">Giới hạn tải lên</span>
              <p className="mt-1 text-xl font-light text-white">1 GB <span className="text-xs text-white/40">/ tệp · {MAX_BATCH_FILES} tệp/lượt</span></p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="mx-auto max-w-6xl w-full px-4 sm:px-6 py-5 sm:py-6 space-y-5 flex-1">
        {/* Toolbar: Breadcrumbs + Search + View Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <nav className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 text-xs">
            <button
              onClick={() => setCurrentFolderId(null)}
              className={`touch-target-row md:min-h-0 shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 md:py-1 font-semibold transition-colors ${
                currentFolderId === null ? "bg-black text-white" : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              Kho Drive
            </button>
            {breadcrumbs.map((b, i) => {
              const isLast = i === breadcrumbs.length - 1;
              return (
                <div key={b.id} className="flex items-center gap-1.5 shrink-0">
                  <span className="text-slate-400">/</span>
                  <button
                    onClick={() => setCurrentFolderId(b.id)}
                    className={`touch-target-row md:min-h-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 md:py-1 font-medium transition-colors ${
                      isLast ? "bg-black text-white font-semibold" : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {b.name}
                  </button>
                </div>
              );
            })}
          </nav>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm thư mục hoặc tệp..."
                className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-slate-800 outline-none focus:border-black"
              />
            </div>
            <div className="inline-flex self-end sm:self-auto rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              <button
                onClick={() => setViewMode("grid")}
                className={`touch-target-row md:min-h-0 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  viewMode === "grid" ? "bg-black text-white" : "text-slate-600 hover:text-black"
                }`}
              >
                Lưới
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`touch-target-row md:min-h-0 rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  viewMode === "list" ? "bg-black text-white" : "text-slate-600 hover:text-black"
                }`}
              >
                Danh sách
              </button>
            </div>
          </div>
        </div>

        {/* Loading skeleton */}
        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton skeleton-card h-24" />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && folders.length === 0 && files.length === 0 && (
          <div className="rounded-3xl border-2 border-dashed border-slate-200 bg-white p-6 sm:p-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
              <IconFolder className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-slate-900">
              {search.trim() ? "Không tìm thấy thư mục hoặc tệp phù hợp" : "Thư mục này đang trống"}
            </h3>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Kéo thả tệp hoặc cả thư mục từ máy tính vào đây, hoặc bấm nút Tải lên ở góc trên.
            </p>
            <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2">
              <button
                onClick={() => setShowNewFolderModal(true)}
                className="touch-target-row md:min-h-0 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Tạo thư mục
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="touch-target-row md:min-h-0 rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Chọn tệp tải lên
              </button>
            </div>
          </div>
        )}

        {/* Folders Section */}
        {!isLoading && folders.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Thư mục ({folders.length})
            </h2>
            <div className={viewMode === "grid" ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" : "space-y-2"}>
              {folders.map((fl) => (
                <div
                  key={fl.id}
                  onClick={() => setCurrentFolderId(fl.id)}
                  className="lift group flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition-all hover:border-slate-400"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                      <IconFolder className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">{fl.name}</p>
                      <p className="text-[10px] text-slate-400">
                        {new Date(fl.updated_at).toLocaleDateString("vi-VN")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      title="Đổi tên thư mục"
                      aria-label="Đổi tên thư mục"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenameTarget({ kind: "folder", item: fl });
                        setRenameValue(fl.name);
                      }}
                      className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <IconEdit className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Xoá thư mục"
                      aria-label="Xoá thư mục"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (await confirmDialog({ title: `Xoá thư mục "${fl.name}"?`, body: "Mọi tệp và thư mục bên trong cũng bị xoá.", confirmLabel: "Xoá", danger: true })) {
                          deleteFolder.mutate(fl.id, {
                            onSuccess: () => toast.success("Đã xoá thư mục"),
                            onError: (err) => toast.error(err instanceof Error ? err.message : "Xoá thất bại"),
                          });
                        }
                      }}
                      className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-black"
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Files Section */}
        {!isLoading && files.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Tệp tin ({files.length})
            </h2>
            {viewMode === "grid" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {files.map((f) => {
                  const badge = fileBadge(f.filename, f.content_type);
                  return (
                    <div
                      key={f.id}
                      className="lift group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 transition-all hover:border-slate-400"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold tracking-wider ${badge.style}`}>
                            {badge.label}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900" title={f.filename}>
                              {f.filename}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              {formatFileSize(f.size_bytes)}
                              {f.created_at ? ` · ${new Date(f.created_at).toLocaleDateString("vi-VN")}` : ""}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-end gap-1 border-t border-slate-100 pt-2.5">
                        <button
                          onClick={() => handleDownload(f)}
                          className="touch-target-row md:min-h-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <IconDownload className="h-3.5 w-3.5" />
                          <span>Tải về</span>
                        </button>
                        <button
                          onClick={() => {
                            setRenameTarget({ kind: "file", item: f });
                            setRenameValue(f.filename);
                          }}
                          className="touch-target-row md:min-h-0 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                        >
                          Đổi tên
                        </button>
                        {folders.length > 0 && (
                          <button
                            onClick={() => setMoveFileTarget(f)}
                            className="touch-target-row md:min-h-0 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            Di chuyển
                          </button>
                        )}
                        <button
                          onClick={async () => {
                            if (await confirmDialog({ title: `Xoá tệp "${f.filename}"?`, confirmLabel: "Xoá", danger: true })) {
                              deleteFile.mutate(f.id, {
                                onSuccess: () => toast.success("Đã xoá tệp"),
                                onError: (err) => toast.error(err instanceof Error ? err.message : "Xoá thất bại"),
                              });
                            }
                          }}
                          className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-black"
                          title="Xoá tệp"
                          aria-label="Xoá tệp"
                        >
                          <IconTrash className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
                {files.map((f) => {
                  const badge = fileBadge(f.filename, f.content_type);
                  return (
                    <div key={f.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 hover:bg-slate-50">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ${badge.style}`}>
                          {badge.label}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900">{f.filename}</p>
                          <p className="text-[11px] text-slate-400">
                            {formatFileSize(f.size_bytes)}
                            {f.created_at ? ` · ${new Date(f.created_at).toLocaleString("vi-VN")}` : ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
                        <button
                          onClick={() => handleDownload(f)}
                          className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-black"
                          title="Tải xuống"
                          aria-label="Tải xuống"
                        >
                          <IconDownload className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            setRenameTarget({ kind: "file", item: f });
                            setRenameValue(f.filename);
                          }}
                          className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-black"
                          title="Đổi tên"
                          aria-label="Đổi tên"
                        >
                          <IconEdit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={async () => {
                            if (await confirmDialog({ title: `Xoá tệp "${f.filename}"?`, confirmLabel: "Xoá", danger: true })) {
                              deleteFile.mutate(f.id, { onSuccess: () => toast.success("Đã xoá tệp") });
                            }
                          }}
                          className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-black"
                          title="Xoá"
                          aria-label="Xoá"
                        >
                          <IconTrash className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Create Folder Modal */}
      <Modal
        open={showNewFolderModal}
        onClose={() => setShowNewFolderModal(false)}
        size="sm"
        title="Tạo thư mục mới"
      >
        <form onSubmit={handleCreateFolder} className="space-y-4">
          <input
            autoFocus
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="VD: Hợp đồng 2026"
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-black"
            required
          />
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={() => setShowNewFolderModal(false)} className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-xl px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
              Huỷ
            </button>
            <button type="submit" disabled={createFolder.isPending} className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
              Tạo thư mục
            </button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        size="sm"
        title={renameTarget?.kind === "folder" ? "Đổi tên thư mục" : "Đổi tên tệp"}
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <input
            autoFocus
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-slate-200 px-3 py-2 outline-none focus:border-black"
            required
          />
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button type="button" onClick={() => setRenameTarget(null)} className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-xl px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100">
              Huỷ
            </button>
            <button type="submit" className="touch-target-row md:min-h-0 w-full sm:w-auto rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
              Lưu thay đổi
            </button>
          </div>
        </form>
      </Modal>

      {/* Move File Modal */}
      <Modal
        open={Boolean(moveFileTarget)}
        onClose={() => setMoveFileTarget(null)}
        size="sm"
        title={moveFileTarget ? `Di chuyển "${moveFileTarget.filename}"` : "Di chuyển tệp"}
      >
        {moveFileTarget && (
          <div className="max-h-60 overflow-y-auto space-y-1">
            {currentFolderId && (
              <button
                onClick={() => {
                  updateFile.mutate(
                    { id: moveFileTarget.id, clear_folder: true },
                    { onSuccess: () => { toast.success("Đã chuyển ra thư mục gốc"); setMoveFileTarget(null); } },
                  );
                }}
                className="touch-target-row md:min-h-0 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <IconFolder className="h-4 w-4 shrink-0" />
                <span>Kho Drive (Thư mục gốc)</span>
              </button>
            )}
            {folders.map((fl) => (
              <button
                key={fl.id}
                onClick={() => {
                  updateFile.mutate(
                    { id: moveFileTarget.id, folder_id: fl.id },
                    { onSuccess: () => { toast.success(`Đã chuyển vào "${fl.name}"`); setMoveFileTarget(null); } },
                  );
                }}
                className="touch-target-row md:min-h-0 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <IconFolder className="h-4 w-4 shrink-0" />
                <span className="truncate">{fl.name}</span>
              </button>
            ))}
          </div>
        )}
      </Modal>

      {/* Floating Upload Progress Drawer */}
      <AnimatePresence>
        {uploadQueue.length > 0 && showQueue && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed left-3 right-3 bottom-[calc(var(--mobile-tab-bar-height)+env(safe-area-inset-bottom,0px)+0.5rem)] md:bottom-4 sm:left-auto sm:right-4 z-40 w-auto sm:w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between bg-black px-4 py-2 text-white">
              <span className="text-xs font-semibold">
                Tiến trình tải lên ({uploadQueue.filter((t) => t.status === "done").length}/{uploadQueue.length})
              </span>
              <button
                onClick={() => setShowQueue(false)}
                aria-label="Đóng tiến trình tải lên"
                className="touch-target md:min-h-0 md:min-w-0 inline-flex items-center justify-center rounded-lg text-white/70 hover:text-white"
              >
                <IconX className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 p-2">
              {uploadQueue.map((t) => (
                <div key={t.id} className="py-2 px-1.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-medium text-slate-800">{t.name}</span>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                      {t.status === "done" ? "Xong" : t.status === "error" ? "Lỗi" : `${t.progress}%`}
                    </span>
                  </div>
                  <p className="truncate text-[10px] text-slate-400">
                    {t.error ? <span className="text-slate-900 font-medium">{t.error}</span> : `${t.folderLabel} · ${formatFileSize(t.size)}`}
                  </p>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full transition-all motion-reduce:transition-none ${t.status === "error" ? "bg-slate-400" : "bg-black"}`}
                      style={{ width: `${t.progress}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
