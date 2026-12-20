package totp

import (
	"strings"
	"testing"
	"time"
)

// RFC 6238 appendix B, SHA-1, secret "12345678901234567890"; the RFC lists 8 digits, we use the last 6.
func TestRFC6238Vectors(t *testing.T) {
	secret := b32.EncodeToString([]byte("12345678901234567890"))
	for ts, want := range map[int64]string{59: "287082", 1111111109: "081804", 1234567890: "005924", 2000000000: "279037"} {
		got, err := codeAt(secret, ts/period)
		if err != nil || got != want {
			t.Fatalf("t=%d: got %s (%v), want %s", ts, got, err, want)
		}
	}
}

func TestVerifyWindowAndRejects(t *testing.T) {
	secret, err := NewSecret()
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1_700_000_000, 0)
	cur, _ := codeAt(secret, now.Unix()/period)
	if step, ok := Verify(secret, cur, now); !ok || step != now.Unix()/period {
		t.Fatalf("current code rejected (step %d ok %v)", step, ok)
	}
	prev, _ := codeAt(secret, now.Unix()/period-1)
	if _, ok := Verify(secret, prev, now); !ok {
		t.Fatal("previous step should be accepted (clock skew)")
	}
	old, _ := codeAt(secret, now.Unix()/period-5)
	if _, ok := Verify(secret, old, now); ok {
		t.Fatal("code 5 steps old must be rejected")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef"} {
		if _, ok := Verify(secret, bad, now); ok {
			t.Fatalf("%q accepted", bad)
		}
	}
	if _, ok := Verify(secret, strings.Join([]string{cur[:3], cur[3:]}, " "), now); !ok {
		t.Fatal("spaces in the code should be tolerated")
	}
}

func TestBoxRoundTrip(t *testing.T) {
	if b, err := NewBox(""); b != nil || err != nil {
		t.Fatal("empty key must disable 2FA without error")
	}
	if _, err := NewBox("abcd"); err == nil {
		t.Fatal("short key must be rejected")
	}
	b, err := NewBox(strings.Repeat("ab", 32))
	if err != nil {
		t.Fatal(err)
	}
	s1, _ := b.Seal("JBSWY3DPEHPK3PXP")
	s2, _ := b.Seal("JBSWY3DPEHPK3PXP")
	if s1 == s2 {
		t.Fatal("nonce must differ per seal")
	}
	if got, err := b.Open(s1); err != nil || got != "JBSWY3DPEHPK3PXP" {
		t.Fatalf("open: %q %v", got, err)
	}
	if _, err := b.Open(s1[:len(s1)-2] + "00"); err == nil {
		t.Fatal("tampered ciphertext must fail")
	}
}
