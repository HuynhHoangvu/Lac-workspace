import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import {
  useCreateDoc,
  useCreateSpace,
  useDoc,
  useDocTree,
  useSearch,
  useSpaces,
  useUpdateDoc,
  type Doc,
} from "../lib/docs";
import { DocEditor } from "../components/DocEditor";
import { IconChevronLeft, IconDocs, IconSearch, IconLock, IconPlus } from "../components/Icons";
import { usePrompt } from "../components/PromptModal";

export function DocsPage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data: spaces } = useSpaces(ws);
  const createSpace = useCreateSpace(ws);
  const [spaceId, setSpaceId] = useState("");
  const { ask, modal } = usePrompt();
  const { data: tree, isLoading: treeLoading } = useDocTree(ws, spaceId);
  const createDoc = useCreateDoc(ws, spaceId);
  // Source links from the AI assistant open /docs?doc=<id>.
  const [searchParams] = useSearchParams();
  const [activeId, setActiveId] = useState<string | undefined>(searchParams.get("doc") ?? undefined);
  const [q, setQ] = useState("");
  const { data: results } = useSearch(q);

  if (!ws) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">
        Vui lòng chọn Không gian làm việc
      </div>
    );
  }

  const roots = (tree ?? []).filter((d) => !d.parent_id);
  const childrenOf = (id: string) => (tree ?? []).filter((d) => d.parent_id === id);

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-white">
      {modal}
      {/* Docs Tree Navigation (Full width on mobile when no doc selected, 280px on desktop) */}
      <aside
        className={`flex h-full w-full flex-col border-r border-slate-200 bg-white md:w-72 md:shrink-0 ${
          activeId ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="space-y-2 border-b border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-sm font-semibold text-slate-900 tracking-tight">Tài liệu & Wiki</h1>
            <button
              type="button"
              className="touch-target-row rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 md:min-h-0 md:px-2.5"
              onClick={() =>
                createDoc.mutate({ title: "Tài liệu mới" }, { onSuccess: (d) => setActiveId(d.id) })
              }
            >
              <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
              Tạo mới
            </button>
          </div>

          <select
            className="input-mobile-safe w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 outline-none md:h-8"
            value={spaceId}
            onChange={(e) => setSpaceId(e.target.value)}
          >
            <option value="">Tài liệu cá nhân</option>
            {spaces?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="touch-target-row w-full rounded border border-dashed border-slate-300 py-1 text-center text-[11px] font-medium text-slate-500 hover:bg-slate-50 md:min-h-0"
            onClick={async () => {
              const name = await ask({ title: "Tên Không gian Wiki mới", placeholder: "VD: Sổ tay đội ngũ", confirmLabel: "Tạo" });
              if (name) createSpace.mutate(name);
            }}
          >
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Không gian Wiki mới
          </button>

          {/* Search bar */}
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

        {/* Tree List */}
        <div className="flex-1 overflow-y-auto p-2 safe-bottom-nav">
          {q.trim() ? (
            <div className="space-y-1">
              <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">Kết quả tìm kiếm</div>
              {results?.length === 0 && (
                <div className="px-2 py-3 text-center text-xs text-slate-400">Không tìm thấy tài liệu</div>
              )}
              {results?.map((r, i) => (
                <button
                  type="button"
                  key={r.id}
                  onClick={() => {
                    setActiveId(r.id);
                    setQ("");
                  }}
                  className="reveal-item touch-target-row flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 md:min-h-0"
                  style={{ animationDelay: `${Math.min(i, 12) * 0.04}s` }}
                >
                  <IconDocs className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="truncate">{r.title}</span>
                </button>
              ))}
            </div>
          ) : treeLoading ? (
            <div className="space-y-1.5 p-1">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center gap-2 px-1.5">
                  <div className="skeleton skeleton-row w-full" />
                </div>
              ))}
            </div>
          ) : roots.length === 0 ? (
            <div className="reveal flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <IconDocs className="h-10 w-10 text-gray-300" />
              <h3 className="text-sm font-semibold text-slate-600">Chưa có tài liệu nào</h3>
              <p className="max-w-[220px] text-xs text-slate-400">
                Tạo tài liệu đầu tiên trong không gian này để bắt đầu xây dựng wiki của bạn.
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {roots.map((d, i) => (
                <div
                  key={d.id}
                  className="reveal-item space-y-0.5"
                  style={{ animationDelay: `${Math.min(i, 12) * 0.04}s` }}
                >
                  <DocRow
                    doc={d}
                    active={d.id === activeId}
                    onClick={() => setActiveId(d.id)}
                    onAddSubpage={() =>
                      createDoc.mutate(
                        { title: "Trang con mới", parent_id: d.id },
                        { onSuccess: (nd) => setActiveId(nd.id) },
                      )
                    }
                  />
                  {childrenOf(d.id).map((c, j) => (
                    <div
                      key={c.id}
                      className="reveal-item pl-4"
                      style={{ animationDelay: `${Math.min(i + j + 1, 12) * 0.04}s` }}
                    >
                      <DocRow
                        doc={c}
                        active={c.id === activeId}
                        onClick={() => setActiveId(c.id)}
                        onAddSubpage={() =>
                          createDoc.mutate(
                            { title: "Trang con mới", parent_id: c.id },
                            { onSuccess: (nd) => setActiveId(nd.id) },
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Doc Editor Pane */}
      <section
        className={`flex h-full flex-1 flex-col overflow-y-auto bg-white ${
          !activeId ? "hidden md:flex" : "flex"
        }`}
      >
        {activeId ? (
          <DocPane docId={activeId} spaceId={spaceId} onBack={() => setActiveId(undefined)} />
        ) : (
          <div className="hidden h-full items-center justify-center text-xs text-slate-400 md:flex">
            Chọn hoặc tạo một tài liệu để bắt đầu
          </div>
        )}
      </section>
    </div>
  );
}

function DocRow({
  doc,
  active,
  onClick,
  onAddSubpage,
}: {
  doc: Doc;
  active: boolean;
  onClick: () => void;
  onAddSubpage?: () => void;
}) {
  return (
    <div
      className={`group flex w-full items-center gap-2 truncate rounded-lg px-2.5 py-1 text-left text-xs transition-colors motion-reduce:transition-none ${
        active ? "bg-slate-900 text-white font-medium" : "text-slate-700 hover:bg-slate-100"
      }`}
    >
      <button type="button" onClick={onClick} className="touch-target-row flex min-w-0 flex-1 items-center gap-2 truncate md:min-h-0">
        <IconDocs className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-slate-400"}`} />
        <span className="truncate">{doc.title || "Tài liệu chưa đặt tên"}</span>
      </button>
      {doc.visibility === "private" && (
        <IconLock className="w-3 h-3 text-slate-400 shrink-0" />
      )}
      {onAddSubpage && (
        <button
          type="button"
          title="Thêm trang con"
          onClick={(e) => {
            e.stopPropagation();
            onAddSubpage();
          }}
          className={`touch-target flex shrink-0 items-center justify-center rounded px-1.5 text-xs transition-opacity motion-reduce:transition-none md:min-h-0 md:min-w-0 md:opacity-0 md:group-hover:opacity-100 ${
            active ? "text-white hover:bg-white/20" : "text-slate-400 hover:bg-slate-200"
          }`}
        >
          <IconPlus className="mx-auto h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function DocPane({
  docId,
  spaceId,
  onBack,
}: {
  docId: string;
  spaceId: string;
  onBack: () => void;
}) {
  const { data: doc } = useDoc(docId);
  const update = useUpdateDoc(docId);
  const [title, setTitle] = useState<string>();

  const value = title ?? doc?.title ?? "";
  void spaceId;

  return (
    <div className="flex h-full flex-col">
      {/* Mobile Top Header with Back */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-2 md:hidden">
        <button
          type="button"
          onClick={onBack}
          aria-label="Quay lại danh sách tài liệu"
          className="touch-target flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
        >
          <IconChevronLeft className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs font-semibold text-slate-800">{value || "Tài liệu"}</span>
        <div className="w-11 shrink-0" />
      </div>

      <div className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto px-4 py-5 safe-bottom-nav md:p-10">
        <input
          className="w-full border-0 text-xl font-bold tracking-tight text-slate-900 outline-none sm:text-2xl md:text-3xl placeholder-slate-300"
          value={value}
          placeholder="Chưa đặt tên"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            if (title !== undefined && title !== doc?.title) update.mutate({ title });
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{doc?.visibility === "private" ? "Chỉ mình tôi" : "Toàn bộ Workspace"}</span>
          <span>·</span>
          <button
            type="button"
            className="touch-target-row inline-flex items-center text-slate-700 underline hover:text-slate-900 md:min-h-0"
            onClick={() =>
              update.mutate({ visibility: doc?.visibility === "private" ? "workspace" : "private" })
            }
          >
            Đổi quyền truy cập
          </button>
        </div>
        <div className="mt-5 md:mt-6">
          <DocEditor docId={docId} docTitle={value} />
        </div>
      </div>
    </div>
  );
}
