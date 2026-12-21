package meegle

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
)

type handler struct{ svc *Service }

func (h *handler) routes(r chi.Router) {
	r.Get("/projects", h.listProjects)
	r.Post("/projects", h.createProject)
	r.Get("/projects/{id}", h.getProject)
	r.Patch("/projects/{id}", h.updateProject)
	r.Delete("/projects/{id}", h.deleteProject)

	r.Get("/projects/{id}/members", h.listMembers)
	r.Post("/projects/{id}/members", h.addMember)
	r.Delete("/projects/{id}/members/{userId}", h.removeMember)

	r.Get("/my-tasks", h.myTasks)

	r.Get("/projects/{id}/sprints", h.listSprints)
	r.Post("/projects/{id}/sprints", h.createSprint)

	r.Get("/projects/{id}/tasks", h.listTasks)
	r.Post("/projects/{id}/tasks", h.createTask)

	r.Get("/tasks/{taskId}", h.getTask)
	r.Patch("/tasks/{taskId}", h.updateTask)
	r.Patch("/tasks/{taskId}/move", h.moveTask)
	r.Delete("/tasks/{taskId}", h.deleteTask)

	r.Get("/tasks/{taskId}/comments", h.listComments)
	r.Post("/tasks/{taskId}/comments", h.createComment)
}

func (h *handler) listProjects(w http.ResponseWriter, r *http.Request) {
	search := r.URL.Query().Get("q")
	projects, err := h.svc.Projects(r.Context(), search)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, projects)
}

func (h *handler) createProject(w http.ResponseWriter, r *http.Request) {
	var in CreateProjectInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	p, err := h.svc.CreateProject(r.Context(), in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, p)
}

func (h *handler) getProject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	p, err := h.svc.ProjectByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, p)
}

func (h *handler) updateProject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var in UpdateProjectInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	p, err := h.svc.UpdateProject(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, p)
}

func (h *handler) deleteProject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if err := h.svc.DeleteProject(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listSprints(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "id")
	sprints, err := h.svc.Sprints(r.Context(), projectID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, sprints)
}

func (h *handler) createSprint(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "id")
	var in CreateSprintInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	sp, err := h.svc.CreateSprint(r.Context(), projectID, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, sp)
}

func (h *handler) listTasks(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "id")
	q := r.URL.Query()
	tasks, err := h.svc.Tasks(r.Context(), projectID, TaskFilter{
		SprintID: q.Get("sprint_id"), Status: q.Get("status"), Priority: q.Get("priority"),
		Search: q.Get("q"), ParentID: q.Get("parent_id"),
	})
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, tasks)
}

func (h *handler) createTask(w http.ResponseWriter, r *http.Request) {
	projectID := chi.URLParam(r, "id")
	var in CreateTaskInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.CreateTask(r.Context(), projectID, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, t)
}

func (h *handler) getTask(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "taskId")
	t, err := h.svc.TaskByID(r.Context(), id)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, t)
}

func (h *handler) updateTask(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "taskId")
	var in UpdateTaskInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.UpdateTask(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, t)
}

func (h *handler) moveTask(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "taskId")
	var in MoveTaskInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	t, err := h.svc.MoveTask(r.Context(), id, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, t)
}

func (h *handler) deleteTask(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "taskId")
	if err := h.svc.DeleteTask(r.Context(), id); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) listComments(w http.ResponseWriter, r *http.Request) {
	taskID := chi.URLParam(r, "taskId")
	comments, err := h.svc.Comments(r.Context(), taskID)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, comments)
}

func (h *handler) createComment(w http.ResponseWriter, r *http.Request) {
	taskID := chi.URLParam(r, "taskId")
	var in CreateCommentInput
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	c, err := h.svc.CreateComment(r.Context(), taskID, in)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, c)
}

func (h *handler) myTasks(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	tasks, err := h.svc.MyTasks(r.Context(), limit, offset)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, tasks)
}

func (h *handler) listMembers(w http.ResponseWriter, r *http.Request) {
	m, err := h.svc.Members(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, m)
}

func (h *handler) addMember(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UserID string `json:"user_id" validate:"required"`
	}
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.AddMember(r.Context(), chi.URLParam(r, "id"), in.UserID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) removeMember(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RemoveMember(r.Context(), chi.URLParam(r, "id"), chi.URLParam(r, "userId")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}
