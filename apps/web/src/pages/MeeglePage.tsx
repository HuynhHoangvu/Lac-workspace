import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { toast } from "sonner";
import { useEffect, useState, useId } from "react";
import { useSearchParams } from "react-router-dom";
import { MotionConfig, motion } from "framer-motion";
import {
  Task,
  useMyTasks,
  useProjectMemberChange,
  useProjectMembers,
  useTask,
  dueGroup,
  todayISO,
  type DueGroup,
  TaskPriority,
  TaskStatus,
  useCreateProject,
  useCreateSprint,
  useCreateTask,
  useCreateTaskComment,
  useDeleteProject,
  useDeleteTask,
  useMoveTask,
  useProjects,
  useSprints,
  useTaskComments,
  useTasks,
  useUpdateTask,
} from "../lib/meegle";
import { uploadFile } from "../lib/files";
import { IconMeegle, IconFolder, IconPaperclip, IconClock, IconPlus } from "../components/Icons";
import { EmptyState, Modal, Tabs } from "../components/motion";
import { useActiveWorkspace } from "../lib/activeWorkspace";
import { useMembers } from "../lib/workspaceAdmin";

const STATUS_COLUMNS: { key: TaskStatus; label: string; dotColor: string }[] = [
  { key: "todo", label: "Cần làm", dotColor: "bg-slate-400" },
  { key: "in_progress", label: "Đang làm", dotColor: "bg-black" },
  { key: "review", label: "Chờ duyệt", dotColor: "bg-slate-700" },
  { key: "done", label: "Hoàn tất", dotColor: "bg-black" },
];

const PRIORITY_BADGES: Record<TaskPriority, { label: string; bg: string; text: string }> = {
  urgent: { label: "Khẩn cấp", bg: "bg-black text-white border-black", text: "text-white" },
  high: { label: "Cao", bg: "bg-slate-800 text-white border-slate-800", text: "text-white" },
  medium: { label: "Trung bình", bg: "bg-slate-200 text-slate-800 border-slate-300", text: "text-slate-800" },
  low: { label: "Thấp", bg: "bg-slate-100 text-slate-600 border-slate-200", text: "text-slate-600" },
};

