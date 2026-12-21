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
	"strings"
	"time"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

// Host controls and "who is inside" go through LiveKit's RoomService: Twirp JSON over HTTP,
// signed with a short admin token for the one room (no LiveKit SDK needed).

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
	Tracks   []lkTrack `json:"tracks"`
}

type ParticipantDTO struct {
	Identity string `json:"identity"`
	Name     string `json:"name"`
}

type RoomDTO struct {
	MeetingDTO
	IsHost       bool             `json:"is_host"`
	Participants []ParticipantDTO `json:"participants"`
}

// Room is the waiting screen's view: the meeting, whether the caller hosts it, who is inside.
func (s *Service) Room(ctx context.Context, meetingID string) (RoomDTO, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return RoomDTO{}, err
	}
	out := RoomDTO{MeetingDTO: toMeetingDTO(m), IsHost: s.isHost(ctx, m), Participants: []ParticipantDTO{}}
	var res struct {
		Participants []lkParticipant `json:"participants"`
	}
	if err := s.roomAPI(ctx, "ListParticipants", m.RoomName, map[string]any{"room": m.RoomName}, &res); err != nil {
		// The room does not exist until someone joins; an empty list is the right answer then.
		slog.DebugContext(ctx, "meetings: list participants", "meeting", m.ID, "err", err)
		return out, nil
	}
	for _, p := range res.Participants {
		out.Participants = append(out.Participants, ParticipantDTO{Identity: p.Identity, Name: p.Name})
	}
	return out, nil
}

func (s *Service) isHost(ctx context.Context, m Meeting) bool {
	return m.CreatedBy == reqctx.UserID(ctx) || ownership.RequireAdmin(ctx) == nil
}

func (s *Service) hostMeeting(ctx context.Context, meetingID string) (Meeting, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return Meeting{}, err
	}
	if !s.isHost(ctx, m) {
		return Meeting{}, apperr.Forbidden.WithMessage("Chỉ người chủ trì mới làm được việc này")
	}
	return m, nil
}

func lkErr(err error) error {
	if errors.Is(err, errNoVideo) {
		return err
	}
	return apperr.New(http.StatusBadGateway, "VIDEO_SERVER", "Máy chủ họp video không phản hồi").WithCause(err)
}

// Mute turns off every microphone the participant is publishing. They can turn it back on.
func (s *Service) Mute(ctx context.Context, meetingID, identity string) error {
	m, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return err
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

// Remove sends one participant out of the room. Their invite stands, so they may come back.
func (s *Service) Remove(ctx context.Context, meetingID, identity string) error {
	m, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return err
	}
	if err := s.roomAPI(ctx, "RemoveParticipant", m.RoomName, map[string]any{"room": m.RoomName, "identity": identity}, nil); err != nil {
		return lkErr(err)
	}
	return nil
}

// End closes the room for everyone. The next join opens it afresh (recurring meetings reuse it).
func (s *Service) End(ctx context.Context, meetingID string) error {
	m, err := s.hostMeeting(ctx, meetingID)
	if err != nil {
		return err
	}
	if err := s.roomAPI(ctx, "DeleteRoom", m.RoomName, map[string]any{"room": m.RoomName}, nil); err != nil {
		return lkErr(err)
	}
	return nil
}
