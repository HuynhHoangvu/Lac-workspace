import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  KeyResult,
  Objective,
  useCreateCheckin,
  useCreateKeyResult,
  useCreateObjective,
  useCreateOkrCycle,
  useDeleteKeyResult,
  useDeleteObjective,
  useKeyResultCheckins,
  useOkrCycles,
  useOkrObjectives,
  useOkrStats,
  useOkrTree,
} from "../lib/okr";
import { IconOkr, IconPlus, IconArrowRight } from "../components/Icons";
import { Modal } from "../components/motion";

const STATUS_MAP: Record<string, { label: string; badge: string; dot: string }> = {
  on_track: {
    label: "Đúng tiến độ",
    badge: "bg-slate-100 text-slate-900 border-slate-200",
    dot: "bg-black",
  },
  at_risk: {
    label: "Có rủi ro",
    badge: "bg-slate-100 text-slate-700 border-slate-300",
    dot: "bg-slate-500",
  },
  behind: {
    label: "Chậm tiến độ",
    badge: "bg-slate-900 text-white border-slate-700",
    dot: "bg-white",
  },
  achieved: {
    label: "Đã hoàn thành",
    badge: "bg-slate-100 text-slate-900 border-slate-200",
    dot: "bg-black",
  },
};

const LEVEL_MAP: Record<string, { label: string; badge: string }> = {
  company: { label: "Toàn công ty", badge: "bg-black text-white" },
  department: { label: "Phòng ban", badge: "bg-gray-100 text-gray-800 border-gray-300" },
  individual: { label: "Cá nhân", badge: "bg-slate-50 text-slate-700 border-slate-200" },
};

