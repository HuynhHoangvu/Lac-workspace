import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useActiveWorkspace } from "./activeWorkspace";

export type Project = {
  id: string;
  tenant_id: string;
  name: string;
  key: string;
  description: string;
  icon: string;
  color: string;
  status: "planning" | "active" | "on_hold" | "completed" | "archived";
  owner_id: string;
  owner_name: string;
  start_date?: string;
  target_date?: string;
  task_count: number;
  done_count: number;
  created_at: string;
  updated_at: string;
};

export type Sprint = {
  id: string;
  tenant_id: string;
  project_id: string;
  name: string;
  goal: string;
  start_date?: string;
  end_date?: string;
  status: "planning" | "active" | "completed";
  created_at: string;
};

export type TaskStatus = "todo" | "in_progress" | "review" | "done";
export type TaskPriority = "urgent" | "high" | "medium" | "low";

export type Task = {
  id: string;
  tenant_id: string;
  project_id: string;
  sprint_id?: string;
  parent_task_id?: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id?: string;
  assignee_name: string;
  assignee_avatar: string;
  reporter_id: string;
  reporter_name: string;
  due_date?: string;
  estimate_hours: number;
  logged_hours: number;
  position: number;
  attachments: string[];
  tags: string[];
  subtask_count: number;
  subtask_done: number;
  project_name?: string;
  created_at: string;
  updated_at: string;
};

export type ProjectMember = { user_id: string; display_name: string; is_owner: boolean };

export type TaskComment = {
  id: string;
  tenant_id: string;
  task_id: string;
  user_id: string;
  user_name: string;
  user_avatar: string;
  comment: string;
  created_at: string;
};

export type CreateProjectInput = {
  name: string;
  key: string;
  description?: string;
  icon?: string;
  color?: string;
  start_date?: string;
  target_date?: string;
};

export type UpdateProjectInput = {
  name?: string;
  description?: string;
  status?: "planning" | "active" | "on_hold" | "completed" | "archived";
  start_date?: string;
  target_date?: string;
};

export type CreateSprintInput = {
  name: string;
  goal?: string;
  start_date?: string;
  end_date?: string;
};

export type CreateTaskInput = {
  sprint_id?: string;
  parent_task_id?: string;
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string;
  assignee_name?: string;
  due_date?: string;
  estimate_hours?: number;
  tags?: string[];
};

export type UpdateTaskInput = {
  sprint_id?: string;
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assignee_id?: string;
  assignee_name?: string;
  due_date?: string;
  estimate_hours?: number;
  logged_hours?: number;
  tags?: string[];
  attachments?: string[];
};

export type MoveTaskInput = {
  status: TaskStatus;
  position?: number;
};

export function useProjects(search?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  const qp = search ? `?q=${encodeURIComponent(search)}` : "";
  return useQuery<Project[]>({
    queryKey: ["meegle-projects", wsId, search],
    queryFn: () => api<Project[]>(`/meegle/projects${qp}`),
    enabled: !!wsId,
  });
}

export function useProject(id?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Project>({
    queryKey: ["meegle-project", wsId, id],
    queryFn: () => api<Project>(`/meegle/projects/${id}`),
    enabled: !!wsId && !!id,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (body: CreateProjectInput) =>
      api<Project>("/meegle/projects", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["meegle-projects", wsId] });
    },
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateProjectInput & { id: string }) =>
      api<Project>(`/meegle/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["meegle-projects", wsId] });
      void qc.invalidateQueries({ queryKey: ["meegle-project", wsId, vars.id] });
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: (id: string) => api<void>(`/meegle/projects/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["meegle-projects", wsId] });
    },
  });
}

export function useProjectSprints(projectId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Sprint[]>({
    queryKey: ["meegle-sprints", wsId, projectId],
    queryFn: () => api<Sprint[]>(`/meegle/projects/${projectId}/sprints`),
    enabled: !!wsId && !!projectId,
  });
}

export function useCreateSprint() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ projectId, ...body }: CreateSprintInput & { projectId: string }) =>
      api<Sprint>(`/meegle/projects/${projectId}/sprints`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["meegle-sprints", wsId, vars.projectId] });
    },
  });
}

