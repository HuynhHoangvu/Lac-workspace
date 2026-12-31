// Package meetings manages meeting rooms: who gets in and what they may do. Video runs straight between
// the browsers (peer.go), or through LiveKit when its keys are set (host.go, token.go).
package meetings

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// errNoVideo: LiveKit keys without an address, so rooms cannot open. Shown as is in the meeting screen.
var errNoVideo = apperr.New(http.StatusServiceUnavailable, "VIDEO_NOT_CONFIGURED", "Họp video chưa được bật trên máy chủ này (thiếu địa chỉ LiveKit)")

type Service struct {
	store      *store
	liveKitURL string // public ws(s):// URL handed to clients
	apiURL     string // http(s):// URL of LiveKit's RoomService, for host controls
	apiKey     string
	apiSecret  string
	tokenTTL   time.Duration
	onJoin     func(ctx context.Context, meetingID string)
	live       func(ctx context.Context, tenantID string, userIDs []string, topic string)
	signal     func(ctx context.Context, tenantID, userID string, data any)
	ice        json.RawMessage
}

// OnJoin registers a hook run each time someone is let into a room (calendar
// uses it to tell invitees the meeting has started).
func (s *Service) OnJoin(f func(ctx context.Context, meetingID string)) { s.onJoin = f }

func (s *Service) CreateMeeting(ctx context.Context, title string) (Meeting, error) {
	tenantID, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	title = strings.TrimSpace(title)
	if title == "" {
		title = "Meeting"
	}
	m := Meeting{TenantID: tenantID, CreatedBy: me, Title: title, Status: "ACTIVE"}
	return s.store.create(ctx, m)
}

func (s *Service) ListMeetings(ctx context.Context) ([]Meeting, error) {
	return s.store.list(ctx, reqctx.TenantID(ctx), reqctx.UserID(ctx))
}

var errNotInvited = apperr.Forbidden.WithMessage("Bạn không có trong danh sách mời của cuộc họp này")

// assertAccess loads a meeting of the caller's tenant (NotFound otherwise) and lets in only the
// one who started it, the invitees of its calendar event, or everyone for a company-wide event.
func (s *Service) assertAccess(ctx context.Context, meetingID string) (Meeting, error) {
	tid, me := reqctx.TenantID(ctx), reqctx.UserID(ctx)
	m, err := s.store.byID(ctx, tid, meetingID)
	if err != nil {
		return Meeting{}, err
	}
	ok, err := s.store.mayJoin(ctx, tid, meetingID, me)
	if err != nil {
		return Meeting{}, apperr.Internal.WithCause(err)
	}
	if !ok {
		return Meeting{}, errNotInvited
	}
	return m, nil
}

func (s *Service) IssueToken(ctx context.Context, meetingID string) (TokenDTO, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return TokenDTO{}, err
	}
	identity := reqctx.UserID(ctx)
	r, in, err := s.enter(ctx, &m, identity)
	if err != nil {
		return TokenDTO{}, err
	}
	if !in {
		return TokenDTO{Waiting: true}, nil
	}
	name, err := s.store.label(ctx, m.TenantID, identity)
	if err != nil || name == "" {
		name = identity
	}
	if s.builtIn() {
		out, err := s.enterPeer(ctx, m, identity, name)
		if err == nil && s.onJoin != nil {
			s.onJoin(ctx, m.ID)
		}
		return out, err
	}
	tok, err := mintLiveKitJWT(s.apiKey, s.apiSecret, identity, name, s.ttl(), map[string]any{
		"room": m.RoomName, "roomJoin": true, "canPublish": r.Speak, "canPublishSources": r.sources(), "canSubscribe": true, "canPublishData": true,
	})
	if err != nil {
		return TokenDTO{}, apperr.Internal.WithCause(err)
	}
	if s.onJoin != nil {
		s.onJoin(ctx, m.ID)
	}
	return TokenDTO{Token: tok, URL: s.liveKitURL, RoomName: m.RoomName, Identity: identity}, nil
}

// ttl is short because a token carries the rights of the moment: someone removed or silenced must not
// come back with an old one. It only has to last until the room is entered; LiveKit renews it inside.
func (s *Service) ttl() time.Duration {
	if s.tokenTTL <= 0 {
		return 10 * time.Minute
	}
	return s.tokenTTL
}
