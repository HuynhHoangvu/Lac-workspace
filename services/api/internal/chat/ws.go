package chat

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// clientFrame is what a browser may send over the socket. The write path still
// goes through Service, so every op is authorization-checked server-side
// (blueprint §12).
type clientFrame struct {
	Op              string   `json:"op"` // send | typing | read | subscribe
	ConversationID  string   `json:"conversation_id"`
	Content         string   `json:"content"`
	Type            string   `json:"type"`
	ParentMessageID *string  `json:"parent_message_id"`
	FileIDs         []string `json:"file_ids"`
	MessageID       string   `json:"message_id"`
	ClientID        string   `json:"client_id"`
}

const (
	wsSendBuffer  = 64
	wsWriteWait   = 10 * time.Second
	wsPingPeriod  = 30 * time.Second
	wsMaxFrameLen = 1 << 20
	// How long someone removed or suspended can keep an open socket.
	wsMemberCheck = 10 * time.Second
)

// serveWS upgrades the connection and runs the read/write loops until the
// client disconnects. RequireAuth + RequireTenant have already populated ctx.
func (s *Service) serveWS(w http.ResponseWriter, r *http.Request, allowedOrigins []string) {
	ctx := r.Context()
	ident, ok := reqctx.IdentityFrom(ctx)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: allowedOrigins})
	if err != nil {
		return
	}
	defer func() { _ = c.CloseNow() }()
	c.SetReadLimit(wsMaxFrameLen)

	cn := &conn{
		userID:   ident.UserID,
		tenantID: reqctx.TenantID(ctx),
		send:     make(chan []byte, wsSendBuffer),
		convs:    map[string]struct{}{},
	}
	ids, err := s.conversationIDsForUser(ctx, cn.userID)
	if err != nil {
		slog.ErrorContext(ctx, "chat: load conversations for socket", "err", err)
	}
	s.hub.add(cn, ids)
	defer s.hub.remove(cn)

	// Writer + pinger.
	go func() {
		ping := time.NewTicker(wsPingPeriod)
		defer ping.Stop()
		member := time.NewTicker(wsMemberCheck)
		defer member.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case b, ok := <-cn.send:
				if !ok {
					return
				}
				wctx, cancel := context.WithTimeout(ctx, wsWriteWait)
				err := c.Write(wctx, websocket.MessageText, b)
				cancel()
				if err != nil {
					return
				}
			case <-member.C:
				// Only a clear "not a member" ends the socket; a database hiccup must not.
				if _, err := s.wsm.MemberRole(ctx, cn.tenantID, cn.userID); errors.Is(err, apperr.NotFound) {
					_ = c.Close(websocket.StatusPolicyViolation, "no longer a member")
					return
				}
			case <-ping.C:
				wctx, cancel := context.WithTimeout(ctx, wsWriteWait)
				err := c.Ping(wctx)
				cancel()
				if err != nil {
					return
				}
			}
		}
	}()

	for {
		_, data, err := c.Read(ctx)
		if err != nil {
			return
		}
		var f clientFrame
		if json.Unmarshal(data, &f) != nil {
			continue
		}
		s.handleFrame(ctx, cn, f)
	}
}

func (s *Service) handleFrame(ctx context.Context, cn *conn, f clientFrame) {
	switch f.Op {
	case "send":
		if _, err := s.SendMessage(ctx, f.ConversationID, SendInput{
			Content: f.Content, Type: f.Type, ParentID: f.ParentMessageID, FileIDs: f.FileIDs, ClientID: f.ClientID,
		}); err != nil {
			slog.DebugContext(ctx, "ws send rejected", "err", err)
		}
	case "typing":
		_ = s.Typing(ctx, f.ConversationID)
	case "read":
		_ = s.MarkRead(ctx, f.ConversationID, f.MessageID)
	case "subscribe":
		// Only attach if the caller really is a member.
		if _, err := s.assertMember(ctx, f.ConversationID); err == nil {
			s.hub.add(cn, []string{f.ConversationID})
		}
	}
}
