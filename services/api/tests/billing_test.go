package tests

import (
	"context"
	"net/http"
	"testing"
)

func TestIntegrationBilling(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy) // a = OWNER, b = MEMBER

	if resp, _ := b.do("GET", "/billing", nil); resp.StatusCode != 403 {
		t.Fatalf("member overview: %d, want 403", resp.StatusCode)
	}
	resp, body := a.do("GET", "/billing", nil)
	if resp.StatusCode != 200 {
		t.Fatalf("overview: %d %#v", resp.StatusCode, body)
	}
	o := dataMap(body)
	if o["seats_used"].(float64) != 2 || o["seats_purchased"].(float64) != 10 {
		t.Fatalf("seats: %#v", o)
	}
	if resp, _ := b.do("POST", "/billing/orders", map[string]any{"seats": 5}); resp.StatusCode != 403 {
		t.Fatalf("member order: %d, want 403", resp.StatusCode)
	}
	for _, n := range []int{0, 1001, -3} {
		if resp, _ := a.do("POST", "/billing/orders", map[string]any{"seats": n}); resp.StatusCode != 422 {
			t.Fatalf("seats=%d: %d, want 422", n, resp.StatusCode)
		}
	}
	// The price comes from the server: the client cannot send an amount.
	resp, body = a.do("POST", "/billing/orders", map[string]any{"seats": 10, "amount_vnd": 1})
	if resp.StatusCode != 200 || dataMap(body)["amount_vnd"].(float64) != 800000 || dataMap(body)["status"] != "pending_payment" {
		t.Fatalf("order: %d %#v", resp.StatusCode, body)
	}
	id := dataMap(body)["id"].(string)
	if resp, body := a.do("POST", "/billing/orders/"+id+"/cancel", nil); resp.StatusCode != 200 || dataMap(body)["status"] != "cancelled" {
		t.Fatalf("cancel: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := a.do("POST", "/billing/orders/"+id+"/cancel", nil); resp.StatusCode != 404 {
		t.Fatalf("cancel twice: %d, want 404", resp.StatusCode)
	}
	_, body = a.do("GET", "/billing", nil)
	if n := len(dataMap(body)["orders"].([]any)); n != 1 {
		t.Fatalf("orders = %d, want 1", n)
	}
}

func TestIntegrationSeatLimit(t *testing.T) {
	t.Setenv("BILLING_WEBHOOK_SECRET", "gw-secret")
	srv, spy, pool := setup(t)
	a, _, wsID, _, _ := seedWorkspace(t, srv, spy) // 2 active members
	setSeats := func(n int) {
		t.Helper()
		if _, err := pool.Exec(context.Background(), `INSERT INTO billing_subscriptions(tenant_id, seats_purchased) VALUES ($1,$2)
			ON CONFLICT (tenant_id) DO UPDATE SET seats_purchased = $2`, wsID, n); err != nil {
			t.Fatal(err)
		}
	}
	invite := func(email string) int {
		resp, _ := a.do("POST", "/workspaces/"+wsID+"/invitations", map[string]any{"email": email, "role": "MEMBER"})
		return resp.StatusCode
	}
	paid := func(orderID, secret string) int {
		req, _ := http.NewRequest("POST", srv.URL+"/api/v1/billing/orders/"+orderID+"/paid", nil)
		if secret != "" {
			req.Header.Set("X-Billing-Secret", secret)
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	seats := func() float64 {
		_, body := a.do("GET", "/billing", nil)
		return dataMap(body)["seats_purchased"].(float64)
	}

	// Full workspace: no new invitation.
	setSeats(2)
	if code := invite("carol@chat.io"); code != 402 {
		t.Fatalf("invite when full: %d, want 402", code)
	}

	// Buying seats only counts once the gateway confirms payment, and only once.
	_, body := a.do("POST", "/billing/orders", map[string]any{"seats": 3})
	oid := dataMap(body)["id"].(string)
	if code := paid(oid, ""); code != 401 {
		t.Fatalf("paid without secret: %d, want 401", code)
	}
	if code := paid(oid, "wrong"); code != 401 {
		t.Fatalf("paid with wrong secret: %d, want 401", code)
	}
	if seats() != 2 {
		t.Fatal("seats changed before payment")
	}
	for i := 0; i < 2; i++ {
		if code := paid(oid, "gw-secret"); code != 200 {
			t.Fatalf("paid #%d: %d, want 200", i+1, code)
		}
	}
	if seats() != 5 {
		t.Fatalf("seats after paying 3 twice = %v, want 5", seats())
	}
	if code := invite("carol@chat.io"); code != 201 {
		t.Fatalf("invite after buying seats: %d", code)
	}

	// An invitation sent earlier cannot overshoot: seats shrink back, the accept is refused.
	setSeats(2)
	token := tokenRe.FindStringSubmatch(spy.last.Body)[1]
	carol := newClient(t, srv.URL)
	registerAndLogin(t, carol, "carol@chat.io", "Carol")
	if resp, _ := carol.do("POST", "/invitations/"+token+"/accept", nil); resp.StatusCode != 402 {
		t.Fatalf("accept when full: %d, want 402", resp.StatusCode)
	}
}
