// Package totp implements RFC 6238 time-based one-time passwords (SHA-1, 6 digits, 30 s) and
// AES-GCM sealing of the shared secret at rest. Standard library only.
package totp

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1" //nolint:gosec // SHA-1 is what RFC 6238 authenticator apps expect
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const period = 30

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewSecret returns a random 160-bit secret, base32 encoded (the form authenticator apps import).
func NewSecret() (string, error) {
	b := make([]byte, 20)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return b32.EncodeToString(b), nil
}

func codeAt(secret string, step int64) (string, error) {
	key, err := b32.DecodeString(strings.ToUpper(strings.ReplaceAll(secret, " ", "")))
	if err != nil {
		return "", err
	}
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	mac.Write(msg[:])
	sum := mac.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	n := (binary.BigEndian.Uint32(sum[off:off+4]) & 0x7fffffff) % 1_000_000
	return fmt.Sprintf("%06d", n), nil
}

// Code returns the code for the 30 s step containing t (used by tests and tooling).
func Code(secret string, t time.Time) (string, error) { return codeAt(secret, t.Unix()/period) }

// Verify checks input against the codes for the previous, current and next 30 s step (clock
// skew). It returns the matching step so callers can refuse to accept the same step twice.
func Verify(secret, input string, now time.Time) (step int64, ok bool) {
	input = strings.ReplaceAll(strings.TrimSpace(input), " ", "")
	if len(input) != 6 {
		return 0, false
	}
	cur := now.Unix() / period
	for _, s := range []int64{cur - 1, cur, cur + 1} {
		want, err := codeAt(secret, s)
		if err != nil {
			return 0, false
		}
		if subtle.ConstantTimeCompare([]byte(want), []byte(input)) == 1 {
			return s, true
		}
	}
	return 0, false
}

// URL is the otpauth:// link a QR code should encode.
func URL(issuer, account, secret string) string {
	return fmt.Sprintf("otpauth://totp/%s:%s?secret=%s&issuer=%s&algorithm=SHA1&digits=6&period=%d",
		url.PathEscape(issuer), url.PathEscape(account), secret, url.QueryEscape(issuer), period)
}

// Box seals secrets with AES-256-GCM so a database leak alone does not reveal them.
type Box struct{ gcm cipher.AEAD }

// NewBox takes a 64-character hex key (32 bytes). An empty key returns (nil, nil): 2FA disabled.
func NewBox(hexKey string) (*Box, error) {
	if hexKey == "" {
		return nil, nil
	}
	key, err := hex.DecodeString(hexKey)
	if err != nil || len(key) != 32 {
		return nil, errors.New("TOTP_ENC_KEY must be 64 hex characters (32 bytes)")
	}
	blk, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	return &Box{gcm: g}, nil
}

func (b *Box) Seal(plain string) (string, error) {
	nonce := make([]byte, b.gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	return hex.EncodeToString(b.gcm.Seal(nonce, nonce, []byte(plain), nil)), nil
}

func (b *Box) Open(sealed string) (string, error) {
	raw, err := hex.DecodeString(sealed)
	if err != nil || len(raw) < b.gcm.NonceSize() {
		return "", errors.New("totp: bad ciphertext")
	}
	n := b.gcm.NonceSize()
	out, err := b.gcm.Open(nil, raw[:n], raw[n:], nil)
	return string(out), err
}
