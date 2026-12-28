import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import {
  useBases,
  useCreateBase,
  useCreateField,
  useCreateRecord,
  useCreateTable,
  useCreateView,
  useFields,
  useTables,
  useUpdateRecord,
  useUpdateView,
  useViewRecords,
  useViews,
  type BaseRecord,
  type Field,
  type FieldType,
  type View,
  type ViewFilter,
  type ViewSort,
} from "../lib/base";
import { FieldCell, fieldCellText, FieldFormInput, SubmitButton } from "../components/Field";
import { IconChevronLeft, IconBase, IconPlus } from "../components/Icons";
import { EmptyState, Tabs } from "../components/motion";
import { toast } from "sonner";
import { usePrompt } from "../components/PromptModal";

const FIELD_TYPE_OPTIONS: { value: FieldType; label: string }[] = [
  { value: "TEXT", label: "Văn bản ngắn" },
  { value: "LONG_TEXT", label: "Văn bản dài" },
  { value: "NUMBER", label: "Số" },
  { value: "BOOLEAN", label: "Đúng / Sai" },
  { value: "DATE", label: "Ngày" },
  { value: "DATETIME", label: "Ngày giờ" },
  { value: "SINGLE_SELECT", label: "Chọn 1" },
  { value: "MULTI_SELECT", label: "Chọn nhiều" },
  { value: "USER", label: "Người dùng" },
  { value: "USERS", label: "Nhiều người dùng" },
  { value: "URL", label: "Đường dẫn (URL)" },
  { value: "EMAIL", label: "Email" },
  { value: "PHONE", label: "Số điện thoại" },
];

/** Simple hook: tracks whether the viewport is below the mobile breakpoint. */
function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.innerWidth < breakpoint
  );
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [breakpoint]);
  return isMobile;
}

/** A view's loaded rows (undefined while the first page loads), narrowed by the search box. */
function useRows(viewId: string, fields: Field[], search: string) {
  const q = useViewRecords(viewId);
  const needle = search.trim().toLowerCase();
  const rows = useMemo(() => {
    const all = q.data?.pages.flat();
    if (!all || !needle) return all;
    // shortcut: searches the rows already loaded, not the whole table; add a server-side search when tables grow past a few pages.
    return all.filter((r) => fields.some((f) => fieldCellText(r.data[f.id]).toLowerCase().includes(needle)));
  }, [q.data, fields, needle]);
  return { q, rows };
}

function RowsFooter({ q, empty }: { q: ReturnType<typeof useViewRecords>; empty: boolean }) {
  return (
    <>
      {empty && <p className="px-3 py-6 text-center text-xs text-gray-400">Không có dòng nào.</p>}
      {q.hasNextPage && (
        <button
          type="button"
          onClick={() => void q.fetchNextPage()}
          disabled={q.isFetchingNextPage}
          className="press touch-target-row mx-2 mb-2 rounded border border-gray-300 px-3 py-1 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
        >
          {q.isFetchingNextPage ? "Đang tải..." : "Tải thêm dòng"}
        </button>
      )}
    </>
  );
}

function RowsError({ q }: { q: ReturnType<typeof useViewRecords> }) {
  return (
    <EmptyState
      compact
      title="Không tải được dữ liệu"
      description="Kiểm tra kết nối rồi thử lại."
      action={{ label: "Thử lại", onClick: () => void q.refetch() }}
    />
  );
}

