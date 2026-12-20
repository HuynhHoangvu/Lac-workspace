package email

import (
	"time"
)

type EmailRecipient struct {
	Email string `json:"email"`
	Name  string `json:"name"`
}

type EmailAttachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	Type string `json:"type"`
}

type EmailMessage struct {
	ID          string            `json:"id"`
	TenantID    string            `json:"tenant_id"`
	ThreadID    string            `json:"thread_id"`
	Folder      string            `json:"folder"` // inbox, sent, drafts, trash
	SenderEmail string            `json:"sender_email"`
	SenderName  string            `json:"sender_name"`
	Recipients  []EmailRecipient  `json:"recipients"`
	Subject     string            `json:"subject"`
	BodyHTML    string            `json:"body_html"`
	BodyText    string            `json:"body_text"`
	Attachments []EmailAttachment `json:"attachments"`
	IsRead      bool              `json:"is_read"`
	IsStarred   bool              `json:"is_starred"`
	CreatedAt   time.Time         `json:"created_at"`
}

type SendEmailInput struct {
	Recipients  []EmailRecipient  `json:"recipients"`
	Subject     string            `json:"subject"`
	BodyHTML    string            `json:"body_html"`
	BodyText    string            `json:"body_text"`
	Attachments []EmailAttachment `json:"attachments"`
	IsDraft     bool              `json:"is_draft"`
}

type ToggleReadInput struct {
	IsRead bool `json:"is_read"`
}

type ToggleStarInput struct {
	IsStarred bool `json:"is_starred"`
}
