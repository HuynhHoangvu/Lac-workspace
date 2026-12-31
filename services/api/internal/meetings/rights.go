package meetings

import (
	"context"
	"errors"
	"log/slog"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Settings are the room rules a host may change; nil leaves a rule as it is.
type Settings struct {
	ListenOnly    *bool `json:"listen_only"`
	ShareHostOnly *bool `json:"share_host_only"`
	WaitingRoom   *bool `json:"waiting_room"`
	Locked        *bool `json:"locked"`
}

// rights is what one person may do in one meeting.
type rights struct {
	Owner bool // started the meeting, or a workspace admin: also names co-hosts
	Host  bool // owner or co-host
	Speak bool
	Share bool
}

func rightsOf(m Meeting, userID string, p person) rights {
	r := rights{Owner: m.CreatedBy == userID || p.Role == "OWNER" || p.Role == "ADMIN"}
	r.Host = r.Owner || p.Cohost
	r.Speak = r.Host || !m.ListenOnly || p.MaySpeak
	r.Share = r.Speak && (r.Host || !m.ShareHostOnly)
	return r
}

// sources lists what the video server lets this person send, in the token's spelling.
func (r rights) sources() []string {
	out := []string{}
	if r.Speak {
		out = append(out, "microphone", "camera")
	}
	if r.Share {
		out = append(out, "screen_share", "screen_share_audio")
	}
	return out
}

func (s *Service) rights(ctx context.Context, m Meeting, userID string) (rights, person, error) {
	ps, err := s.store.people(ctx, m, []string{userID})
	if err != nil {
		return rights{}, person{}, apperr.Internal.WithCause(err)
	}
	p := ps[userID]
	return rightsOf(m, userID, p), p, nil
}

var (
	errLocked  = apperr.Forbidden.WithMessage("Chủ trì đã khóa phòng này. Nhờ chủ trì mở khóa để vào.")
	errRemoved = apperr.Forbidden.WithMessage("Chủ trì không cho bạn vào phòng này lúc này. Nhờ chủ trì cho vào lại.")
	errNotHost = apperr.Forbidden.WithMessage("Chỉ người chủ trì mới làm được việc này")
)

// enter decides whether the caller goes in now. false means they wait for a host.
func (s *Service) enter(ctx context.Context, m *Meeting, me string) (rights, bool, error) {
	inside, err := s.inside(ctx, *m)
	if err == nil && len(inside) == 0 {
		// An empty room starts afresh: last week's lock and removals do not carry over.
		if err := s.store.freshen(ctx, *m); err != nil {
			return rights{}, false, apperr.Internal.WithCause(err)
		}
		m.Locked = false
	}
	r, p, err := s.rights(ctx, *m, me)
	if err != nil {
		return rights{}, false, err
	}
	if !r.Host && p.Door != "admitted" {
		switch {
		case p.Door == "removed":
			return r, false, errRemoved
		case m.Locked:
			return r, false, errLocked
		case m.WaitingRoom:
			if err := s.store.setDoor(ctx, *m, me, "waiting"); err != nil {
				return r, false, apperr.Internal.WithCause(err)
			}
			if p.Door != "waiting" {
				s.changed(ctx, *m)
			}
			return r, false, nil
		}
	}
	if err := s.store.setDoor(ctx, *m, me, "admitted"); err != nil {
		return r, false, apperr.Internal.WithCause(err)
	}
	return r, true, nil
}

// SetRules changes the room rules and applies them at once to everyone inside.
func (s *Service) SetRules(ctx context.Context, meetingID string, in Settings) error {
	m, _, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return err
	}
	if err := s.store.setRules(ctx, m, in); err != nil {
		return apperr.Internal.WithCause(err)
	}
	if m, err = s.store.byID(ctx, m.TenantID, m.ID); err != nil {
		return err
	}
	defer s.changed(ctx, m)
	if in.ListenOnly == nil && in.ShareHostOnly == nil {
		return nil
	}
	inside, err := s.inside(ctx, m)
	if errors.Is(err, errNoVideo) {
		return nil // rules chosen while booking, before video is set up
	}
	if err != nil {
		return lkErr(err)
	}
	ids := make([]string, 0, len(inside))
	for _, p := range inside {
		ids = append(ids, p.Identity)
	}
	return s.applyRights(ctx, m, ids)
}

