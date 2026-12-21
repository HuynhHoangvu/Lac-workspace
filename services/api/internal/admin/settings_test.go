package admin

import "testing"

func TestProductsEnabledDefaults(t *testing.T) {
	var p Products
	if !p.Enabled("chat") || p.Enabled("logistics") || p.Enabled("webinar") {
		t.Fatal("chat on, logistics and webinar off when unset")
	}
	p = Products{"logistics": true, "chat": false}
	if !p.Enabled("logistics") || p.Enabled("chat") {
		t.Fatal("explicit choice wins")
	}
}
