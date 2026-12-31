package meetings

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/reqctx"
)

// Built-in video, used when the server has no LiveKit keys: browsers send picture and sound straight
// to each other (WebRTC). The API only keeps the list of who is inside and passes the opening
// messages between two people of that list. Every browser accepts media only from people on the
// list, and only what their rights allow, so a removed or silenced person is cut off by the others.

// maxPeers: everyone uploads to everyone else, so a home connection carries about this many.
const maxPeers = 6

var errFull = apperr.Conflict.WithMessage(fmt.Sprintf("Phòng đã đủ %d người. Chờ có người rời phòng rồi vào lại.", maxPeers))

// defaultICE only tells a browser its own public address; no media passes through it.
const defaultICE = `[{"urls":"stun:stun.l.google.com:19302"},{"urls":"stun:stun.cloudflare.com:3478"}]`

func (s *Service) builtIn() bool { return s.apiKey == "" || s.apiSecret == "" }

type PeerDTO struct {
	Identity string `json:"identity"`
	Name     string `json:"name"`
	Session  string `json:"session"`
	CanSpeak bool   `json:"can_speak"`
	CanShare bool   `json:"can_share"`
}

type AliveDTO struct {
	Gone  string    `json:"gone"`  // why the caller is out: "" | removed | ended | replaced (joined from another tab)
	Peers []PeerDTO `json:"peers"` // everyone inside, the caller too
}

// enterPeer puts the caller in the list. Joining again from another tab replaces the first one.
func (s *Service) enterPeer(ctx context.Context, m Meeting, me, name string) (TokenDTO, error) {
	inside, err := s.store.inside(ctx, m)
	if err != nil {
		return TokenDTO{}, apperr.Internal.WithCause(err)
	}
	others := 0
	for _, p := range inside {
		if p.Identity != me {
			others++
		}
	}
	// shortcut: two people joining at the same instant can both take the last place, fine for a soft limit.
	if others >= maxPeers {
		return TokenDTO{}, errFull
	}
	session := id.New()
	if err := s.store.setSession(ctx, m, me, session); err != nil {
		return TokenDTO{}, apperr.Internal.WithCause(err)
	}
	s.changed(ctx, m)
	return TokenDTO{Token: session, RoomName: m.RoomName, Identity: me, Name: name, BuiltIn: true, ICEServers: s.ice}, nil
}

// Alive keeps the caller in the room and answers with who else is there and what each may send.
func (s *Service) Alive(ctx context.Context, meetingID, session string) (AliveDTO, error) {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return AliveDTO{}, err
	}
	gone, err := s.store.alive(ctx, m, reqctx.UserID(ctx), session)
	if err != nil {
		return AliveDTO{}, apperr.Internal.WithCause(err)
	}
	out := AliveDTO{Gone: gone, Peers: []PeerDTO{}}
	if gone != "" {
		return out, nil
	}
	inside, err := s.store.inside(ctx, m)
	if err != nil {
		return AliveDTO{}, apperr.Internal.WithCause(err)
	}
	ids := make([]string, 0, len(inside))
	for _, p := range inside {
		ids = append(ids, p.Identity)
	}
	ps, err := s.store.people(ctx, m, ids)
	if err != nil {
		return AliveDTO{}, apperr.Internal.WithCause(err)
	}
	for _, p := range inside {
		r := rightsOf(m, p.Identity, ps[p.Identity])
		out.Peers = append(out.Peers, PeerDTO{Identity: p.Identity, Name: p.Name, Session: p.Session, CanSpeak: r.Speak, CanShare: r.Share})
	}
	return out, nil
}

// Leave takes the caller's tab out of the room.
func (s *Service) Leave(ctx context.Context, meetingID, session string) error {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return err
	}
	if err := s.store.clearSession(ctx, m, reqctx.UserID(ctx), session); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.changed(ctx, m)
	return nil
}

// SignalIn is one opening message between two browsers: an offer or an answer.
type SignalIn struct {
	Session   string `json:"session" validate:"required,max=64"`
	To        string `json:"to" validate:"required,max=64"`
	ToSession string `json:"to_session" validate:"required,max=64"`
	Kind      string `json:"kind" validate:"oneof=offer answer"`
	N         int    `json:"n"` // which offer this is or answers
	SDP       string `json:"sdp" validate:"required,max=60000"`
}

