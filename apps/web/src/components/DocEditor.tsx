import { useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Editor, EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { toast } from "sonner";
import { getCollabToken, saveText } from "../lib/docs";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useAuth } from "../lib/auth";
import { useWorkspaces } from "../lib/workspaces";
import { IconClock, IconFileText, IconPrinter } from "./Icons";
import { VersionHistory } from "./VersionHistory";
import { restoreInto } from "../lib/docVersions";

// Empty VITE_REALTIME_URL = same-origin /collab proxy (single container).
const REALTIME_URL =
  (import.meta.env.VITE_REALTIME_URL ?? "ws://localhost:1234") ||
  `${window.location.origin.replace(/^http/, "ws")}/collab`;

const CURSOR_COLORS = [
  "#f97316",
  "#22c55e",
  "#3b82f6",
  "#ec4899",
  "#a855f7",
  "#14b8a6",
  "#eab308",
  "#ef4444",
];

function colorForId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return CURSOR_COLORS[hash % CURSOR_COLORS.length];
}

type SlashItem = {
  title: string;
  description: string;
  run: (editor: Editor) => void;
};

function buildSlashItems(): SlashItem[] {
  return [
    {
      title: "Văn bản",
      description: "Đoạn văn bản thường",
      run: (editor) => editor.chain().focus().setParagraph().run(),
    },
    {
      title: "Tiêu đề 1",
      description: "Tiêu đề lớn",
      run: (editor) => editor.chain().focus().setHeading({ level: 1 }).run(),
    },
    {
      title: "Tiêu đề 2",
      description: "Tiêu đề vừa",
      run: (editor) => editor.chain().focus().setHeading({ level: 2 }).run(),
    },
    {
      title: "Tiêu đề 3",
      description: "Tiêu đề nhỏ",
      run: (editor) => editor.chain().focus().setHeading({ level: 3 }).run(),
    },
    {
      title: "Danh sách gạch đầu dòng",
      description: "Danh sách không thứ tự",
      run: (editor) => editor.chain().focus().toggleBulletList().run(),
    },
    {
      title: "Danh sách đánh số",
      description: "Danh sách có thứ tự",
      run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      title: "Việc cần làm",
      description: "Danh sách công việc có checkbox",
      run: (editor) => editor.chain().focus().toggleTaskList().run(),
    },
    {
      title: "Trích dẫn",
      description: "Khối trích dẫn",
      run: (editor) => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      title: "Khối mã",
      description: "Khối mã nguồn có định dạng cố định",
      run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
    },
    {
      title: "Đường phân cách",
      description: "Đường kẻ ngang phân tách nội dung",
      run: (editor) => editor.chain().focus().setHorizontalRule().run(),
    },
    {
      title: "Bảng",
      description: "Bảng 3x3 có tiêu đề",
      run: (editor) =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
  ];
}

function useSlashMenu(editor: Editor | null) {
  const [state, setState] = useState<{
    open: boolean;
    query: string;
    rangeFrom: number;
    rangeTo: number;
    top: number;
    left: number;
    index: number;
  }>({ open: false, query: "", rangeFrom: 0, rangeTo: 0, top: 0, left: 0, index: 0 });

  useEffect(() => {
    if (!editor) return;

    const close = () => setState((s) => (s.open ? { ...s, open: false } : s));

    const onUpdate = () => {
      const { state: es } = editor;
      const { $from } = es.selection;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
      const match = /(?:^|\s)\/([a-zA-Z0-9À-ỹ]*)$/.exec(textBefore);
      if (!match) {
        close();
        return;
      }
      const query = match[1] ?? "";
      const from = $from.pos - query.length - 1;
      const coords = editor.view.coordsAtPos($from.pos);
      const container = editor.view.dom.getBoundingClientRect();
      setState({
        open: true,
        query,
        rangeFrom: from,
        rangeTo: $from.pos,
        top: coords.bottom - container.top + 4,
        left: coords.left - container.left,
        index: 0,
      });
    };

    editor.on("update", onUpdate);
    editor.on("selectionUpdate", onUpdate);
    editor.on("blur", close);
    return () => {
      editor.off("update", onUpdate);
      editor.off("selectionUpdate", onUpdate);
      editor.off("blur", close);
    };
  }, [editor]);

  return [state, setState] as const;
}

export function DocEditor({
  docId,
  docTitle = "Tài liệu",
  canEdit = true,
}: {
  docId: string;
  docTitle?: string;
  /** Edit level or above: may type, see history and restore. */
  canEdit?: boolean;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ydoc = useMemo(() => new Y.Doc(), []);
  const [status, setStatus] = useState<"connecting" | "connected" | "error" | "denied">("connecting");
  const [isA4Mode, setIsA4Mode] = useState(true);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const saveTimer = useRef<number>();
  const { me } = useAuth();
  const { id: workspaceId } = useActiveWorkspace();
  const workspaceName = useWorkspaces().data?.find((w) => w.id === workspaceId)?.name;

  useEffect(() => {
    let cancelled = false;
    let localProvider: HocuspocusProvider | null = null;

    getCollabToken(docId)
      .then(({ token, sidecar_url }) => {
        if (cancelled) return;
        // Access was withdrawn, or the ticket is too old. Stop: anything typed now would be lost.
        const denied = () => {
          setStatus("denied");
          localProvider?.disconnect();
        };
        localProvider = new HocuspocusProvider({
          url: sidecar_url || REALTIME_URL,
          name: docId,
          document: ydoc,
          token,
          onStatus: ({ status }) =>
            setStatus((cur) => (cur === "denied" ? cur : status === "connected" ? "connected" : "connecting")),
          onAuthenticationFailed: denied,
          onClose: ({ event }) => event.code === 4403 && denied(),
        });
        providerRef.current = localProvider;
        setProvider(localProvider);
      })
      .catch(() => !cancelled && setStatus("error"));

    return () => {
      cancelled = true;
      localProvider?.destroy();
      providerRef.current = null;
      setProvider(null);
    };
  }, [docId, ydoc]);

  useEffect(() => {
    if (!provider) return;
    const name = me?.display_name || me?.email || "Ẩn danh";
    const color = colorForId(me?.id ?? name);
    provider.setAwarenessField("user", { name, color });
  }, [me, provider]);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ history: false }),
        Collaboration.configure({ document: ydoc }),
        ...(provider
          ? [
              CollaborationCursor.configure({
                provider,
                user: {
                  name: me?.display_name || me?.email || "Ẩn danh",
                  color: colorForId(me?.id ?? me?.email ?? "anon"),
                },
              }),
            ]
          : []),
        Placeholder.configure({
          placeholder: "Gõ '/' để chèn khối nội dung hoặc bắt đầu soạn thảo...",
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
      ],
      editorProps: {
        attributes: { class: "prose max-w-none min-h-[500px] focus:outline-none" },
      },
      onUpdate: ({ editor }) => {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => {
          void saveText(docId, editor.getText()).catch(() => {});
        }, 1200);
      },
    },
    [ydoc, provider],
  );

  useEffect(() => {
    editor?.setEditable(canEdit && status !== "denied");
  }, [editor, status, canEdit]);

  useEffect(() => () => window.clearTimeout(saveTimer.current), []);

  const [slash, setSlash] = useSlashMenu(editor);
  const items = useMemo(() => buildSlashItems(), []);
  const filtered = items.filter((i) =>
    i.title.toLowerCase().includes(slash.query.toLowerCase()),
  );

  const runItem = (item: SlashItem) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: slash.rangeFrom, to: slash.rangeTo })
      .run();
    item.run(editor);
    setSlash((s) => ({ ...s, open: false }));
  };

  const onKeyDownCapture = (e: React.KeyboardEvent) => {
    if (!slash.open || filtered.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSlash((s) => ({ ...s, index: (s.index + 1) % filtered.length }));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSlash((s) => ({ ...s, index: (s.index - 1 + filtered.length) % filtered.length }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runItem(filtered[Math.min(slash.index, filtered.length - 1)]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setSlash((s) => ({ ...s, open: false }));
    }
  };

  const handleExportWord = async () => {
    if (!editor) return;
    try {
      toast.info("Đang xuất tệp Microsoft Word (.docx)...");
      const html = editor.getHTML();
      const { exportDocToWord } = await import("../lib/officeExport"); // 765 KB, only when used
      await exportDocToWord(docTitle, html);
      toast.success("Đã xuất tệp Word (.docx) thành công!");
    } catch (err) {
      toast.error("Không thể xuất Word: " + (err instanceof Error ? err.message : String(err)));
    }
  };

  return (
    <div className="relative flex flex-col" onKeyDownCapture={onKeyDownCapture}>
      {/* ── Word Ribbon Toolbar ── */}
      <div className="z-30 mb-4 flex items-center md:sticky md:top-0 gap-2 overflow-x-auto no-scrollbar rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur-md md:flex-wrap md:justify-between print:hidden">
        {/* Left Formatting Group */}
        <div className="flex flex-wrap items-center gap-1 text-slate-700">
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className={`touch-target flex shrink-0 items-center justify-center rounded-lg font-bold text-xs transition-colors motion-reduce:transition-none md:h-8 md:w-8 md:min-h-0 md:min-w-0 ${
              editor?.isActive("bold") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Đậm (Ctrl+B)"
          >
            B
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            className={`touch-target flex shrink-0 items-center justify-center rounded-lg italic text-xs transition-colors motion-reduce:transition-none md:h-8 md:w-8 md:min-h-0 md:min-w-0 ${
              editor?.isActive("italic") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Nghiêng (Ctrl+I)"
          >
            I
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleStrike().run()}
            className={`touch-target flex shrink-0 items-center justify-center rounded-lg line-through text-xs transition-colors motion-reduce:transition-none md:h-8 md:w-8 md:min-h-0 md:min-w-0 ${
              editor?.isActive("strike") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Gạch ngang"
          >
            S
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleCode().run()}
            className={`touch-target flex shrink-0 items-center justify-center rounded-lg font-mono text-xs transition-colors motion-reduce:transition-none md:h-8 md:w-8 md:min-h-0 md:min-w-0 ${
              editor?.isActive("code") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Đoạn mã inline"
          >
            {"<>"}
          </button>

          <div className="mx-1 h-5 w-[1px] shrink-0 bg-slate-200" />

          {/* Heading Pills */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().setParagraph().run()}
            className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              editor?.isActive("paragraph") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
          >
            Văn bản
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
            className={`touch-target shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0 ${
              editor?.isActive("heading", { level: 1 }) ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
          >
            H1
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
            className={`touch-target shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0 ${
              editor?.isActive("heading", { level: 2 }) ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
          >
            H2
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
            className={`touch-target shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors motion-reduce:transition-none md:min-h-0 md:min-w-0 ${
              editor?.isActive("heading", { level: 3 }) ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
          >
            H3
          </button>

          <div className="mx-1 h-5 w-[1px] shrink-0 bg-slate-200" />

          {/* Lists & Table */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className={`touch-target-row flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors motion-reduce:transition-none md:h-8 md:min-h-0 md:px-2 ${
              editor?.isActive("bulletList") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Danh sách gạch đầu dòng"
          >
            • Danh sách
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            className={`touch-target-row flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors motion-reduce:transition-none md:h-8 md:min-h-0 md:px-2 ${
              editor?.isActive("orderedList") ? "bg-slate-900 text-white" : "hover:bg-slate-100"
            }`}
            title="Danh sách đánh số"
          >
            1. Thứ tự
          </button>
          <button
            type="button"
            onClick={() =>
              editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
            className="touch-target-row flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors motion-reduce:transition-none hover:bg-slate-100 md:h-8 md:min-h-0 md:px-2"
            title="Chèn bảng 3x3"
          >
            ⊞ Bảng
          </button>
        </div>

        {/* Right Actions Group: A4 Toggle, Word Export, Print */}
        <div className="flex flex-wrap items-center gap-2">
          {/* A4 Mode Switch */}
          <button
            type="button"
            onClick={() => setIsA4Mode(!isA4Mode)}
            className={`touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              isA4Mode
                ? "border-black bg-slate-900 text-white shadow-xs"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
            title="Chuyển đổi giao diện trang giấy A4 chuẩn Microsoft Word"
          >
            <IconFileText className="w-3.5 h-3.5 shrink-0" />
            <span>{isA4Mode ? "Trang A4" : "Cuộn tự do"}</span>
          </button>

          {/* Export to Word (.docx) */}
          <button
            type="button"
            onClick={handleExportWord}
            className="touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs transition-colors motion-reduce:transition-none hover:bg-slate-50 active:scale-95 md:min-h-0"
            title="Tải về tệp tài liệu Microsoft Word (.docx)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Xuất Word (.docx)</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors motion-reduce:transition-none hover:bg-slate-50 md:min-h-0"
              title="Xem và khôi phục các bản đã lưu"
            >
              <IconClock className="w-3.5 h-3.5 shrink-0" />
              <span>Lịch sử</span>
            </button>
          )}

          {/* Print / Save PDF */}
          <button
            type="button"
            onClick={() => window.print()}
            className="touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors motion-reduce:transition-none hover:bg-slate-100 md:min-h-0"
            title="In hoặc lưu file PDF"
          >
            <IconPrinter className="w-3.5 h-3.5 shrink-0" />
            <span>In / PDF</span>
          </button>

          {/* Live Collab Indicator */}
          <div className="ml-1 shrink-0 whitespace-nowrap text-[11px] text-slate-400">
            {status === "connected" && (
              <span className="flex items-center gap-1 text-emerald-600">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
                Live
              </span>
            )}
            {status === "connecting" && "Đang kết nối…"}
            {status === "error" && <span className="text-amber-500">Offline</span>}
            {status === "denied" && <span className="text-red-600">Bạn không còn quyền mở tài liệu này. Tải lại trang để thử lại.</span>}
          </div>
        </div>
      </div>

      {/* ── Document Container ── */}
      <div className={isA4Mode ? "rounded-2xl bg-slate-100/70 p-2 sm:p-6 md:p-8" : ""}>
        {/* A4 Paper Sheet */}
        <div
          className={
            isA4Mode
              ? "relative mx-auto w-full max-w-[794px] min-h-[60dvh] sm:min-h-[1050px] rounded-sm bg-white p-4 sm:p-10 md:p-16 shadow-2xl border border-slate-200/90 print:shadow-none print:border-none print:p-0 print:m-0 overflow-x-auto"
              : "relative overflow-x-auto"
          }
        >
          {/* A4 Header Rule & Title (When in A4 Mode) */}
          {isA4Mode && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 font-mono text-[11px] text-slate-400 select-none sm:mb-8">
              <span className="uppercase tracking-wider">{workspaceName ? `${workspaceName} • Nội bộ` : "Nội bộ"}</span>
              <span>TRANG A4</span>
            </div>
          )}

          <EditorContent editor={editor} />

          {/* A4 Footer (When in A4 Mode) */}
          {isA4Mode && (
            <div className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 font-mono text-[10px] text-slate-400 select-none sm:mt-16">
              <span>Hệ thống quản lý tài liệu doanh nghiệp LẠC Platform</span>
              <span>Trang 1 / 1</span>
            </div>
          )}
        </div>
      </div>

      {historyOpen && (
        <VersionHistory
          docId={docId}
          canRestore={status === "connected"}
          onRestore={(state) => restoreInto(ydoc, state)}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {/* Slash command popover */}
      {slash.open && filtered.length > 0 && (
        <div
          className="absolute z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white py-1.5 shadow-2xl"
          style={{ top: slash.top, left: Math.max(0, slash.left) }}
        >
          {filtered.map((item, i) => (
            <button
              key={item.title}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                runItem(item);
              }}
              className={`touch-target-row flex w-full flex-col items-start px-3 py-1.5 text-left text-xs md:min-h-0 ${
                i === slash.index ? "bg-slate-100" : "hover:bg-slate-50"
              }`}
            >
              <span className="font-semibold text-slate-800">{item.title}</span>
              <span className="text-[11px] text-slate-400">{item.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