export function OkrPage() {
  const { data: cycles, isLoading: cyclesLoading } = useOkrCycles();
  const [selectedCycleId, setSelectedCycleId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"list" | "tree">("list");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Cycle resolution: use selected or first active cycle
  const activeCycle = useMemo(() => {
    if (!cycles || cycles.length === 0) return undefined;
    if (selectedCycleId) {
      return cycles.find((c) => c.id === selectedCycleId) || cycles[0];
    }
    return cycles.find((c) => c.status === "active") || cycles[0];
  }, [cycles, selectedCycleId]);

  const cycleId = activeCycle?.id;

  const { data: stats } = useOkrStats(cycleId);
  const { data: objectives, isLoading: objectivesLoading } = useOkrObjectives({
    cycle_id: cycleId,
    level: levelFilter !== "all" ? levelFilter : undefined,
    q: search || undefined,
  });
  const { data: treeData, isLoading: treeLoading } = useOkrTree(cycleId);

  // The weekly reminder links here with ?objective=: bring that objective into view once it loads.
  const [params] = useSearchParams();
  const focusId = params.get("objective");
  useEffect(() => {
    if (focusId && objectives) document.getElementById("okr-" + focusId)?.scrollIntoView({ block: "center" });
  }, [focusId, objectives]);

  // Modals state
  const [showCreateObj, setShowCreateObj] = useState(false);
  const [showCreateKRForObj, setShowCreateKRForObj] = useState<Objective | null>(null);
  const [showCheckinForKR, setShowCheckinForKR] = useState<KeyResult | null>(null);
  const [showHistoryForKR, setShowHistoryForKR] = useState<KeyResult | null>(null);
  const [showCreateCycle, setShowCreateCycle] = useState(false);

  const can = useCanManage();
  const deleteObj = useDeleteObjective();
  const deleteKR = useDeleteKeyResult();

  // Filter list by status in memory for fast toggles
  const filteredObjectives = useMemo(() => {
    if (!objectives) return [];
    if (statusFilter === "all") return objectives;
    return objectives.filter((o) => o.status === statusFilter);
  }, [objectives, statusFilter]);

  return (
    <div className="enter flex h-full flex-col bg-slate-50/50 overflow-y-auto safe-bottom-nav">
      {/* ── LẠC Monochrome Hero Header ── */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-xl sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="hero-top flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 sm:items-center">
              <div className="hero-more flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm sm:h-12 sm:w-12">
                <IconOkr className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight sm:text-2xl"><span className="sm:hidden">OKR</span><span className="hidden sm:inline">Quản lý Mục tiêu & Kết quả (OKR)</span></h1>
                  <span className="hero-more rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
                    LẠC Strategy
                  </span>
                </div>
                <p className="hero-more mt-0.5 text-xs text-white/70">
                  Thiết lập mục tiêu minh bạch, đo lường kết quả then chốt và thúc đẩy tăng trưởng bền vững
                </p>
              </div>
            </div>

            <div className="hero-act flex flex-wrap items-center gap-2 max-sm:!shrink">
              {/* Cycle selector */}
              <div className="relative w-full min-w-0 sm:w-auto">
                <select
                  value={activeCycle?.id || ""}
                  onChange={(e) => setSelectedCycleId(e.target.value)}
                  className="input-mobile-safe w-full rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white backdrop-blur-md focus:border-white focus:outline-none focus:ring-1 focus:ring-white sm:w-auto md:h-9"
                >
                  {cyclesLoading && <option value="">Đang tải chu kỳ...</option>}
                  {cycles?.map((c) => (
                    <option key={c.id} value={c.id} className="text-gray-900">
                      {c.title} ({c.status === "active" ? "Đang diễn ra" : c.status})
                    </option>
                  ))}
                </select>
              </div>

              {can() && (
                <button
                  type="button"
                  onClick={() => setShowCreateCycle(true)}
                  className="touch-target-row flex-1 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-xs font-medium text-white/90 transition-colors motion-reduce:transition-none hover:bg-white/10 sm:flex-initial md:min-h-0"
                  title="Tạo chu kỳ mới"
                >
                  <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                  <span className="max-sm:sr-only">Chu kỳ</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowCreateObj(true)}
                className="touch-target-row flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black shadow-md transition-all motion-reduce:transition-none hover:scale-[1.02] hover:bg-white/90 active:scale-[0.98] sm:flex-initial md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span className="sm:hidden">Mục tiêu</span><span className="hidden sm:inline">Mục tiêu mới</span>
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="hero-stats grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*:first-child]:col-span-2 lg:[&>*:first-child]:col-span-1">
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60"><span className="sm:hidden">Tiến độ</span><span className="hidden sm:inline">Tiến độ trung bình</span></span>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-white">
                  {stats?.average_progress ?? 0}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-white transition-all duration-500 motion-reduce:transition-none"
                  style={{ width: `${Math.min(stats?.average_progress ?? 0, 100)}%` }}
                />
              </div>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60"><span className="sm:hidden">Mục tiêu</span><span className="hidden sm:inline">Tổng mục tiêu</span></span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-white">{stats?.total_objectives ?? 0}</p>
              <span className="text-[11px] text-white/40">trong chu kỳ</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-emerald-400"><span className="sm:hidden">Đúng hạn</span><span className="hidden sm:inline">Đúng tiến độ</span></span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-300">{stats?.on_track_count ?? 0}</p>
              <span className="text-[11px] text-white/40">duy trì tốt</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-amber-400"><span className="sm:hidden">Rủi ro</span><span className="hidden sm:inline">Có rủi ro / Chậm</span></span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-amber-300">
                {(stats?.at_risk_count ?? 0) + (stats?.behind_count ?? 0)}
              </p>
              <span className="text-[11px] text-white/40">cần điều chỉnh</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm sm:col-span-2 lg:col-span-1">
              <span className="text-[11px] font-medium text-blue-400"><span className="sm:hidden">Xong</span><span className="hidden sm:inline">Đã hoàn thành</span></span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-blue-300">{stats?.achieved_count ?? 0}</p>
              <span className="text-[11px] text-white/40">đạt mốc 100%</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Main Content Area ── */}
      <div className="mx-auto w-full max-w-6xl space-y-3 px-4 py-3 sm:space-y-6 sm:py-6">
        {/* Navigation Tabs and Controls */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-xl bg-gray-200/60 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("list")}
              className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all motion-reduce:transition-none md:min-h-0 ${
                activeTab === "list"
                  ? "bg-white text-black shadow-sm"
                  : "text-gray-600 hover:text-black"
              }`}
            >
              Danh sách mục tiêu
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("tree")}
              className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all motion-reduce:transition-none md:min-h-0 ${
                activeTab === "tree"
                  ? "bg-white text-black shadow-sm"
                  : "text-gray-600 hover:text-black"
              }`}
            >
              <span className="sm:hidden">Cây liên kết</span><span className="hidden sm:inline">Cây liên kết mục tiêu (Alignment Tree)</span>
            </button>
          </div>

          {activeTab === "list" && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center">
              {/* Level Filter */}
              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                className="input-mobile-safe w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black sm:w-auto md:h-9"
              >
                <option value="all">Tất cả cấp độ</option>
                <option value="company">Toàn công ty</option>
                <option value="department">Khối / Phòng ban</option>
                <option value="individual">Cá nhân</option>
              </select>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="input-mobile-safe w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black sm:w-auto md:h-9"
              >
                <option value="all">Tất cả trạng thái</option>
                <option value="on_track">Đúng tiến độ</option>
                <option value="at_risk">Có rủi ro</option>
                <option value="behind">Chậm tiến độ</option>
                <option value="achieved">Đã hoàn thành</option>
              </select>

              {/* Search */}
              <input
                type="text"
                placeholder="Tìm mục tiêu, kết quả..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input-mobile-safe w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs col-span-2 placeholder:text-gray-400 shadow-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black sm:w-56 md:h-9"
              />
            </div>
          )}
        </div>

        {/* ── List View ── */}
        {activeTab === "list" && (
          <div className="space-y-4">
            {objectivesLoading && (
              <div className="space-y-3">
                <div className="h-32 rounded-2xl bg-white border border-gray-200 animate-pulse" />
                <div className="h-32 rounded-2xl bg-white border border-gray-200 animate-pulse" />
              </div>
            )}

            {!objectivesLoading && filteredObjectives.length === 0 && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-white p-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100 text-gray-400">
                  <IconOkr className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-gray-900">Chưa có mục tiêu nào trong chu kỳ này</h3>
                <p className="mt-1 text-xs text-gray-500 max-w-sm">
                  Bắt đầu kiến tạo kết quả đột phá bằng cách tạo mục tiêu công ty hoặc phòng ban đầu tiên.
                </p>
                <button
                  onClick={() => setShowCreateObj(true)}
                  className="mt-4 rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-gray-800 transition-colors"
                >
                  Tạo mục tiêu ngay
                </button>
              </div>
            )}

            {!objectivesLoading &&
              filteredObjectives.map((obj) => (
                <ObjectiveCard
                  key={obj.id}
                  objective={obj}
                  onAddKR={() => setShowCreateKRForObj(obj)}
                  onCheckin={(kr) => setShowCheckinForKR(kr)}
                  onHistory={(kr) => setShowHistoryForKR(kr)}
                  onDelete={async () => {
                    if (await confirmDialog({ title: `Xoá mục tiêu "${obj.title}"?`, confirmLabel: "Xoá", danger: true })) {
                      void deleteObj.mutateAsync(obj.id);
                    }
                  }}
                  onDeleteKR={async (krId) => {
                    if (await confirmDialog({ title: "Xoá kết quả then chốt này?", confirmLabel: "Xoá", danger: true })) {
                      void deleteKR.mutateAsync(krId);
                    }
                  }}
                />
              ))}
          </div>
        )}

        {/* ── Tree View ── */}
        {activeTab === "tree" && (
          <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
            <div className="mb-4">
              <h2 className="text-sm font-bold text-gray-900">Mạng lưới mục tiêu (Alignment Tree)</h2>
              <p className="text-xs text-gray-500">
                Hiển thị liên kết phân cấp mục tiêu từ cấp Công ty xuống các Khối / Phòng ban và Cá nhân.
              </p>
            </div>

            {treeLoading && <div className="h-48 animate-pulse bg-gray-100 rounded-xl" />}

            {!treeLoading && (!treeData || treeData.length === 0) && (
              <div className="text-center py-10 text-xs text-gray-500">
                Chưa có dữ liệu cây liên kết mục tiêu.
              </div>
            )}

            {!treeLoading && treeData && treeData.length > 0 && (
              <div className="enter space-y-4">
                {treeData.map((node) => (
                  <TreeNodeItem
                    key={node.id}
                    node={node}
                    onCheckin={(kr) => setShowCheckinForKR(kr)}
                    onHistory={(kr) => setShowHistoryForKR(kr)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── MODALS ── */}

      {/* Create Objective Modal */}
      {showCreateObj && (
        <CreateObjectiveModal
          cycleId={activeCycle?.id || ""}
          existingObjectives={objectives || []}
          onClose={() => setShowCreateObj(false)}
        />
      )}

      {/* Create Key Result Modal */}
      {showCreateKRForObj && (
        <CreateKeyResultModal
          objective={showCreateKRForObj}
          onClose={() => setShowCreateKRForObj(null)}
        />
      )}

      {/* Checkin Modal */}
      {showCheckinForKR && (
        <CheckinModal
          keyResult={showCheckinForKR}
          onClose={() => setShowCheckinForKR(null)}
        />
      )}

      {/* Checkin History Modal */}
      {showHistoryForKR && (
        <CheckinHistoryModal
          keyResult={showHistoryForKR}
          onClose={() => setShowHistoryForKR(null)}
        />
      )}

      {/* Create Cycle Modal */}
      {showCreateCycle && (
        <CreateCycleModal onClose={() => setShowCreateCycle(false)} />
      )}
    </div>
  );
}

// ── OBJECTIVE CARD COMPONENT ──────────────────────────────────────────────────

function ObjectiveCard({
  objective,
  onAddKR,
  onCheckin,
  onHistory,
  onDelete,
  onDeleteKR,
}: {
  objective: Objective;
  onAddKR: () => void;
  onCheckin: (kr: KeyResult) => void;
  onHistory: (kr: KeyResult) => void;
  onDelete: () => void;
  onDeleteKR: (krId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const can = useCanManage();
  const statusInfo = STATUS_MAP[objective.status] || STATUS_MAP.on_track;
  const levelInfo = LEVEL_MAP[objective.level] || LEVEL_MAP.company;

  return (
    <div id={"okr-" + objective.id} className="group scroll-mt-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm transition-all hover:border-gray-300">
      {/* Objective Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${levelInfo.badge}`}
            >
              {levelInfo.label}
            </span>
            {objective.department_name && (
              <span className="text-xs font-medium text-gray-500">
                · {objective.department_name}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusInfo.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dot}`} />
              {statusInfo.label}
            </span>
          </div>

          <h3 className="text-base font-bold text-gray-950 leading-snug">
            {objective.title}
          </h3>

          {objective.description && (
            <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
              {objective.description}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1 text-[11px] text-gray-500">
            <span className="flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-black text-[10px] font-medium text-white">
                {objective.owner_name ? objective.owner_name.charAt(0).toUpperCase() : "U"}
              </span>
              <span className="font-medium text-gray-700">{objective.owner_name}</span>
            </span>
            <span>·</span>
            <span>{objective.key_results?.length || 0} kết quả then chốt</span>
          </div>
        </div>

        {/* Progress & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-2">
          <div className="flex items-center gap-2">
            <div className="text-right">
              <span className="text-lg font-bold text-gray-950">
                {objective.progress}%
              </span>
            </div>
            <div className="h-2 w-20 sm:w-28 overflow-hidden rounded-full bg-gray-100 border border-gray-200">
              <div
                className="h-full rounded-full bg-black transition-all duration-500 motion-reduce:transition-none"
                style={{ width: `${Math.min(objective.progress, 100)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {can(objective.owner_id) && (
              <button
                type="button"
                onClick={onAddKR}
                className="touch-target-row rounded-lg border border-gray-200 px-3 py-1 text-xs font-medium text-gray-700 transition-colors motion-reduce:transition-none hover:bg-gray-50 md:min-h-0 md:px-2.5"
              >
                <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                Thêm KR
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="touch-target flex items-center justify-center rounded-lg border border-gray-200 px-2 py-1 text-xs font-medium text-gray-500 transition-colors motion-reduce:transition-none hover:bg-gray-50 md:min-h-0 md:min-w-0"
              title={expanded ? "Thu gọn" : "Mở rộng"}
            >
              {expanded ? "▲" : "▼"}
            </button>
            {can(objective.owner_id) && (
              <button
                type="button"
                onClick={onDelete}
                className="touch-target flex items-center justify-center rounded-lg p-1 text-gray-400 transition-colors motion-reduce:transition-none hover:text-rose-600 md:min-h-0 md:min-w-0"
                title="Xoá mục tiêu"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Key Results List */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-4 pt-4 border-t border-gray-100 space-y-2.5 overflow-hidden"
          >
            {(!objective.key_results || objective.key_results.length === 0) && (
              <p className="text-center py-2 text-xs text-gray-400">
                Chưa có kết quả then chốt nào. Nhấn "Thêm KR" để tạo thước đo tiến độ.
              </p>
            )}

            {objective.key_results?.map((kr) => (
              <div
                key={kr.id}
                className="flex flex-col gap-2 rounded-xl bg-gray-50/80 p-3.5 border border-gray-100 sm:flex-row sm:items-center sm:justify-between transition-colors hover:bg-gray-100/60"
              >
                <div className="space-y-1 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-gray-900">{kr.title}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                    <span className="font-medium text-gray-700">
                      Hiện tại: {kr.current_value.toLocaleString()} / Mục tiêu: {kr.target_value.toLocaleString()} {kr.unit}
                    </span>
                    <span>·</span>
                    <span className="flex items-center gap-1">
                      <span className="text-gray-400">Độ tin cậy:</span>
                      <span className="font-semibold text-gray-700">{kr.confidence}/10</span>
                    </span>
                    <span>·</span>
                    <span>{kr.owner_name}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <span className="text-xs font-bold text-gray-900">{kr.progress}%</span>
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-200">
                      <div
                        className="h-full rounded-full bg-black transition-all duration-300 motion-reduce:transition-none"
                        style={{ width: `${Math.min(kr.progress, 100)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {can(kr.owner_id, objective.owner_id) && (
                      <button
                        type="button"
                        onClick={() => onCheckin(kr)}
                        className="touch-target-row rounded-lg bg-black px-3 py-1 text-xs font-semibold text-white shadow-sm transition-colors motion-reduce:transition-none hover:bg-gray-800 md:min-h-0 md:px-2.5"
                      >
                        Cập nhật
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onHistory(kr)}
                      className="touch-target-row rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 transition-colors motion-reduce:transition-none hover:bg-gray-50 md:min-h-0 md:px-2"
                      title="Lịch sử check-in"
                    >
                      Lịch sử
                    </button>
                    {can(kr.owner_id, objective.owner_id) && (
                      <button
                        type="button"
                        onClick={() => onDeleteKR(kr.id)}
                        className="touch-target flex items-center justify-center p-1 text-gray-400 transition-colors motion-reduce:transition-none hover:text-rose-600 md:min-h-0 md:min-w-0"
                        title="Xoá KR"
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── TREE NODE ITEM COMPONENT ──────────────────────────────────────────────────

function TreeNodeItem({
  node,
  onCheckin,
  onHistory,
  level = 0,
}: {
  node: Objective;
  onCheckin: (kr: KeyResult) => void;
  onHistory: (kr: KeyResult) => void;
  level?: number;
}) {
  const can = useCanManage();
  const statusInfo = STATUS_MAP[node.status] || STATUS_MAP.on_track;
  const levelInfo = LEVEL_MAP[node.level] || LEVEL_MAP.company;

  return (
    <div className={`space-y-3 ${level > 0 ? "ml-3 pl-3 sm:ml-6 sm:pl-4 border-l-2 border-gray-200" : ""}`}>
      <div className="rounded-xl border border-gray-200 bg-slate-50/50 p-4 transition-all motion-reduce:transition-none hover:bg-white hover:shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${levelInfo.badge}`}>
                {levelInfo.label}
              </span>
              <span className="text-xs font-bold text-gray-900 break-words">{node.title}</span>
            </div>
            <div className="text-[11px] text-gray-500">
              {node.owner_name} {node.department_name ? `· ${node.department_name}` : ""}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusInfo.badge}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${statusInfo.dot}`} />
              {statusInfo.label}
            </span>
            <div className="text-right">
              <span className="text-xs font-bold text-gray-900">{node.progress}%</span>
            </div>
          </div>
        </div>

        {/* Key results preview in tree */}
        {node.key_results && node.key_results.length > 0 && (
          <div className="mt-3 space-y-1.5 pt-2 border-t border-gray-100">
            {node.key_results.map((kr) => (
              <div key={kr.id} className="flex flex-col gap-1 text-xs text-gray-600 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 truncate sm:pr-2">{kr.title}</span>
                <div className="flex items-center justify-between gap-2 shrink-0 sm:justify-end">
                  <span className="font-medium text-gray-900">
                    {kr.current_value} / {kr.target_value} {kr.unit} ({kr.progress}%)
                  </span>
                  {can(kr.owner_id, node.owner_id) && (
                    <button
                      type="button"
                      onClick={() => onCheckin(kr)}
                      className="touch-target-row text-[11px] font-semibold text-slate-900 underline md:min-h-0"
                    >
                      Check-in
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {node.children && node.children.length > 0 && (
        <div className="space-y-3">
          {node.children.map((child) => (
            <TreeNodeItem
              key={child.id}
              node={child}
              onCheckin={onCheckin}
              onHistory={onHistory}
              level={level + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── CREATE OBJECTIVE MODAL ────────────────────────────────────────────────────

function CreateObjectiveModal({
  cycleId,
  existingObjectives,
  onClose,
}: {
  cycleId: string;
  existingObjectives: Objective[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [level, setLevel] = useState<"company" | "department" | "individual">("company");
  const [departmentName, setDepartmentName] = useState("");
  const [parentId, setParentId] = useState<string>("");
  const createObj = useCreateObjective();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    await createObj.mutateAsync({
      cycle_id: cycleId,
      title: title.trim(),
      description: description.trim(),
      level,
      department_name: departmentName.trim() || undefined,
      parent_id: parentId || undefined,
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" title="Tạo Mục tiêu Mới (Objective)">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Tiêu đề mục tiêu *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Đột phá doanh thu Q4, Tối ưu hóa trải nghiệm khách hàng..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Mô tả chi tiết
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Giải thích lý do mục tiêu này quan trọng và định hướng thực thi..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Cấp độ mục tiêu
            </label>
            <select
              value={level}
              onChange={(e) => setLevel(e.target.value as "company" | "department" | "individual")}
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            >
              <option value="company">Toàn công ty</option>
              <option value="department">Khối / Phòng ban</option>
              <option value="individual">Cá nhân</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Tên phòng ban / Khối
            </label>
            <input
              type="text"
              value={departmentName}
              onChange={(e) => setDepartmentName(e.target.value)}
              placeholder="VD: Khối Kỹ thuật, Ban Kinh doanh..."
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Liên kết mục tiêu cấp trên (Alignment)
          </label>
          <select
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          >
            <option value="">(Không liên kết - Mục tiêu độc lập)</option>
            {existingObjectives.map((o) => (
              <option key={o.id} value={o.id}>
                [{LEVEL_MAP[o.level]?.label || o.level}] {o.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createObj.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createObj.isPending ? "Đang lưu..." : "Tạo mục tiêu"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── CREATE KEY RESULT MODAL ───────────────────────────────────────────────────

function CreateKeyResultModal({
  objective,
  onClose,
}: {
  objective: Objective;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<"percentage" | "number" | "currency" | "boolean">("percentage");
  const [startValue, setStartValue] = useState(0);
  const [targetValue, setTargetValue] = useState(100);
  const [unit, setUnit] = useState("%");
  const [confidence, setConfidence] = useState(8);
  const createKR = useCreateKeyResult();

  const handleTypeChange = (newType: "percentage" | "number" | "currency" | "boolean") => {
    setType(newType);
    if (newType === "percentage") {
      setUnit("%");
      setStartValue(0);
      setTargetValue(100);
    } else if (newType === "currency") {
      setUnit("tỷ VND");
      setStartValue(0);
      setTargetValue(5);
    } else if (newType === "boolean") {
      setUnit("hoàn thành");
      setStartValue(0);
      setTargetValue(1);
    } else {
      setUnit("khách hàng");
      setStartValue(0);
      setTargetValue(1000);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    await createKR.mutateAsync({
      objective_id: objective.id,
      title: title.trim(),
      type,
      start_value: Number(startValue),
      target_value: Number(targetValue),
      unit: unit.trim() || "%",
      confidence: Number(confidence),
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" title="Thêm Kết quả Then chốt (Key Result)" description={`Cho: ${objective.title}`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Tiêu đề kết quả then chốt *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Ký 20 hợp đồng mới, doanh thu đạt 5 tỷ đồng..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Loại đo lường
            </label>
            <select
              value={type}
              onChange={(e) =>
                handleTypeChange(e.target.value as "percentage" | "number" | "currency" | "boolean")
              }
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            >
              <option value="percentage">Phần trăm (%)</option>
              <option value="number">Số lượng (Number)</option>
              <option value="currency">Tiền tệ / Doanh thu</option>
              <option value="boolean">Đạt / Chưa đạt (Nhị phân)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Đơn vị tính
            </label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="%, người, tỷ VND..."
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Giá trị ban đầu
            </label>
            <input
              type="number"
              step="any"
              value={startValue}
              onChange={(e) => setStartValue(Number(e.target.value))}
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Mục tiêu cần đạt
            </label>
            <input
              type="number"
              step="any"
              required
              value={targetValue}
              onChange={(e) => setTargetValue(Number(e.target.value))}
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              Độ tin cậy ban đầu (Confidence)
            </label>
            <span className="text-xs font-bold text-gray-900">{confidence}/10</span>
          </div>
          <input
            type="range"
            min="1"
            max="10"
            step="0.5"
            value={confidence}
            onChange={(e) => setConfidence(Number(e.target.value))}
            className="w-full accent-black cursor-pointer"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createKR.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createKR.isPending ? "Đang lưu..." : "Thêm kết quả"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── CHECKIN MODAL ─────────────────────────────────────────────────────────────

function CheckinModal({
  keyResult,
  onClose,
}: {
  keyResult: KeyResult;
  onClose: () => void;
}) {
  const [newValue, setNewValue] = useState(keyResult.current_value);
  const [confidence, setConfidence] = useState(keyResult.confidence || 8);
  const [note, setNote] = useState("");
  const createCheckin = useCreateCheckin();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    await createCheckin.mutateAsync({
      keyResultId: keyResult.id,
      new_value: Number(newValue),
      confidence: Number(confidence),
      note: note.trim(),
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="md" title="Check-in Tiến độ" description={keyResult.title}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
          <span>
            Mục tiêu: <strong>{keyResult.target_value} {keyResult.unit}</strong>
          </span>
          <span>
            Hiện tại: <strong>{keyResult.current_value} {keyResult.unit}</strong>
          </span>
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Giá trị mới ({keyResult.unit}) *
          </label>
          <input
            type="number"
            step="any"
            required
            value={newValue}
            onChange={(e) => setNewValue(Number(e.target.value))}
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-semibold focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-bold text-gray-700 uppercase tracking-wider">
              Độ tin cậy hoàn thành (Confidence)
            </label>
            <span className="text-xs font-bold text-gray-900">{confidence}/10</span>
          </div>
          <input
            type="range"
            min="1"
            max="10"
            step="0.5"
            value={confidence}
            onChange={(e) => setConfidence(Number(e.target.value))}
            className="w-full accent-black cursor-pointer"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Ghi chú tiến độ & trở ngại
          </label>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ghi nhận thành quả đạt được, các khó khăn phát sinh hoặc giải pháp xử lý..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createCheckin.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createCheckin.isPending ? "Đang lưu..." : "Lưu check-in"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── CHECKIN HISTORY MODAL ─────────────────────────────────────────────────────

function CheckinHistoryModal({
  keyResult,
  onClose,
}: {
  keyResult: KeyResult;
  onClose: () => void;
}) {
  const { data: checkins, isLoading } = useKeyResultCheckins(keyResult.id);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Lịch sử Check-in"
      description={keyResult.title}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
        >
          Đóng
        </button>
      }
    >
      <div className="space-y-3">
        {isLoading && <div className="py-8 text-center text-xs text-gray-500">Đang tải lịch sử...</div>}

        {!isLoading && (!checkins || checkins.length === 0) && (
          <div className="py-8 text-center text-xs text-gray-400">
            Chưa có lượt check-in nào cho kết quả này.
          </div>
        )}

        {!isLoading &&
          checkins?.map((c) => (
            <div key={c.id} className="rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span className="font-semibold text-gray-900">{c.user_name}</span>
                <span className="text-[11px] text-gray-400">
                  {new Date(c.created_at).toLocaleString("vi-VN")}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-500">
                  Cập nhật: <span className="line-through">{c.previous_value}</span><IconArrowRight className="mx-1 inline-block h-3 w-3 align-[-1px]" />
                  <strong className="text-black font-bold">
                    {c.new_value} {keyResult.unit}
                  </strong>
                </span>
                <span className="text-gray-300">·</span>
                <span className="text-[11px] font-medium text-gray-600">
                  Độ tin cậy: {c.confidence}/10
                </span>
              </div>
              {c.note && (
                <p className="text-xs text-gray-700 bg-white p-2 rounded-lg border border-gray-100 mt-1 break-words">
                  "{c.note}"
                </p>
              )}
            </div>
          ))}
      </div>
    </Modal>
  );
}

// ── CREATE CYCLE MODAL ────────────────────────────────────────────────────────

function CreateCycleModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const createCycle = useCreateOkrCycle();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate) return;

    await createCycle.mutateAsync({
      title: title.trim(),
      start_date: startDate,
      end_date: endDate,
    });
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="sm" title="Tạo Chu kỳ OKR Mới">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Tên chu kỳ *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Quý 1 / 2027, Năm 2027..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Ngày bắt đầu *
            </label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
              Ngày kết thúc *
            </label>
            <input
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-xs focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createCycle.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createCycle.isPending ? "Đang lưu..." : "Tạo chu kỳ"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
