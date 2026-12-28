package tests

import (
	"sync"
	"testing"
)

// The OKR page opens with several requests at once; the starter data must still appear once.
func TestIntegrationStarterDataSeededOnce(t *testing.T) {
	srv, spy, _ := setup(t)
	alice, _, _, _, _ := seedWorkspace(t, srv, spy)
	var wg sync.WaitGroup
	for range 4 {
		for _, p := range []string{"/okr/cycles", "/okr/tree", "/meegle/projects", "/slides/decks", "/forms", "/approval/definitions"} {
			wg.Add(1)
			go func() { defer wg.Done(); alice.do("GET", p, nil) }()
		}
	}
	wg.Wait()
	for p, n := range map[string]int{"/okr/cycles": 1, "/meegle/projects": 1, "/slides/decks": 1} {
		list, _ := want(t, alice, 200, "GET", p, nil)["data"].([]any)
		if len(list) != n {
			t.Errorf("%s has %d starter rows, want %d", p, len(list), n)
		}
	}
}