// applyRights tells the video server what these people may send now. It cuts off what they lost.
func (s *Service) applyRights(ctx context.Context, m Meeting, ids []string) error {
	if s.builtIn() {
		return nil // the browsers read the new rights from Alive, which changed tells them to call
	}
	ps, err := s.store.people(ctx, m, ids)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	enum := map[string]string{"microphone": "MICROPHONE", "camera": "CAMERA", "screen_share": "SCREEN_SHARE", "screen_share_audio": "SCREEN_SHARE_AUDIO"}
	var failed error
	for _, id := range ids {
		r := rightsOf(m, id, ps[id])
		src := []string{}
		for _, x := range r.sources() {
			src = append(src, enum[x])
		}
		err := s.roomAPI(ctx, "UpdateParticipant", m.RoomName, map[string]any{"room": m.RoomName, "identity": id,
			"permission": map[string]any{"can_subscribe": true, "can_publish": r.Speak, "can_publish_data": true, "can_publish_sources": src}}, nil)
		if err != nil && !errors.Is(err, errGone) && !errors.Is(err, errNoVideo) {
			failed = lkErr(err)
		}
	}
	return failed
}

// target loads a meeting the caller hosts and checks they may act on this person: a co-host has
// no power over the one who started the meeting.
func (s *Service) target(ctx context.Context, meetingID, identity string) (Meeting, rights, error) {
	m, mine, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return Meeting{}, rights{}, err
	}
	theirs, _, err := s.rights(ctx, m, identity)
	if err != nil {
		return Meeting{}, rights{}, err
	}
	if theirs.Owner && !mine.Owner {
		return Meeting{}, rights{}, apperr.Forbidden.WithMessage("Đồng chủ trì không làm việc này với người chủ trì")
	}
	return m, mine, nil
}

// invited is target for giving something: only people who may join can receive it.
func (s *Service) invited(ctx context.Context, meetingID, identity string) (Meeting, rights, error) {
	m, mine, err := s.target(ctx, meetingID, identity)
	if err != nil {
		return Meeting{}, rights{}, err
	}
	ok, err := s.store.mayJoin(ctx, m.TenantID, m.ID, identity)
	if err != nil {
		return Meeting{}, rights{}, apperr.Internal.WithCause(err)
	}
	if !ok {
		return Meeting{}, rights{}, apperr.NotFound
	}
	return m, mine, nil
}

// Admit lets in someone who waits, or back in someone who was removed.
func (s *Service) Admit(ctx context.Context, meetingID, identity string) error {
	m, _, err := s.invited(ctx, meetingID, identity)
	if err != nil {
		return err
	}
	if err := s.store.setDoor(ctx, m, identity, "admitted"); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.changed(ctx, m, identity)
	return nil
}

func (s *Service) speak(on bool) func(ctx context.Context, meetingID, identity string) error {
	return func(ctx context.Context, meetingID, identity string) error {
		m, _, err := s.invited(ctx, meetingID, identity)
		if err != nil {
			return err
		}
		if err := s.store.setSpeak(ctx, m, identity, on); err != nil {
			return apperr.Internal.WithCause(err)
		}
		defer s.changed(ctx, m, identity)
		return s.applyRights(ctx, m, []string{identity})
	}
}

// AllowSpeak gives the floor to one person of a listen-only meeting; StopSpeak takes it back.
func (s *Service) AllowSpeak(ctx context.Context, meetingID, identity string) error {
	return s.speak(true)(ctx, meetingID, identity)
}

func (s *Service) StopSpeak(ctx context.Context, meetingID, identity string) error {
	return s.speak(false)(ctx, meetingID, identity)
}

func (s *Service) setCohost(ctx context.Context, meetingID, identity string, on bool) error {
	m, mine, err := s.invited(ctx, meetingID, identity)
	if err != nil {
		return err
	}
	if !mine.Owner {
		return apperr.Forbidden.WithMessage("Chỉ người tạo cuộc họp hoặc quản trị viên mới giao quyền đồng chủ trì")
	}
	if err := s.store.setCohost(ctx, m, identity, on); err != nil {
		return apperr.Internal.WithCause(err)
	}
	defer s.changed(ctx, m, identity)
	return s.applyRights(ctx, m, []string{identity})
}

func (s *Service) AddCohost(ctx context.Context, meetingID, identity string) error {
	return s.setCohost(ctx, meetingID, identity, true)
}

func (s *Service) DropCohost(ctx context.Context, meetingID, identity string) error {
	return s.setCohost(ctx, meetingID, identity, false)
}

// Hand raises or lowers the caller's own hand.
func (s *Service) Hand(ctx context.Context, meetingID string, up bool) error {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return err
	}
	if err := s.store.setHand(ctx, m, reqctx.UserID(ctx), up); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.changed(ctx, m)
	return nil
}

// changed refreshes the open screens of the people inside, the one who started it, and extra.
func (s *Service) changed(ctx context.Context, m Meeting, extra ...string) {
	if s.live == nil {
		return
	}
	to := append([]string{m.CreatedBy}, extra...)
	inside, err := s.inside(ctx, m)
	if err != nil {
		slog.DebugContext(ctx, "meetings: who is inside", "meeting", m.ID, "err", err)
	}
	for _, p := range inside {
		to = append(to, p.Identity)
	}
	s.live(ctx, m.TenantID, to, "meeting")
}
