package notifications

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

// Service owns the bell, announcements and delivery to devices.
type Service struct {
	store *store
	live  func(ctx context.Context, tenantID string, userIDs []string)
	vapid VAPID
}

// VAPID keys sign Web Push messages; push is off while either key is empty.
type VAPID struct{ PublicKey, PrivateKey, Subject string }

func (v VAPID) enabled() bool { return v.PublicKey != "" && v.PrivateKey != "" }

// delivery is one bell entry that was just created or moved to the top.
type delivery struct {
	UserID string
	Title  string
	Body   string
	Link   string
	Tag    string
	Urgent bool
	Quiet  bool
	// Approve is an approval request the person can grant from the notification itself.
	Approve string
}

// PushKey is what a browser needs to subscribe; empty when push is off.
func (s *Service) PushKey() string { return s.vapid.PublicKey }

// deliver tells open apps to refresh the bell at once and sends Web Push to the
// recipients' devices. Neither may fail the write that already happened.
func (s *Service) deliver(ctx context.Context, tenantID string, ds []delivery) {
	if len(ds) == 0 {
		return
	}
	if s.live != nil {
		ids := make([]string, len(ds))
		for i, d := range ds {
			ids[i] = d.UserID
		}
		s.live(ctx, tenantID, ids)
	}
	if !s.vapid.enabled() {
		return
	}
	go s.push(context.WithoutCancel(ctx), tenantID, ds)
}

// quietHours is 21:00 to 07:00 in Vietnam: only urgent notes reach the phone then.
func quietHours(t time.Time) bool {
	h := t.In(vnZone).Hour()
	return h >= 21 || h < 7
}

var vnZone = time.FixedZone("ICT", 7*3600)

func (s *Service) push(ctx context.Context, tenantID string, ds []delivery) {
	quiet := quietHours(time.Now())
	for _, d := range ds {
		if d.Quiet || (quiet && !d.Urgent) {
			continue
		}
		devices, err := s.store.webPushDevices(ctx, tenantID, d.UserID)
		if err != nil {
			slog.ErrorContext(ctx, "push: devices", "err", err)
			continue
		}
		payload, _ := json.Marshal(map[string]string{"title": d.Title, "body": short(d.Body), "link": d.Link, "tag": d.Tag, "approve": d.Approve, "workspace": tenantID})
		for _, dev := range devices {
			var sub webpush.Subscription
			if json.Unmarshal([]byte(dev.token), &sub) != nil {
				continue
			}
			resp, err := webpush.SendNotificationWithContext(ctx, payload, &sub, &webpush.Options{
				Subscriber: s.vapid.Subject, VAPIDPublicKey: s.vapid.PublicKey, VAPIDPrivateKey: s.vapid.PrivateKey,
				TTL: 3600, Urgency: webpush.UrgencyHigh,
			})
			if err != nil {
				slog.WarnContext(ctx, "push: send", "err", err)
				continue
			}
			_ = resp.Body.Close()
			// The browser dropped this subscription: stop sending to it.
			if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
				_ = s.store.dropDevice(ctx, dev.id)
			}
		}
	}
}
