package email

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
)

type Store struct {
	db *pgxpool.Pool
}

func NewStore(db *pgxpool.Pool) *Store {
	return &Store{db: db}
}

// participant is the visibility rule for every email read or write: only the sender and the
// recipients may touch a message. n is the placeholder number that holds the caller's email.
func participant(n int) string {
	// Drafts are private to their author: recipients must not see an unsent message.
	return fmt.Sprintf(` AND (lower(sender_email) = lower($%d) OR (folder <> 'drafts' AND EXISTS (
		SELECT 1 FROM jsonb_array_elements(recipients) r WHERE lower(r->>'email') = lower($%d)))) `, n, n)
}

// asRecipient / asSender decide which mailbox a message belongs to for the viewer. The row has one
// stored folder, so "inbox" and "sent" are derived from who is looking: the sender sees it in Sent,
// a recipient in Inbox. (Trash and the read/starred flags remain shared per message: a known limit.)
const (
	asRecipient = `EXISTS (SELECT 1 FROM jsonb_array_elements(recipients) r WHERE lower(r->>'email') = lower($2))`
	asSender    = `lower(sender_email) = lower($2)`
)

func (s *Store) ListEmails(ctx context.Context, tenantID, userEmail, folder string, starredOnly bool, search string) ([]EmailMessage, error) {
	query := `
		SELECT id, tenant_id, thread_id, folder, sender_email, sender_name,
		       recipients, subject, body_html, body_text, attachments,
		       is_read, is_starred, created_at
		FROM email_messages
		WHERE tenant_id = $1` + participant(2) + `
	`
	args := []any{tenantID, userEmail}
	idx := 3

	if folder != "" && !starredOnly {
		switch folder {
		case "inbox":
			query += " AND folder IN ('sent','inbox') AND " + asRecipient
		case "sent":
			query += " AND folder = 'sent' AND " + asSender
		case "drafts":
			query += " AND folder = 'drafts' AND " + asSender
		default:
			query += fmt.Sprintf(" AND folder = $%d", idx)
			args = append(args, folder)
			idx++
		}
	}

	if starredOnly {
		query += " AND is_starred = TRUE"
	}

	if search != "" {
		query += fmt.Sprintf(" AND (subject ILIKE $%d OR sender_name ILIKE $%d OR sender_email ILIKE $%d)", idx, idx, idx)
		args = append(args, "%"+search+"%")
	}

	query += " ORDER BY created_at DESC"

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list emails: %w", err)
	}
	defer rows.Close()

	var list []EmailMessage
	for rows.Next() {
		var m EmailMessage
		var rawRecipients []byte
		var rawAttachments []byte

		if err := rows.Scan(
			&m.ID, &m.TenantID, &m.ThreadID, &m.Folder, &m.SenderEmail, &m.SenderName,
			&rawRecipients, &m.Subject, &m.BodyHTML, &m.BodyText, &rawAttachments,
			&m.IsRead, &m.IsStarred, &m.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan email: %w", err)
		}

		if len(rawRecipients) > 0 {
			_ = json.Unmarshal(rawRecipients, &m.Recipients)
		}
		if len(rawAttachments) > 0 {
			_ = json.Unmarshal(rawAttachments, &m.Attachments)
		}
		if m.Recipients == nil {
			m.Recipients = []EmailRecipient{}
		}
		if m.Attachments == nil {
			m.Attachments = []EmailAttachment{}
		}
		list = append(list, m)
	}
	if list == nil {
		list = []EmailMessage{}
	}
	return list, nil
}

func (s *Store) GetEmail(ctx context.Context, tenantID, userEmail, id string) (*EmailMessage, error) {
	query := `
		SELECT id, tenant_id, thread_id, folder, sender_email, sender_name,
		       recipients, subject, body_html, body_text, attachments,
		       is_read, is_starred, created_at
		FROM email_messages
		WHERE tenant_id = $1 AND id = $2` + participant(3) + `
	`
	var m EmailMessage
	var rawRecipients []byte
	var rawAttachments []byte

	err := s.db.QueryRow(ctx, query, tenantID, id, userEmail).Scan(
		&m.ID, &m.TenantID, &m.ThreadID, &m.Folder, &m.SenderEmail, &m.SenderName,
		&rawRecipients, &m.Subject, &m.BodyHTML, &m.BodyText, &rawAttachments,
		&m.IsRead, &m.IsStarred, &m.CreatedAt,
	)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get email: %w", err)
	}

	if len(rawRecipients) > 0 {
		_ = json.Unmarshal(rawRecipients, &m.Recipients)
	}
	if len(rawAttachments) > 0 {
		_ = json.Unmarshal(rawAttachments, &m.Attachments)
	}
	if m.Recipients == nil {
		m.Recipients = []EmailRecipient{}
	}
	if m.Attachments == nil {
		m.Attachments = []EmailAttachment{}
	}
	return &m, nil
}