// Signal passes the message on, only between two people who are both in this room now.
func (s *Service) Signal(ctx context.Context, meetingID string, in SignalIn) error {
	m, err := s.assertAccess(ctx, meetingID)
	if err != nil {
		return err
	}
	inside, err := s.store.inside(ctx, m)
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	me, from, to := reqctx.UserID(ctx), false, false
	for _, p := range inside {
		from = from || p.Identity == me && p.Session == in.Session
		to = to || p.Identity == in.To && p.Session == in.ToSession
	}
	if !from || !to {
		return apperr.NotFound
	}
	s.push(ctx, m, in.To, map[string]any{"kind": in.Kind, "from": me, "from_session": in.Session,
		"to_session": in.ToSession, "n": in.N, "sdp": in.SDP})
	return nil
}

func (s *Service) push(ctx context.Context, m Meeting, to string, data map[string]any) {
	if s.signal == nil {
		return
	}
	data["meeting_id"] = m.ID
	s.signal(ctx, m.TenantID, to, data)
}

// iceServers reads the optional ICE_SERVERS setting: a JSON list in the browser's RTCIceServer form.
// Add a TURN server there for people whose network blocks direct connections.
func iceServers(raw string) json.RawMessage {
	if !json.Valid([]byte(raw)) {
		raw = defaultICE
	}
	return json.RawMessage(raw)
}

// ── storage ──

// inside lists the tabs that gave a sign of life lately, in a fixed order.
func (s *store) inside(ctx context.Context, m Meeting) ([]lkParticipant, error) {
	rows, err := s.db.Query(ctx, `SELECT p.user_id, `+labelSQL+`, p.session
		FROM meeting_people p JOIN users u ON u.id = p.user_id
		JOIN memberships ms ON ms.tenant_id = $1 AND ms.user_id = p.user_id AND ms.status = 'active'
		WHERE p.tenant_id = $1 AND p.meeting_id = $2 AND p.session IS NOT NULL AND p.seen_at > now() - interval '15 seconds'
		ORDER BY p.user_id`, m.TenantID, m.ID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (lkParticipant, error) {
		var p lkParticipant
		err := r.Scan(&p.Identity, &p.Name, &p.Session)
		return p, err
	})
}

// setSession marks an admitted person as inside; enter has just checked the door.
func (s *store) setSession(ctx context.Context, m Meeting, userID, session string) error {
	_, err := s.db.Exec(ctx, `UPDATE meeting_people SET session = $3, seen_at = now() WHERE meeting_id = $1 AND user_id = $2`, m.ID, userID, session)
	return err
}

// clearSession takes people out: one tab, one person (session ""), or everyone (userID "" too).
func (s *store) clearSession(ctx context.Context, m Meeting, userID, session string) error {
	_, err := s.db.Exec(ctx, `UPDATE meeting_people SET session = NULL
		WHERE meeting_id = $1 AND ($2 = '' OR user_id = $2) AND ($3 = '' OR session = $3)`, m.ID, userID, session)
	return err
}

// alive notes a sign of life, or says why this tab is no longer in the room.
func (s *store) alive(ctx context.Context, m Meeting, userID, session string) (string, error) {
	tag, err := s.db.Exec(ctx, `UPDATE meeting_people SET seen_at = now()
		WHERE meeting_id = $1 AND user_id = $2 AND session = $3 AND door = 'admitted'`, m.ID, userID, session)
	if err != nil || tag.RowsAffected() > 0 {
		return "", err
	}
	var gone string
	err = s.db.QueryRow(ctx, `SELECT CASE WHEN door = 'removed' THEN 'removed' WHEN session IS NOT NULL AND session <> $3 THEN 'replaced' ELSE 'ended' END
		FROM meeting_people WHERE meeting_id = $1 AND user_id = $2`, m.ID, userID, session).Scan(&gone)
	if errors.Is(err, pgx.ErrNoRows) {
		return "ended", nil
	}
	return gone, err
}
