// Package chat is the Messenger module: conversations, messages, threads,
// reactions, read state, and websocket delivery (blueprint §11, §12).
//
// Authorization rule: every operation first checks the caller is a member of
// the target conversation. Nothing is broadcast before that check passes.
package chat

import (
	"context"
	"encoding/json"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/orgtree"
	"github.com/lark-platform/api/shared/reqctx"
)

// WorkspaceMembers reports a user's role in a tenant (implemented by
// workspace.Service). Used to keep conversation members inside the workspace.
type WorkspaceMembers interface {
	MemberRole(ctx context.Context, tenantID, userID string) (string, error)
}

// FileGuard validates that attachment ids are ready files in the tenant
// (implemented by files.Service).
type FileGuard interface {
	AllReady(ctx context.Context, fileIDs []string) (bool, error)
}

// ChannelPolicy says whether plain members may open channels (implemented by admin.Service).
type ChannelPolicy interface {
	MembersCanCreateChannels(ctx context.Context) bool
}

type Service struct {
	store *store
	hub   *Hub
	bus   *events.Bus
	wsm   WorkspaceMembers
	files FileGuard
	rules ChannelPolicy
}

const maxPageSize = 100

// ── conversations ─────────────────────────────────────────────────────────

func dmKey(a, b string) string {
	p := []string{a, b}
	sort.Strings(p)
	return p[0] + ":" + p[1]
}

func (s *Service) CreateDirect(ctx context.Context, otherUserID string) (Conversation, error) {
	tenantID, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	if otherUserID == "" || otherUserID == me {
		return Conversation{}, apperr.Validation.WithFields(map[string]any{"user_id": "invalid"})
	}
	if _, err := s.wsm.MemberRole(ctx, tenantID, otherUserID); err != nil {
		return Conversation{}, apperr.BadRequest.WithFields(map[string]any{"user_id": "not a workspace member"})
	}
	key, members := dmKey(me, otherUserID), []string{me, otherUserID}
	if existing, err := s.store.directByKey(ctx, tenantID, key); err == nil {
		existing.MemberIDs = members
		return existing, nil
	}
	c := Conversation{TenantID: tenantID, Type: "DIRECT", CreatedBy: me}
	created, err := s.store.createConversation(ctx, c, &key, members)
	if err != nil {
		// Lost a race to create the same DM — return the winner.
		if existing, e := s.store.directByKey(ctx, tenantID, key); e == nil {
			existing.MemberIDs = members
			return existing, nil
		}
		return Conversation{}, apperr.Internal.WithCause(err)
	}
	s.membersChanged(ctx, created.ID, members, nil)
	return created, nil
}

// mayCreate: a channel speaks for the company, so it takes an admin or a department head unless
// the workspace opened it to everyone. Any colleague may start a group; guests may do neither.
func (s *Service) mayCreate(ctx context.Context, typ string) error {
	t, _ := reqctx.TenantFrom(ctx)
	if t.Role == "GUEST" {
		return apperr.New(http.StatusForbidden, "GUEST_CANNOT_CREATE", "Khách không tạo được nhóm hay kênh")
	}
	if typ == "GROUP" || t.Role == "OWNER" || t.Role == "ADMIN" || (s.rules != nil && s.rules.MembersCanCreateChannels(ctx)) {
		return nil
	}
	team, err := orgtree.ManagedUsers(ctx, s.store.db, t.ID, reqctx.UserID(ctx))
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if len(team) == 0 {
		return apperr.New(http.StatusForbidden, "CHANNEL_NOT_ALLOWED", "Chỉ trưởng phòng và quản trị tạo được kênh. Bạn có thể tạo nhóm.")
	}
	return nil
}

