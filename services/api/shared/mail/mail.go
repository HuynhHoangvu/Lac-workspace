// Package mail sends transactional email. The dev transport just logs the
// message; a real SMTP/API transport is added later (blueprint §9, §22).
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
type LogSender struct{ From string }

func (s LogSender) Send(ctx context.Context, m Message) error {
	slog.InfoContext(ctx, "email (log transport)",
		"from", s.From, "to", m.To, "subject", m.Subject, "body", m.Body)
	return nil
}