export function MeeglePage() {
  const { data: projects, isLoading: projectsLoading, isError: projectsError, refetch: refetchProjects } = useProjects();
  const [view, setView] = useState<"board" | "mine">("board");
  const [showMembers, setShowMembers] = useState(false);
  // A notification opens /meegle?task=<id>: show that task in its project.
  const [params, setParams] = useSearchParams();
  const linkedTaskId = params.get("task") ?? undefined;
  const { data: linkedTask } = useTask(linkedTaskId);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedSprintId, setSelectedSprintId] = useState<string | "all">("all");
  const [search, setSearch] = useState("");
  const [mobileColumn, setMobileColumn] = useState<TaskStatus>("todo");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");

  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [showCreateSprint, setShowCreateSprint] = useState(false);
  const [showCreateTask, setShowCreateTask] = useState(false);

  // Default to first project if none selected
  const currentProject = projects?.find((p) => p.id === (selectedProjectId || projects[0]?.id)) ?? projects?.[0];
  const activeProjectId = currentProject?.id;

  const { data: sprints } = useSprints(activeProjectId);
  const { data: tasks, isLoading: tasksLoading, isError: tasksError, refetch: refetchTasks } = useTasks(activeProjectId, {
    sprint_id: selectedSprintId === "all" ? undefined : selectedSprintId,
    search: search.trim() || undefined,
    parent_id: "none",
  });

  useEffect(() => {
    if (!linkedTask) return;
    setSelectedProjectId(linkedTask.project_id);
    setActiveTask(linkedTask);
    setView("board");
    setParams((p) => {
      p.delete("task");
      return p;
    }, { replace: true });
  }, [linkedTask, setParams]);

  const moveTask = useMoveTask();
  const deleteProject = useDeleteProject();
  const can = useCanManage();

  const filteredTasks = tasks?.filter((t) => {
    if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
    return true;
  }) ?? [];

  // Group tasks by status
  const tasksByStatus: Record<TaskStatus, Task[]> = {
    todo: filteredTasks.filter((t) => t.status === "todo"),
    in_progress: filteredTasks.filter((t) => t.status === "in_progress"),
    review: filteredTasks.filter((t) => t.status === "review"),
    done: filteredTasks.filter((t) => t.status === "done"),
  };

  const totalTasks = tasks?.length ?? 0;
  const doneTasks = tasks?.filter((t) => t.status === "done").length ?? 0;
  const inProgressTasks = tasks?.filter((t) => t.status === "in_progress").length ?? 0;
  const completionPercent = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <MotionConfig reducedMotion="user">
    <div className="enter h-full overflow-y-auto bg-slate-50/50 pb-10 safe-bottom-nav">
      {/* LẠC Curved Black Hero Header */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-xl relative overflow-hidden sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="max-w-7xl mx-auto relative z-10">
          <div className="hero-top flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="hero-more inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm">
                <IconMeegle className="w-3.5 h-3.5 text-white shrink-0" />
                <span>Quản lý Dự án & Tiến độ</span>
              </div>
              <h1 className="mt-3 flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-white md:text-3xl">
                <span className="sm:hidden">Dự án</span><span className="hidden sm:inline">Dự án & Nhiệm vụ Agile</span>
                {currentProject && (
                  <span className="hero-more text-xs font-semibold px-2.5 py-1 rounded-md bg-white/15 border border-white/20 tracking-wider">
                    {currentProject.key}
                  </span>
                )}
              </h1>
              <p className="hero-more mt-1.5 text-xs sm:text-sm text-slate-300 max-w-2xl">
                Bảng Kanban linh hoạt, quản lý Sprint, phân công nhiệm vụ và đồng bộ tệp tài liệu tiêu chuẩn LẠC.
              </p>
            </div>

            <div className="hero-act flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreateProject(true)}
                className="touch-target-row inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all motion-reduce:transition-none hover:bg-white/20 sm:flex-initial md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span className="sm:hidden">Dự án</span><span className="hidden sm:inline">Thêm dự án</span>
              </button>
              {activeProjectId && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowCreateSprint(true)}
                    className="touch-target-row inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all motion-reduce:transition-none hover:bg-white/20 sm:flex-initial md:min-h-0"
                  >
                    <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span className="sm:hidden">Sprint</span><span className="hidden sm:inline">Sprint mới</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateTask(true)}
                    className="touch-target-row inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-bold text-black shadow-md transition-all motion-reduce:transition-none hover:bg-slate-100 sm:w-auto md:min-h-0"
                  >
                    <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span className="sm:hidden">Việc</span><span className="hidden sm:inline">Tạo nhiệm vụ</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Metric Chips */}
          <div className="hero-stats mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Dự án</span><span className="hidden sm:inline">Dự án hoạt động</span></div>
              <div className="mt-1 text-2xl font-bold text-white">{projects?.length ?? 0}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Nhiệm vụ</span><span className="hidden sm:inline">Tổng nhiệm vụ</span></div>
              <div className="mt-1 text-2xl font-bold text-white">{totalTasks}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Đang làm</span><span className="hidden sm:inline">Đang triển khai</span></div>
              <div className="mt-1 text-2xl font-bold text-blue-400">{inProgressTasks}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-sm">
              <div className="text-[11px] font-medium text-slate-400"><span className="sm:hidden">Xong</span><span className="hidden sm:inline">Tiến độ hoàn thành</span></div>
              <div className="mt-1 text-2xl font-bold text-emerald-400">{completionPercent}%</div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Body */}
      <div className="mx-auto mt-3 max-w-7xl px-4 sm:mt-8 sm:px-6">
        <Tabs
          className="mb-2 w-full sm:mb-4 sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none"
          items={[
            { id: "board", label: "Bảng dự án" },
            { id: "mine", label: "Việc của tôi" },
          ]}
          value={view}
          onChange={setView}
        />
        {view === "mine" ? (
          <MyTasksView onOpen={setActiveTask} />
        ) : projectsError ? (
          <EmptyState
            title="Không tải được danh sách dự án"
            description="Kiểm tra kết nối rồi thử lại."
            action={{ label: "Thử lại", onClick: () => void refetchProjects() }}
          />
        ) : (
        <>
        {/* Project Selector Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-1 bg-white rounded-2xl border border-slate-200 px-3 py-2 sm:gap-4 sm:p-4 shadow-sm">
          <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1 md:pb-0">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 shrink-0 max-sm:hidden">Dự án:</span>
            {projectsLoading ? (
              <div className="h-8 w-40 bg-slate-100 animate-pulse motion-reduce:animate-none rounded-lg" />
            ) : projects && projects.length > 0 ? (
              projects.map((p) => {
                const isSelected = p.id === (activeProjectId || projects[0]?.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProjectId(p.id);
                      setSelectedSprintId("all");
                    }}
                    className={`touch-target-row inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all motion-reduce:transition-none md:min-h-0 ${
                      isSelected
                        ? "bg-black text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <IconFolder className="w-3.5 h-3.5 shrink-0" />
                    <span>{p.name}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${isSelected ? "bg-white/20 text-white" : "bg-white text-slate-500 border border-slate-200"}`}>
                      {p.key}
                    </span>
                  </button>
                );
              })
            ) : (
              <span className="text-xs text-slate-400 italic">Bạn chưa ở trong dự án nào. Bấm "Thêm dự án" hoặc nhờ chủ dự án thêm bạn.</span>
            )}
          </div>

          {currentProject && (
            <div className="flex items-center justify-between gap-3 shrink-0 md:justify-end">
              <span className="text-xs text-slate-500">Chủ nhiệm: <strong className="text-slate-800">{currentProject.owner_name}</strong></span>
              <button
                type="button"
                onClick={() => setShowMembers(true)}
                className="touch-target-row text-xs font-semibold text-slate-700 underline md:min-h-0"
              >
                Thành viên
              </button>
              {can(currentProject.owner_id) && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await confirmDialog({ title: `Xoá dự án "${currentProject.name}"?`, confirmLabel: "Xoá", danger: true })) {
                      deleteProject.mutate(currentProject.id);
                    }
                  }}
                  className="touch-target-row text-xs text-slate-400 transition-colors motion-reduce:transition-none hover:text-red-600 md:min-h-0"
                  title="Xoá dự án này"
                >
                  Xoá dự án
                </button>
              )}
            </div>
          )}
        </div>

        {/* Filter & Sprint Bar */}
        <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 md:flex-wrap md:pb-0">
            <span className="shrink-0 text-xs font-medium text-slate-500">Sprint:</span>
            <button
              type="button"
              onClick={() => setSelectedSprintId("all")}
              className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-all motion-reduce:transition-none md:min-h-0 ${
                selectedSprintId === "all"
                  ? "bg-slate-900 text-white font-semibold"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              Tất cả Sprints
            </button>
            {sprints?.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSprintId(s.id)}
                className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-all motion-reduce:transition-none md:min-h-0 ${
                  selectedSprintId === s.id
                    ? "bg-slate-900 text-white font-semibold"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm kiếm nhiệm vụ..."
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-black sm:w-48 md:h-9 md:w-60"
            />
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 shadow-sm focus:outline-none focus:ring-2 focus:ring-black sm:w-auto md:h-9"
            >
              <option value="all">Mọi ưu tiên</option>
              <option value="urgent">Khẩn cấp</option>
              <option value="high">Cao</option>
              <option value="medium">Trung bình</option>
              <option value="low">Thấp</option>
            </select>
          </div>
        </div>

        {/* Phones show one column at a time, picked with these tabs. */}
        <Tabs
          className="mt-4 w-full md:hidden [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1.5"
          items={STATUS_COLUMNS.map((c) => ({ id: c.key, label: c.label, count: tasksByStatus[c.key].length }))}
          value={mobileColumn}
          onChange={setMobileColumn}
        />

        {/* 4-Column Agile Kanban Board */}
        <div className="enter mt-3 grid md:mt-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
          {STATUS_COLUMNS.map((col) => {
            const colTasks = tasksByStatus[col.key];
            return (
              <div
                key={col.key}
                className={`${col.key === mobileColumn ? "flex" : "hidden md:flex"} min-h-[200px] flex-col rounded-2xl border border-slate-200/80 bg-slate-100/80 p-3 md:min-h-[500px]`}
              >
                {/* Column Header */}
                <div className="hidden items-center justify-between pb-3 px-1 border-b border-slate-200 md:flex">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${col.dotColor}`} />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">{col.label}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-bold text-slate-600 border border-slate-200">
                    {colTasks.length}
                  </span>
                </div>

                {/* Column Body */}
                <div className="flex-1 space-y-2.5 md:mt-3 md:max-h-[70vh] md:overflow-y-auto md:pr-0.5">
                  {tasksError ? (
                    <div className="flex h-32 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                      <span>Không tải được nhiệm vụ.</span>
                      <button type="button" onClick={() => void refetchTasks()} className="touch-target-row font-semibold text-slate-900 underline md:min-h-0">
                        Thử lại
                      </button>
                    </div>
                  ) : tasksLoading ? (
                    <div className="space-y-2">
                      <div className="h-24 bg-white rounded-xl border border-slate-200 animate-pulse" />
                      <div className="h-24 bg-white rounded-xl border border-slate-200 animate-pulse" />
                    </div>
                  ) : colTasks.length === 0 ? (
                    <div className="h-32 flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-200 rounded-xl text-slate-400 text-xs">
                      <span>Trống</span>
                    </div>
                  ) : (
                    colTasks.map((t) => {
                      const priority = PRIORITY_BADGES[t.priority];
                      return (
                        <motion.div
                          key={t.id}
                          layoutId={t.id}
                          onClick={() => setActiveTask(t)}
                          className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-sm hover:shadow-md transition-all cursor-pointer group hover:border-slate-400"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono font-bold text-slate-400 group-hover:text-black transition-colors">
                              #{t.id.slice(0, 6)}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${priority.bg}`}>
                              {priority.label}
                            </span>
                          </div>

                          <h4 className="mt-2 text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors line-clamp-2">
                            {t.title}
                          </h4>

                          {t.due_date && (
                            <p className={`mt-1 text-[11px] font-medium ${t.status !== "done" && t.due_date < todayISO() ? "text-red-600" : "text-slate-500"}`}>
                              Hạn {formatDue(t.due_date)}
                            </p>
                          )}

                          {t.description && (
                            <p className="mt-1 text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                              {t.description}
                            </p>
                          )}

                          {t.subtask_count > 0 && (
                            <div className="mt-2 flex items-center gap-2 text-[10px] text-slate-500">
                              <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div className="h-full bg-black" style={{ width: `${(t.subtask_done / t.subtask_count) * 100}%` }} />
                              </div>
                              <span>Việc con {t.subtask_done}/{t.subtask_count}</span>
                            </div>
                          )}

                          {t.tags && t.tags.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1">
                              {t.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                            <div className="flex items-center gap-1.5">
                              <div className="w-5 h-5 rounded-full bg-slate-900 text-white text-[9px] font-bold flex items-center justify-center">
                                {t.assignee_name ? t.assignee_name.charAt(0).toUpperCase() : "?"}
                              </div>
                              <span className="truncate max-w-[80px] font-medium text-slate-700">
                                {t.assignee_name || "Chưa giao"}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              {t.attachments && t.attachments.length > 0 && (
                                <span className="inline-flex items-center gap-1 text-slate-400 font-medium" title={`${t.attachments.length} tệp đính kèm`}>
                                  <IconPaperclip className="w-3 h-3 text-slate-500" />
                                  <span>{t.attachments.length}</span>
                                </span>
                              )}
                              {t.estimate_hours > 0 && (
                                <span className="inline-flex items-center gap-1 text-slate-400 font-medium">
                                  <IconClock className="w-3 h-3 text-slate-500" />
                                  <span>{t.estimate_hours}h</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Quick Move Row */}
                          <div className="mt-2.5 pt-2 border-t border-slate-50 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                            <span className="text-slate-400">Chuyển:</span>
                            <div className="flex flex-wrap items-center gap-1">
                              {STATUS_COLUMNS.filter((sc) => sc.key !== t.status).map((sc) => (
                                <button
                                  key={sc.key}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    moveTask.mutate({ taskId: t.id, status: sc.key, position: 0 });
                                  }}
                                  className="touch-target-row rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 transition-colors motion-reduce:transition-none hover:bg-slate-900 hover:text-white md:min-h-0 md:px-1.5 md:text-[9px]"
                                  title={`Chuyển sang ${sc.label}`}
                                >
                                  {sc.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </>
        )}
      </div>

      {/* Task Detail Modal */}
      {activeTask && (
        <TaskDetailModal
          key={activeTask.id}
          task={activeTask}
          projectId={activeTask.project_id}
          onClose={() => setActiveTask(null)}
          onOpenTask={setActiveTask}
        />
      )}

      {showMembers && currentProject && (
        <MembersModal projectId={currentProject.id} ownerId={currentProject.owner_id} onClose={() => setShowMembers(false)} />
      )}

      {/* Create Project Modal */}
      {showCreateProject && (
        <CreateProjectModal onClose={() => setShowCreateProject(false)} />
      )}

      {/* Create Sprint Modal */}
      {showCreateSprint && activeProjectId && (
        <CreateSprintModal
          projectId={activeProjectId}
          onClose={() => setShowCreateSprint(false)}
        />
      )}

      {/* Create Task Modal */}
      {showCreateTask && activeProjectId && (
        <CreateTaskModal
          projectId={activeProjectId}
          sprints={sprints || []}
          onClose={() => setShowCreateTask(false)}
        />
      )}
    </div>
    </MotionConfig>
  );
}

// ── Task Detail Modal ────────────────────────────────────────────────────────

function TaskDetailModal({
  task,
  projectId,
  onClose,
  onOpenTask,
}: {
  task: Task;
  projectId: string;
  onClose: () => void;
  onOpenTask: (t: Task) => void;
}) {
  const [assigneeId, setAssigneeId] = useState(task.assignee_id ?? "");
  const [dueDate, setDueDate] = useState(task.due_date ?? "");
  const assigneeSelId = useId();
  const dueId = useId();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [estimateHours, setEstimateHours] = useState(task.estimate_hours);
  const [loggedHours, setLoggedHours] = useState(task.logged_hours);
  const [attachments, setAttachments] = useState<string[]>(task.attachments || []);
  const [isUploading, setIsUploading] = useState(false);
  const [commentText, setCommentText] = useState("");

  const titleId = useId();
  const descId = useId();
  const statusId = useId();
  const prioId = useId();
  const estId = useId();
  const logId = useId();
  const commentId = useId();

  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const { data: comments } = useTaskComments(task.id);
  const createComment = useCreateTaskComment();

  const handleSave = () => {
    updateTask.mutate({
      taskId: task.id,
      projectId,
      title,
      description,
      status,
      priority,
      estimate_hours: Number(estimateHours),
      logged_hours: Number(loggedHours),
      attachments,
      assignee_id: assigneeId,
      due_date: dueDate,
    }, { onSuccess: onClose });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploading(true);
      const res = await uploadFile(file);
      setAttachments((prev) => [...prev, res.id]);
    } catch (err) {
      toast.error("Không thể tải lên tệp: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsUploading(false);
    }
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    createComment.mutate(
      { taskId: task.id, comment: commentText.trim() },
      { onSuccess: () => setCommentText("") },
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <span className="font-mono text-xs text-slate-500">#{task.id.slice(0, 8)}</span>
          <span>Chi tiết nhiệm vụ</span>
        </span>
      }
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={async () => {
              if (await confirmDialog({ title: "Xoá nhiệm vụ này?", confirmLabel: "Xoá", danger: true })) {
                deleteTask.mutate({ taskId: task.id, projectId });
                onClose();
              }
            }}
            className="touch-target-row w-full text-center text-xs font-bold text-red-600 hover:text-red-800 sm:w-auto md:min-h-0"
          >
            Xoá nhiệm vụ
          </button>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onClose}
              className="touch-target-row w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto md:min-h-0"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={updateTask.isPending}
              className="touch-target-row w-full rounded-xl bg-black px-5 py-2 text-xs font-bold text-white shadow-sm transition-all motion-reduce:transition-none hover:bg-slate-800 sm:w-auto md:min-h-0"
            >
              Lưu thay đổi
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Title & Description */}
        <div className="space-y-4">
          <div>
            <label htmlFor={titleId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Tiêu đề nhiệm vụ
            </label>
            <input
              id={titleId}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-mobile-safe w-full px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
            />
          </div>

          <div>
            <label htmlFor={descId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Mô tả chi tiết
            </label>
            <textarea
              id={descId}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mô tả công việc, tiêu chí nghiệm thu..."
              className="input-mobile-safe w-full px-4 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
            />
          </div>
        </div>

        {/* Properties Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200">
          <div>
            <label htmlFor={statusId} className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
            <select
              id={statusId}
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 md:h-9"
            >
              <option value="todo">Cần làm</option>
              <option value="in_progress">Đang làm</option>
              <option value="review">Chờ duyệt</option>
              <option value="done">Hoàn tất</option>
            </select>
          </div>

          <div>
            <label htmlFor={prioId} className="block text-[11px] font-bold text-slate-500 mb-1">Mức ưu tiên</label>
            <select
              id={prioId}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 md:h-9"
            >
              <option value="urgent">Khẩn cấp</option>
              <option value="high">Cao</option>
              <option value="medium">Trung bình</option>
              <option value="low">Thấp</option>
            </select>
          </div>

          <div>
            <label htmlFor={estId} className="block text-[11px] font-bold text-slate-500 mb-1">Ước tính (giờ)</label>
            <input
              id={estId}
              type="number"
              min="0"
              value={estimateHours}
              onChange={(e) => setEstimateHours(Number(e.target.value))}
              className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 md:h-9"
            />
          </div>

          <div>
            <label htmlFor={logId} className="block text-[11px] font-bold text-slate-500 mb-1">Đã làm (giờ)</label>
            <input
              id={logId}
              type="number"
              min="0"
              value={loggedHours}
              onChange={(e) => setLoggedHours(Number(e.target.value))}
              className="input-mobile-safe w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 md:h-9"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={assigneeSelId} className="mb-1 block text-[11px] font-bold text-slate-500">Người làm</label>
            <AssigneeSelect id={assigneeSelId} value={assigneeId} onChange={setAssigneeId} />
          </div>
          <div>
            <label htmlFor={dueId} className="mb-1 block text-[11px] font-bold text-slate-500">Hạn hoàn thành</label>
            <input
              id={dueId}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="input-mobile-safe w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 md:h-9"
            />
          </div>
        </div>

        {!task.parent_task_id && <SubtaskList parent={task} onOpenTask={onOpenTask} />}

        {/* Standard Attachments via lib/files.ts */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Tài liệu & Tệp đính kèm ({attachments.length})
            </span>
            <label className="touch-target-row inline-flex items-center cursor-pointer text-xs font-semibold text-slate-900 underline md:min-h-0">
              {isUploading ? "Đang tải lên..." : "Tải tệp lên"}
              <input
                type="file"
                onChange={handleFileUpload}
                disabled={isUploading}
                className="hidden"
              />
            </label>
          </div>

          {attachments.length === 0 ? (
            <p className="text-xs text-slate-400 italic">Chưa có tệp đính kèm nào.</p>
          ) : (
            <div className="space-y-1.5">
              {attachments.map((fileId, idx) => (
                <div
                  key={fileId + idx}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700"
                >
                  <span className="font-mono text-[11px] truncate">Tệp: #{fileId.slice(0, 10)}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments(attachments.filter((_, i) => i !== idx))}
                    className="touch-target-row px-2 text-red-500 hover:text-red-700 font-semibold text-[11px] md:min-h-0"
                  >
                    Xoá
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Comments Timeline */}
        <div className="border-t border-slate-200 pt-5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-3">
            Thảo luận & Bình luận ({comments?.length ?? 0})
          </span>

          <div className="space-y-3 mb-4">
            {comments && comments.length > 0 ? (
              comments.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-900">{c.user_name}</span>
                    <span className="text-slate-400">
                      {new Date(c.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-700 break-words">{c.comment}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-400 italic">Chưa có bình luận nào.</p>
            )}
          </div>

          <form onSubmit={handleAddComment} className="flex gap-2">
            <label htmlFor={commentId} className="sr-only">Nhập bình luận</label>
            <input
              id={commentId}
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Viết phản hồi hoặc ghi chú..."
              className="input-mobile-safe min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black md:h-9"
            />
            <button
              type="submit"
              disabled={!commentText.trim() || createComment.isPending}
              className="touch-target-row shrink-0 px-4 py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 transition-all motion-reduce:transition-none md:min-h-0"
            >
              Gửi
            </button>
          </form>
        </div>
      </div>
    </Modal>
  );
}

// ── Create Project Modal ─────────────────────────────────────────────────────

function CreateProjectModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState("project");

  const nameId = useId();
  const keyId = useId();
  const descId = useId();

  const createProject = useCreateProject();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !key.trim()) return;
    createProject.mutate(
      {
        name: name.trim(),
        key: key.trim().toUpperCase(),
        description: description.trim(),
        icon,
      },
      {
        onSuccess: () => onClose(),
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Thêm dự án mới"
      description="Khởi tạo không gian dự án Agile với mã định danh độc nhất."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={nameId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tên dự án *
          </label>
          <input
            id={nameId}
            type="text"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!key) {
                setKey(e.target.value.slice(0, 4).toUpperCase());
              }
            }}
            placeholder="VD: Nền tảng Doanh nghiệp LẠC"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={keyId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Mã dự án (Key) *
            </label>
            <input
              id={keyId}
              type="text"
              required
              maxLength={8}
              value={key}
              onChange={(e) => setKey(e.target.value.toUpperCase())}
              placeholder="VD: LARK"
              className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-900 uppercase focus:outline-none focus:ring-2 focus:ring-black md:h-10"
            />
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Biểu tượng
            </label>
            <select
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 md:h-10"
            >
              <option value="project">Dự án chuẩn</option>
              <option value="sprint">Sprint Agile</option>
              <option value="tech">Kỹ thuật</option>
              <option value="operations">Vận hành</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor={descId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Mô tả dự án
          </label>
          <textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mục đích cốt lõi và phạm vi bàn giao..."
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createProject.isPending}
            className="touch-target-row w-full px-5 py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all motion-reduce:transition-none shadow-sm sm:w-auto md:min-h-0"
          >
            {createProject.isPending ? "Đang tạo..." : "Tạo dự án"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Create Sprint Modal ──────────────────────────────────────────────────────

function CreateSprintModal({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");

  const nameId = useId();
  const goalId = useId();

  const createSprint = useCreateSprint();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    createSprint.mutate(
      {
        projectId,
        name: name.trim(),
        goal: goal.trim(),
      },
      {
        onSuccess: () => onClose(),
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Tạo Sprint mới"
      description="Khởi tạo chu kỳ lặp lại (Sprint) cho dự án hiện tại."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={nameId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tên Sprint *
          </label>
          <input
            id={nameId}
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Sprint 43 - Tích hợp Thanh toán"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
          />
        </div>

        <div>
          <label htmlFor={goalId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Mục tiêu Sprint
          </label>
          <textarea
            id={goalId}
            rows={2}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Mục tiêu chính cần hoàn tất trong đợt này..."
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createSprint.isPending}
            className="touch-target-row w-full px-5 py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all motion-reduce:transition-none shadow-sm sm:w-auto md:min-h-0"
          >
            {createSprint.isPending ? "Đang tạo..." : "Khởi tạo Sprint"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Create Task Modal ────────────────────────────────────────────────────────

function CreateTaskModal({
  projectId,
  sprints,
  onClose,
}: {
  projectId: string;
  sprints: { id: string; name: string }[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [sprintId, setSprintId] = useState<string>("");
  const [estimateHours, setEstimateHours] = useState(4);
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const assigneeSelId = useId();
  const dueId = useId();

  const titleId = useId();
  const descId = useId();
  const prioId = useId();
  const sprintSelectId = useId();
  const estId = useId();

  const createTask = useCreateTask();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    createTask.mutate(
      {
        projectId,
        sprint_id: sprintId || undefined,
        title: title.trim(),
        description: description.trim(),
        priority,
        estimate_hours: Number(estimateHours),
        assignee_id: assigneeId || undefined,
        due_date: dueDate || undefined,
      },
      {
        onSuccess: () => onClose(),
      }
    );
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Tạo nhiệm vụ mới"
      description="Thêm một đầu việc vào cột Cần làm của dự án."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor={titleId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Tiêu đề nhiệm vụ *
          </label>
          <input
            id={titleId}
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Cập nhật giao diện thanh toán"
            className="input-mobile-safe w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-black md:h-10"
          />
        </div>

        <div>
          <label htmlFor={descId} className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Mô tả chi tiết
          </label>
          <textarea
            id={descId}
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Yêu cầu cụ thể, bước thực hiện..."
            className="input-mobile-safe w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor={prioId} className="block text-[11px] font-bold text-slate-500 mb-1">Độ ưu tiên</label>
            <select
              id={prioId}
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="input-mobile-safe w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 md:h-9"
            >
              <option value="urgent">Khẩn cấp</option>
              <option value="high">Cao</option>
              <option value="medium">Trung bình</option>
              <option value="low">Thấp</option>
            </select>
          </div>

          <div>
            <label htmlFor={sprintSelectId} className="block text-[11px] font-bold text-slate-500 mb-1">Sprint</label>
            <select
              id={sprintSelectId}
              value={sprintId}
              onChange={(e) => setSprintId(e.target.value)}
              className="input-mobile-safe w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 md:h-9"
            >
              <option value="">Backlog chung</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={estId} className="block text-[11px] font-bold text-slate-500 mb-1">Ước tính (giờ)</label>
            <input
              id={estId}
              type="number"
              min="1"
              value={estimateHours}
              onChange={(e) => setEstimateHours(Number(e.target.value))}
              className="input-mobile-safe w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 md:h-9"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={assigneeSelId} className="mb-1 block text-[11px] font-bold text-slate-500">Người làm</label>
            <AssigneeSelect id={assigneeSelId} value={assigneeId} onChange={setAssigneeId} />
          </div>
          <div>
            <label htmlFor={dueId} className="mb-1 block text-[11px] font-bold text-slate-500">Hạn hoàn thành</label>
            <input
              id={dueId}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 md:h-9"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createTask.isPending}
            className="touch-target-row w-full px-5 py-2 rounded-xl bg-black text-white text-xs font-bold hover:bg-slate-800 transition-all motion-reduce:transition-none shadow-sm sm:w-auto md:min-h-0"
          >
            {createTask.isPending ? "Đang tạo..." : "Thêm nhiệm vụ"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const formatDue = (d: string) => d.split("-").reverse().join("/");

function AssigneeSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const { data: people } = useMembers(ws);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="input-mobile-safe w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 md:h-9"
    >
      <option value="">Chưa giao</option>
      {people
        ?.filter((p) => p.status === "active" || p.user_id === value)
        .map((p) => (
          <option key={p.user_id} value={p.user_id}>
            {p.display_name || p.email}
          </option>
        ))}
    </select>
  );
}

// ── Sub-tasks ────────────────────────────────────────────────────────────────

function SubtaskList({ parent, onOpenTask }: { parent: Task; onOpenTask: (t: Task) => void }) {
  const { data: subs, isLoading, isError, refetch } = useTasks(parent.project_id, { parent_id: parent.id });
  const createTask = useCreateTask();
  const moveTask = useMoveTask();
  const [title, setTitle] = useState("");
  const inputId = useId();
  const total = subs?.length ?? 0;
  const done = subs?.filter((s) => s.status === "done").length ?? 0;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Việc con ({done}/{total})
        </span>
      </div>
      {total > 0 && (
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full bg-black transition-all motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      )}
      {isError ? (
        <button type="button" onClick={() => void refetch()} className="touch-target-row text-xs text-slate-500 underline md:min-h-0">
          Không tải được việc con. Thử lại
        </button>
      ) : isLoading ? (
        <div className="h-10 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" />
      ) : (
        <ul className="space-y-1">
          {subs?.map((s) => (
            <li key={s.id} className="flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5">
              <input
                type="checkbox"
                aria-label={`Xong: ${s.title}`}
                checked={s.status === "done"}
                onChange={(e) => moveTask.mutate({ taskId: s.id, status: e.target.checked ? "done" : "todo", position: 0 })}
                className="h-4 w-4 shrink-0 accent-black"
              />
              <button
                type="button"
                onClick={() => onOpenTask(s)}
                className={`min-w-0 flex-1 truncate text-left text-xs ${s.status === "done" ? "text-slate-400 line-through" : "text-slate-800"}`}
              >
                {s.title}
              </button>
              {s.assignee_name && <span className="hidden shrink-0 text-[11px] text-slate-500 sm:inline">{s.assignee_name}</span>}
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          createTask.mutate(
            { projectId: parent.project_id, parent_task_id: parent.id, sprint_id: parent.sprint_id, title: title.trim() },
            { onSuccess: () => setTitle("") },
          );
        }}
      >
        <label htmlFor={inputId} className="sr-only">Thêm việc con</label>
        <input
          id={inputId}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Thêm việc con..."
          className="input-mobile-safe min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-black md:h-9"
        />
        <button
          type="submit"
          disabled={!title.trim() || createTask.isPending}
          className="touch-target-row shrink-0 rounded-xl bg-black px-4 py-2 text-xs font-bold text-white disabled:opacity-50 md:min-h-0"
        >
          Thêm
        </button>
      </form>
    </div>
  );
}

// ── My tasks ─────────────────────────────────────────────────────────────────

const DUE_GROUPS: { key: DueGroup; label: string }[] = [
  { key: "overdue", label: "Quá hạn" },
  { key: "today", label: "Hôm nay" },
  { key: "upcoming", label: "Sắp tới" },
];

function MyTasksView({ onOpen }: { onOpen: (t: Task) => void }) {
  const q = useMyTasks();
  const [search, setSearch] = useState("");
  const today = todayISO();
  const all = q.data?.pages.flat() ?? [];
  const needle = search.trim().toLowerCase();
  const shown = needle ? all.filter((t) => `${t.title} ${t.project_name ?? ""}`.toLowerCase().includes(needle)) : all;

  if (q.isLoading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" />
        ))}
      </div>
    );
  }
  if (q.isError) {
    return (
      <EmptyState
        title="Không tải được việc của bạn"
        description="Kiểm tra kết nối rồi thử lại."
        action={{ label: "Thử lại", onClick: () => void q.refetch() }}
      />
    );
  }
  if (all.length === 0) {
    return <EmptyState title="Không có việc nào đang chờ bạn" description="Việc được giao cho bạn ở mọi dự án sẽ hiện ở đây." />;
  }

  return (
    <div className="space-y-5">
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Tìm theo tên việc hoặc dự án..."
        aria-label="Tìm việc của tôi"
        className="input-mobile-safe w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-black sm:w-72 md:h-9"
      />
      {shown.length === 0 && <p className="text-center text-xs text-slate-400">Không tìm thấy việc nào khớp.</p>}
      {DUE_GROUPS.map((g) => {
        const items = shown.filter((t) => dueGroup(t.due_date, today) === g.key);
        if (items.length === 0) return null;
        return (
          <section key={g.key}>
            <h2 className={`mb-2 text-xs font-bold uppercase tracking-wider ${g.key === "overdue" ? "text-red-600" : "text-slate-500"}`}>
              {g.label} · {items.length}
            </h2>
            <ul className="enter space-y-2">
              {items.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(t)}
                    className="lift flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-slate-400"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-slate-900">{t.title}</div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {t.project_name}
                        {t.parent_task_id ? " · việc con" : ""}
                        {t.subtask_count > 0 ? ` · việc con ${t.subtask_done}/${t.subtask_count}` : ""}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${PRIORITY_BADGES[t.priority].bg}`}>
                        {PRIORITY_BADGES[t.priority].label}
                      </span>
                      <div className={`mt-1 text-[11px] ${g.key === "overdue" ? "font-semibold text-red-600" : "text-slate-500"}`}>
                        {t.due_date ? formatDue(t.due_date) : "Chưa có hạn"}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {q.hasNextPage && (
        <button
          type="button"
          onClick={() => void q.fetchNextPage()}
          disabled={q.isFetchingNextPage}
          className="touch-target-row w-full rounded-xl border border-dashed border-slate-300 py-2 text-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50"
        >
          {q.isFetchingNextPage ? "Đang tải..." : "Tải thêm"}
        </button>
      )}
    </div>
  );
}

// ── Members ──────────────────────────────────────────────────────────────────

function MembersModal({ projectId, ownerId, onClose }: { projectId: string; ownerId: string; onClose: () => void }) {
  const ws = useActiveWorkspace((s) => s.id) ?? "";
  const canManage = useCanManage()(ownerId);
  const { data: members, isLoading, isError, refetch } = useProjectMembers(projectId);
  const { data: people } = useMembers(ws);
  const change = useProjectMemberChange(projectId);
  const [pick, setPick] = useState("");
  const pickId = useId();
  const candidates = (people ?? []).filter((p) => p.status === "active" && !members?.some((m) => m.user_id === p.user_id));

  return (
    <Modal open onClose={onClose} size="md" title="Thành viên dự án" description="Chỉ thành viên thấy dự án và nhiệm vụ của nó. Người được giao việc tự vào dự án.">
      {isError ? (
        <EmptyState compact title="Không tải được thành viên" action={{ label: "Thử lại", onClick: () => void refetch() }} />
      ) : isLoading ? (
        <div className="h-24 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" />
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {members?.map((m) => (
            <li key={m.user_id} className="flex min-h-[44px] items-center justify-between gap-3 px-3 py-1.5 text-xs">
              <span className="truncate text-slate-800">{m.display_name || m.user_id}</span>
              {m.is_owner ? (
                <span className="shrink-0 text-[11px] text-slate-500">Chủ dự án</span>
              ) : (
                canManage && (
                  <button
                    type="button"
                    onClick={() => change.mutate({ userId: m.user_id, add: false })}
                    disabled={change.isPending}
                    className="touch-target-row shrink-0 px-2 text-[11px] font-semibold text-red-600 md:min-h-0"
                  >
                    Gỡ
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pick) change.mutate({ userId: pick, add: true }, { onSuccess: () => setPick("") });
          }}
        >
          <label htmlFor={pickId} className="sr-only">Chọn người để thêm</label>
          <select
            id={pickId}
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="input-mobile-safe min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 md:h-9"
          >
            <option value="">Chọn người...</option>
            {candidates.map((p) => (
              <option key={p.user_id} value={p.user_id}>
                {p.display_name || p.email}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!pick || change.isPending}
            className="touch-target-row shrink-0 rounded-xl bg-black px-4 py-2 text-xs font-bold text-white disabled:opacity-50 md:min-h-0"
          >
            Thêm
          </button>
        </form>
      )}
    </Modal>
  );
}