func (s *Service) CreateGroup(ctx context.Context, typ, title string, memberIDs []string) (Conversation, error) {
	tenantID, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	typ = strings.ToUpper(typ)
	if typ != "GROUP" && typ != "CHANNEL" {
		return Conversation{}, apperr.Validation.WithFields(map[string]any{"type": "GROUP|CHANNEL"})
	}
	if strings.TrimSpace(title) == "" {
		return Conversation{}, apperr.Validation.WithFields(map[string]any{"title": "required"})
	}
	if err := s.mayCreate(ctx, typ); err != nil {
		return Conversation{}, err
	}
	members := map[string]struct{}{me: {}}
	for _, uid := range memberIDs {
		if uid == me {
			continue
		}
		if _, err := s.wsm.MemberRole(ctx, tenantID, uid); err != nil {
			return Conversation{}, apperr.BadRequest.WithFields(map[string]any{"member_ids": uid + " is not a workspace member"})
		}
		members[uid] = struct{}{}
	}
	list := make([]string, 0, len(members))
	for uid := range members {
		list = append(list, uid)
	}
	t := title
	c := Conversation{TenantID: tenantID, Type: typ, Title: &t, CreatedBy: me}
	created, err := s.store.createConversation(ctx, c, nil, list)
	if err != nil {
		return Conversation{}, apperr.Internal.WithCause(err)
	}
	s.membersChanged(ctx, created.ID, list, nil)
	return created, nil
}

func (s *Service) ListConversations(ctx context.Context) ([]ConversationView, error) {
	return s.store.listConversations(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
}

// assertMember is the authorization gate. It returns the caller's role in the
// conversation or apperr.NotFound (never Forbidden — don't reveal existence).
func (s *Service) assertMember(ctx context.Context, convID string) (string, error) {
	if _, err := s.store.conversationByID(ctx, reqctx.TenantID(ctx), convID); err != nil {
		return "", err
	}
	return s.store.memberRole(ctx, convID, reqctx.UserID(ctx))
}

// ── messages ──────────────────────────────────────────────────────────────

type SendInput struct {
	Content  string
	Type     string
	ParentID *string
	FileIDs  []string
	ClientID string   // optional idempotency key chosen by the client
	Mentions []string // user ids; people outside the conversation are ignored
}

func (s *Service) ListMessages(ctx context.Context, convID, before string, limit int) ([]Message, error) {
	if _, err := s.assertMember(ctx, convID); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > maxPageSize {
		limit = 50
	}
	return s.store.listMessages(ctx, convID, before, limit)
}

func (s *Service) SendMessage(ctx context.Context, convID string, in SendInput) (Message, error) {
	if _, err := s.assertMember(ctx, convID); err != nil {
		return Message{}, err
	}
	in.Type = strings.ToUpper(strings.TrimSpace(in.Type))
	if in.Type == "" {
		in.Type = "TEXT"
	}
	if strings.TrimSpace(in.Content) == "" && len(in.FileIDs) == 0 {
		return Message{}, apperr.Validation.WithFields(map[string]any{"content": "empty"})
	}
	if len(in.FileIDs) > 0 {
		ok, err := s.files.AllReady(ctx, in.FileIDs)
		if err != nil {
			return Message{}, apperr.Internal.WithCause(err)
		}
		if !ok {
			return Message{}, apperr.BadRequest.WithFields(map[string]any{"file_ids": "unknown or not uploaded"})
		}
	}
	if in.ParentID != nil {
		parent, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), *in.ParentID)
		if err != nil || parent.ConversationID != convID {
			return Message{}, apperr.BadRequest.WithFields(map[string]any{"parent_message_id": "invalid"})
		}
	}

	var meta []byte
	if len(in.Mentions) > 0 {
		meta, _ = json.Marshal(map[string]any{"mentions": in.Mentions})
	}
	m := Message{
		Metadata:       meta,
		ConversationID: convID,
		TenantID:       reqctx.TenantID(ctx),
		SenderID:       reqctx.UserID(ctx),
		ParentID:       in.ParentID,
		Type:           in.Type,
		Content:        strings.TrimSpace(in.Content),
		ClientID:       strings.TrimSpace(in.ClientID),
	}
	var ev events.Event
	saved, dup, err := s.store.insertMessage(ctx, m, in.FileIDs, func(tx pgx.Tx, saved Message) error {
		var err error
		ev, err = s.bus.Enqueue(ctx, tx, events.Event{
			Type: "message.created", TenantID: saved.TenantID,
			Actor:          events.Actor{ID: saved.SenderID, Kind: "user"},
			Resource:       events.Resource{Type: "message", ID: saved.ID},
			IdempotencyKey: "message.created:" + saved.ID,
			Payload:        toMessageDTO(saved),
		})
		return err
	})
	if err != nil {
		return Message{}, apperr.Internal.WithCause(err)
	}
	if dup { // retried send: already stored and announced
		return saved, nil
	}

	s.hub.Publish(ctx, Envelope{
		Type: "message.created", ConversationID: convID, TenantID: saved.TenantID,
		Data: toMessageDTO(saved),
	})
	s.bus.Dispatch(ev)
	return saved, nil
}

