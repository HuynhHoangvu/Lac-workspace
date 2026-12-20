package chat

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Conversation struct {
	ID            string
	TenantID      string
	Type          string
	Title         *string
	CreatedBy     string
	LastMessageAt *time.Time
	CreatedAt     time.Time
	MemberIDs     []string
}

type ConversationView struct {
	Conversation
	UnreadCount int
	Preview     string // start of the newest message
	PreviewBy   string
}

type Message struct {
	ID             string
	ConversationID string
	TenantID       string
	SenderID       string
	ParentID       *string
	Type           string
	Content        string
	ClientID       string // optional, client-chosen id that makes a retried send idempotent
	Metadata       []byte
	EditedAt       *time.Time
	DeletedAt      *time.Time
	CreatedAt      time.Time
	Attachments    []string
	Reactions      []Reaction
}

type Reaction struct {
	Emoji  string
	UserID string
}

// ── conversations ─────────────────────────────────────────────────────────

func (s *store) createConversation(ctx context.Context, c Conversation, dmKey *string, memberIDs []string) (Conversation, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Conversation{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	c.ID = id.New()
	err = tx.QueryRow(ctx,
		`INSERT INTO conversations (id, tenant_id, type, title, dm_key, created_by)
		 VALUES ($1,$2,$3,$4,$5,$6) RETURNING created_at`,
		c.ID, c.TenantID, c.Type, c.Title, dmKey, c.CreatedBy).Scan(&c.CreatedAt)
	if isUnique(err) {
		return Conversation{}, apperr.Conflict
	}
	if err != nil {
		return Conversation{}, err
	}

	for _, uid := range memberIDs {
		role := "member"
		if uid == c.CreatedBy {
			role = "admin"
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role)
			 VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
			c.ID, uid, c.TenantID, role); err != nil {
			return Conversation{}, err
		}
	}
	c.MemberIDs = memberIDs
	return c, tx.Commit(ctx)
}

func isUnique(err error) bool {
	var pg interface{ SQLState() string }
	return errors.As(err, &pg) && pg.SQLState() == "23505"
}

func (s *store) directByKey(ctx context.Context, tenantID, dmKey string) (Conversation, error) {
	var c Conversation
	err := s.db.QueryRow(ctx,
		`SELECT id, tenant_id, type, title, created_by, last_message_at, created_at
		 FROM conversations WHERE tenant_id = $1 AND dm_key = $2`, tenantID, dmKey).
		Scan(&c.ID, &c.TenantID, &c.Type, &c.Title, &c.CreatedBy, &c.LastMessageAt, &c.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Conversation{}, apperr.NotFound
	}
	return c, err
}

func (s *store) conversationByID(ctx context.Context, tenantID, convID string) (Conversation, error) {
	var c Conversation
	err := s.db.QueryRow(ctx,
		`SELECT id, tenant_id, type, title, created_by, last_message_at, created_at
		 FROM conversations WHERE id = $1 AND tenant_id = $2`, convID, tenantID).
		Scan(&c.ID, &c.TenantID, &c.Type, &c.Title, &c.CreatedBy, &c.LastMessageAt, &c.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Conversation{}, apperr.NotFound
	}
	return c, err
}

