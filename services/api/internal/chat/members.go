package chat

import (
	"context"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

type membersReq struct {
	UserIDs []string `json:"user_ids" validate:"required,min=1,max=200,dive,required"`
}

// groupForMembers loads a conversation whose members may change, as seen by the caller.
func (s *Service) groupForMembers(ctx context.Context, convID string) (role string, err error) {
	role, err = s.assertMember(ctx, convID)
	if err != nil {
		return "", err
	}
	c, err := s.store.conversationByID(ctx, reqctx.TenantID(ctx), convID)
	if err != nil {
		return "", err
	}
	if c.Type == "DIRECT" {
		return "", apperr.BadRequest.WithMessage("Tin nhắn riêng chỉ có hai người. Hãy tạo nhóm hoặc kênh.")
	}
	return role, nil
}

// AddMembers lets any member of a group or channel bring in colleagues.
func (s *Service) AddMembers(ctx context.Context, convID string, userIDs []string) error {
	if _, err := s.groupForMembers(ctx, convID); err != nil {
		return err
	}
	tenantID := reqctx.TenantID(ctx)
	for _, uid := range userIDs {
		if _, err := s.wsm.MemberRole(ctx, tenantID, uid); err != nil {
			return apperr.BadRequest.WithFields(map[string]any{"user_ids": uid + " is not a workspace member"})
		}
	}
	added, err := s.store.addMembers(ctx, tenantID, convID, userIDs)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if len(added) == 0 {
		return nil
	}
	s.membersChanged(ctx, convID, added, nil)
	return s.systemMessage(ctx, convID, "đã thêm", added)
}

// RemoveMember is for leaving, or for a channel admin or workspace admin taking someone out.
func (s *Service) RemoveMember(ctx context.Context, convID, userID string) error {
	role, err := s.groupForMembers(ctx, convID)
	if err != nil {
		return err
	}
	leaving := userID == reqctx.UserID(ctx)
	if !leaving && role != "admin" && ownership.RequireAdmin(ctx) != nil {
		return apperr.Forbidden
	}
	gone, err := s.store.removeMember(ctx, convID, userID)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if !gone {
		return apperr.NotFound
	}
	if leaving {
		err = s.systemMessage(ctx, convID, "đã rời khỏi cuộc trò chuyện", nil)
	} else {
		err = s.systemMessage(ctx, convID, "đã mời ra", []string{userID})
	}
	s.membersChanged(ctx, convID, nil, []string{userID})
	return err
}

// systemMessage records "<caller> <verb> <names>" in the conversation.
func (s *Service) systemMessage(ctx context.Context, convID, verb string, about []string) error {
	me := reqctx.UserID(ctx)
	names, err := s.store.displayNames(ctx, append([]string{me}, about...))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	text := names[me] + " " + verb
	for i, uid := range about {
		if i == 10 {
			text += " và nhiều người khác"
			break
		}
		sep := " "
		if i > 0 {
			sep = ", "
		}
		text += sep + names[uid]
	}
	saved, _, err := s.store.insertMessage(ctx, Message{
		ConversationID: convID, TenantID: reqctx.TenantID(ctx), SenderID: me, Type: "SYSTEM", Content: text,
	}, nil, func(pgx.Tx, Message) error { return nil }) // no event: this needs no notification
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.hub.Publish(ctx, Envelope{Type: "message.created", ConversationID: convID, TenantID: saved.TenantID, Data: toMessageDTO(saved)})
	return nil
}

// Search finds messages in the caller's own conversations, newest first.
func (s *Service) Search(ctx context.Context, q string) ([]Message, error) {
	q = strings.TrimSpace(q)
	if len([]rune(q)) < 2 {
		return []Message{}, nil
	}
	return s.store.searchMessages(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx), q)
}

func (h *handler) addMembers(w http.ResponseWriter, r *http.Request) {
	var in membersReq
	if err := httpx.Decode(r, &in); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	if err := h.svc.AddMembers(r.Context(), chi.URLParam(r, "convID"), in.UserIDs); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) removeMember(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.RemoveMember(r.Context(), chi.URLParam(r, "convID"), chi.URLParam(r, "userID")); err != nil {
		httpx.Fail(w, r, err)
		return
	}
	httpx.NoContent(w)
}

func (h *handler) searchMessages(w http.ResponseWriter, r *http.Request) {
	msgs, err := h.svc.Search(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		httpx.Fail(w, r, err)
		return
	}
	out := make([]MessageDTO, 0, len(msgs))
	for _, m := range msgs {
		out = append(out, toMessageDTO(m))
	}
	httpx.OK(w, out)
}

// ── store ───────────────────────────────────────────────────────────────────

func (s *store) addMembers(ctx context.Context, tenantID, convID string, userIDs []string) ([]string, error) {
	// Start a new member at the newest message: the history is readable but not "unread".
	rows, err := s.db.Query(ctx,
		`INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role, last_read_message_id)
		 SELECT $1, u, $2, 'member', (SELECT max(id) FROM messages WHERE conversation_id = $1)
		 FROM unnest($3::text[]) u
		 ON CONFLICT DO NOTHING RETURNING user_id`, convID, tenantID, userIDs)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// removeMember also hands the conversation on when its last admin leaves.
func (s *store) removeMember(ctx context.Context, convID, userID string) (bool, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Two admins leaving at once must not both see the other as still there.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE`, convID); err != nil {
		return false, err
	}
	ct, err := tx.Exec(ctx, `DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`, convID, userID)
	if err != nil || ct.RowsAffected() == 0 {
		return false, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE conversation_members SET role = 'admin'
		 WHERE conversation_id = $1
		   AND NOT EXISTS (SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND role = 'admin')
		   AND user_id = (SELECT user_id FROM conversation_members WHERE conversation_id = $1 ORDER BY joined_at, user_id LIMIT 1)`,
		convID); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

func (s *store) displayNames(ctx context.Context, userIDs []string) (map[string]string, error) {
	rows, err := s.db.Query(ctx, `SELECT id, display_name FROM users WHERE id = ANY($1)`, userIDs)
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	var uid, name string
	_, err = pgx.ForEachRow(rows, []any{&uid, &name}, func() error { out[uid] = name; return nil })
	return out, err
}

func (s *store) searchMessages(ctx context.Context, tenantID, userID, q string) ([]Message, error) {
	pattern := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
	// shortcut: scans the person's own messages, add a trigram index when that gets slow.
	rows, err := s.db.Query(ctx,
		`SELECT `+messageColumns+` FROM messages m
		 WHERE m.tenant_id = $1 AND m.deleted_at IS NULL AND m.type <> 'SYSTEM' AND m.content ILIKE $3
		   AND m.conversation_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = $2)
		 ORDER BY m.id DESC LIMIT 30`, tenantID, userID, pattern)
	if err != nil {
		return nil, err
	}
	return collectMessages(rows)
}

const messageColumns = `id, conversation_id, tenant_id, sender_id, parent_message_id, type,
	content, metadata, edited_at, deleted_at, created_at`

func collectMessages(rows pgx.Rows) ([]Message, error) {
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Message, error) {
		var m Message
		err := row.Scan(&m.ID, &m.ConversationID, &m.TenantID, &m.SenderID, &m.ParentID,
			&m.Type, &m.Content, &m.Metadata, &m.EditedAt, &m.DeletedAt, &m.CreatedAt)
		return m, err
	})
}
