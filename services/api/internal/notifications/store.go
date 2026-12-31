package notifications

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
)

type store struct{ db *pgxpool.Pool }

type Notification struct {
	ID           string
	TenantID     string
	UserID       string
	EventID      string
	Type         string
	Title        string
	Body         string
	ResourceType *string
	ResourceID   *string
	Data         json.RawMessage
	ReadAt       *time.Time
	CreatedAt    time.Time
}

type messageRecipient struct {
	Mentioned      bool
	Sender         string
	Channel        string
	UserID         string
	ConversationID string
	Body           string
}

type Preferences struct {
	TenantID      string
	UserID        string
	InAppMessages bool
	PushMessages  bool
	EmailDigest   string
	UpdatedAt     time.Time
}

type PushDevice struct {
	ID          string
	UserID      string
	Platform    string
	Provider    string
	PushToken   string
	DeviceLabel string
	LastSeenAt  time.Time
	RevokedAt   *time.Time
	CreatedAt   time.Time
}

func (s *store) messageRecipients(ctx context.Context, tenantID, messageID, actorID string) ([]messageRecipient, error) {
	rows, err := s.db.Query(ctx, `
		SELECT cm.user_id, m.conversation_id, left(m.content, 240),
		       COALESCE(m.metadata->'mentions' ? cm.user_id, false), u.display_name, COALESCE(c.title, '')
		FROM messages m
		JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.tenant_id=m.tenant_id
		JOIN users u ON u.id=m.sender_id
		JOIN conversations c ON c.id=m.conversation_id
		LEFT JOIN notification_preferences np ON np.tenant_id=cm.tenant_id AND np.user_id=cm.user_id
		WHERE m.id=$1 AND m.tenant_id=$2 AND cm.user_id<>$3
		  AND COALESCE(cm.last_read_message_id, '') < m.id
		  AND (COALESCE(m.metadata->'mentions' ? cm.user_id, false) OR (cm.muted=false AND COALESCE(np.in_app_messages, true)))`, messageID, tenantID, actorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []messageRecipient{}
	for rows.Next() {
		var r messageRecipient
		if err := rows.Scan(&r.UserID, &r.ConversationID, &r.Body, &r.Mentioned, &r.Sender, &r.Channel); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// One bell entry per conversation, moved to the top by each new message: a busy
// channel must not bury leave requests and invitations. Mentions stay separate.
func (s *store) createMessageNotifications(ctx context.Context, tenantID, eventID, messageID, actorID string) ([]delivery, error) {
	recipients, err := s.messageRecipients(ctx, tenantID, messageID, actorID)
	if err != nil {
		return nil, err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	out := []delivery{}
	defer func() { _ = tx.Rollback(ctx) }()
	for _, r := range recipients {
		link := "/messenger?conversation=" + r.ConversationID
		data, _ := json.Marshal(map[string]string{"conversation_id": r.ConversationID, "link": link})
		key, title := "conv:"+r.ConversationID, r.Sender
		if r.Channel != "" {
			title += " trong " + r.Channel
		}
		if r.Mentioned {
			key, title = eventID, r.Sender+" nhắc đến bạn"
		}
		if r.Body == "" {
			r.Body = "Đã gửi tệp đính kèm"
		}
		tag, err := tx.Exec(ctx, `
			INSERT INTO notifications
				(id, tenant_id, user_id, event_id, type, title, body, resource_type, resource_id, data)
			VALUES ($1,$2,$3,$4,'message.created',$8,$5,'message',$6,$7)
			ON CONFLICT (user_id, event_id) DO UPDATE
				SET id=EXCLUDED.id, title=EXCLUDED.title, body=EXCLUDED.body, resource_id=EXCLUDED.resource_id,
				    read_at=NULL, created_at=now()
				WHERE notifications.resource_id < EXCLUDED.resource_id`, id.Prefixed("ntf"), tenantID, r.UserID, key, r.Body, messageID, data, title)
		if err != nil {
			return nil, err
		}
		if tag.RowsAffected() > 0 {
			out = append(out, delivery{UserID: r.UserID, Title: title, Body: r.Body, Link: link, Tag: key, Urgent: r.Mentioned})
		}
	}
	return out, tx.Commit(ctx)
}

// waiting is true for entries that ask the reader to do something.
const waiting = `(type IN ('calendar.invited', 'meegle.assigned', 'crm.assigned'))`

// live is true for entries whose subject the bell shows from its current state instead (GET /home
// and the unread chats): there they stay until the work is done, not until the entry was opened.
const live = `(type IN ('approval.requested', 'approval.overdue', 'approval.escalated', 'attendance.pending', 'attendance.reminder',
	'crm.task_due', 'announcement') OR event_id LIKE 'conv:%')`

func (s *store) list(ctx context.Context, tenantID, userID, box, before string, limit int) ([]Notification, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, user_id, event_id, type, title, body, resource_type, resource_id, data, read_at, created_at
		FROM notifications
		WHERE tenant_id=$1 AND user_id=$2 AND ($3='' OR id<$3) AND ($5='' OR (NOT `+live+` AND ($5='do') = `+waiting+`))
		ORDER BY id DESC LIMIT $4`, tenantID, userID, before, limit, box)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Notification{}
	for rows.Next() {
		var n Notification
		if err := rows.Scan(&n.ID, &n.TenantID, &n.UserID, &n.EventID, &n.Type, &n.Title, &n.Body, &n.ResourceType, &n.ResourceID, &n.Data, &n.ReadAt, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (s *store) unreadCount(ctx context.Context, tenantID, userID string) (count, todo, fyi int, err error) {
	err = s.db.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE `+waiting+`),
		count(*) FILTER (WHERE NOT `+live+` AND NOT `+waiting+`) FROM notifications WHERE tenant_id=$1 AND user_id=$2 AND read_at IS NULL`, tenantID, userID).Scan(&count, &todo, &fyi)
	return count, todo, fyi, err
}

func (s *store) markRead(ctx context.Context, tenantID, userID, notificationID string) error {
	cmd, err := s.db.Exec(ctx, `UPDATE notifications SET read_at=COALESCE(read_at, now()) WHERE id=$1 AND tenant_id=$2 AND user_id=$3`, notificationID, tenantID, userID)
	if err == nil && cmd.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) markAllRead(ctx context.Context, tenantID, userID string) error {
	_, err := s.db.Exec(ctx, `UPDATE notifications SET read_at=now() WHERE tenant_id=$1 AND user_id=$2 AND read_at IS NULL`, tenantID, userID)
	return err
}

func (s *store) getPreferences(ctx context.Context, tenantID, userID string) (Preferences, error) {
	var p Preferences
	err := s.db.QueryRow(ctx, `
		INSERT INTO notification_preferences (tenant_id,user_id) VALUES ($1,$2)
		ON CONFLICT (tenant_id,user_id) DO UPDATE SET tenant_id=EXCLUDED.tenant_id
		RETURNING tenant_id,user_id,in_app_messages,push_messages,email_digest,updated_at`, tenantID, userID).Scan(
		&p.TenantID, &p.UserID, &p.InAppMessages, &p.PushMessages, &p.EmailDigest, &p.UpdatedAt)
	return p, err
}

func (s *store) updatePreferences(ctx context.Context, tenantID, userID string, inApp, push bool, digest string) (Preferences, error) {
	var p Preferences
	err := s.db.QueryRow(ctx, `
		INSERT INTO notification_preferences (tenant_id,user_id,in_app_messages,push_messages,email_digest)
		VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (tenant_id,user_id) DO UPDATE SET in_app_messages=$3,push_messages=$4,email_digest=$5,updated_at=now()
		RETURNING tenant_id,user_id,in_app_messages,push_messages,email_digest,updated_at`, tenantID, userID, inApp, push, digest).Scan(
		&p.TenantID, &p.UserID, &p.InAppMessages, &p.PushMessages, &p.EmailDigest, &p.UpdatedAt)
	return p, err
}

func (s *store) upsertDevice(ctx context.Context, userID, platform, provider, token, label string) (PushDevice, error) {
	var d PushDevice
	err := s.db.QueryRow(ctx, `
		INSERT INTO push_devices (id,user_id,platform,provider,push_token,device_label)
		VALUES ($1,$2,$3,$4,$5,$6)
		ON CONFLICT (push_token) DO UPDATE SET user_id=$2,platform=$3,provider=$4,device_label=$6,last_seen_at=now(),revoked_at=NULL,updated_at=now()
		RETURNING id,user_id,platform,provider,push_token,device_label,last_seen_at,revoked_at,created_at`,
		id.Prefixed("dev"), userID, platform, provider, token, label).Scan(&d.ID, &d.UserID, &d.Platform, &d.Provider, &d.PushToken, &d.DeviceLabel, &d.LastSeenAt, &d.RevokedAt, &d.CreatedAt)
	return d, err
}

func (s *store) listDevices(ctx context.Context, userID string) ([]PushDevice, error) {
	rows, err := s.db.Query(ctx, `SELECT id,user_id,platform,provider,push_token,device_label,last_seen_at,revoked_at,created_at FROM push_devices WHERE user_id=$1 ORDER BY created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PushDevice{}
	for rows.Next() {
		var d PushDevice
		if err := rows.Scan(&d.ID, &d.UserID, &d.Platform, &d.Provider, &d.PushToken, &d.DeviceLabel, &d.LastSeenAt, &d.RevokedAt, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *store) revokeDevice(ctx context.Context, userID, deviceID string) error {
	cmd, err := s.db.Exec(ctx, `UPDATE push_devices SET revoked_at=now(),updated_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, deviceID, userID)
	if err == nil && cmd.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return err
}

func (s *store) createNotes(ctx context.Context, n Note) ([]string, error) {
	data, _ := json.Marshal(n.Data)
	if n.Data == nil {
		data = []byte("{}")
	}
	var rt, rid *string
	if n.ResourceType != "" {
		rt = &n.ResourceType
	}
	if n.ResourceID != "" {
		rid = &n.ResourceID
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	fresh := []string{}
	defer func() { _ = tx.Rollback(ctx) }()
	for _, uid := range n.UserIDs {
		tag, err := tx.Exec(ctx, `
			INSERT INTO notifications
				(id, tenant_id, user_id, event_id, type, title, body, resource_type, resource_id, data)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
			ON CONFLICT (user_id, event_id) DO NOTHING`,
			id.Prefixed("ntf"), n.TenantID, uid, n.Key, n.Type, n.Title, n.Body, rt, rid, data)
		if err != nil {
			return nil, err
		}
		if tag.RowsAffected() > 0 {
			fresh = append(fresh, uid)
		}
	}
	return fresh, tx.Commit(ctx)
}

type pushTarget struct{ id, token string }

// webPushDevices are a person's live browser subscriptions, unless they turned push off.
func (s *store) webPushDevices(ctx context.Context, tenantID, userID string) ([]pushTarget, error) {
	rows, err := s.db.Query(ctx, `
		SELECT d.id, d.push_token FROM push_devices d
		LEFT JOIN notification_preferences np ON np.tenant_id=$1 AND np.user_id=d.user_id
		WHERE d.user_id=$2 AND d.provider='webpush' AND d.revoked_at IS NULL AND COALESCE(np.push_messages, true)`, tenantID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []pushTarget{}
	for rows.Next() {
		var t pushTarget
		if err := rows.Scan(&t.id, &t.token); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *store) dropDevice(ctx context.Context, deviceID string) error {
	_, err := s.db.Exec(ctx, `UPDATE push_devices SET revoked_at=now(), updated_at=now() WHERE id=$1`, deviceID)
	return err
}
