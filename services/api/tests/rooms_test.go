package tests

import (
	"sync"
	"testing"
	"time"
)

func TestIntegrationRoomsBooking(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy)

	resp, body := a.do("POST", "/rooms/rooms", map[string]any{"name": "Phòng A", "capacity": 10})
	if resp.StatusCode != 200 {
		t.Fatalf("create room: %d %#v", resp.StatusCode, body)
	}
	room := dataMap(body)["id"].(string)
	start := time.Now().Add(24 * time.Hour).Truncate(time.Hour)
	slot := func(from, to time.Duration) map[string]any {
		return map[string]any{"title": "Họp", "start_time": start.Add(from), "end_time": start.Add(to)}
	}

	if resp, _ := a.do("POST", "/rooms/rooms/"+room+"/bookings", slot(0, time.Hour)); resp.StatusCode != 200 {
		t.Fatalf("first booking: %d", resp.StatusCode)
	}
	// Overlapping slots are refused; back-to-back slots are fine.
	if resp, _ := b.do("POST", "/rooms/rooms/"+room+"/bookings", slot(30*time.Minute, 90*time.Minute)); resp.StatusCode != 400 {
		t.Fatalf("overlap: %d, want 400", resp.StatusCode)
	}
	if resp, _ := b.do("POST", "/rooms/rooms/"+room+"/bookings", slot(time.Hour, 2*time.Hour)); resp.StatusCode != 200 {
		t.Fatalf("adjacent booking: %d, want 200", resp.StatusCode)
	}

	// Many people grabbing the same free slot at once: exactly one may win.
	var wg sync.WaitGroup
	wins := make(chan int, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			c := newClient(t, srv.URL)
			c.jar, c.ws = a.jar, a.ws // same logged-in user, separate requests
			if resp, _ := c.do("POST", "/rooms/rooms/"+room+"/bookings", slot(5*time.Hour, 6*time.Hour)); resp.StatusCode == 200 {
				wins <- 1
			}
		}()
	}
	wg.Wait()
	close(wins)
	n := 0
	for range wins {
		n++
	}
	if n != 1 {
		t.Fatalf("%d concurrent bookings of the same slot succeeded, want exactly 1", n)
	}
}

// A room that belongs to another workspace must not be bookable (or even visible) from here.
func TestIntegrationRoomsCrossTenant(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)

	other := newClient(t, srv.URL)
	registerAndLogin(t, other, "mallory@evil.io", "Mallory")
	_, body := other.do("POST", "/workspaces", map[string]any{"name": "Other Co", "slug": "other-co"})
	other.ws = dataMap(body)["id"].(string)
	_, body = other.do("POST", "/rooms/rooms", map[string]any{"name": "Phòng bí mật"})
	foreign := dataMap(body)["id"].(string)

	start := time.Now().Add(48 * time.Hour)
	resp, _ := a.do("POST", "/rooms/rooms/"+foreign+"/bookings", map[string]any{"title": "x", "start_time": start, "end_time": start.Add(time.Hour)})
	if resp.StatusCode == 200 {
		t.Fatal("booked a room that belongs to another workspace")
	}
	if resp, _ := a.do("GET", "/rooms/rooms/"+foreign, nil); resp.StatusCode != 404 {
		t.Fatalf("foreign room visible: %d, want 404", resp.StatusCode)
	}
}

// Invariant: every confirmed booking has a positive duration. A zero-length booking is an empty
// range, so the exclusion constraint can neither block it nor be blocked by it.
func TestIntegrationRoomsBookingPositiveDuration(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)
	_, body := a.do("POST", "/rooms/rooms", map[string]any{"name": "P", "capacity": 4})
	room := dataMap(body)["id"].(string)
	at := time.Now().Add(72 * time.Hour).Truncate(time.Hour)
	resp, body := a.do("POST", "/rooms/rooms/"+room+"/bookings", map[string]any{"title": "z", "start_time": at, "end_time": at})
	if resp.StatusCode == 200 {
		b := dataMap(body)
		s, _ := time.Parse(time.RFC3339Nano, b["start_time"].(string))
		e, _ := time.Parse(time.RFC3339Nano, b["end_time"].(string))
		if !e.After(s) {
			t.Fatalf("booking with non-positive duration accepted: %v -> %v", b["start_time"], b["end_time"])
		}
	}
}
