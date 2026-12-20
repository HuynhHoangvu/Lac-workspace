package logistics

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct{ db *pgxpool.Pool }

type Event struct {
	ID        string    `json:"id"`
	Status    string    `json:"status"`
	Location  string    `json:"location"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"timestamp"`
}

type Shipment struct {
	ID            string     `json:"id"`
	TrackingCode  string     `json:"tracking_code"`
	Origin        string     `json:"origin"`
	Destination   string     `json:"destination"`
	SenderName    string     `json:"sender_name"`
	ReceiverName  string     `json:"receiver_name"`
	ReceiverPhone string     `json:"receiver_phone"`
	PackageType   string     `json:"package_type"`
	WeightKg      float64    `json:"weight_kg"`
	CODAmount     int64      `json:"cod_amount"`
	Status        string     `json:"status"`
	CurrentHub    string     `json:"current_hub"`
	ETA           *time.Time `json:"eta,omitempty"`
	DriverName    string     `json:"driver_name"`
	DriverPhone   string     `json:"driver_phone"`
	CreatedAt     time.Time  `json:"created_at"`
	History       []Event    `json:"history,omitempty"`
}

type ShipmentInput struct {
	Origin        string     `json:"origin"`
	Destination   string     `json:"destination"`
	SenderName    string     `json:"sender_name"`
	ReceiverName  string     `json:"receiver_name"`
	ReceiverPhone string     `json:"receiver_phone"`
	PackageType   string     `json:"package_type"`
	WeightKg      float64    `json:"weight_kg"`
	CODAmount     int64      `json:"cod_amount"`
	CurrentHub    string     `json:"current_hub"`
	ETA           *time.Time `json:"eta"`
	DriverName    string     `json:"driver_name"`
	DriverPhone   string     `json:"driver_phone"`
}

type EventInput struct {
	Status   string `json:"status"`
	Location string `json:"location"`
	Note     string `json:"note"`
}

type Vehicle struct {
	ID           string    `json:"id"`
	PlateNumber  string    `json:"plate_number"`
	VehicleType  string    `json:"vehicle_type"`
	CapacityTons float64   `json:"capacity_tons"`
	DriverName   string    `json:"driver_name"`
	DriverPhone  string    `json:"driver_phone"`
	CurrentRoute string    `json:"current_route"`
	Status       string    `json:"status"`
	FuelPercent  int       `json:"fuel_percent"`
	LastCheckIn  time.Time `json:"last_check_in"`
}

type VehicleInput struct {
	PlateNumber  string  `json:"plate_number"`
	VehicleType  string  `json:"vehicle_type"`
	CapacityTons float64 `json:"capacity_tons"`
	DriverName   string  `json:"driver_name"`
	DriverPhone  string  `json:"driver_phone"`
	CurrentRoute *string `json:"current_route"`
	Status       *string `json:"status"`
	FuelPercent  *int    `json:"fuel_percent"`
}

type Hub struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Code            string `json:"code"`
	Province        string `json:"province"`
	Address         string `json:"address"`
	AreaSqm         int    `json:"area_sqm"`
	CapacityPallets int    `json:"capacity_pallets"`
	UsedPallets     int    `json:"used_pallets"`
	ManagerName     string `json:"manager_name"`
	Phone           string `json:"phone"`
	ActiveTrucks    int    `json:"active_trucks"`
}

type HubInput struct {
	Name            string `json:"name"`
	Code            string `json:"code"`
	Province        string `json:"province"`
	Address         string `json:"address"`
	AreaSqm         int    `json:"area_sqm"`
	CapacityPallets int    `json:"capacity_pallets"`
	UsedPallets     *int   `json:"used_pallets"`
	ManagerName     string `json:"manager_name"`
	Phone           string `json:"phone"`
	ActiveTrucks    *int   `json:"active_trucks"`
}

type Incident struct {
	ID           string    `json:"id"`
	ShipmentID   *string   `json:"shipment_id,omitempty"`
	TrackingCode string    `json:"tracking_code"`
	IssueType    string    `json:"issue_type"`
	Description  string    `json:"description"`
	Compensation int64     `json:"compensation_vnd"`
	Status       string    `json:"status"`
	ReportedAt   time.Time `json:"reported_at"`
}

