// Package app assembles the HTTP handler from infrastructure and feature
// modules. Kept separate from cmd/api so tests can build the same router.
package app

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/lark-platform/api/infrastructure/storage"
	"github.com/lark-platform/api/internal"
	"github.com/lark-platform/api/internal/admin"
	"github.com/lark-platform/api/internal/approval"
	"github.com/lark-platform/api/internal/archives"
	"github.com/lark-platform/api/internal/attendance"
	"github.com/lark-platform/api/internal/authz"
	"github.com/lark-platform/api/internal/automation"
	"github.com/lark-platform/api/internal/base"
	"github.com/lark-platform/api/internal/billing"
	"github.com/lark-platform/api/internal/calendar"
	"github.com/lark-platform/api/internal/chat"
	"github.com/lark-platform/api/internal/copilot"
	"github.com/lark-platform/api/internal/crm"
	"github.com/lark-platform/api/internal/doclib"
	"github.com/lark-platform/api/internal/docs"
	"github.com/lark-platform/api/internal/files"
	"github.com/lark-platform/api/internal/forms"
	"github.com/lark-platform/api/internal/iam"
	"github.com/lark-platform/api/internal/meegle"
	"github.com/lark-platform/api/internal/meetings"
	"github.com/lark-platform/api/internal/minutes"
	"github.com/lark-platform/api/internal/notifications"
	"github.com/lark-platform/api/internal/okr"
	"github.com/lark-platform/api/internal/platform"
	"github.com/lark-platform/api/internal/rooms"
	"github.com/lark-platform/api/internal/slides"
	"github.com/lark-platform/api/internal/system"
	"github.com/lark-platform/api/internal/workspace"
	"github.com/lark-platform/api/shared/audit"
	"github.com/lark-platform/api/shared/config"
	"github.com/lark-platform/api/shared/events"
	"github.com/lark-platform/api/shared/httpx"
	"github.com/lark-platform/api/shared/kv"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/observe"
	"github.com/lark-platform/api/shared/ratelimit"
)

// Deps are the infrastructure handles the app is built on.
type Deps struct {
	Config  config.Config
	DB      *pgxpool.Pool
	Redis   *redis.Client
	Storage storage.Storage
	Mail    mail.Sender // optional; defaults to the log transport
	LLM     copilot.LLM // optional; tests inject a fake, production builds one from ANTHROPIC_API_KEY
}

