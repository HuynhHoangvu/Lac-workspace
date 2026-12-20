package app

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/lark-platform/api/internal/base"
	"github.com/lark-platform/api/internal/chat"
	"github.com/lark-platform/api/internal/docs"
	"github.com/lark-platform/api/internal/workspace"
	"github.com/lark-platform/api/shared/mail"
	"github.com/lark-platform/api/shared/reqctx"
)

// automationActions adapts the feature services to automation.Actions. Each
// action runs in a service-account context: the identity + tenant of the
// automation's creator, so existing membership / authorization checks apply
// unchanged (ADR 0008).
type automationActions struct {
	chat    *chat.Service
	base    *base.Service
	docs    *docs.Service
	members *workspace.Service
	mail    mail.Sender
}

// errActorGone means the automation's creator is no longer an active member: the automation must
// stop, not keep acting with a default role (an earlier version fell back to MEMBER).
var errActorGone = errors.New("automation creator is no longer an active member of this workspace")

func (a automationActions) actorCtx(ctx context.Context, tenantID, actorID string) (context.Context, error) {
	role, err := a.members.MemberRole(ctx, tenantID, actorID)
	if err != nil {
		return ctx, errActorGone
	}
	ctx = reqctx.WithIdentity(ctx, reqctx.Identity{UserID: actorID, Kind: "user"})
	return reqctx.WithTenant(ctx, reqctx.Tenant{ID: tenantID, Role: role}), nil
}

func (a automationActions) SendMessage(ctx context.Context, tenantID, actorID, conversationID, content string) error {
	actx, err := a.actorCtx(ctx, tenantID, actorID)
	if err != nil {
		return err
	}
	_, err = a.chat.SendMessage(actx, conversationID, chat.SendInput{Content: content})
	return err
}

func (a automationActions) CreateRecord(ctx context.Context, tenantID, actorID, tableID string, data map[string]any) error {
	raw, _ := json.Marshal(data)
	actx, err := a.actorCtx(ctx, tenantID, actorID)
	if err != nil {
		return err
	}
	_, err = a.base.CreateRecord(actx, tableID, raw)
	return err
}

func (a automationActions) CreateDocument(ctx context.Context, tenantID, actorID, title string) (string, error) {
	actx, err := a.actorCtx(ctx, tenantID, actorID)
	if err != nil {
		return "", err
	}
	d, err := a.docs.CreateDocument(actx, docs.CreateDocInput{Title: title})
	if err != nil {
		return "", err
	}
	return d.ID, nil
}

func (a automationActions) SendEmail(ctx context.Context, to, subject, body string) error {
	return a.mail.Send(ctx, mail.Message{To: to, Subject: subject, Body: body})
}