func (s *Service) EditMessage(ctx context.Context, msgID, content string) (Message, error) {
	m, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), msgID)
	if err != nil {
		return Message{}, err
	}
	if _, err := s.assertMember(ctx, m.ConversationID); err != nil {
		return Message{}, err
	}
	if m.SenderID != reqctx.UserID(ctx) || m.Type == "SYSTEM" {
		return Message{}, apperr.Forbidden
	}
	if strings.TrimSpace(content) == "" {
		return Message{}, apperr.Validation.WithFields(map[string]any{"content": "empty"})
	}
	if _, err := s.store.editMessage(ctx, msgID, strings.TrimSpace(content)); err != nil {
		return Message{}, err
	}
	updated, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), msgID)
	if err != nil {
		return Message{}, err
	}
	s.hub.Publish(ctx, Envelope{
		Type: "message.updated", ConversationID: m.ConversationID, TenantID: m.TenantID,
		Data: toMessageDTO(updated),
	})
	return updated, nil
}

func (s *Service) DeleteMessage(ctx context.Context, msgID string) error {
	m, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), msgID)
	if err != nil {
		return err
	}
	role, err := s.assertMember(ctx, m.ConversationID)
	if err != nil {
		return err
	}
	if m.Type == "SYSTEM" || (m.SenderID != reqctx.UserID(ctx) && role != "admin") {
		return apperr.Forbidden
	}
	if err := s.store.softDeleteMessage(ctx, msgID); err != nil {
		return err
	}
	s.hub.Publish(ctx, Envelope{
		Type: "message.deleted", ConversationID: m.ConversationID, TenantID: m.TenantID,
		Data: map[string]string{"id": msgID},
	})
	return nil
}

func (s *Service) React(ctx context.Context, msgID, emoji string, add bool) error {
	emoji = strings.TrimSpace(emoji)
	if emoji == "" || len(emoji) > 32 {
		return apperr.Validation.WithFields(map[string]any{"emoji": "1..32 chars"})
	}
	m, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), msgID)
	if err != nil {
		return err
	}
	if _, err := s.assertMember(ctx, m.ConversationID); err != nil {
		return err
	}
	me := reqctx.UserID(ctx)
	if add {
		err = s.store.addReaction(ctx, msgID, me, emoji)
	} else {
		err = s.store.removeReaction(ctx, msgID, me, emoji)
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.hub.Publish(ctx, Envelope{
		Type: "reaction", ConversationID: m.ConversationID, TenantID: m.TenantID,
		Data: map[string]any{"message_id": msgID, "emoji": emoji, "user_id": me, "added": add},
	})
	return nil
}

func (s *Service) MarkRead(ctx context.Context, convID, msgID string) error {
	if _, err := s.assertMember(ctx, convID); err != nil {
		return err
	}
	// The read marker must point at a real message of this conversation. A bogus id that sorts
	// after every real one would otherwise freeze the marker and corrupt unread counts for good.
	if m, err := s.store.getMessage(ctx, reqctx.TenantID(ctx), msgID); err != nil || m.ConversationID != convID {
		return apperr.BadRequest.WithFields(map[string]any{"message_id": "not a message of this conversation"})
	}
	if err := s.store.setLastRead(ctx, convID, reqctx.UserID(ctx), msgID); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.hub.Publish(ctx, Envelope{
		Type: "read", ConversationID: convID, TenantID: reqctx.TenantID(ctx),
		ExceptUser: reqctx.UserID(ctx),
		Data:       map[string]string{"user_id": reqctx.UserID(ctx), "message_id": msgID},
	})
	return nil
}

func (s *Service) Typing(ctx context.Context, convID string) error {
	if _, err := s.assertMember(ctx, convID); err != nil {
		return err
	}
	s.hub.Publish(ctx, Envelope{
		Type: "typing", ConversationID: convID, TenantID: reqctx.TenantID(ctx),
		ExceptUser: reqctx.UserID(ctx),
		Data:       map[string]any{"user_id": reqctx.UserID(ctx), "at": time.Now().Unix()},
	})
	return nil
}

func (s *Service) conversationIDsForUser(ctx context.Context, userID string) ([]string, error) {
	return s.store.conversationIDsForUser(ctx, userID)
}