type IncidentInput struct {
	TrackingCode string `json:"tracking_code"`
	IssueType    string `json:"issue_type"`
	Description  string `json:"description"`
	Compensation int64  `json:"compensation_vnd"`
}

var (
	statuses   = map[string]bool{"pending_pickup": true, "in_transit": true, "out_for_delivery": true, "delivered": true, "incident": true}
	vehStatus  = map[string]bool{"active": true, "available": true, "maintenance": true}
	issueTypes = map[string]bool{"hu_hong": true, "that_lac": true, "khach_tu_choi": true, "cham_giao_thoi_tiet": true}
)

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var ae *apperr.Error
	if errors.As(err, &ae) {
		return err
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound
	}
	if strings.Contains(err.Error(), "SQLSTATE 23505") { // unique violation (plate, hub code)
		return apperr.Validation.WithFields(map[string]any{"duplicate": "already exists"})
	}
	return apperr.Internal.WithCause(err)
}

// canWrite: guests are read-only everywhere in logistics.
func canWrite(ctx context.Context) (reqctx.Tenant, error) {
	t, _ := reqctx.TenantFrom(ctx)
	if t.Role == "GUEST" || t.Role == "" {
		return t, apperr.Forbidden
	}
	return t, nil
}

func isAdmin(t reqctx.Tenant) bool { return t.Role == "OWNER" || t.Role == "ADMIN" }

func clean(s string, max int) string {
	s = strings.TrimSpace(s)
	if len(s) > max {
		s = s[:max]
	}
	return s
}

// ── shipments ───────────────────────────────────────────────────────────────

const shipCols = `id, tracking_code, origin, destination, sender_name, receiver_name, receiver_phone, package_type,
	weight_kg::float8, cod_amount, status, current_hub, eta, driver_name, driver_phone, created_at`

func scanShipment(row pgx.Row) (Shipment, error) {
	var s Shipment
	err := row.Scan(&s.ID, &s.TrackingCode, &s.Origin, &s.Destination, &s.SenderName, &s.ReceiverName, &s.ReceiverPhone,
		&s.PackageType, &s.WeightKg, &s.CODAmount, &s.Status, &s.CurrentHub, &s.ETA, &s.DriverName, &s.DriverPhone, &s.CreatedAt)
	return s, err
}

func (s *Service) Shipments(ctx context.Context, status, q string) ([]Shipment, error) {
	t, _ := reqctx.TenantFrom(ctx)
	rows, err := s.db.Query(ctx, `SELECT `+shipCols+` FROM logistics_shipments
		WHERE tenant_id=$1 AND ($2='' OR status=$2)
		  AND ($3='' OR tracking_code ILIKE '%'||$3||'%' OR receiver_name ILIKE '%'||$3||'%' OR destination ILIKE '%'||$3||'%')
		ORDER BY created_at DESC LIMIT 500`, t.ID, status, q)
	if err != nil {
		return nil, wrap(err)
	}
	defer rows.Close()
	out := []Shipment{}
	for rows.Next() {
		sh, err := scanShipment(rows)
		if err != nil {
			return nil, wrap(err)
		}
		out = append(out, sh)
	}
	return out, wrap(rows.Err())
}

func (s *Service) Shipment(ctx context.Context, id string) (Shipment, error) {
	t, _ := reqctx.TenantFrom(ctx)
	sh, err := scanShipment(s.db.QueryRow(ctx, `SELECT `+shipCols+` FROM logistics_shipments WHERE tenant_id=$1 AND id=$2`, t.ID, id))
	if err != nil {
		return sh, wrap(err)
	}
	rows, err := s.db.Query(ctx, `SELECT id, status, location, note, created_at FROM logistics_events
		WHERE tenant_id=$1 AND shipment_id=$2 ORDER BY created_at`, t.ID, id)
	if err != nil {
		return sh, wrap(err)
	}
	defer rows.Close()
	sh.History = []Event{}
	for rows.Next() {
		var e Event
		if err := rows.Scan(&e.ID, &e.Status, &e.Location, &e.Note, &e.CreatedAt); err != nil {
			return sh, wrap(err)
		}
		sh.History = append(sh.History, e)
	}
	return sh, wrap(rows.Err())
}