export function BasePage() {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data: bases } = useBases(ws);
  const createBase = useCreateBase(ws);
  const [baseId, setBaseId] = useState("");
  const { ask, modal } = usePrompt();

  useEffect(() => {
    if (!baseId && bases?.length) setBaseId(bases[0].id);
  }, [bases, baseId]);

  if (!ws) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-slate-400">
        Vui lòng chọn Không gian làm việc
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-white">
      {modal}
      {/* Base List Sidebar */}
      <aside
        className={`flex h-full w-full flex-col border-r border-slate-200 bg-white p-3 md:w-60 md:shrink-0 ${
          baseId ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h1 className="text-sm font-semibold text-slate-900 tracking-tight">Bảng Base</h1>
          <button
            type="button"
            className="press touch-target-row rounded-md bg-slate-900 px-3 py-1 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-slate-800 md:min-h-0 md:px-2.5"
            onClick={async () => {
              const n = await ask({ title: "Tên Bảng Base mới", placeholder: "VD: Quản lý dự án", confirmLabel: "Tạo" });
              if (n) createBase.mutate(n, { onSuccess: (b) => setBaseId(b.id) });
            }}
          >
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Tạo mới
          </button>
        </div>

        <ul className="space-y-1 text-xs overflow-y-auto flex-1 safe-bottom-nav">
          {bases?.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className={`touch-target-row flex w-full items-center gap-2 truncate rounded-lg px-2.5 py-2 text-left transition-colors motion-reduce:transition-none md:min-h-0 ${
                  b.id === baseId
                    ? "bg-slate-900 text-white font-medium"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
                onClick={() => setBaseId(b.id)}
              >
                <IconBase className={`h-4 w-4 shrink-0 ${b.id === baseId ? "text-white" : "text-slate-400"}`} />
                <span className="truncate">{b.name}</span>
              </button>
            </li>
          ))}
          {bases?.length === 0 && <li className="px-2 py-4 text-center text-xs text-slate-400">Chưa có bảng Base nào.</li>}
        </ul>
      </aside>

      {/* Main Base Area */}
      <main
        className={`min-w-0 flex-1 flex-col overflow-hidden bg-white ${
          !baseId ? "hidden md:flex" : "flex"
        }`}
      >
        {baseId ? (
          <BaseView baseId={baseId} onBack={() => setBaseId("")} />
        ) : (
          <div className="hidden h-full items-center justify-center text-xs text-slate-400 md:flex">
            Chọn hoặc tạo một Bảng Base
          </div>
        )}
      </main>
    </div>
  );
}

function BaseView({ baseId, onBack }: { baseId: string; onBack: () => void }) {
  const { data: tables } = useTables(baseId);
  const createTable = useCreateTable(baseId);
  const [tableId, setTableId] = useState("");
  const { ask, modal } = usePrompt();

  useEffect(() => {
    if (tables?.length && !tables.some((t) => t.id === tableId)) setTableId(tables[0].id);
  }, [tables, tableId]);

  return (
    <div className="flex h-full flex-col">
      {modal}
      <div className="no-scrollbar flex items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={onBack}
          aria-label="Quay lại danh sách bảng"
          className="touch-target flex shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden"
        >
          <IconChevronLeft className="h-4 w-4" />
        </button>
        {tables?.map((t) => (
          <button
            type="button"
            key={t.id}
            onClick={() => setTableId(t.id)}
            className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              t.id === tableId ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.name}
          </button>
        ))}
        <button
          type="button"
          aria-label="Tạo bảng mới"
          className="press touch-target shrink-0 rounded px-2 py-1 text-sm text-gray-400 hover:bg-gray-100 md:min-h-0 md:min-w-0"
          onClick={async () => {
            const n = (await ask({ title: "Tên bảng mới", placeholder: "VD: Nhiệm vụ", defaultValue: "Bảng mới", confirmLabel: "Tạo" })) || "Bảng mới";
            createTable.mutate(n, { onSuccess: (r) => setTableId(r.table.id) });
          }}
        >
          <IconPlus className="mx-auto h-4 w-4" />
        </button>
      </div>
      {tableId ? <TableView tableId={tableId} /> : <div className="p-6 text-sm text-gray-400">Chưa có bảng nào.</div>}
    </div>
  );
}

