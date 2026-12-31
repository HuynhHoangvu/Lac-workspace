package meetings

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

// Host controls and "who is inside" go through LiveKit's RoomService: Twirp JSON over HTTP,
// signed with a short admin token for the one room (no LiveKit SDK needed).

// errGone: the room or the person is not there (any more).
var errGone = errors.New("livekit: not found")

var apiClient = &http.Client{Timeout: 5 * time.Second}

func apiURL(explicit, public string) string {
	u := explicit
	if u == "" {
		u = public
	}
	u = strings.Replace(strings.Replace(u, "wss://", "https://", 1), "ws://", "http://", 1)
	return strings.TrimRight(u, "/")
}

func (s *Service) roomAPI(ctx context.Context, method, room string, in, out any) error {
	if s.apiKey == "" || s.apiSecret == "" || s.apiURL == "" {
		return errNoVideo
	}
	tok, err := mintLiveKitJWT(s.apiKey, s.apiSecret, "lac-server", "", time.Minute, map[string]any{
		"room": room, "roomAdmin": true, "roomCreate": true, "roomList": true,
	})
	if err != nil {
		return err
	}
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.apiURL+"/twirp/livekit.RoomService/"+method, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := apiClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode == http.StatusNotFound {
		return errGone
	}
	if resp.StatusCode/100 != 2 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("livekit %s: %d %s", method, resp.StatusCode, b)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

type lkTrack struct {
	SID  string `json:"sid"`
	Type any    `json:"type"` // AUDIO is enum 0, so LiveKit may leave it out of the JSON
}

type lkParticipant struct {
	Identity string    `json:"identity"`
	Name     string    `json:"name"`
	Session  string    `json:"-"` // built-in video only
	Tracks   []lkTrack `json:"tracks"`
}

type ParticipantDTO struct {
	Identity string `json:"identity"`
	Name     string `json:"name"`
	Role     string `json:"role"` // host | cohost | ""
	CanSpeak bool   `json:"can_speak"`
	Hand     bool   `json:"hand"`
}

type PersonDTO struct {
	Identity string `json:"identity"`
	Name     string `json:"name"`
}

type RoomDTO struct {
	MeetingDTO
	IsHost       bool             `json:"is_host"`
	IsOwner      bool             `json:"is_owner"` // may name co-hosts
	CanSpeak     bool             `json:"can_speak"`
	CanShare     bool             `json:"can_share"`
	Hand         bool             `json:"hand"`
	Participants []ParticipantDTO `json:"participants"`
	Waiting      []PersonDTO      `json:"waiting"` // hosts only, like removed
	Removed      []PersonDTO      `json:"removed"`
}

// inside asks the video server who is in the room. No room yet means nobody.
func (s *Service) inside(ctx context.Context, m Meeting) ([]lkParticipant, error) {
	if s.builtIn() {
		return s.store.inside(ctx, m)
	}
	var res struct {
		Participants []lkParticipant `json:"participants"`
	}
	err := s.roomAPI(ctx, "ListParticipants", m.RoomName, map[string]any{"room": m.RoomName}, &res)
	if errors.Is(err, errGone) {
		return nil, nil
	}
	return res.Participants, err
}

// Room is what the waiting screen and the room show: the rules, who is inside, and what the caller may do.
func (s *Service) Room(ctx context.Context, meetingID string) (RoomDTO, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return RoomDTO{}, err
	}
	inside, err := s.inside(ctx, m)
	if err != nil {
		slog.DebugContext(ctx, "meetings: list participants", "meeting", m.ID, "err", err)
	}
	me := reqctx.UserID(ctx)
	ids := []string{me}
	for _, p := range inside {
		ids = append(ids, p.Identity)
	}
	ps, err := s.store.people(ctx, m, ids)
	if err != nil {
		return RoomDTO{}, apperr.Internal.WithCause(err)
	}
	mine := rightsOf(m, me, ps[me])
	out := RoomDTO{MeetingDTO: toMeetingDTO(m), IsHost: mine.Host, IsOwner: mine.Owner, CanSpeak: mine.Speak, CanShare: mine.Share,
		Hand: ps[me].Hand, Participants: []ParticipantDTO{}, Waiting: []PersonDTO{}, Removed: []PersonDTO{}}
	for _, p := range inside {
		it := ps[p.Identity]
		d := ParticipantDTO{Identity: p.Identity, Name: p.Name, CanSpeak: rightsOf(m, p.Identity, it).Speak, Hand: it.Hand}
		switch {
		case p.Identity == m.CreatedBy:
			d.Role = "host"
		case it.Cohost:
			d.Role = "cohost"
		}
		out.Participants = append(out.Participants, d)
	}
	if mine.Host {
		for id, p := range ps {
			switch p.Door {
			case "waiting":
				out.Waiting = append(out.Waiting, PersonDTO{Identity: id, Name: p.Name})
			case "removed":
				out.Removed = append(out.Removed, PersonDTO{Identity: id, Name: p.Name})
			}
		}
		byName := func(a, b PersonDTO) int { return strings.Compare(a.Name, b.Name) }
		slices.SortFunc(out.Waiting, byName)
		slices.SortFunc(out.Removed, byName)
	}
	return out, nil
}