// memberRole returns the caller's role in a conversation, or NotFound if they
// are not a member (used as the authorization gate for every chat operation).
func (s *store) memberRole(ctx context.Context, convID, userID string) (string, error) {
	var role string
	err := s.db.QueryRow(ctx,
		`SELECT role FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
		convID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound
	}
	return role, err
}

// conversationIDsForUser lists every conversation the user belongs to (for the
// websocket hub to know what to route).
func (s *store) conversationIDsForUser(ctx context.Context, userID string) ([]string, error) {
	rows, err := s.db.Query(ctx,
		`SELECT conversation_id FROM conversation_members WHERE user_id = $1`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *store) listConversations(ctx context.Context, tenantID, userID string) ([]ConversationView, error) {
	const q = `
	  SELECT c.id, c.tenant_id, c.type, c.title, c.created_by, c.last_message_at, c.created_at,
	         (SELECT count(*) FROM messages m
	          WHERE m.conversation_id = c.id
	            AND m.deleted_at IS NULL AND m.sender_id <> $2
	            AND (cm.last_read_message_id IS NULL OR m.id > cm.last_read_message_id)) AS unread,
	         ARRAY(SELECT user_id FROM conversation_members x WHERE x.conversation_id = c.id),
	         CASE WHEN lm.content = '' THEN 'Đã gửi tệp đính kèm' ELSE COALESCE(left(lm.content, 120), '') END,
	         CASE WHEN lm.type = 'SYSTEM' THEN '' ELSE COALESCE(lm.sender_id, '') END
	  FROM conversations c
	  JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
	  LEFT JOIN LATERAL (SELECT content, sender_id, type FROM messages m
	                     WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
	                     ORDER BY m.id DESC LIMIT 1) lm ON true
	  WHERE c.tenant_id = $1
	  ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC`
	rows, err := s.db.Query(ctx, q, tenantID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ConversationView
	for rows.Next() {
		var v ConversationView
		if err := rows.Scan(&v.ID, &v.TenantID, &v.Type, &v.Title, &v.CreatedBy,
			&v.LastMessageAt, &v.CreatedAt, &v.UnreadCount,
			&v.MemberIDs, &v.Preview, &v.PreviewBy); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// ── messages ──────────────────────────────────────────────────────────────

// insertMessage stores the message and, in the same transaction, whatever enqueue writes (the
// outbox event). dup is true when m.ClientID was already used: the earlier message is returned
// and nothing new is stored.
func (s *store) insertMessage(ctx context.Context, m Message, fileIDs []string,
	enqueue func(pgx.Tx, Message) error) (_ Message, dup bool, _ error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Message{}, false, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	m.ID = id.New()
	if len(m.Metadata) == 0 {
		m.Metadata = []byte("{}")
	}
	err = tx.QueryRow(ctx,
		`INSERT INTO messages (id, conversation_id, tenant_id, sender_id, parent_message_id, type, content, metadata, client_id)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8, NULLIF($9,''))
		 ON CONFLICT (conversation_id, sender_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
		 RETURNING created_at`,
		m.ID, m.ConversationID, m.TenantID, m.SenderID, m.ParentID, m.Type, m.Content, m.Metadata, m.ClientID).
		Scan(&m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) { // client_id seen before
		_ = tx.Rollback(ctx)
		var prev string
		if err := s.db.QueryRow(ctx,
			`SELECT id FROM messages WHERE conversation_id = $1 AND sender_id = $2 AND client_id = $3`,
			m.ConversationID, m.SenderID, m.ClientID).Scan(&prev); err != nil {
			return Message{}, false, err
		}
		old, err := s.getMessage(ctx, m.TenantID, prev)
		return old, true, err
	}
	if err != nil {
		return Message{}, false, err
	}
	for _, fid := range fileIDs {
		if _, err := tx.Exec(ctx,
			`INSERT INTO message_attachments (message_id, file_id) VALUES ($1,$2)`, m.ID, fid); err != nil {
			return Message{}, false, err
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE conversations SET last_message_at = $2, updated_at = now() WHERE id = $1`,
		m.ConversationID, m.CreatedAt); err != nil {
		return Message{}, false, err
	}
	m.Attachments = fileIDs
	if err := enqueue(tx, m); err != nil {
		return Message{}, false, err
	}
	return m, false, tx.Commit(ctx)
}

func (s *store) listMessages(ctx context.Context, convID string, before string, limit int) ([]Message, error) {
	args := []any{convID, limit}
	q := `SELECT id, conversation_id, tenant_id, sender_id, parent_message_id, type,
	             content, metadata, edited_at, deleted_at, created_at
	      FROM messages WHERE conversation_id = $1`
	if before != "" {
		q += ` AND id < $3`
		args = append(args, before)
	}
	q += ` ORDER BY id DESC LIMIT $2`

	rows, err := s.db.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	out, err := collectMessages(rows)
	if err != nil {
		return nil, err
	}
	return s.hydrate(ctx, out)
}

