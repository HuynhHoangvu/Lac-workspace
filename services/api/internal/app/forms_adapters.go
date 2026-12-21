package app

import (
	"context"
	"encoding/json"

	"github.com/lark-platform/api/internal/forms"
	"github.com/lark-platform/api/internal/notifications"
)

// formsNotifier forwards form response submissions to the form creator's inbox.
type formsNotifier struct{ svc *notifications.Service }

func (n formsNotifier) Notify(ctx context.Context, tenantID string, userIDs []string, key, typ, title, body, resourceID string, data map[string]any) error {
	return n.svc.Notify(ctx, notifications.Note{
		TenantID: tenantID, UserIDs: userIDs, Key: key, Type: typ, Title: title, Body: body,
		ResourceType: "form_response", ResourceID: resourceID, Data: data,
	})
}

// formsTables lets a form copy its responses into a Base table. Records are written as the form's
// creator, like automations, so respondents need no access to the table.
type formsTables struct{ automationActions }

func (t formsTables) Fields(ctx context.Context, tableID string) ([]forms.TableField, error) {
	list, err := t.base.ListFields(ctx, tableID)
	if err != nil {
		return nil, err
	}
	out := make([]forms.TableField, 0, len(list))
	for _, f := range list {
		var cfg struct {
			Options []forms.TableOption `json:"options"`
		}
		_ = json.Unmarshal(f.Config, &cfg)
		out = append(out, forms.TableField{ID: f.ID, Name: f.Name, Type: f.Type, Options: cfg.Options})
	}
	return out, nil
}

func (t formsTables) AddField(ctx context.Context, tableID string, f forms.TableField) error {
	cfg := []byte("{}")
	if len(f.Options) > 0 {
		cfg, _ = json.Marshal(map[string]any{"options": f.Options})
	}
	_, err := t.base.CreateField(ctx, tableID, f.Name, f.Type, cfg)
	return err
}