// New wires middleware, shared services and every feature module, and returns
// the root HTTP handler. Background workers (the chat hub) run until ctx is
// cancelled.
func New(ctx context.Context, d Deps) http.Handler {
	cfg := d.Config
	if d.Mail == nil {
		d.Mail = mail.LogSender{From: cfg.MailFrom, HideBody: cfg.IsProd()}
		if cfg.MailTransport == "smtp" {
			d.Mail = mail.SMTPSender{
				Host: cfg.SMTPHost, Port: cfg.SMTPPort,
				Username: cfg.SMTPUsername, Password: cfg.SMTPPassword, From: cfg.MailFrom,
			}
		}
	}

	limiter := ratelimit.New(d.Redis)
	auditor := audit.New(d.DB)
	bus := events.NewBus()
	bus.SetOutbox(d.DB)
	go bus.RunOutbox(ctx)
	bus.Subscribe(func(_ context.Context, e events.Event) {
		slog.Info("event", "type", e.Type, "tenant", e.TenantID)
	})

	oauth := iam.NewOAuth(
		cfg.GoogleOAuth.ClientID, cfg.GoogleOAuth.ClientSecret,
		cfg.FacebookOAuth.ClientID, cfg.FacebookOAuth.ClientSecret,
		cfg.APIBaseURL, cfg.WebBaseURL,
		kv.New(d.Redis, "oauth:state:"),
	)
	iamSvc := iam.New(iam.Deps{
		DB: d.DB, Mail: d.Mail, Limiter: limiter, Audit: auditor, OAuth: oauth,
		Captcha:    iam.Turnstile{SiteKey: cfg.TurnstileSiteKey, SecretKey: cfg.TurnstileSecretKey},
		OTPTickets: kv.New(d.Redis, "oauth:otp:"),
		SessionTTL: cfg.SessionTTL, WebBaseURL: cfg.WebBaseURL,
		Demo: os.Getenv("DEMO_SEED") == "true",
	})
	adminSvc := admin.New(admin.Deps{DB: d.DB, Audit: auditor, Mail: d.Mail, WebBaseURL: cfg.WebBaseURL})
	wsSvc := workspace.New(workspace.Deps{
		DB: d.DB, Directory: iamSvc, Mail: d.Mail, Audit: auditor, WebBaseURL: cfg.WebBaseURL,
		Policy: adminSvc,
		SetProducts: func(ctx context.Context, products map[string]bool) error {
			_, err := adminSvc.UpdateProducts(ctx, products)
			return err
		},
	})
	filesSvc := files.New(files.Deps{DB: d.DB, Storage: d.Storage})
	chatSvc := chat.New(chat.Deps{
		DB: d.DB, Redis: d.Redis, Bus: bus,
		WorkspaceMembers: wsSvc, Files: filesSvc, Rules: adminSvc, WebBaseURL: cfg.WebBaseURL,
	})
	go chatSvc.Hub().Run(ctx)
	docsSvc := docs.New(docs.Deps{DB: d.DB, Redis: d.Redis, Bus: bus, SidecarURL: cfg.RealtimeSidecarURL})
	meetingsSvc := meetings.New(meetings.Deps{
		DB: d.DB, Live: chatSvc.Hub().Changed, Signal: chatSvc.Hub().Signal, ICEServers: os.Getenv("ICE_SERVERS"),
		LiveKitURL:       os.Getenv("LIVEKIT_PUBLIC_URL"),
		LiveKitAPIURL:    os.Getenv("LIVEKIT_URL"),
		LiveKitAPIKey:    os.Getenv("LIVEKIT_API_KEY"),
		LiveKitAPISecret: os.Getenv("LIVEKIT_API_SECRET"),
	})
	baseSvc := base.New(d.DB, bus)
	platformSvc := platform.New(platform.Deps{DB: d.DB, Users: iamSvc, Members: wsSvc})
	bus.Subscribe(platformSvc.EventHandler())
	go platformSvc.RunDispatcher(ctx)

	actions := automationActions{chat: chatSvc, base: baseSvc, docs: docsSvc, members: wsSvc, mail: d.Mail}
	automationSvc := automation.New(automation.Deps{
		DB:      d.DB,
		Actions: actions,
		Live:    chatSvc.Hub().Changed,
	})
	bus.Subscribe(automationSvc.EventHandler())
	go automationSvc.RunSchedules(ctx)
	notificationsSvc := notifications.New(notifications.Deps{
		DB: d.DB, Live: chatSvc.Hub().NotifyUsers,
		VAPID: notifications.VAPID{
			PublicKey: os.Getenv("VAPID_PUBLIC_KEY"), PrivateKey: os.Getenv("VAPID_PRIVATE_KEY"),
			Subject: os.Getenv("VAPID_SUBJECT"),
		},
	})
	bus.Subscribe(notificationsSvc.EventHandler())
	calendarSvc := calendar.New(calendar.Deps{
		DB: d.DB, Members: wsSvc, Meetings: calendarMeetings{meetingsSvc},
		Notifier: calendarNotifier{notificationsSvc}, Bus: bus, Live: chatSvc.Hub().Changed,
	})
	go calendarSvc.RunReminders(ctx, 30*time.Second)
	meetingsSvc.OnJoin(calendarSvc.MeetingStarted)
	crmSvc := crm.New(crm.Deps{
		DB: d.DB, Audit: auditor, Bus: bus, Files: filesSvc, Notifier: crmNotifier{notificationsSvc},
		Calendar: crmCalendar{calendarSvc}, Live: chatSvc.Hub().Changed,
	})
	go crmSvc.Run(ctx, time.Minute)
	adminSvc.OnLeave(crmSvc.HoldsCustomers)
	wsSvc.OnLeave(crmSvc.HoldsCustomers)
	attendanceSvc := attendance.New(attendance.Deps{
		DB: d.DB, Files: filesSvc, Notifier: attendanceNotifier{notificationsSvc}, Live: chatSvc.Hub().Changed,
		WebBaseURL: cfg.WebBaseURL,
	})
	go attendanceSvc.RunReminders(ctx, 5*time.Minute)
	approvalSvc := approval.New(approval.Deps{DB: d.DB, Notifier: approvalNotifier{notificationsSvc}, Live: chatSvc.Hub().Changed, Bus: bus})
	go approvalSvc.RunSLA(ctx, 10*time.Minute)
	formsSvc := forms.New(forms.Deps{DB: d.DB, Notifier: formsNotifier{notificationsSvc}, Tables: formsTables{actions}, Bus: bus})
	minutesSvc := minutes.New(minutes.Deps{DB: d.DB})
	okrSvc := okr.New(okr.Deps{DB: d.DB, Notifier: okrNotifier{notificationsSvc}})
	go okrSvc.RunReminders(ctx, time.Hour)
	slidesSvc := slides.New(slides.Deps{DB: d.DB})
	meegleSvc := meegle.New(meegle.Deps{DB: d.DB, Notifier: meegleNotifier{notificationsSvc}, Live: chatSvc.Hub().Changed})
	roomsSvc := rooms.New(rooms.Deps{DB: d.DB})
	archivesSvc := archives.New(archives.Deps{DB: d.DB})
	copilotSvc := copilot.New(copilot.Deps{Docs: docsSvc, Limiter: limiter, Audit: auditor, LLM: d.LLM})
	billingSvc := billing.New(billing.Deps{DB: d.DB})

	authMW := &authz.Middleware{
		CookieName: cfg.SessionCookieName,
		Sessions:   iamSvc,
		Members:    wsSvc,
		Bearer:     platformSvc,
		UserBearer: iamSvc,
	}
	checker := authz.NewChecker(d.DB)

	r := chi.NewRouter()
	r.Use(httpx.RequestID, observe.Middleware, httpx.Recover, httpx.ClientIP, httpx.AccessLog, securityHeaders, limitBody(maxRequestBody))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{cfg.WebBaseURL},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Content-Type", "Authorization", "X-Workspace-Id", "X-Request-Id"},
		AllowCredentials: true,
	}))

	(&system.Module{DB: d.DB, Redis: d.Redis}).Routes(r)
	observe.RegisterBacklog(d.DB)
	r.Method(http.MethodGet, "/metrics", observe.Handler(os.Getenv("METRICS_TOKEN")))

	// tenant(product, extra...) is RequireTenant followed by the admin-console
	// policy gate (product toggle, guest switch, session cap) and any extra
	// middleware. product "" applies only the workspace-wide policies.
	tenant := func(product string, extra ...func(http.Handler) http.Handler) func(http.Handler) http.Handler {
		chain := append([]func(http.Handler) http.Handler{authMW.RequireTenant, adminSvc.Gate(product)}, extra...)
		return func(next http.Handler) http.Handler {
			for i := len(chain) - 1; i >= 0; i-- {
				next = chain[i](next)
			}
			return next
		}
	}

	modules := []internal.Module{
		iam.NewModule(iamSvc, iam.CookieConfig{Name: cfg.SessionCookieName, Secure: cfg.CookieSecure}, authMW.RequireAuth),
		workspace.NewModule(wsSvc, checker, authMW, authMW.RequireAuth),
		files.NewModule(filesSvc, authMW.RequireAuth, tenant("")),
		chat.NewModule(chatSvc, authMW.RequireAuth, tenant("chat"), cfg.WebBaseURL),
		docs.NewModule(docsSvc, clientSidecarURL(cfg.RealtimeSidecarURL), authMW.RequireAuth, tenant("docs")),
		doclib.NewModule(d.DB, authMW.RequireAuth, tenant("docs")),
		meetings.NewModule(meetingsSvc, authMW.RequireAuth, tenant("meetings")),
		notifications.NewModule(notificationsSvc, authMW.RequireAuth, tenant("")),
		base.NewModule(baseSvc, authMW.RequireAuth, tenant("base")),
		platform.NewModule(platformSvc, authMW.RequireAuth,
			tenant("", admin.AuditRoutes(auditor, "integration", admin.PlatformAuditActions))),
		automation.NewModule(automationSvc, authMW.RequireAuth,
			tenant("automations", admin.AuditRoutes(auditor, "automation", admin.AutomationAuditActions))),
		calendar.NewModule(calendarSvc, authMW.RequireAuth, tenant("calendar")),
		attendance.NewModule(attendanceSvc, authMW.RequireAuth, tenant("attendance")),
		approval.NewModule(approvalSvc, authMW.RequireAuth, tenant("approval")),
		forms.NewModule(formsSvc, authMW.RequireAuth, tenant("forms")),
		minutes.NewModule(minutesSvc, authMW.RequireAuth, tenant("minutes")),
		okr.NewModule(okrSvc, authMW.RequireAuth, tenant("okr")),
		slides.NewModule(slidesSvc, authMW.RequireAuth, tenant("slides")),
		crm.NewModule(crmSvc, authMW.RequireAuth, tenant("crm")),
		meegle.NewModule(meegleSvc, authMW.RequireAuth, tenant("meegle")),
		rooms.NewModule(roomsSvc, authMW.RequireAuth, tenant("rooms")),
		copilot.NewModule(copilotSvc, authMW.RequireAuth, tenant("copilot")),
		archives.NewModule(archivesSvc, authMW.RequireAuth,
			tenant("records", admin.AuditRoutes(auditor, "archive", admin.ArchivesAuditActions))),
		billing.NewModule(billingSvc, authMW.RequireAuth,
			tenant("", admin.AuditRoutes(auditor, "billing", admin.BillingAuditActions))),
		admin.NewModule(adminSvc, checker, authMW.RequireAuth, tenant("")),
		&homeModule{db: d.DB, admin: adminSvc, approval: approvalSvc, attend: attendanceSvc, calendar: calendarSvc,
			meegle: meegleSvc, crm: crmSvc, notices: notificationsSvc, require: authMW.RequireAuth, tenant: tenant(""), vn: homeLoc()},
	}
	r.Route("/api/v1", func(api chi.Router) {
		api.Use(limitSignIn(limiter, cfg.SessionCookieName, signInRequestsPerMinute))
		if os.Getenv("DEMO_SEED") == "true" {
			api.Use(lockDemo)
		}
		api.Use(httpx.Idempotency(d.Redis))
		for _, m := range modules {
			m.Routes(api)
			slog.Info("module registered", "module", m.Name())
		}
	})
	if dir := os.Getenv("STATIC_DIR"); dir != "" {
		mountWeb(r, dir, cfg.RealtimeSidecarURL)
	}
	return r
}