function TableView({ tableId }: { tableId: string }) {
  const { data: fields } = useFields(tableId);
  const { data: views } = useViews(tableId);
  const createView = useCreateView(tableId);
  const createField = useCreateField(tableId);
  const [viewId, setViewId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [search, setSearch] = useState("");
  const isMobile = useIsMobile();
  const { ask, modal } = usePrompt();

  useEffect(() => {
    if (views?.length && !views.some((v) => v.id === viewId)) setViewId(views[0].id);
  }, [views, viewId]);

  const view = views?.find((v) => v.id === viewId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {modal}
      <div className="no-scrollbar flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-1.5 text-sm overflow-x-auto">
        <select
          className="input-mobile-safe w-full rounded-lg border border-gray-300 bg-white px-3 py-1 md:h-8 md:w-auto md:shrink-0"
          value={viewId}
          onChange={(e) => setViewId(e.target.value)}
        >
          {views?.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} ({v.type === "KANBAN" ? "Kanban" : "Lưới"})
            </option>
          ))}
        </select>
        <button
          type="button"
          className="press touch-target-row shrink-0 whitespace-nowrap px-2 text-gray-500 hover:text-gray-800 md:min-h-0 md:px-0"
          onClick={() => {
            const single = (fields ?? []).find((f) => f.type === "SINGLE_SELECT");
            createView.mutate({
              name: "Board",
              type: "KANBAN",
              config: single ? { group_by_field_id: single.id } : {},
            });
          }}
        >
          <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
          Kanban
        </button>
        <button
          type="button"
          className={`press touch-target-row shrink-0 whitespace-nowrap px-2 md:min-h-0 md:px-0 ${showForm ? "text-slate-900 font-semibold" : "text-gray-500 hover:text-gray-800"}`}
          onClick={() => setShowForm((s) => !s)}
        >
          Biểu mẫu
        </button>
        {view?.type === "GRID" && !showForm && (
          <button
            type="button"
            className={`press touch-target-row shrink-0 whitespace-nowrap px-2 md:min-h-0 md:px-0 ${showOptions ? "font-semibold text-slate-900" : "text-gray-500 hover:text-gray-800"}`}
            onClick={() => setShowOptions((s) => !s)}
          >
            Lọc, sắp xếp
            {(view.config.filters?.length ?? 0) + (view.config.sorts?.length ?? 0) > 0 &&
              ` (${(view.config.filters?.length ?? 0) + (view.config.sorts?.length ?? 0)})`}
          </button>
        )}
        <div className="ml-auto flex shrink-0 gap-2">
          <button
            type="button"
            className="press touch-target-row whitespace-nowrap px-2 text-gray-500 hover:text-gray-800 md:min-h-0 md:px-0"
            onClick={async () => {
              const name = await ask({ title: "Tên trường (field)", placeholder: "VD: Trạng thái", confirmLabel: "Tiếp" });
              if (!name) return;
              const type = ((await ask({
                title: "Loại dữ liệu",
                confirmLabel: "Tạo",
                options: FIELD_TYPE_OPTIONS,
              })) || "TEXT") as FieldType;
              createField.mutate({
                name,
                type,
                config:
                  type === "SINGLE_SELECT" || type === "MULTI_SELECT"
                    ? { options: [{ id: "o1", name: "Lựa chọn 1" }, { id: "o2", name: "Lựa chọn 2" }] }
                    : {},
              });
            }}
          >
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Trường
          </button>
        </div>
      </div>

      {view && fields && showOptions && view.type === "GRID" && !showForm && (
        <ViewOptions key={view.id} view={view} fields={fields} tableId={tableId} onClose={() => setShowOptions(false)} />
      )}
      {view && !showForm && view.type === "GRID" && (
        <div className="border-b border-gray-200 bg-white px-3 py-1.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm trong các dòng đã tải..."
            aria-label="Tìm dòng"
            className="input-mobile-safe w-full rounded-lg border border-gray-200 px-3 py-1 text-sm md:h-8 md:w-64"
          />
        </div>
      )}
      {view && fields && (
        showForm ? (
          <FormView view={view} fields={fields} tableId={tableId} />
        ) : view.type === "KANBAN" ? (
          <KanbanBoard view={view} fields={fields} tableId={tableId} />
        ) : isMobile ? (
          <MobileCardView view={view} fields={fields} tableId={tableId} search={search} />
        ) : (
          <GridView view={view} fields={fields} tableId={tableId} search={search} />
        )
      )}
    </div>
  );
}

