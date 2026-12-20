package safehttp

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestBlockedAddresses(t *testing.T) {
	for ip, want := range map[string]bool{
		"127.0.0.1": true, "::1": true, "10.0.0.5": true, "172.16.3.4": true, "192.168.1.1": true,
		"169.254.169.254": true, "fd12::1": true, "fe80::1": true, "0.0.0.0": true, "100.64.0.1": true,
		"::ffff:127.0.0.1": true, "224.0.0.1": true,
		"8.8.8.8": false, "1.1.1.1": false, "2606:4700:4700::1111": false,
	} {
		if got := Blocked(net.ParseIP(ip)); got != want {
			t.Errorf("Blocked(%s) = %v, want %v", ip, got, want)
		}
	}
}

func TestClientRefusesLoopbackUnlessAllowed(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }))
	defer srv.Close()

	t.Setenv(AllowPrivateEnv, "")
	if _, err := Client(2 * time.Second).Get(srv.URL); err == nil || !strings.Contains(err.Error(), "not allowed") {
		t.Fatalf("a request to loopback must be refused, got err=%v", err)
	}
	// a redirect from a public-looking host to loopback is also dialled through the guard
	t.Setenv(AllowPrivateEnv, "true")
	resp, err := Client(2 * time.Second).Get(srv.URL)
	if err != nil {
		t.Fatalf("with the dev switch on the request must pass: %v", err)
	}
	_ = resp.Body.Close()
}
