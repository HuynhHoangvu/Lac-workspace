package chat

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/reqctx"
)

type handler struct{ svc *Service }

type createConvReq struct {
	Type      string   `json:"type" validate:"required,oneof=DIRECT GROUP CHANNEL"`
	UserID    string   `json:"user_id" validate:"omitempty"`
	Title     string   `json:"title" validate:"omitempty,max=200"`
	MemberIDs []string `json:"member_ids" validate:"omitempty,dive,required"`
}

type sendMsgReq struct {
	Content         string   `json:"content" validate:"omitempty"`
	Type            string   `json:"type" validate:"omitempty,oneof=TEXT IMAGE FILE CODE LINK CARD"`
	ParentMessageID *string  `json:"parent_message_id" validate:"omitempty"`
	FileIDs         []string `json:"file_ids" validate:"omitempty,dive,required"`
	ClientID        string   `json:"client_id" validate:"omitempty,max=64"`
	Mentions        []string `json:"mentions" validate:"omitempty,max=50,dive,required"`
}

type editMsgReq struct {
	Content string `json:"content" validate:"required"`
}
type reactionReq struct {
	Emoji string `json:"emoji" validate:"required,max=32"`
}
type readReq struct {
	MessageID string `json:"message_id" validate:"required"`
}

func (h *handler) listConversations(w http.ResponseWriter, r *http.Request) {
	vs, err := h.svc.ListConversations(r.Context())
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]ConversationDTO, 0, len(vs))
	for _, v := range vs {
		out = append(out, toConversationView(v))
	}
	httpx.OK(w, out)
}

func (h *handler) createConversation(w http.ResponseWriter, r *http.Request) {
	var in createConvReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	var (
		c   Conversation
		err error
	)
	switch in.Type {
	case "DIRECT":
		c, err = h.svc.CreateDirect(r.Context(), in.UserID)
	default:
		c, err = h.svc.CreateGroup(r.Context(), in.Type, in.Title, in.MemberIDs)
	}
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toConversationDTO(c))
}

func (h *handler) listMessages(w http.ResponseWriter, r *http.Request) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	msgs, err := h.svc.ListMessages(r.Context(), chi.URLParam(r, "convID"), r.URL.Query().Get("before"), limit)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]MessageDTO, 0, len(msgs))
	for _, m := range msgs {
		out = append(out, toMessageDTO(m))
	}
	// meta.next_before = id of the oldest row, for keyset pagination
	var nextBefore string
	if len(msgs) > 0 {
		nextBefore = msgs[len(msgs)-1].ID
	}
	httpx.Page(w, out, map[string]any{"next_before": nextBefore, "count": len(out)})
}

func (h *handler) sendMessage(w http.ResponseWriter, r *http.Request) {
	var in sendMsgReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	m, err := h.svc.SendMessage(r.Context(), chi.URLParam(r, "convID"), SendInput{
		Content: in.Content, Type: in.Type, ParentID: in.ParentMessageID, FileIDs: in.FileIDs,
		ClientID: in.ClientID, Mentions: in.Mentions,
	})
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.Created(w, toMessageDTO(m))
}

func (h *handler) editMessage(w http.ResponseWriter, r *http.Request) {
	var in editMsgReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	m, err := h.svc.EditMessage(r.Context(), chi.URLParam(r, "msgID"), in.Content)
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, toMessageDTO(m))
}

func (h *handler) deleteMessage(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteMessage(r.Context(), chi.URLParam(r, "msgID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) addReaction(w http.ResponseWriter, r *http.Request) {
	var in reactionReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.React(r.Context(), chi.URLParam(r, "msgID"), in.Emoji, true); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) removeReaction(w http.ResponseWriter, r *http.Request) {
	var in reactionReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.React(r.Context(), chi.URLParam(r, "msgID"), in.Emoji, false); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) markRead(w http.ResponseWriter, r *http.Request) {
	var in readReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.MarkRead(r.Context(), chi.URLParam(r, "convID"), in.MessageID); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) typing(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.Typing(r.Context(), chi.URLParam(r, "convID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

// presence lists who in the workspace has the app open right now.
func (h *handler) presence(w http.ResponseWriter, r *http.Request) {
	ids, err := h.svc.Hub().Online(r.Context(), reqctx.TenantID(r.Context()))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.OK(w, map[string]any{"online": ids})
}

func (h *handler) routes(r chi.Router) {
	r.Route("/conversations", func(cr chi.Router) {
		cr.Get("/", h.listConversations)
		cr.Post("/", h.createConversation)
		cr.Get("/{convID}/messages", h.listMessages)
		cr.Post("/{convID}/messages", h.sendMessage)
		cr.Post("/{convID}/members", h.addMembers)
		cr.Delete("/{convID}/members/{userID}", h.removeMember)
		cr.Post("/{convID}/read", h.markRead)
		cr.Post("/{convID}/typing", h.typing)
	})
	r.Get("/presence", h.presence)
	r.Route("/messages", func(mr chi.Router) {
		mr.Get("/search", h.searchMessages)
		mr.Patch("/{msgID}", h.editMessage)
		mr.Delete("/{msgID}", h.deleteMessage)
		mr.Post("/{msgID}/reactions", h.addReaction)
		mr.Delete("/{msgID}/reactions", h.removeReaction)
	})
}