func (s *Service) hostMeeting(ctx context.Context, meetingID string) (Meeting, rights, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return Meeting{}, rights{}, err
	}
	r, _, err := s.rights(ctx, m, reqctx.UserID(ctx))
	if err != nil {
		return Meeting{}, rights{}, err
	}
	if !r.Host {
		return Meeting{}, rights{}, errNotHost
	}
	return m, r, nil
}

func lkErr(err error) error {
	if errors.Is(err, errNoVideo) {
		return err
	}
	return apperr.New(http.StatusBadGateway, "VIDEO_SERVER", "Máy chủ họp video không phản hồi").WithCause(err)
}

// Mute turns off every microphone the participant is publishing. They can turn it back on.
func (s *Service) Mute(ctx context.Context, meetingID, identity string) error {
	m, _, err := s.target(ctx, meetingID, identity)
	if err != nil {
		return err
	}
	if s.builtIn() {
		s.push(ctx, m, identity, map[string]any{"kind": "mute"})
		return nil
	}
	var p struct {
		Tracks []lkTrack `json:"tracks"`
	}
	if err := s.roomAPI(ctx, "GetParticipant", m.RoomName, map[string]any{"room": m.RoomName, "identity": identity}, &p); err != nil {
		return lkErr(err)
	}
	for _, t := range p.Tracks {
		if t.Type != nil && t.Type != "AUDIO" && t.Type != float64(0) {
			continue
		}
		if err := s.roomAPI(ctx, "MutePublishedTrack", m.RoomName,
			map[string]any{"room": m.RoomName, "identity": identity, "track_sid": t.SID, "muted": true}, nil); err != nil {
			return lkErr(err)
		}
	}
	return nil
}

// Remove sends one participant out of the room, or turns away someone who waits. They stay out until
// a host admits them again or the room empties.
func (s *Service) Remove(ctx context.Context, meetingID, identity string) error {
	m, _, err := s.target(ctx, meetingID, identity)
	if err != nil {
		return err
	}
	ps, err := s.store.people(ctx, m, []string{identity})
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	if _, member := ps[identity]; member {
		if err := s.store.setDoor(ctx, m, identity, "removed"); err != nil {
			return apperr.Internal.WithCause(err)
		}
	}
	defer s.changed(ctx, m, identity)
	if s.builtIn() {
		if err := s.store.clearSession(ctx, m, identity, ""); err != nil {
			return apperr.Internal.WithCause(err)
		}
		s.push(ctx, m, identity, map[string]any{"kind": "refresh"})
		return nil
	}
	if err := s.roomAPI(ctx, "RemoveParticipant", m.RoomName, map[string]any{"room": m.RoomName, "identity": identity}, nil); err != nil && !errors.Is(err, errGone) {
		return lkErr(err)
	}
	return nil
}

// End closes the room for everyone. The next join opens it afresh (recurring meetings reuse it).
func (s *Service) End(ctx context.Context, meetingID string) error {
	m, _, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return err
	}
	if s.builtIn() {
		inside, err := s.store.inside(ctx, m)
		if err == nil {
			err = s.store.clearSession(ctx, m, "", "")
		}
		if err != nil {
			return apperr.Internal.WithCause(err)
		}
		for _, p := range inside {
			s.push(ctx, m, p.Identity, map[string]any{"kind": "refresh"})
		}
		return nil
	}
	if err := s.roomAPI(ctx, "DeleteRoom", m.RoomName, map[string]any{"room": m.RoomName}, nil); err != nil && !errors.Is(err, errGone) {
		return lkErr(err)
	}
	return nil
}
