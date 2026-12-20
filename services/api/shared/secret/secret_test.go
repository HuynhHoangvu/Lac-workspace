package secret

import "testing"

func TestHashPasswordRoundTrip(t *testing.T) {
	enc, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatalf("hash: %v", err)
	}
	ok, err := VerifyPassword("correct horse battery staple", enc)
	if err != nil || !ok {
		t.Fatalf("verify match: ok=%v err=%v", ok, err)
	}
	ok, err = VerifyPassword("wrong password", enc)
	if err != nil {
		t.Fatalf("verify mismatch err: %v", err)
	}
	if ok {
		t.Fatal("verify accepted a wrong password")
	}
}

func TestVerifyPasswordRejectsGarbage(t *testing.T) {
	if _, err := VerifyPassword("x", "not-a-phc-string"); err == nil {
		t.Fatal("expected error for malformed hash")
	}
}

func TestHashIsDeterministic(t *testing.T) {
	a1, a2 := Hash("abc"), Hash("abc")
	if a1 != a2 {
		t.Fatal("Hash must be stable")
	}
	if a1 == Hash("abd") {
		t.Fatal("Hash must differ for different input")
	}
}

func TestNewTokenIsUnique(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 1000; i++ {
		tok := NewToken()
		if seen[tok] {
			t.Fatal("duplicate token")
		}
		seen[tok] = true
	}
}
