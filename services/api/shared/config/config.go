// Package config loads runtime configuration from the environment and fails
// fast when a required value is missing.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env               string
	Addr              string
	APIBaseURL        string
	WebBaseURL        string
	SessionCookieName string
	SessionTTL        time.Duration
	CookieSecure      bool

	DatabaseURL string
	RedisAddr   string
	RedisPass   string

	MailTransport string
	MailFrom      string
	SMTPHost      string
	SMTPPort      string
	SMTPUsername  string
	SMTPPassword  string

	// Cloudflare Turnstile, off while either is empty.
	TurnstileSiteKey   string
	TurnstileSecretKey string

	RealtimeSidecarURL string // ws URL browsers use to reach the hocuspocus sidecar

	GoogleOAuth   OAuthConfig
	FacebookOAuth OAuthConfig

	Storage StorageConfig
}

// OAuthConfig is empty when the provider is not configured; handlers then
// return 501 instead of starting a flow.
type OAuthConfig struct {
	ClientID     string
	ClientSecret string
}

func (o OAuthConfig) Enabled() bool { return o.ClientID != "" && o.ClientSecret != "" }

type StorageConfig struct {
	Endpoint       string
	PublicEndpoint string
	Region         string
	Bucket         string
	AccessKey      string
	SecretKey      string
	UseSSL         bool
}

// Load reads configuration from the process environment.
func Load() (Config, error) {
	var missing []string
	req := func(key string) string {
		v := os.Getenv(key)
		if v == "" {
			missing = append(missing, key)
		}
		return v
	}
	opt := func(key, def string) string {
		if v := os.Getenv(key); v != "" {
			return v
		}
		return def
	}

	ttlHours, _ := strconv.Atoi(opt("SESSION_TTL_HOURS", "720"))

	cfg := Config{
		Env:               opt("API_ENV", "development"),
		Addr:              opt("API_ADDR", ":8080"),
		APIBaseURL:        opt("API_BASE_URL", "http://localhost:8080"),
		WebBaseURL:        opt("WEB_BASE_URL", "http://localhost:5173"),
		SessionCookieName: opt("SESSION_COOKIE_NAME", "lark_session"),
		SessionTTL:        time.Duration(ttlHours) * time.Hour,
		CookieSecure:      opt("COOKIE_SECURE", "false") == "true",

		DatabaseURL: req("DATABASE_URL"),
		RedisAddr:   opt("REDIS_ADDR", "localhost:6379"),
		RedisPass:   os.Getenv("REDIS_PASSWORD"),

		MailTransport: opt("MAIL_TRANSPORT", "log"),
		MailFrom:      opt("MAIL_FROM", "no-reply@lark.local"),
		SMTPPort:      opt("SMTP_PORT", "587"),
		SMTPUsername:  os.Getenv("SMTP_USERNAME"),
		SMTPPassword:  os.Getenv("SMTP_PASSWORD"),

		TurnstileSiteKey:   os.Getenv("TURNSTILE_SITE_KEY"),
		TurnstileSecretKey: os.Getenv("TURNSTILE_SECRET_KEY"),

		RealtimeSidecarURL: opt("REALTIME_SIDECAR_URL", "ws://localhost:1234"),

		GoogleOAuth: OAuthConfig{
			ClientID:     os.Getenv("GOOGLE_OAUTH_CLIENT_ID"),
			ClientSecret: os.Getenv("GOOGLE_OAUTH_CLIENT_SECRET"),
		},
		FacebookOAuth: OAuthConfig{
			ClientID:     os.Getenv("FACEBOOK_OAUTH_CLIENT_ID"),
			ClientSecret: os.Getenv("FACEBOOK_OAUTH_CLIENT_SECRET"),
		},

		Storage: StorageConfig{
			Endpoint:       req("STORAGE_ENDPOINT"),
			PublicEndpoint: opt("STORAGE_PUBLIC_ENDPOINT", os.Getenv("STORAGE_ENDPOINT")),
			Region:         opt("STORAGE_REGION", "us-east-1"),
			Bucket:         req("STORAGE_BUCKET"),
			AccessKey:      req("STORAGE_ACCESS_KEY"),
			SecretKey:      req("STORAGE_SECRET_KEY"),
			UseSSL:         opt("STORAGE_USE_SSL", "false") == "true",
		},
	}

	if cfg.MailTransport == "smtp" {
		cfg.SMTPHost = req("SMTP_HOST")
	}

	if len(missing) > 0 {
		return Config{}, fmt.Errorf("missing required env vars: %s", strings.Join(missing, ", "))
	}
	return cfg, nil
}

func (c Config) IsProd() bool { return c.Env == "production" }