func (s *Service) CreateShipment(ctx context.Context, in ShipmentInput) (Shipment, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Shipment{}, err
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	in.Origin, in.Destination, in.ReceiverName = clean(in.Origin, 200), clean(in.Destination, 200), clean(in.ReceiverName, 200)
	if in.Origin == "" || in.Destination == "" || in.ReceiverName == "" || in.WeightKg < 0 || in.CODAmount < 0 {
		return Shipment{}, apperr.Validation
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Shipment{}, wrap(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var n int
	if err := tx.QueryRow(ctx, `INSERT INTO logistics_counters(tenant_id, n) VALUES ($1,1)
		ON CONFLICT (tenant_id) DO UPDATE SET n = logistics_counters.n + 1 RETURNING n`, t.ID).Scan(&n); err != nil {
		return Shipment{}, wrap(err)
	}
	sh, err := scanShipment(tx.QueryRow(ctx, `INSERT INTO logistics_shipments(tenant_id, tracking_code, origin, destination,
		sender_name, receiver_name, receiver_phone, package_type, weight_kg, cod_amount, current_hub, eta, driver_name, driver_phone, created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING `+shipCols,
		t.ID, fmt.Sprintf("LAC-%05d", n), in.Origin, in.Destination, clean(in.SenderName, 200), in.ReceiverName,
		clean(in.ReceiverPhone, 30), clean(in.PackageType, 200), in.WeightKg, in.CODAmount, clean(in.CurrentHub, 200),
		in.ETA, clean(in.DriverName, 200), clean(in.DriverPhone, 30), ident.UserID))
	if err != nil {
		return Shipment{}, wrap(err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO logistics_events(tenant_id, shipment_id, status, location, note, created_by)
		VALUES ($1,$2,'pending_pickup',$3,'Đã tạo vận đơn',$4)`, t.ID, sh.ID, sh.CurrentHub, ident.UserID); err != nil {
		return Shipment{}, wrap(err)
	}
	return sh, wrap(tx.Commit(ctx))
}

// AddEvent appends a tracking event and moves the shipment to that status. A delivered
// shipment is final: further events are rejected so history cannot be rewritten.
func (s *Service) AddEvent(ctx context.Context, id string, in EventInput) (Shipment, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Shipment{}, err
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	if !statuses[in.Status] {
		return Shipment{}, apperr.Validation
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Shipment{}, wrap(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var cur string
	if err := tx.QueryRow(ctx, `SELECT status FROM logistics_shipments WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, t.ID, id).Scan(&cur); err != nil {
		return Shipment{}, wrap(err)
	}
	if cur == "delivered" {
		return Shipment{}, apperr.Validation.WithFields(map[string]any{"status": "shipment already delivered"})
	}
	loc := clean(in.Location, 200)
	if _, err := tx.Exec(ctx, `INSERT INTO logistics_events(tenant_id, shipment_id, status, location, note, created_by)
		VALUES ($1,$2,$3,$4,$5,$6)`, t.ID, id, in.Status, loc, clean(in.Note, 500), ident.UserID); err != nil {
		return Shipment{}, wrap(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE logistics_shipments SET status=$3, current_hub=CASE WHEN $4='' THEN current_hub ELSE $4 END
		WHERE tenant_id=$1 AND id=$2`, t.ID, id, in.Status, loc); err != nil {
		return Shipment{}, wrap(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Shipment{}, wrap(err)
	}
	return s.Shipment(ctx, id)
}

// ── vehicles ────────────────────────────────────────────────────────────────

const vehCols = `id, plate_number, vehicle_type, capacity_tons::float8, driver_name, driver_phone, current_route, status, fuel_percent, last_check_in`

func scanVehicle(row pgx.Row) (Vehicle, error) {
	var v Vehicle
	err := row.Scan(&v.ID, &v.PlateNumber, &v.VehicleType, &v.CapacityTons, &v.DriverName, &v.DriverPhone, &v.CurrentRoute, &v.Status, &v.FuelPercent, &v.LastCheckIn)
	return v, err
}

func (s *Service) Vehicles(ctx context.Context) ([]Vehicle, error) {
	t, _ := reqctx.TenantFrom(ctx)
	rows, err := s.db.Query(ctx, `SELECT `+vehCols+` FROM logistics_vehicles WHERE tenant_id=$1 ORDER BY plate_number`, t.ID)
	if err != nil {
		return nil, wrap(err)
	}
	defer rows.Close()
	out := []Vehicle{}
	for rows.Next() {
		v, err := scanVehicle(rows)
		if err != nil {
			return nil, wrap(err)
		}
		out = append(out, v)
	}
	return out, wrap(rows.Err())
}

func (s *Service) CreateVehicle(ctx context.Context, in VehicleInput) (Vehicle, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Vehicle{}, err
	}
	status := "available"
	if in.Status != nil {
		status = *in.Status
	}
	fuel := 100
	if in.FuelPercent != nil {
		fuel = *in.FuelPercent
	}
	route := ""
	if in.CurrentRoute != nil {
		route = clean(*in.CurrentRoute, 200)
	}
	plate := clean(in.PlateNumber, 30)
	if plate == "" || !vehStatus[status] || fuel < 0 || fuel > 100 || in.CapacityTons < 0 {
		return Vehicle{}, apperr.Validation
	}
	v, err := scanVehicle(s.db.QueryRow(ctx, `INSERT INTO logistics_vehicles(tenant_id, plate_number, vehicle_type, capacity_tons, driver_name, driver_phone, current_route, status, fuel_percent)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING `+vehCols,
		t.ID, plate, clean(in.VehicleType, 100), in.CapacityTons, clean(in.DriverName, 200), clean(in.DriverPhone, 30), route, status, fuel))
	return v, wrap(err)
}

func (s *Service) UpdateVehicle(ctx context.Context, id string, in VehicleInput) (Vehicle, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Vehicle{}, err
	}
	if (in.Status != nil && !vehStatus[*in.Status]) || (in.FuelPercent != nil && (*in.FuelPercent < 0 || *in.FuelPercent > 100)) {
		return Vehicle{}, apperr.Validation
	}
	v, err := scanVehicle(s.db.QueryRow(ctx, `UPDATE logistics_vehicles SET
		status=COALESCE($3,status), fuel_percent=COALESCE($4,fuel_percent), current_route=COALESCE($5,current_route), last_check_in=now()
		WHERE tenant_id=$1 AND id=$2 RETURNING `+vehCols, t.ID, id, in.Status, in.FuelPercent, in.CurrentRoute))
	return v, wrap(err)
}

// ── hubs ────────────────────────────────────────────────────────────────────

const hubCols = `id, name, code, province, address, area_sqm, capacity_pallets, used_pallets, manager_name, phone, active_trucks`

func scanHub(row pgx.Row) (Hub, error) {
	var h Hub
	err := row.Scan(&h.ID, &h.Name, &h.Code, &h.Province, &h.Address, &h.AreaSqm, &h.CapacityPallets, &h.UsedPallets, &h.ManagerName, &h.Phone, &h.ActiveTrucks)
	return h, err
}

func (s *Service) Hubs(ctx context.Context) ([]Hub, error) {
	t, _ := reqctx.TenantFrom(ctx)
	rows, err := s.db.Query(ctx, `SELECT `+hubCols+` FROM logistics_hubs WHERE tenant_id=$1 ORDER BY code`, t.ID)
	if err != nil {
		return nil, wrap(err)
	}
	defer rows.Close()
	out := []Hub{}
	for rows.Next() {
		h, err := scanHub(rows)
		if err != nil {
			return nil, wrap(err)
		}
		out = append(out, h)
	}
	return out, wrap(rows.Err())
}

func (s *Service) CreateHub(ctx context.Context, in HubInput) (Hub, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Hub{}, err
	}
	name, code := clean(in.Name, 200), clean(in.Code, 30)
	if name == "" || code == "" || in.AreaSqm < 0 || in.CapacityPallets < 0 {
		return Hub{}, apperr.Validation
	}
	h, err := scanHub(s.db.QueryRow(ctx, `INSERT INTO logistics_hubs(tenant_id, name, code, province, address, area_sqm, capacity_pallets, manager_name, phone)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING `+hubCols,
		t.ID, name, code, clean(in.Province, 100), clean(in.Address, 300), in.AreaSqm, in.CapacityPallets, clean(in.ManagerName, 200), clean(in.Phone, 30)))
	return h, wrap(err)
}

func (s *Service) UpdateHub(ctx context.Context, id string, in HubInput) (Hub, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Hub{}, err
	}
	if (in.UsedPallets != nil && *in.UsedPallets < 0) || (in.ActiveTrucks != nil && *in.ActiveTrucks < 0) {
		return Hub{}, apperr.Validation
	}
	// used_pallets may never exceed capacity.
	h, err := scanHub(s.db.QueryRow(ctx, `UPDATE logistics_hubs SET used_pallets=COALESCE($3,used_pallets), active_trucks=COALESCE($4,active_trucks)
		WHERE tenant_id=$1 AND id=$2 AND COALESCE($3,used_pallets) <= capacity_pallets RETURNING `+hubCols, t.ID, id, in.UsedPallets, in.ActiveTrucks))
	if errors.Is(err, pgx.ErrNoRows) {
		return Hub{}, apperr.NotFound.WithFields(map[string]any{"hint": "hub missing or used_pallets exceeds capacity"})
	}
	return h, wrap(err)
}

// ── incidents ───────────────────────────────────────────────────────────────

const incCols = `id, shipment_id, tracking_code, issue_type, description, compensation_vnd, status, reported_at`

func scanIncident(row pgx.Row) (Incident, error) {
	var i Incident
	err := row.Scan(&i.ID, &i.ShipmentID, &i.TrackingCode, &i.IssueType, &i.Description, &i.Compensation, &i.Status, &i.ReportedAt)
	return i, err
}

func (s *Service) Incidents(ctx context.Context) ([]Incident, error) {
	t, _ := reqctx.TenantFrom(ctx)
	rows, err := s.db.Query(ctx, `SELECT `+incCols+` FROM logistics_incidents WHERE tenant_id=$1 ORDER BY reported_at DESC LIMIT 500`, t.ID)
	if err != nil {
		return nil, wrap(err)
	}
	defer rows.Close()
	out := []Incident{}
	for rows.Next() {
		i, err := scanIncident(rows)
		if err != nil {
			return nil, wrap(err)
		}
		out = append(out, i)
	}
	return out, wrap(rows.Err())
}

func (s *Service) CreateIncident(ctx context.Context, in IncidentInput) (Incident, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Incident{}, err
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	code := clean(in.TrackingCode, 40)
	if code == "" || !issueTypes[in.IssueType] || in.Compensation < 0 {
		return Incident{}, apperr.Validation
	}
	i, err := scanIncident(s.db.QueryRow(ctx, `INSERT INTO logistics_incidents(tenant_id, shipment_id, tracking_code, issue_type, description, compensation_vnd, created_by)
		VALUES ($1,(SELECT id FROM logistics_shipments WHERE tenant_id=$1 AND tracking_code=$2),$2,$3,$4,$5,$6) RETURNING `+incCols,
		t.ID, code, in.IssueType, clean(in.Description, 1000), in.Compensation, ident.UserID))
	return i, wrap(err)
}

// Approve is admin-only (compensation is a financial decision); Resolve closes an approved case.
func (s *Service) Approve(ctx context.Context, id string) (Incident, error) {
	t, _ := reqctx.TenantFrom(ctx)
	if !isAdmin(t) {
		return Incident{}, apperr.Forbidden
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	i, err := scanIncident(s.db.QueryRow(ctx, `UPDATE logistics_incidents SET status='approved', approved_by=$3
		WHERE tenant_id=$1 AND id=$2 AND status='pending_approval' RETURNING `+incCols, t.ID, id, ident.UserID))
	return i, wrap(err)
}

func (s *Service) Resolve(ctx context.Context, id string) (Incident, error) {
	t, err := canWrite(ctx)
	if err != nil {
		return Incident{}, err
	}
	i, err := scanIncident(s.db.QueryRow(ctx, `UPDATE logistics_incidents SET status='resolved'
		WHERE tenant_id=$1 AND id=$2 AND status='approved' RETURNING `+incCols, t.ID, id))
	return i, wrap(err)
}
