// Package mail sends transactional email: over SMTP, or to the log in development.
package mail

import (
	"context"
	"log/slog"
)

type Message struct {
	To      string
	Subject string
	Body    string
}

type Sender interface {
	Send(ctx context.Context, m Message) error
}

// LogSender writes the message to the log instead of delivering it.
type LogSender struct {
	From     string
	HideBody bool // links in the body let anyone who reads the log in, so production hides it
}

func (s LogSender) Send(ctx context.Context, m Message) error {
	if s.HideBody {
		m.Body = "(hidden: set MAIL_TRANSPORT=smtp to deliver mail)"
	}
	slog.InfoContext(ctx, "email (log transport)",
		"from", s.From, "to", m.To, "subject", m.Subject, "body", m.Body)
	return nil
}
