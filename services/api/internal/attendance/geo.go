package attendance

import "math"

const earthRadiusM = 6371000.0

// haversine returns the great-circle distance in metres between two points.
func haversine(lat1, lng1, lat2, lng2 float64) float64 {
	rad := math.Pi / 180
	dLat := (lat2 - lat1) * rad
	dLng := (lng2 - lng1) * rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * earthRadiusM * math.Asin(math.Min(1, math.Sqrt(a)))
}

// nearest returns the closest active zone and the distance to its centre, and
// whether the point lies inside it (distance <= radius).
func nearest(zones []Zone, lat, lng float64) (z Zone, dist float64, inside bool, ok bool) {
	best := math.MaxFloat64
	for _, c := range zones {
		if !c.Active {
			continue
		}
		d := haversine(lat, lng, c.Lat, c.Lng)
		if d < best {
			best, z, ok = d, c, true
		}
	}
	if !ok {
		return Zone{}, 0, false, false
	}
	return z, best, best <= float64(z.RadiusM), true
}