/** Virtualized Grid view — renders only the rows that are actually visible. */
function GridView({ view, fields, tableId, search }: { view: View; fields: Field[]; tableId: string; search: string }) {
  const { q, rows } = useRows(view.id, fields, search);
  const createRecord = useCreateRecord(view.id, tableId);
  const updateRecord = useUpdateRecord(view.id);
  const parentRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => rows ?? [], [rows]);
  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 34,
    overscan: 12,
  });

  // Tracks record ids that have already played their reveal animation, so
  // reordering/editing an existing row never re-triggers it — only rows
  // that are genuinely new (initial load, or a freshly created record) animate.
  const seenIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    items.forEach((r) => seenIdsRef.current.add(r.id));
  }, [items]);

  const virtualRows = rowVirtualizer.getVirtualItems();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom =
    virtualRows.length > 0 ? rowVirtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end : 0;

  if (q.isError) return <RowsError q={q} />;
  if (!rows) {
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="base-grid min-w-max border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50">
            <tr>
              {fields.map((f) => (
                <th key={f.id} className="border border-gray-200 px-3 py-1.5 text-left font-medium text-gray-500">
                  {f.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 10 }).map((_, i) => (
              <tr key={i}>
                {fields.map((f) => (
                  <td key={f.id} className="border border-gray-200 px-2 py-1.5">
                    <div className="skeleton skeleton-row h-4 w-full max-w-[10rem]" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
      <table className="base-grid min-w-max border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-gray-50">
          <tr>
            {fields.map((f) => (
              <th
                key={f.id}
                className="border border-gray-200 px-3 py-1.5 text-left font-medium text-gray-500"
              >
                {f.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 && (
            <tr>
              <td style={{ height: paddingTop }} colSpan={fields.length} />
            </tr>
          )}
          {virtualRows.map((vRow) => {
            const row = items[vRow.index];
            const isNew = !seenIdsRef.current.has(row.id);
            return (
              <tr
                key={row.id}
                className={`hover:bg-gray-50 ${isNew ? "reveal-item" : ""}`}
                style={isNew ? { animationDelay: `${Math.min(vRow.index, 12) * 25}ms` } : undefined}
                ref={rowVirtualizer.measureElement}
                data-index={vRow.index}
              >
                {fields.map((f, i) => (
                  <td
                    key={f.id}
                    className={`border border-gray-200 px-2 py-1 ${i === 0 ? "sticky left-0 bg-white" : ""}`}
                  >
                    <FieldCell
                      field={f}
                      value={row.data[f.id]}
                      onChange={(v) => updateRecord.mutate({ recordId: row.id, data: { [f.id]: v } })}
                    />
                  </td>
                ))}
              </tr>
            );
          })}
          {paddingBottom > 0 && (
            <tr>
              <td style={{ height: paddingBottom }} colSpan={fields.length} />
            </tr>
          )}
        </tbody>
      </table>
      <RowsFooter q={q} empty={items.length === 0} />
      <button
        className="press touch-target-row md:min-h-0 m-2 rounded border border-dashed border-gray-300 px-3 py-1 text-sm text-gray-500 hover:bg-gray-50"
        onClick={() => createRecord.mutate({})}
      >
        <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
        Thêm dòng
      </button>
    </div>
  );
}

/** Mobile (<768px) feed layout — one stacked card per record instead of a table. */
function MobileCardView({ view, fields, tableId, search }: { view: View; fields: Field[]; tableId: string; search: string }) {
  const { q, rows } = useRows(view.id, fields, search);
  const createRecord = useCreateRecord(view.id, tableId);
  const updateRecord = useUpdateRecord(view.id);
  const primary = fields.find((f) => f.is_primary) ?? fields[0];
  const rest = fields.filter((f) => f.id !== primary?.id);

  // Same seen-id tracking as GridView/KanbanBoard: only newly-appeared cards
  // (initial load, or a record just created) get the reveal animation.
  const seenIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    (rows ?? []).forEach((r) => seenIdsRef.current.add(r.id));
  }, [rows]);

  if (q.isError) return <RowsError q={q} />;
  if (!rows) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton-card rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
              <div className="skeleton skeleton-text mb-3 w-2/3" />
              <div className="space-y-2">
                <div className="skeleton skeleton-text w-full" />
                <div className="skeleton skeleton-text w-5/6" />
                <div className="skeleton skeleton-text w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 safe-bottom-nav">
      <div className="space-y-2">
        {rows.map((row, idx) => {
          const isNew = !seenIdsRef.current.has(row.id);
          return (
            <div
              key={row.id}
              className={`lift rounded-xl border border-gray-200 bg-white px-3.5 pb-1 pt-3 shadow-sm ${isNew ? "reveal-item" : ""}`}
              style={isNew ? { animationDelay: `${Math.min(idx, 12) * 30}ms` } : undefined}
            >
              <div className="mb-2 text-sm font-semibold text-gray-900">
                {fieldCellText(row.data[primary?.id ?? ""]) || "Chưa đặt tên"}
              </div>
              <div className="divide-y divide-gray-100 border-t border-gray-100">
                {rest.map((f) => (
                  <div
                    key={f.id}
                    className="base-grid grid min-h-[44px] grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 text-sm [&_input:not([type=checkbox])]:w-full [&_textarea]:w-full"
                  >
                    <span className="truncate text-xs text-gray-500">{f.name}</span>
                    <span className="min-w-0">
                      <FieldCell
                        field={f}
                        value={row.data[f.id]}
                        onChange={(v) => updateRecord.mutate({ recordId: row.id, data: { [f.id]: v } })}
                      />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <RowsFooter q={q} empty={rows.length === 0} />
      <button
        type="button"
        className="press touch-target-row mt-3 w-full rounded border border-dashed border-gray-300 py-2 text-sm text-gray-500 hover:bg-gray-50"
        onClick={() => createRecord.mutate({})}
      >
        <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
        Thêm bản ghi
      </button>
    </div>
  );
}

/** Dynamic, schema-driven Form view — one input per field, for creating a new record. */
function FormView({ view, fields, tableId }: { view: View; fields: Field[]; tableId: string }) {
  const createRecord = useCreateRecord(view.id, tableId);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 safe-bottom-nav">
      <form
        className="mx-auto max-w-md space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          createRecord.mutate(draft, {
            onSuccess: () => {
              setDraft({});
              setSubmitted(true);
              setTimeout(() => setSubmitted(false), 2000);
            },
          });
        }}
      >
        <h2 className="text-sm font-semibold text-gray-900">Bản ghi mới</h2>
        {fields.map((f) => (
          <FieldFormInput
            key={f.id}
            field={f}
            value={draft[f.id]}
            onChange={(v) => setDraft((d) => ({ ...d, [f.id]: v }))}
          />
        ))}
        <SubmitButton loading={createRecord.isPending}>Gửi</SubmitButton>
        {submitted && <p className="text-center text-xs text-green-600">Đã lưu</p>}
      </form>
    </div>
  );
}

function KanbanBoard({ view, fields, tableId }: { view: View; fields: Field[]; tableId: string }) {
  const { q, rows } = useRows(view.id, fields, "");
  const createRecord = useCreateRecord(view.id, tableId);
  const updateRecord = useUpdateRecord(view.id);
  const groupField = fields.find((f) => f.id === view.config.group_by_field_id);
  const primary = fields.find((f) => f.is_primary) ?? fields[0];
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [pickedCol, setPickedCol] = useState<string | null>(null);

  // Same seen-id tracking as GridView/MobileCardView — a card dragged between
  // columns or edited in place keeps its id, so it never re-animates; only a
  // card that's genuinely new (initial load or just created) does.
  const seenIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    (rows ?? []).forEach((r) => seenIdsRef.current.add(r.id));
  }, [rows]);

  const columns = useMemo(
    () => (groupField ? [{ id: "", name: "Chưa phân loại" }, ...(groupField.config.options ?? [])] : []),
    [groupField]
  );

  if (!groupField || groupField.type !== "SINGLE_SELECT") {
    return <div className="p-6 text-sm text-gray-400">Bảng Kanban cần một trường "Chọn 1" để chia cột.</div>;
  }

  function moveCard(recordId: string, colId: string) {
    updateRecord.mutate({ recordId, data: { [groupField!.id]: colId || null } });
  }

  if (q.isError) return <RowsError q={q} />;
  if (!rows) {
    return (
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-3 safe-bottom-nav">
        {Array.from({ length: 3 }).map((_, ci) => (
          <div key={ci} className="w-[min(17rem,calc(100vw-2rem))] shrink-0 rounded-lg bg-gray-100 p-2 sm:w-64">
            <div className="skeleton skeleton-text mb-2 ml-1 w-16" />
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="skeleton-card rounded-md bg-white p-2 shadow-sm ring-1 ring-gray-200">
                  <div className="skeleton skeleton-text w-4/5" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const cardsIn = (colId: string) => rows.filter((r) => (r.data[groupField.id] ?? "") === colId);
  // Phones show one column at a time, starting with the first that has cards.
  const mobileCol = pickedCol ?? columns.find((c) => cardsIn(c.id).length > 0)?.id ?? "";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 safe-bottom-nav md:flex-row md:overflow-x-auto">
      <Tabs
        className="w-full shrink-0 md:hidden [&>button]:flex-1 [&>button]:justify-center"
        items={columns.map((c) => ({ id: c.id, label: c.name, count: cardsIn(c.id).length }))}
        value={mobileCol}
        onChange={setPickedCol}
      />
      {columns.map((col) => {
        const cards = cardsIn(col.id);
        const isOver = dragOverCol === (col.id || "none");
        return (
          <div
            key={col.id || "none"}
            className={`${col.id === mobileCol ? "block" : "hidden md:block"} w-full shrink-0 rounded-lg transition-colors motion-reduce:transition-none md:w-64 md:p-2 ${
              isOver ? "bg-slate-200 ring-2 ring-slate-400" : "md:bg-gray-100"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverCol(col.id || "none");
            }}
            onDragLeave={() => setDragOverCol((c) => (c === (col.id || "none") ? null : c))}
            onDrop={(e) => {
              e.preventDefault();
              const recordId = e.dataTransfer.getData("text/plain") || dragCardId;
              if (recordId) moveCard(recordId, col.id);
              setDragCardId(null);
              setDragOverCol(null);
            }}
          >
            <div className="mb-2 hidden px-1 text-xs font-medium text-gray-500 md:block">
              {col.name} · {cards.length}
            </div>
            <div className="space-y-2">
              {cards.map((c, idx) => (
                <KanbanCard
                  key={c.id}
                  record={c}
                  primary={primary}
                  isNew={!seenIdsRef.current.has(c.id)}
                  index={idx}
                  columns={columns}
                  columnId={col.id}
                  onMove={(to) => moveCard(c.id, to)}
                  onDragStart={() => setDragCardId(c.id)}
                  onDragEnd={() => {
                    setDragCardId(null);
                    setDragOverCol(null);
                  }}
                />
              ))}
            </div>
            {col.id !== "" && (
              <button
                className="press touch-target-row mt-2 w-full rounded-lg border border-dashed border-gray-300 py-1 text-xs md:min-h-0 text-gray-500 hover:bg-white"
                onClick={() => createRecord.mutate({ [groupField.id]: col.id })}
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Thêm thẻ
              </button>
            )}
          </div>
        );
      })}
      {q.hasNextPage && (
        <div className="md:self-start">
          <RowsFooter q={q} empty={false} />
        </div>
      )}
    </div>
  );
}

function KanbanCard({
  record,
  primary,
  isNew,
  index,
  columns,
  columnId,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  record: BaseRecord;
  primary: Field;
  isNew: boolean;
  index: number;
  columns: { id: string; name: string }[];
  columnId: string;
  onMove: (columnId: string) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", record.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`lift cursor-grab select-none rounded-xl bg-white p-3.5 text-sm shadow-sm ring-1 md:rounded-md md:p-2 ring-gray-200 active:cursor-grabbing ${
        isNew ? "reveal-item" : ""
      }`}
      style={isNew ? { animationDelay: `${Math.min(index, 12) * 30}ms` } : undefined}
    >
      <div className="font-medium">{fieldCellText(record.data[primary.id]) || "Chưa đặt tên"}</div>
      {/* Touch screens have no HTML5 drag and drop, so phones move cards with a picker. */}
      <label className="mt-3 flex items-center gap-3 border-t border-gray-100 pt-2 text-xs text-gray-500 md:hidden">
        <span className="shrink-0">Chuyển sang</span>
        <select
          aria-label="Chuyển cột"
          value={columnId}
          onChange={(e) => onMove(e.target.value)}
          className="input-mobile-safe min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1 text-gray-800"
        >
          {columns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

const OP_LABELS: Record<string, string> = {
  contains: "chứa",
  eq: "bằng",
  ne: "khác",
  gt: "lớn hơn",
  lt: "nhỏ hơn",
  is_empty: "đang trống",
  is_not_empty: "có dữ liệu",
};

function opsFor(type: FieldType): string[] {
  switch (type) {
    case "NUMBER":
    case "DATE":
    case "DATETIME":
      return ["eq", "ne", "gt", "lt", "is_empty", "is_not_empty"];
    case "SINGLE_SELECT":
      return ["eq", "ne", "is_empty", "is_not_empty"];
    case "BOOLEAN":
      return ["eq"];
    default:
      return ["contains", "eq", "ne", "is_empty", "is_not_empty"];
  }
}

const ruleInput = "input-mobile-safe w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm md:h-8 md:w-auto";

function FilterValue({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  const label = `Giá trị lọc cho ${field.name}`;
  if (field.type === "SINGLE_SELECT" || field.type === "MULTI_SELECT") {
    return (
      <select aria-label={label} className={ruleInput} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
        <option value="">Chọn...</option>
        {(field.config.options ?? []).map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
    );
  }
  if (field.type === "BOOLEAN") {
    return (
      <select aria-label={label} className={ruleInput} value={String(value ?? true)} onChange={(e) => onChange(e.target.value === "true")}>
        <option value="true">Đúng</option>
        <option value="false">Sai</option>
      </select>
    );
  }
  const type = field.type === "NUMBER" ? "number" : field.type === "DATE" || field.type === "DATETIME" ? "date" : "text";
  return (
    <input
      aria-label={label}
      type={type}
      className={ruleInput}
      value={String(value ?? "")}
      onChange={(e) => onChange(type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)}
    />
  );
}

/** Filters and sorts of a grid view, saved on the view so everyone opening it sees the same rows. */
function ViewOptions({ view, fields, tableId, onClose }: { view: View; fields: Field[]; tableId: string; onClose: () => void }) {
  const update = useUpdateView(tableId);
  const [filters, setFilters] = useState<ViewFilter[]>(view.config.filters ?? []);
  const [sorts, setSorts] = useState<ViewSort[]>(view.config.sorts ?? []);
  const byId = new Map(fields.map((f) => [f.id, f]));
  const first = fields[0];

  const setFilter = (i: number, patch: Partial<ViewFilter>) =>
    setFilters((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const setSort = (i: number, patch: Partial<ViewSort>) =>
    setSorts((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const save = () => {
    const done = filters.filter((f) => byId.has(f.field_id) && (f.op.startsWith("is_") || (f.value !== "" && f.value != null)));
    update.mutate(
      { viewId: view.id, name: view.name, config: { ...view.config, filters: done, sorts } },
      {
        onSuccess: () => {
          toast.success("Đã lưu bộ lọc cho chế độ xem này");
          onClose();
        },
      },
    );
  };

  return (
    <div className="space-y-3 border-b border-gray-200 bg-gray-50 px-3 py-3 text-sm">
      <div>
        <div className="mb-1 text-xs font-semibold text-gray-500">Lọc dòng</div>
        {filters.length === 0 && <p className="text-xs text-gray-400">Chưa có điều kiện nào.</p>}
        <div className="space-y-2">
          {filters.map((f, i) => {
            const field = byId.get(f.field_id) ?? first;
            return (
              <div key={i} className="flex flex-col gap-1.5 rounded-lg border border-gray-200 bg-white p-2 md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0">
                <select
                  aria-label="Trường lọc"
                  className={ruleInput}
                  value={f.field_id}
                  onChange={(e) => {
                    const nf = byId.get(e.target.value);
                    setFilter(i, { field_id: e.target.value, op: nf ? opsFor(nf.type)[0] : "eq", value: "" });
                  }}
                >
                  {fields.map((x) => (
                    <option key={x.id} value={x.id}>{x.name}</option>
                  ))}
                </select>
                <select aria-label="Phép so sánh" className={ruleInput} value={f.op} onChange={(e) => setFilter(i, { op: e.target.value })}>
                  {opsFor(field.type).map((op) => (
                    <option key={op} value={op}>{OP_LABELS[op]}</option>
                  ))}
                </select>
                {!f.op.startsWith("is_") && <FilterValue field={field} value={f.value} onChange={(v) => setFilter(i, { value: v })} />}
                <button
                  type="button"
                  onClick={() => setFilters((fs) => fs.filter((_, j) => j !== i))}
                  className="touch-target-row self-start px-2 text-xs text-red-600 md:min-h-0 md:self-auto"
                >
                  Bỏ
                </button>
              </div>
            );
          })}
        </div>
        {first && (
          <button
            type="button"
            onClick={() => setFilters((fs) => [...fs, { field_id: first.id, op: opsFor(first.type)[0], value: "" }])}
            className="touch-target-row mt-1 text-xs font-semibold text-slate-900 md:min-h-0"
          >
            + Thêm điều kiện
          </button>
        )}
      </div>

      <div>
        <div className="mb-1 text-xs font-semibold text-gray-500">Sắp xếp</div>
        {sorts.length === 0 && <p className="text-xs text-gray-400">Theo thứ tự tạo.</p>}
        <div className="space-y-2">
          {sorts.map((s, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-lg border border-gray-200 bg-white p-2 md:flex-row md:items-center md:border-0 md:bg-transparent md:p-0">
              <select aria-label="Trường sắp xếp" className={ruleInput} value={s.field_id} onChange={(e) => setSort(i, { field_id: e.target.value })}>
                {fields.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
              <select
                aria-label="Chiều sắp xếp"
                className={ruleInput}
                value={s.direction}
                onChange={(e) => setSort(i, { direction: e.target.value as ViewSort["direction"] })}
              >
                <option value="asc">Tăng dần</option>
                <option value="desc">Giảm dần</option>
              </select>
              <button
                type="button"
                onClick={() => setSorts((ss) => ss.filter((_, j) => j !== i))}
                className="touch-target-row self-start px-2 text-xs text-red-600 md:min-h-0 md:self-auto"
              >
                Bỏ
              </button>
            </div>
          ))}
        </div>
        {first && (
          <button
            type="button"
            onClick={() => setSorts((ss) => [...ss, { field_id: first.id, direction: "asc" }])}
            className="touch-target-row mt-1 text-xs font-semibold text-slate-900 md:min-h-0"
          >
            + Thêm cách sắp xếp
          </button>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="touch-target-row rounded-lg border border-gray-300 bg-white px-3 py-1 text-xs md:min-h-0">
          Huỷ
        </button>
        <button
          type="button"
          onClick={save}
          disabled={update.isPending}
          className="touch-target-row rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50 md:min-h-0"
        >
          {update.isPending ? "Đang lưu..." : "Lưu cho chế độ xem này"}
        </button>
      </div>
    </div>
  );
}
