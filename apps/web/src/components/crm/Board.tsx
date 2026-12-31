// The stage board. Whole cards drag with a mouse, a held finger, or the keyboard (Space to pick up,
// arrows to move, Space to drop). Loaded on its own, so phones never download the drag library.
import { memo, useCallback, useMemo, useRef, useState, type UIEvent } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragMoveEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { useNavigate } from "react-router-dom";
import { openCrm, useMoveWithUndo, type Deal, type Me, type Stage } from "../../lib/crm";
import { beforeAt, below, dueOf, fullMoney, money } from "../../lib/crmLogic";
import { CountUp } from "../motion";
import { Avatar, DueTag, stageVar } from "./ui";

const PAGE = 60; // cards drawn per column before scrolling asks for more

type Spot = { stage: string; index: number } | null;

const columnUnder: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length ? hit : rectIntersection(args);
};

const cardsIn = (stage: string) => [...document.querySelectorAll<HTMLElement>(`[data-stage="${stage}"] [data-card]`)];

/** Arrow keys: left and right jump a column, up and down step past one card. */
const byArrow: KeyboardCoordinateGetter = (e, { currentCoordinates: at, context }) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.code];
  if (step) {
    e.preventDefault();
    const cols = [...document.querySelectorAll<HTMLElement>("[data-stage]")];
    const width = context.collisionRect?.width ?? 200;
    const x = at.x + width / 2;
    const now = cols.findIndex((c) => x < c.getBoundingClientRect().right);
    const to = cols[Math.max(0, Math.min(cols.length - 1, (now < 0 ? cols.length - 1 : now) + step))];
    to.scrollIntoView({ block: "nearest", inline: "nearest" });
    return { x: to.getBoundingClientRect().left + 8, y: at.y };
  }
  if (e.code === "ArrowDown" || e.code === "ArrowUp") {
    e.preventDefault();
    return { x: at.x, y: at.y + (e.code === "ArrowDown" ? 48 : -48) };
  }
  return undefined;
};