export function useProjectTasks(params: {
  projectId?: string;
  sprintId?: string;
  status?: string;
  priority?: string;
  q?: string;
  /** "none" keeps top-level tasks; a task id lists its sub-tasks. */
  parentId?: string;
}) {
  const wsId = useActiveWorkspace((s) => s.id);
  const qp = new URLSearchParams();
  if (params.sprintId) qp.set("sprint_id", params.sprintId);
  if (params.status) qp.set("status", params.status);
  if (params.priority) qp.set("priority", params.priority);
  if (params.q) qp.set("q", params.q);
  if (params.parentId) qp.set("parent_id", params.parentId);

  const queryStr = qp.toString() ? `?${qp.toString()}` : "";

  return useQuery<Task[]>({
    queryKey: ["meegle-tasks", wsId, params],
    queryFn: () => api<Task[]>(`/meegle/projects/${params.projectId}/tasks${queryStr}`),
    enabled: !!wsId && !!params.projectId,
  });
}

export const useSprints = useProjectSprints;

export function useTasks(
  projectId?: string,
  filter?: { sprint_id?: string; status?: string; search?: string; parent_id?: string },
) {
  return useProjectTasks({
    projectId,
    sprintId: filter?.sprint_id,
    status: filter?.status,
    q: filter?.search,
    parentId: filter?.parent_id,
  });
}

const MY_PAGE = 50;

/** Open tasks assigned to me across my projects, soonest due first, fetched a page at a time. */
export function useMyTasks() {
  const wsId = useActiveWorkspace((s) => s.id);
  return useInfiniteQuery({
    queryKey: ["meegle-my-tasks", wsId],
    queryFn: ({ pageParam }) => api<Task[]>(`/meegle/my-tasks?limit=${MY_PAGE}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === MY_PAGE ? pages.length * MY_PAGE : undefined),
    enabled: !!wsId,
  });
}

export function useProjectMembers(projectId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<ProjectMember[]>({
    queryKey: ["meegle-members", wsId, projectId],
    queryFn: () => api<ProjectMember[]>(`/meegle/projects/${projectId}/members`),
    enabled: !!wsId && !!projectId,
  });
}

export function useProjectMemberChange(projectId: string) {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ userId, add }: { userId: string; add: boolean }) =>
      add
        ? api<void>(`/meegle/projects/${projectId}/members`, { method: "POST", body: JSON.stringify({ user_id: userId }) })
        : api<void>(`/meegle/projects/${projectId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["meegle-members", wsId, projectId] }),
  });
}

/** Every project query of the workspace, for refreshes after a write or a socket "changed". */
export function invalidateMeegle(qc: ReturnType<typeof useQueryClient>) {
  return qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("meegle-") });
}

export function useTask(taskId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<Task>({
    queryKey: ["meegle-task", wsId, taskId],
    queryFn: () => api<Task>(`/meegle/tasks/${taskId}`),
    enabled: !!wsId && !!taskId,
  });
}

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, ...body }: CreateTaskInput & { projectId: string }) =>
      api<Task>(`/meegle/projects/${projectId}/tasks`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => invalidateMeegle(qc),
  });
}

export function useUpdateTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, projectId: _projectId, ...body }: UpdateTaskInput & { taskId: string; projectId?: string }) =>
      api<Task>(`/meegle/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => invalidateMeegle(qc),
  });
}

export function useMoveTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, ...body }: MoveTaskInput & { taskId: string }) =>
      api<Task>(`/meegle/tasks/${taskId}/move`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => invalidateMeegle(qc),
  });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, projectId: _projectId }: { taskId: string; projectId?: string }) =>
      api<void>(`/meegle/tasks/${taskId}`, { method: "DELETE" }),
    onSuccess: () => invalidateMeegle(qc),
  });
}

export function useTaskComments(taskId?: string) {
  const wsId = useActiveWorkspace((s) => s.id);
  return useQuery<TaskComment[]>({
    queryKey: ["meegle-comments", wsId, taskId],
    queryFn: () => api<TaskComment[]>(`/meegle/tasks/${taskId}/comments`),
    enabled: !!wsId && !!taskId,
  });
}

export function useCreateTaskComment() {
  const qc = useQueryClient();
  const wsId = useActiveWorkspace((s) => s.id);
  return useMutation({
    mutationFn: ({ taskId, comment }: { taskId: string; comment: string }) =>
      api<TaskComment>(`/meegle/tasks/${taskId}/comments`, { method: "POST", body: JSON.stringify({ comment }) }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["meegle-comments", wsId, vars.taskId] });
    },
  });
}

export type DueGroup = "overdue" | "today" | "upcoming";

/** Today as YYYY-MM-DD in the viewer's time zone. */
export function todayISO(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Where a task sits in "Việc của tôi": past due, due today, or later (no due date counts as later). */
export function dueGroup(due: string | undefined, today: string): DueGroup {
  if (!due) return "upcoming";
  if (due < today) return "overdue";
  return due === today ? "today" : "upcoming";
}
