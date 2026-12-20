package tests

import "testing"

// Every successful mutation in archives, logistics and billing must leave an audit entry.
func TestIntegrationAuditNewModules(t *testing.T) {
	srv, spy, _ := setup(t)
	a, _, _, _, _ := seedWorkspace(t, srv, spy)

	_, body := a.do("POST", "/archives", map[string]any{"title": "HĐ", "category": "hop_dong"})
	aid := dataMap(body)["id"].(string)
	a.do("POST", "/archives/"+aid+"/sign", nil)
	a.do("POST", "/logistics/shipments", map[string]any{"origin": "A", "destination": "B", "receiver_name": "C"})
	a.do("POST", "/billing/orders", map[string]any{"seats": 3})
	a.do("POST", "/archives", map[string]any{"title": "", "category": "bad"}) // fails: must NOT be audited
	a.do("DELETE", "/archives/"+aid, nil)

	_, body = a.do("GET", "/admin/audit-logs?limit=100", nil)
	got := map[string]int{}
	for _, raw := range dataList(body) {
		got[raw.(map[string]any)["action"].(string)]++
	}
	for _, want := range []string{"archive.created", "archive.signed", "archive.deleted", "shipment.created", "billing.order_created"} {
		if got[want] != 1 {
			t.Fatalf("audit action %q recorded %d times, want 1 (all: %v)", want, got[want], got)
		}
	}
}