// hydrate attaches file ids and reactions to a batch of messages.
func (s *store) hydrate(ctx context.Context, msgs []Message) ([]Message, error) {
	ids, at := make([]string, len(msgs)), make(map[string]int, len(msgs))
	for i, m := range msgs {
		ids[i], at[m.ID] = m.ID, i
	}
	var msgID, a, b string
	rows, err := s.db.Query(ctx, `SELECT message_id, file_id FROM message_attachments WHERE message_id = ANY($1)`, ids)
	if err != nil {
		return nil, err
	}
	if _, err := pgx.ForEachRow(rows, []any{&msgID, &a}, func() error {
		m := &msgs[at[msgID]]
		m.Attachments = append(m.Attachments, a)
		return nil
	}); err != nil {
		return nil, err
	}
	rows, err = s.db.Query(ctx,
		`SELECT message_id, emoji, user_id FROM message_reactions WHERE message_id = ANY($1) ORDER BY created_at, user_id`, ids)
	if err != nil {
		return nil, err
	}
	_, err = pgx.ForEachRow(rows, []any{&msgID, &a, &b}, func() error {
		m := &msgs[at[msgID]]
		m.Reactions = append(m.Reactions, Reaction{Emoji: a, UserID: b})
		return nil
	})
	return msgs, err
}

func (s *store) getMessage(ctx context.Context, tenantID, msgID string) (Message, error) {
	var m Message
	err := s.db.QueryRow(ctx,
		`SELECT id, conversation_id, tenant_id, sender_id, parent_message_id, type,
		        content, metadata, edited_at, deleted_at, created_at
		 FROM messages WHERE id = $1 AND tenant_id = $2`, msgID, tenantID).
		Scan(&m.ID, &m.ConversationID, &m.TenantID, &m.SenderID, &m.ParentID, &m.Type,
			&m.Content, &m.Metadata, &m.EditedAt, &m.DeletedAt, &m.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Message{}, apperr.NotFound
	}
	if err != nil {
		return Message{}, err
	}
	got, err := s.hydrate(ctx, []Message{m})
	if err != nil {
		return Message{}, err
	}
	return got[0], nil
}

func (s *store) editMessage(ctx context.Context, msgID, content string) (time.Time, error) {
	var edited time.Time
	err := s.db.QueryRow(ctx,
		`UPDATE messages SET content = $2, edited_at = now() WHERE id = $1 AND deleted_at IS NULL
		 RETURNING edited_at`, msgID, content).Scan(&edited)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, apperr.NotFound
	}
	return edited, err
}

func (s *store) softDeleteMessage(ctx context.Context, msgID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE messages SET deleted_at = now(), content = '' WHERE id = $1 AND deleted_at IS NULL`, msgID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func (s *store) addReaction(ctx context.Context, msgID, userID, emoji string) error {
	_, err := s.db.Exec(ctx,
		`INSERT INTO message_reactions (message_id, user_id, emoji) VALUES ($1,$2,$3)
		 ON CONFLICT DO NOTHING`, msgID, userID, emoji)
	return err
}

func (s *store) removeReaction(ctx context.Context, msgID, userID, emoji string) error {
	_, err := s.db.Exec(ctx,
		`DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
		msgID, userID, emoji)
	return err
}

func (s *store) setLastRead(ctx context.Context, convID, userID, msgID string) error {
	ct, err := s.db.Exec(ctx,
		`UPDATE conversation_members SET last_read_message_id = $3
		 WHERE conversation_id = $1 AND user_id = $2
		   AND (last_read_message_id IS NULL OR last_read_message_id < $3)`,
		convID, userID, msgID)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		// either not a member, or already read past this point — both are non-errors
		// for the not-a-member case the caller has already checked membership.
		return nil
	}
	// Reading the chat also clears its entries in the bell.
	_, err = s.db.Exec(ctx,
		`UPDATE notifications SET read_at = now()
		 WHERE user_id = $2 AND read_at IS NULL AND resource_type = 'message'
		   AND resource_id <= $3 AND data->>'conversation_id' = $1`, convID, userID, msgID)
	return err
}
