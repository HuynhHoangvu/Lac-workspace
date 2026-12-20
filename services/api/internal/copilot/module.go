package copilot

import (
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/ratelimit"
)

type Deps struct {
	Docs    Docs
	Limiter *ratelimit.Limiter
	Audit   *audit.Recorder
	LLM     LLM // optional: tests inject a fake; otherwise built from ANTHROPIC_API_KEY
}

func New(d Deps) *Service {
	llm := d.LLM
	if llm == nil {
		if key := os.Getenv("ANTHROPIC_API_KEY"); key != "" {
			model := os.Getenv("COPILOT_MODEL")
			if model == "" {
				model = "claude-sonnet-5-5"
			}
			llm = NewAnthropic(key, model, os.Getenv("ANTHROPIC_BASE_URL"))
		}
	}
	return &Service{docs: d.Docs, llm: llm, limiter: d.Limiter, audit: d.Audit}
}

type module struct {
	svc     *Service
	require func(http.Handler) http.Handler
	tenant  func(http.Handler) http.Handler
}

func NewModule(svc *Service, requireAuth, requireTenant func(http.Handler) http.Handler) internal.Module {
	return &module{svc: svc, require: requireAuth, tenant: requireTenant}
}

func (m *module) Name() string { return "copilot" }

type chatReq struct {
	Messages []ChatMessage `json:"messages"`
}

func (m *module) Routes(r chi.Router) {
	r.Route("/copilot", func(g chi.Router) {
		g.Use(m.require, m.tenant, authz.ScopeByMethod("copilot"))
		g.Get("/status", func(w http.ResponseWriter, r *http.Request) {
			httpx.OK(w, map[string]bool{"available": m.svc.llm != nil})
		})
		g.Post("/chat", func(w http.ResponseWriter, r *http.Request) {
			var in chatReq
			if err := httpx.Decode(r, &in); err != nil {
				httpx.Fail(w, r, err)
				return
			}
			out, err := m.svc.Chat(r.Context(), in.Messages)
			if err != nil {
				httpx.Fail(w, r, err)
				return
			}
			httpx.OK(w, out)
		})
	})
}
