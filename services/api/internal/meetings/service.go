// Package meetings manages meeting room lifecycle and mints LiveKit access
// tokens for joining a room (blueprint §7, §8).
package meetings

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// WorkspaceMembers reports a user's role in a tenant (implemented by
// workspace.Service) — used to keep meetings scoped to workspace members.
type WorkspaceMembers interface {
	MemberRole(ctx context.Context, tenantID, userID string) (string, error)
}

// errNoVideo: the server has no LiveKit keys, so rooms cannot open. Shown as is in the meeting screen.
var errNoVideo = apperr.New(http.StatusServiceUnavailable, "VIDEO_NOT_CONFIGURED", "Họp video chưa được bật trên máy chủ này (thiếu khóa LiveKit)")

type Service struct {
	store      *store
	wsm        WorkspaceMembers
	liveKitURL string // public ws(s):// URL handed to clients
	apiURL     string // http(s):// URL of LiveKit's RoomService, for host controls
	apiKey     string
	apiSecret  string
	tokenTTL   time.Duration
	onJoin     func(ctx context.Context, meetingID string)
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
	if s.apiKey == "" || s.apiSecret == "" {
		return TokenDTO{}, errNoVideo
	}
	identity := reqctx.UserID(ctx)
	name, err := s.store.label(ctx, m.TenantID, identity)
	if err != nil || name == "" {
		name = identity
	}
	tok, err := mintLiveKitJWT(s.apiKey, s.apiSecret, identity, name, s.ttl(), map[string]any{
		"room": m.RoomName, "roomJoin": true, "canPublish": true, "canSubscribe": true, "canPublishData": true,
	})
	if err != nil {
		return TokenDTO{}, apperr.Internal.WithCause(err)
	}
	if s.onJoin != nil {
		s.onJoin(ctx, m.ID)
	}
	return TokenDTO{Token: tok, URL: s.liveKitURL, RoomName: m.RoomName, Identity: identity}, nil
}

func (s *Service) ttl() time.Duration {
	if s.tokenTTL <= 0 {
		return 6 * time.Hour
	}
	return s.tokenTTL
}