export default function Board({ me, all, shown }: { me: Me; all: Deal[]; shown: Deal[] }) {
  const go = useNavigate();
  const move = useMoveWithUndo();
  const [drag, setDrag] = useState<Deal | null>(null);
  const [spot, setSpot] = useState<Spot>(null);
  const spotRef = useRef<Spot>(null);
  const place = (s: Spot) => {
    if (s?.stage === spotRef.current?.stage && s?.index === spotRef.current?.index) return;
    spotRef.current = s;
    setSpot(s);
  };
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: byArrow, keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] } }),
  );
  const columns = useMemo(() => {
    const m = new Map<string, Deal[]>(me.stage_list.map((s) => [s.id, []]));
    for (const d of shown) m.get(d.stage_id)?.push(d);
    return m;
  }, [shown, me.stage_list]);
  const open = useCallback((d: Deal) => go(`/crm/deals/${d.id}`), [go]);
  const stageName = (id?: string) => me.stage_list.find((s) => s.id === id)?.name ?? "";

  const onMove = (e: DragMoveEvent) => {
    const box = e.active.rect.current.translated;
    if (!e.over || !box) return place(null);
    const stage = String(e.over.id);
    const y = box.top + box.height / 2;
    const index = cardsIn(stage).filter((c) => c.dataset.card !== e.active.id).filter((c) => {
      const r = c.getBoundingClientRect();
      return r.top + r.height / 2 < y;
    }).length;
    place({ stage, index });
  };
  const stop = () => {
    setDrag(null);
    place(null);
  };
  const drop = () => {
    const at = spotRef.current;
    const d = drag;
    stop();
    const to = me.stage_list.find((s) => s.id === at?.stage);
    if (!at || !d || !to) return;
    const before = beforeAt(all, shown, d.id, to.id, at.index);
    const was = below(all, d.id);
    if (to.id === d.stage_id && before === was) return;
    move(d, to, me.stage_list.find((s) => s.id === d.stage_id), { before }, was);
  };
  const say: Announcements = {
    onDragStart: ({ active }) => `Đã cầm ${all.find((d) => d.id === active.id)?.customer ?? "thẻ"}. Dùng mũi tên để chuyển, phím cách để thả.`,
    onDragOver: ({ over }) => (over ? `Đang ở cột ${stageName(String(over.id))}` : ""),
    onDragEnd: ({ over }) => (over ? `Đã thả vào cột ${stageName(String(over.id))}` : "Đã thả lại chỗ cũ"),
    onDragCancel: () => "Đã hủy, thẻ về chỗ cũ",
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={columnUnder}
      onDragStart={(e) => setDrag(all.find((d) => d.id === e.active.id) ?? null)}
      onDragMove={onMove}
      onDragOver={onMove}
      onDragEnd={drop}
      onDragCancel={stop}
      accessibility={{ announcements: say, screenReaderInstructions: { draggable: "Enter để mở khách, phím cách để cầm thẻ và chuyển giai đoạn." } }}
    >
      <div
        className="enter crm-board grid min-h-0 flex-1 auto-cols-[minmax(212px,1fr)] grid-flow-col grid-rows-[minmax(0,1fr)] gap-2.5 overflow-x-auto overflow-y-hidden px-4 pb-2"
        aria-label="Bảng cơ hội"
        ref={(el) => {
          if (el && !el.dataset.placed) {
            el.dataset.placed = "1";
            el.scrollLeft = kept.x;
          }
        }}
        onScroll={(e) => {
          if (e.target === e.currentTarget) kept.x = e.currentTarget.scrollLeft;
        }}
      >
        {me.stage_list.map((s, i) => (
          <Column
            key={s.id}
            stage={s}
            deals={columns.get(s.id) ?? []}
            idle={me.idle_days}
            dragged={drag?.id}
            at={drag && spot?.stage === s.id ? spot.index : -1}
            canAdd={i === 0 && me.sells}
            open={open}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(.16,1,.3,1)" }}>
        {drag && (
          <div style={stageVar(me.stage_list.find((s) => s.id === (spot?.stage ?? drag.stage_id)))} className="rotate-[1.5deg] cursor-grabbing shadow-2xl motion-reduce:rotate-0">
            <Face deal={drag} idle={me.idle_days} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

// Where the board was scrolled to, for coming back from a customer.
const kept = { x: 0 };

const Column = memo(function Column({ stage, deals, idle, dragged, at, canAdd, open }: {
  stage: Stage;
  deals: Deal[];
  idle: number;
  dragged?: string;
  at: number;
  canAdd: boolean;
  open: (d: Deal) => void;
}) {
  const { setNodeRef } = useDroppable({ id: stage.id });
  const [many, setMany] = useState(PAGE);
  const sum = deals.reduce((n, d) => n + d.value, 0);
  const more = (e: UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    if (many < deals.length && el.scrollTop + el.clientHeight > el.scrollHeight - 600) setMany((n) => n + PAGE);
  };
  const line = <div aria-hidden className="h-1 shrink-0 rounded-full bg-[var(--c)]" />;
  let n = 0;
  return (
    <section
      ref={setNodeRef}
      data-stage={stage.id}
      style={stageVar(stage)}
      aria-label={`${stage.name}, ${deals.length} khách`}
      className={`flex min-h-0 flex-col overflow-hidden rounded-[10px] transition-colors duration-150 motion-reduce:transition-none ${at >= 0 ? "bg-slate-300" : "bg-[#eceef1]"}`}
    >
      <header className="grid grid-cols-[1fr_auto] bg-[var(--c)] px-3 py-2 text-white">
        <h2 className="truncate text-[13px] font-semibold">{stage.name}</h2>
        <span className="text-[13px] font-semibold tabular-nums">{deals.length}</span>
        <small className="text-xs opacity-95" title={fullMoney(sum)}><CountUp value={sum} from={sum} format={money} /></small>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-[7px] overflow-y-auto p-2" onScroll={more}>
        {deals.slice(0, many).map((d) => {
          const here = d.id !== dragged && n++ === at;
          return (
            <div key={d.id} className="contents">
              {here && line}
              <Card deal={d} idle={idle} open={open} />
            </div>
          );
        })}
        {at >= n && line}
        {!deals.length && at < 0 && <p className="rounded-lg border border-dashed border-slate-400 p-3.5 text-center text-xs text-slate-600">Kéo thẻ vào đây</p>}
        {canAdd && (
          <button type="button" onClick={() => openCrm({ kind: "new" })} className="min-h-[36px] shrink-0 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-300/60">
            + Thêm khách
          </button>
        )}
      </div>
    </section>
  );
});

const Card = memo(function Card({ deal, idle, open }: { deal: Deal; idle: number; open: (d: Deal) => void }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: deal.id, disabled: !deal.can_edit });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-disabled={undefined}
      tabIndex={0}
      data-card={deal.id}
      onClick={() => open(deal)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isDragging) {
          e.preventDefault();
          open(deal);
        } else listeners?.onKeyDown?.(e);
      }}
      className={`shrink-0 touch-manipulation select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${deal.can_edit ? "cursor-grab" : "cursor-pointer"} ${isDragging ? "opacity-35" : ""}`}
    >
      <Face deal={deal} idle={idle} />
    </div>
  );
});

function Face({ deal: d, idle }: { deal: Deal; idle: number }) {
  const late = dueOf(d, idle).tone === "bad";
  return (
    <div className={`grid gap-1 rounded-lg border border-l-4 border-l-[var(--c)] bg-white px-2.5 py-2 hover:shadow-sm ${late ? "border-y-red-300 border-r-red-300" : "border-slate-200"}`}>
      <div className="flex items-baseline gap-2">
        <b className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-900">{d.customer}</b>
        <span className="text-xs tabular-nums text-slate-900">{money(d.value)}</span>
      </div>
      <p className="truncate text-xs text-slate-600">{d.won_at ? d.title || "Đã chốt" : (d.next?.title ?? "Chưa có việc tiếp theo")}</p>
      <div className="flex items-center justify-between gap-2">
        <DueTag deal={d} idle={idle} />
        <Avatar small name={d.owner_name} />
      </div>
    </div>
  );
}
