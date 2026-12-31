import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "../lib/api";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useDoc, useSearch, useUpdateDoc, type Doc } from "../lib/docs";
import { ensureFolderPath, extractDroppedItems, formatFileSize, getFile, uploadFile, useDriveSearch, type QueuedUploadItem } from "../lib/files";
import {
  atLeast,
  useListing,
  useMoveTargets,
  useRecent,
  useTrash,
  useTreeAction,
  type TreeItem,
} from "../lib/doclib";
import { DocEditor } from "../components/DocEditor";
import { ShareDialog } from "../components/ShareDialog";
import { Modal } from "../components/motion";
import { confirmDialog } from "../components/confirm";
import { usePrompt } from "../components/PromptModal";
import {
  IconChevronLeft,
  IconDocs,
  IconFileText,
  IconFolder,
  IconLock,
  IconMore,
  IconPlus,
  IconSearch,
  IconUpload,
} from "../components/Icons";

type Section = "all" | "recent" | "trash";
const SECTIONS: { value: Section; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "recent", label: "Gần đây" },
  { value: "trash", label: "Thùng rác" },
];

const day = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const chip = (on: boolean) =>
  `touch-target-row rounded-full px-3 py-1 text-xs font-medium md:min-h-0 ${on ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`;

const hit = (kind: "folder" | "file", id: string, name: string, updated_at: string, size_bytes = 0): TreeItem => ({
  kind, id, name, parent_id: null, folder_id: null, visibility: "workspace", owner_id: "", owner_name: "",
  updated_at, size_bytes, content_type: "", trashed_at: null, my_access: "view",
});

/**
 * The one "Tài liệu" screen: a folder tree holding documents and uploaded files, with sharing,
 * moving, recent items and the trash. On phones it is a drill-down list; a document opens full screen.
 */