func (s *Store) SendEmail(ctx context.Context, tenantID, senderEmail, senderName string, in SendEmailInput) (*EmailMessage, error) {
	// First, create or attach to thread
	snippet := in.BodyText
	if len(snippet) > 120 {
		snippet = snippet[:120] + "..."
	}

	var threadID string
	err := s.db.QueryRow(ctx, `
		INSERT INTO email_threads (tenant_id, subject, snippet, last_message_at, message_count)
		VALUES ($1, $2, $3, NOW(), 1)
		RETURNING id
	`, tenantID, in.Subject, snippet).Scan(&threadID)
	if err != nil {
		return nil, fmt.Errorf("create thread: %w", err)
	}

	folder := "sent"
	if in.IsDraft {
		folder = "drafts"
	}

	rawRecipients, _ := json.Marshal(in.Recipients)
	rawAttachments, _ := json.Marshal(in.Attachments)

	query := `
		INSERT INTO email_messages (
			tenant_id, thread_id, folder, sender_email, sender_name,
			recipients, subject, body_html, body_text, attachments,
			is_read, is_starred
		) VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9, $10,
			TRUE, FALSE
		)
		RETURNING id, tenant_id, thread_id, folder, sender_email, sender_name,
		          recipients, subject, body_html, body_text, attachments,
		          is_read, is_starred, created_at
	`
	var m EmailMessage
	var outRecipients []byte
	var outAttachments []byte

	err = s.db.QueryRow(ctx, query,
		tenantID, threadID, folder, senderEmail, senderName,
		rawRecipients, in.Subject, in.BodyHTML, in.BodyText, rawAttachments,
	).Scan(
		&m.ID, &m.TenantID, &m.ThreadID, &m.Folder, &m.SenderEmail, &m.SenderName,
		&outRecipients, &m.Subject, &m.BodyHTML, &m.BodyText, &outAttachments,
		&m.IsRead, &m.IsStarred, &m.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("insert email: %w", err)
	}

	if len(outRecipients) > 0 {
		_ = json.Unmarshal(outRecipients, &m.Recipients)
	}
	if len(outAttachments) > 0 {
		_ = json.Unmarshal(outAttachments, &m.Attachments)
	}
	return &m, nil
}

func (s *Store) MarkRead(ctx context.Context, tenantID, userEmail, id string, isRead bool) error {
	return affectsOne(s.db.Exec(ctx, `UPDATE email_messages SET is_read = $3 WHERE tenant_id = $1 AND id = $2`+participant(4), tenantID, id, isRead, userEmail))
}

func (s *Store) MarkStarred(ctx context.Context, tenantID, userEmail, id string, isStarred bool) error {
	return affectsOne(s.db.Exec(ctx, `UPDATE email_messages SET is_starred = $3 WHERE tenant_id = $1 AND id = $2`+participant(4), tenantID, id, isStarred, userEmail))
}

// affectsOne turns "no row matched" (missing, other tenant, or not a participant) into NotFound.
func affectsOne(tag pgconn.CommandTag, err error) error {
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return apperr.NotFound.WithMessage("Không tìm thấy email")
	}
	return nil
}

func (s *Store) MoveToTrashOrDelete(ctx context.Context, tenantID, userEmail, id string) error {
	// If already in trash, permanently delete
	var folder string
	err := s.db.QueryRow(ctx, `SELECT folder FROM email_messages WHERE tenant_id = $1 AND id = $2`+participant(3), tenantID, id, userEmail).Scan(&folder)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound.WithMessage("Không tìm thấy email")
	}
	if err != nil {
		return err
	}
	if folder == "trash" {
		return affectsOne(s.db.Exec(ctx, `DELETE FROM email_messages WHERE tenant_id = $1 AND id = $2`+participant(3), tenantID, id, userEmail))
	}
	return affectsOne(s.db.Exec(ctx, `UPDATE email_messages SET folder = 'trash' WHERE tenant_id = $1 AND id = $2`+participant(3), tenantID, id, userEmail))
}
