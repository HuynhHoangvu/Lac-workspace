package tests

import "testing"

func TestIntegrationLogistics(t *testing.T) {
	srv, spy, _ := setup(t)
	a, b, _, _, _ := seedWorkspace(t, srv, spy) // a = OWNER, b = MEMBER

	resp, body := a.do("POST", "/logistics/shipments", map[string]any{"origin": "HCM", "destination": "Hà Nội", "receiver_name": "Quang", "weight_kg": 12.5, "cod_amount": 100000})
	if resp.StatusCode != 200 {
		t.Fatalf("create shipment: %d %#v", resp.StatusCode, body)
	}
	sh := dataMap(body)
	id := sh["id"].(string)
	if sh["tracking_code"] != "LAC-00001" || sh["status"] != "pending_pickup" {
		t.Fatalf("shipment = %#v", sh)
	}
	if resp, _ := a.do("POST", "/logistics/shipments", map[string]any{"origin": "", "destination": "x", "receiver_name": "y"}); resp.StatusCode != 422 {
		t.Fatalf("invalid shipment: %d", resp.StatusCode)
	}

	// Member tracks it in transit; history has the creation event + this one; delivered is final.
	if resp, body := b.do("POST", "/logistics/shipments/"+id+"/events", map[string]any{"status": "in_transit", "location": "Hub Đà Nẵng"}); resp.StatusCode != 200 || dataMap(body)["current_hub"] != "Hub Đà Nẵng" {
		t.Fatalf("event: %d %#v", resp.StatusCode, body)
	}
	if resp, _ := b.do("POST", "/logistics/shipments/"+id+"/events", map[string]any{"status": "bogus"}); resp.StatusCode != 422 {
		t.Fatalf("bad status: %d", resp.StatusCode)
	}
	a.do("POST", "/logistics/shipments/"+id+"/events", map[string]any{"status": "delivered"})
	if resp, _ := a.do("POST", "/logistics/shipments/"+id+"/events", map[string]any{"status": "in_transit"}); resp.StatusCode != 422 {
		t.Fatalf("event after delivered: %d, want 422", resp.StatusCode)
	}
	_, body = a.do("GET", "/logistics/shipments/"+id, nil)
	if n := len(dataMap(body)["history"].([]any)); n != 3 {
		t.Fatalf("history len = %d, want 3", n)
	}
	_, body = a.do("GET", "/logistics/shipments?status=delivered&q=quang", nil)
	if len(dataList(body)) != 1 {
		t.Fatalf("filtered list = %d", len(dataList(body)))
	}

	// Fleet + hubs.
	resp, body = a.do("POST", "/logistics/vehicles", map[string]any{"plate_number": "51D-931.20", "vehicle_type": "Xe tải 5T", "capacity_tons": 5})
	if resp.StatusCode != 200 {
		t.Fatalf("vehicle: %d %#v", resp.StatusCode, body)
	}
	vid := dataMap(body)["id"].(string)
	if resp, _ := a.do("POST", "/logistics/vehicles", map[string]any{"plate_number": "51D-931.20"}); resp.StatusCode != 422 {
		t.Fatalf("duplicate plate: %d, want 422", resp.StatusCode)
	}
	if resp, _ := a.do("PATCH", "/logistics/vehicles/"+vid, map[string]any{"fuel_percent": 150}); resp.StatusCode != 422 {
		t.Fatalf("fuel 150: %d, want 422", resp.StatusCode)
	}
	resp, body = a.do("POST", "/logistics/hubs", map[string]any{"name": "Hub Hòa Cầm", "code": "DN-01", "capacity_pallets": 100})
	if resp.StatusCode != 200 {
		t.Fatalf("hub: %d %#v", resp.StatusCode, body)
	}
	hid := dataMap(body)["id"].(string)
	if resp, _ := a.do("PATCH", "/logistics/hubs/"+hid, map[string]any{"used_pallets": 101}); resp.StatusCode != 404 {
		t.Fatalf("over capacity: %d, want 404", resp.StatusCode)
	}
	if resp, _ := a.do("PATCH", "/logistics/hubs/"+hid, map[string]any{"used_pallets": 40}); resp.StatusCode != 200 {
		t.Fatalf("used 40: %d", resp.StatusCode)
	}

	// Incident: member reports, only an admin approves, then resolve.
	resp, body = b.do("POST", "/logistics/incidents", map[string]any{"tracking_code": "LAC-00001", "issue_type": "hu_hong", "compensation_vnd": 500000})
	if resp.StatusCode != 200 || dataMap(body)["shipment_id"] == nil {
		t.Fatalf("incident: %d %#v", resp.StatusCode, body)
	}
	iid := dataMap(body)["id"].(string)
	if resp, _ := b.do("POST", "/logistics/incidents/"+iid+"/approve", nil); resp.StatusCode != 403 {
		t.Fatalf("member approve: %d, want 403", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/logistics/incidents/"+iid+"/resolve", nil); resp.StatusCode != 404 {
		t.Fatalf("resolve before approve: %d, want 404", resp.StatusCode)
	}
	if resp, _ := a.do("POST", "/logistics/incidents/"+iid+"/approve", nil); resp.StatusCode != 200 {
		t.Fatalf("owner approve: %d", resp.StatusCode)
	}
	if resp, body := b.do("POST", "/logistics/incidents/"+iid+"/resolve", nil); resp.StatusCode != 200 || dataMap(body)["status"] != "resolved" {
		t.Fatalf("resolve: %d %#v", resp.StatusCode, body)
	}
}
