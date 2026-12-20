package meetings

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"
)

// mintLiveKitJWT hand-constructs a LiveKit access token JWT (HS256) per the
// documented claims: https://docs.livekit.io/realtime/concepts/authentication/
// video grant: { room, roomJoin, canPublish, canSubscribe }.
//
// We avoid a new module dependency (no LiveKit Go SDK is in go.sum) and build
// the standard three-part JWT by hand instead.
func mintLiveKitJWT(apiKey, apiSecret, room, identity, name string, ttl time.Duration) (string, error) {
	now := time.Now()
	header := map[string]any{"alg": "HS256", "typ": "JWT"}
	claims := map[string]any{
		"iss":  apiKey,
		"sub":  identity,
		"nbf":  now.Unix(),
		"exp":  now.Add(ttl).Unix(),
		"jti":  identity + "-" + room,
		"name": name,
		"video": map[string]any{
			"room":           room,
			"roomJoin":       true,
			"canPublish":     true,
			"canSubscribe":   true,
			"canPublishData": true,
		},
	}

	headerB64, err := b64url(header)
	if err != nil {
		return "", err
	}
	claimsB64, err := b64url(claims)
	if err != nil {
		return "", err
	}
	signingInput := headerB64 + "." + claimsB64
	mac := hmac.New(sha256.New, []byte(apiSecret))
	mac.Write([]byte(signingInput))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return signingInput + "." + sig, nil
}

func b64url(v map[string]any) (string, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return strings.TrimRight(base64.URLEncoding.EncodeToString(b), "="), nil
}