export function DocsPage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const [params, setParams] = useSearchParams();
  const folderId = params.get("folder") ?? "";
  const activeId = params.get("doc") ?? undefined;
  const [section, setSection] = useState<Section>("all");
  const [q, setQ] = useState("");
  const [menuFor, setMenuFor] = useState<TreeItem | null>(null);
  const [shareFor, setShareFor] = useState<TreeItem | null>(null);
  const [moveFor, setMoveFor] = useState<TreeItem | null>(null);
  const { ask, modal } = usePrompt();
  const fileInput = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  const listing = useListing(folderId);
  const recent = useRecent(section === "recent");
  const trash = useTrash(section === "trash");
  const { data: results } = useSearch(q);
  const { data: driveHits } = useDriveSearch(q);
  const [dragging, setDragging] = useState(false);
  const action = useTreeAction();
  const refresh = () => qc.invalidateQueries({ queryKey: ["doc-lib"] });

  const go = (next: { folder?: string; doc?: string }) => {
    const p = new URLSearchParams();
    if (next.folder) p.set("folder", next.folder);
    if (next.doc) p.set("doc", next.doc);
    setParams(p);
  };
  const openDoc = (id: string) => go({ folder: folderId, doc: id });

  const create = useMutation({
    mutationFn: (kind: "document" | "folder") =>
      kind === "document"
        ? api<Doc>("/documents", { method: "POST", body: JSON.stringify({ title: "Tài liệu mới", folder_id: folderId || undefined }) })
        : ask({ title: "Tên thư mục", placeholder: "VD: Hợp đồng 2026", confirmLabel: "Tạo" }).then((name) =>
            name ? api<{ id: string }>("/files/folders", { method: "POST", body: JSON.stringify({ name, parent_id: folderId || undefined }) }) : null,
          ),
    onSuccess: (res, kind) => {
      refresh();
      if (kind === "document" && res) openDoc((res as Doc).id);
    },
    onError: (e) => toast.error(e.message),
  });

  const uploadAll = async (items: QueuedUploadItem[], truncated = false) => {
    if (!items.length) return;
    const id = toast.loading(`Đang tải lên 0/${items.length}`);
    const folders = new Map<string, string | undefined>([["", folderId || undefined]]);
    let done = 0;
    for (const { file, pathSegments } of items) {
      const path = pathSegments.join("/");
      try {
        if (!folders.has(path)) folders.set(path, (await ensureFolderPath(folderId || undefined, pathSegments)).id);
        await uploadFile(file, {
          folderId: folders.get(path),
          drive: true,
          onProgress: (pct) => toast.loading(`Đang tải lên ${done + 1}/${items.length}: ${file.name} (${pct}%)`, { id }),
        });
        done++;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `Không tải lên được ${file.name}`);
      }
    }
    toast.dismiss(id);
    if (done) toast.success(done === 1 && items.length === 1 ? `Đã tải lên ${items[0].file.name}` : `Đã tải lên ${done}/${items.length} tệp`);
    if (truncated) toast.error("Thư mục quá lớn, chỉ tải lên 1.000 tệp đầu tiên");
    refresh();
  };

  const openItem = async (it: TreeItem) => {
    if (it.kind === "folder") return go({ folder: it.id });
    if (it.kind === "document") return openDoc(it.id);
    const tab = window.open("", "_blank"); // opened inside the click so pop-up blockers allow it
    try {
      const f = await getFile(it.id);
      if (tab && f.download_url) tab.location.href = f.download_url;
    } catch (e) {
      tab?.close();
      toast.error(e instanceof Error ? e.message : "Không mở được tệp");
    }
  };

  const doAction = (path: string, method: string, done: string, body?: unknown) =>
    action.mutate({ path, method, body }, { onSuccess: () => toast.success(done), onError: (e) => toast.error(e.message) });

  const rename = async (it: TreeItem) => {
    const name = await ask({ title: "Đổi tên", defaultValue: it.name, confirmLabel: "Lưu" });
    if (!name || name === it.name) return;
    const req =
      it.kind === "folder"
        ? api(`/files/folders/${it.id}`, { method: "PATCH", body: JSON.stringify({ name }) })
        : it.kind === "file"
          ? api(`/files/${it.id}`, { method: "PATCH", body: JSON.stringify({ filename: name }) })
          : api(`/documents/${it.id}`, { method: "PATCH", body: JSON.stringify({ title: name }) });
    req.then(refresh, (e: Error) => toast.error(e.message));
  };

  if (!ws) {
    return <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">Vui lòng chọn Không gian làm việc</div>;
  }

  const canAdd = atLeast("edit", listing.data?.my_access);
  const crumbs = listing.data?.breadcrumbs ?? [];
  const parentOf = crumbs.length > 1 ? crumbs[crumbs.length - 2].id : "";

  let body: JSX.Element;
  if (q.trim().length > 1) {
    body = (
      <List
        title="Kết quả tìm kiếm"
        loading={false}
        error={false}
        empty="Không tìm thấy tài liệu"
        items={[
          ...(driveHits?.folders ?? []).map((f) => hit("folder", f.id, f.name, f.updated_at)),
          ...(driveHits?.files ?? []).map((f) => hit("file", f.id, f.filename, f.updated_at ?? "", f.size_bytes)),
          ...(results ?? []).map((r) => ({
          kind: "document" as const,
          id: r.id,
          name: r.title,
          parent_id: r.parent_id,
          folder_id: r.folder_id ?? null,
          visibility: r.visibility,
          owner_id: r.created_by,
          owner_name: "",
          updated_at: r.updated_at ?? "",
          size_bytes: 0,
          content_type: "",
          trashed_at: null,
          my_access: "view" as const,
        }))]}
        activeId={activeId}
        onOpen={(it) => {
          if (it.kind !== "file") setQ("");
          void openItem(it);
        }}
      />
    );
  } else if (section === "recent") {
    body = (
      <List
        loading={recent.isLoading}
        error={recent.isError}
        onRetry={() => recent.refetch()}
        empty="Chưa mở hoặc sửa gì gần đây"
        items={recent.data ?? []}
        activeId={activeId}
        onOpen={openItem}
        onMenu={setMenuFor}
      />
    );
  } else if (section === "trash") {
    body = (
      <div className="flex flex-col gap-2">
        <p className="px-2 text-[11px] text-slate-500">Mục trong thùng rác được giữ {trash.data?.keep_days ?? 30} ngày rồi tự xóa hẳn.</p>
        <List
          loading={trash.isLoading}
          error={trash.isError}
          onRetry={() => trash.refetch()}
          empty="Thùng rác trống"
          items={trash.data?.items ?? []}
          renderActions={(it) => (
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                className="touch-target-row rounded-lg border border-slate-200 px-2 text-[11px] font-medium hover:bg-slate-50 md:min-h-0 md:py-1"
                onClick={() => doAction(`/${it.kind}/${it.id}/restore`, "POST", "Đã khôi phục")}
              >
                Khôi phục
              </button>
              <button
                type="button"
                className="touch-target-row rounded-lg px-2 text-[11px] font-medium text-red-600 hover:bg-red-50 md:min-h-0 md:py-1"
                onClick={async () => {
                  if (await confirmDialog({ title: `Xóa hẳn "${it.name}"?`, body: "Không khôi phục được nữa.", confirmLabel: "Xóa hẳn", danger: true }))
                    doAction(`/${it.kind}/${it.id}`, "DELETE", "Đã xóa hẳn");
                }}
              >
                Xóa hẳn
              </button>
            </div>
          )}
        />
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-1">
        {folderId && (
          <nav className="flex flex-wrap items-center gap-1 px-1 pb-1 text-[11px] text-slate-500">
            <button type="button" className="touch-target-row flex items-center gap-1 rounded px-1 hover:bg-slate-100 md:min-h-0" onClick={() => go({ folder: parentOf })}>
              <IconChevronLeft className="h-3.5 w-3.5" /> Lên
            </button>
            <button type="button" className="rounded px-1 hover:underline" onClick={() => go({})}>
              Tất cả
            </button>
            {crumbs.map((c) => (
              <span key={c.id} className="flex items-center gap-1">
                /
                <button type="button" className="max-w-[10rem] truncate rounded px-1 hover:underline" onClick={() => go({ folder: c.id })}>
                  {c.name}
                </button>
              </span>
            ))}
          </nav>
        )}
        <List
          loading={listing.isLoading}
          error={listing.isError}
          onRetry={() => listing.refetch()}
          empty={folderId ? "Thư mục trống" : "Chưa có tài liệu nào. Tạo tài liệu hoặc tải tệp lên để bắt đầu."}
          items={listing.data?.items ?? []}
          activeId={activeId}
          onOpen={openItem}
          onMenu={setMenuFor}
        />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-white">
      {modal}
      <aside className={`flex h-full w-full flex-col border-r border-slate-200 bg-white md:w-80 md:shrink-0 ${activeId ? "hidden md:flex" : "flex"}`}>
        <div className="space-y-2 border-b border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900">Tài liệu</h1>
            {section === "all" && canAdd && (
              <div className="flex gap-1">
                <button
                  type="button"
                  title="Thư mục mới"
                  onClick={() => create.mutate("folder")}
                  className="touch-target flex items-center justify-center rounded-md border border-slate-200 px-2 text-slate-600 hover:bg-slate-50 md:min-h-0 md:min-w-0 md:py-1"
                >
                  <IconFolder className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Tải tệp lên"
                  onClick={() => fileInput.current?.click()}
                  className="touch-target flex items-center justify-center rounded-md border border-slate-200 px-2 text-slate-600 hover:bg-slate-50 md:min-h-0 md:min-w-0 md:py-1"
                >
                  <IconUpload className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => create.mutate("document")}
                  disabled={create.isPending}
                  className="touch-target-row rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 md:min-h-0 md:px-2.5"
                >
                  <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                  Tài liệu
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    void uploadAll(Array.from(e.target.files ?? []).map((file) => ({ file, pathSegments: [] })));
                    e.target.value = "";
                  }}
                />
              </div>
            )}
          </div>
          <div className="flex gap-1.5">
            {SECTIONS.map((s) => (
              <button key={s.value} type="button" className={chip(section === s.value)} onClick={() => setSection(s.value)}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="relative flex items-center">
            <IconSearch className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Tìm tài liệu…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="input-mobile-safe w-full rounded-lg bg-slate-100/80 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 outline-none focus:bg-white focus:ring-1 focus:ring-slate-300 md:h-8"
            />
          </div>
        </div>
        <div
          className={`flex-1 overflow-y-auto p-2 safe-bottom-nav ${dragging ? "bg-slate-100 ring-2 ring-inset ring-slate-400" : ""}`}
          onDragOver={(e) => {
            if (section !== "all" || !canAdd || !e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            if (!dragging) return;
            e.preventDefault();
            setDragging(false);
            void extractDroppedItems(e.dataTransfer).then(({ items, truncated }) => uploadAll(items, truncated));
          }}
        >
          {body}
        </div>
      </aside>

      <section className={`flex h-full flex-1 flex-col overflow-y-auto bg-white ${!activeId ? "hidden md:flex" : "flex"}`}>
        {activeId ? (
          <DocPane docId={activeId} onBack={() => go({ folder: folderId })} onShare={(it) => setShareFor(it)} />
        ) : (
          <div className="hidden h-full items-center justify-center text-xs text-slate-400 md:flex">Chọn hoặc tạo một tài liệu để bắt đầu</div>
        )}
      </section>

      {menuFor && (
        <Modal open onClose={() => setMenuFor(null)} title={menuFor.name} size="sm">
          <div className="flex flex-col">
            {(menuFor.kind === "document" ? atLeast("edit", menuFor.my_access) : atLeast("manage", menuFor.my_access)) && (
              <MenuButton label="Đổi tên" onClick={() => { const it = menuFor; setMenuFor(null); void rename(it); }} />
            )}
            <MenuButton label="Chia sẻ và quyền" onClick={() => { setShareFor(menuFor); setMenuFor(null); }} />
            {atLeast("manage", menuFor.my_access) && (
              <>
                <MenuButton label="Chuyển tới thư mục…" onClick={() => { setMoveFor(menuFor); setMenuFor(null); }} />
                <MenuButton
                  label="Chuyển vào thùng rác"
                  danger
                  onClick={() => {
                    const it = menuFor;
                    setMenuFor(null);
                    doAction(`/${it.kind}/${it.id}/trash`, "POST", "Đã chuyển vào thùng rác");
                    if (it.id === activeId) go({ folder: folderId });
                  }}
                />
              </>
            )}
          </div>
        </Modal>
      )}
      {shareFor && <ShareDialog kind={shareFor.kind} id={shareFor.id} name={shareFor.name} onClose={() => setShareFor(null)} />}
      {moveFor && (
        <MoveDialog
          item={moveFor}
          onClose={() => setMoveFor(null)}
          onMove={(target) => {
            const it = moveFor;
            setMoveFor(null);
            doAction(`/${it.kind}/${it.id}/move`, "POST", "Đã chuyển", { folder_id: target });
          }}
        />
      )}
    </div>
  );
}

function MenuButton({ label, onClick, danger }: { label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`touch-target-row rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 ${danger ? "text-red-600" : "text-slate-800"}`}
    >
      {label}
    </button>
  );
}

function ItemIcon({ it, active }: { it: TreeItem; active: boolean }) {
  const cls = `h-4 w-4 shrink-0 ${active ? "text-white" : "text-slate-400"}`;
  if (it.kind === "folder") return <IconFolder className={cls} />;
  if (it.kind === "file") return <IconFileText className={cls} />;
  return <IconDocs className={cls} />;
}

function List({
  title,
  items,
  loading,
  error,
  onRetry,
  empty,
  activeId,
  onOpen,
  onMenu,
  renderActions,
}: {
  title?: string;
  items: TreeItem[];
  loading: boolean;
  error: boolean;
  onRetry?: () => void;
  empty: string;
  activeId?: string;
  onOpen?: (it: TreeItem) => void;
  onMenu?: (it: TreeItem) => void;
  renderActions?: (it: TreeItem) => JSX.Element;
}) {
  if (loading)
    return (
      <div className="space-y-1.5 p-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton skeleton-row w-full" />
        ))}
      </div>
    );
  if (error)
    return (
      <div className="flex flex-col items-center gap-2 p-6 text-center text-xs text-slate-500">
        Không tải được danh sách.
        {onRetry && (
          <button type="button" onClick={onRetry} className="touch-target-row rounded-lg border border-slate-200 px-3 font-medium text-slate-700 md:min-h-0 md:py-1">
            Thử lại
          </button>
        )}
      </div>
    );
  if (items.length === 0) return <div className="px-2 py-6 text-center text-xs text-slate-400">{empty}</div>;
  // Sub-pages list under their page, indented one step per level.
  const depth = (it: TreeItem) => {
    let d = 0;
    let p = it.parent_id;
    while (p && d < 6) {
      const parent = items.find((x) => x.id === p);
      if (!parent) break;
      d++;
      p = parent.parent_id;
    }
    return d;
  };
  const ordered: TreeItem[] = [];
  const add = (it: TreeItem) => {
    ordered.push(it);
    items.filter((c) => c.kind === "document" && c.parent_id === it.id).forEach(add);
  };
  items.filter((it) => !(it.kind === "document" && it.parent_id && items.some((x) => x.id === it.parent_id))).forEach(add);
  return (
    <div className="enter space-y-0.5">
      {title && <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">{title}</div>}
      {ordered.map((it) => {
        const active = it.id === activeId;
        return (
          <div
            key={`${it.kind}:${it.id}`}
            className={`group flex items-center gap-2 rounded-lg px-2 text-xs ${active ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            style={{ paddingLeft: `${0.5 + depth(it) * 1}rem` }}
          >
            <button
              type="button"
              disabled={!onOpen}
              onClick={() => onOpen?.(it)}
              className="touch-target-row flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left md:min-h-0"
            >
              <ItemIcon it={it} active={active} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{it.name || "Chưa đặt tên"}</span>
                {(it.owner_name || it.updated_at) && (
                  <span className={`block truncate text-[10px] ${active ? "text-white/70" : "text-slate-400"}`}>
                    {[it.owner_name, it.updated_at && day(it.updated_at), it.kind === "file" && formatFileSize(it.size_bytes)].filter(Boolean).join(" · ")}
                  </span>
                )}
              </span>
            </button>
            {it.visibility === "private" && <IconLock className="h-3 w-3 shrink-0 opacity-60" />}
            {renderActions?.(it)}
            {onMenu && (
              <button
                type="button"
                aria-label={`Thao tác với ${it.name}`}
                onClick={() => onMenu(it)}
                className={`touch-target flex shrink-0 items-center justify-center rounded md:min-h-0 md:min-w-0 md:p-1 ${active ? "hover:bg-white/20" : "text-slate-400 hover:bg-slate-200"}`}
              >
                <IconMore className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MoveDialog({ item, onClose, onMove }: { item: TreeItem; onClose: () => void; onMove: (folderId: string) => void }) {
  const { data, isLoading } = useMoveTargets(true);
  const byId = new Map((data ?? []).map((f) => [f.id, f]));
  const path = (f: TreeItem) => {
    const parts = [f.name];
    let p = f.folder_id;
    for (let i = 0; p && i < 20; i++) {
      const up = byId.get(p);
      if (!up) break;
      parts.unshift(up.name);
      p = up.folder_id;
    }
    return parts.join(" / ");
  };
  // A folder cannot go inside itself or its own sub-folders.
  const inside = (f: TreeItem) => {
    for (let cur: TreeItem | undefined = f, i = 0; cur && i < 30; cur = cur.folder_id ? byId.get(cur.folder_id) : undefined, i++)
      if (cur.id === item.id) return true;
    return false;
  };
  const targets = (data ?? []).filter((f) => !(item.kind === "folder" && inside(f))).sort((a, b) => path(a).localeCompare(path(b), "vi"));
  return (
    <Modal open onClose={onClose} title={`Chuyển "${item.name}" tới`} size="sm">
      <div className="flex max-h-[60dvh] flex-col overflow-y-auto">
        <MenuButton label="Thư mục gốc" onClick={() => onMove("")} />
        {isLoading && <div className="skeleton skeleton-row w-full" />}
        {targets.map((f) => (
          <MenuButton key={f.id} label={path(f)} onClick={() => onMove(f.id)} />
        ))}
      </div>
    </Modal>
  );
}

function DocPane({ docId, onBack, onShare }: { docId: string; onBack: () => void; onShare: (it: TreeItem) => void }) {
  const { data: doc, isError, refetch } = useDoc(docId);
  const update = useUpdateDoc(docId);
  const [title, setTitle] = useState<string>();
  const value = title ?? doc?.title ?? "";
  const canEdit = atLeast("edit", doc?.my_access);

  const asItem = (): TreeItem | null =>
    doc
      ? {
          kind: "document",
          id: doc.id,
          name: doc.title,
          parent_id: doc.parent_id,
          folder_id: doc.folder_id ?? null,
          visibility: doc.visibility,
          owner_id: doc.created_by,
          owner_name: "",
          updated_at: doc.updated_at ?? "",
          size_bytes: 0,
          content_type: "",
          trashed_at: null,
          my_access: doc.my_access ?? "view",
        }
      : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-2 md:hidden">
        <button type="button" onClick={onBack} aria-label="Quay lại danh sách tài liệu" className="touch-target flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100">
          <IconChevronLeft className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs font-semibold text-slate-800">{value || "Tài liệu"}</span>
        <div className="w-11 shrink-0" />
      </div>

      {isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-slate-500">
          Không mở được tài liệu, có thể bạn không còn quyền hoặc nó đã bị xóa.
          <button type="button" onClick={() => refetch()} className="touch-target-row rounded-lg border border-slate-200 px-3 font-medium text-slate-700 md:min-h-0 md:py-1">
            Thử lại
          </button>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-5 safe-bottom-nav md:p-10">
          <input
            className="w-full border-0 text-xl font-bold tracking-tight text-slate-900 placeholder-slate-300 outline-none sm:text-2xl md:text-3xl"
            value={value}
            readOnly={!canEdit}
            placeholder="Chưa đặt tên"
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title !== undefined && title !== doc?.title)
                update.mutate({ title }, { onError: (e) => toast.error(e.message) });
            }}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{doc?.visibility === "private" ? "Giới hạn: chỉ người được chia sẻ" : "Cả công ty"}</span>
            <span>·</span>
            <button
              type="button"
              className="touch-target-row inline-flex items-center text-slate-700 underline hover:text-slate-900 md:min-h-0"
              onClick={() => {
                const it = asItem();
                if (it) onShare(it);
              }}
            >
              Chia sẻ
            </button>
            {!canEdit && doc && <span>· Bạn chỉ có quyền xem</span>}
          </div>
          <div className="mt-5 md:mt-6">{doc && <DocEditor docId={docId} docTitle={value} canEdit={canEdit} />}</div>
        </div>
      )}
    </div>
  );
}
