package attendance

import "testing"

func TestHaversine(t *testing.T) {
	// ~111.2 km per degree of latitude
	d := haversine(10, 106, 11, 106)
	if d < 111000 || d > 111500 {
		t.Fatalf("got %f", d)
	}
	if haversine(10, 106, 10, 106) != 0 {
		t.Fatal("same point must be 0")
	}
}

func TestNearestInsideOutside(t *testing.T) {
	zones := []Zone{
		{ID: "a", Lat: 10.7769, Lng: 106.7009, RadiusM: 100, Active: true},
		{ID: "b", Lat: 21.0285, Lng: 105.8542, RadiusM: 100, Active: true},
		{ID: "off", Lat: 10.7770, Lng: 106.7010, RadiusM: 500, Active: false},
	}
	z, _, in, ok := nearest(zones, 10.7770, 106.7010)
	if !ok || !in || z.ID != "a" {
		t.Fatalf("expected inside a, got %+v in=%v ok=%v", z, in, ok)
	}
	_, _, in, ok = nearest(zones, 10.80, 106.70)
	if !ok || in {
		t.Fatal("expected outside")
	}
	if _, _, _, ok := nearest(nil, 1, 1); ok {
		t.Fatal("no zones")
	}
}
