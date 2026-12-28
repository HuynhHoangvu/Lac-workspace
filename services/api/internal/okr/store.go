package okr

import (
	"context"
	"errors"
	"math"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
)

type store struct {
	db pglock.DB
}

func newStore(db *pgxpool.Pool) *store {
	return &store{db: db}
}

func (s *store) seedDefaultsIfEmpty(ctx context.Context, tenantID, userID, userName string) error {
	return pglock.SeedOnce(ctx, s.db, "okr_cycles", tenantID, func(tx pglock.DB) error {
		return (&store{db: tx}).seedDefaults(ctx, tenantID, userID, userName)
	})
}

func (s *store) seedDefaults(ctx context.Context, tenantID, userID, userName string) error {
	cycleID := "cycle-" + id.New()
	_, err := s.db.Exec(ctx, `
		INSERT INTO okr_cycles (id, tenant_id, title, start_date, end_date, status)
		VALUES ($1, $2, $3, $4, $5, 'active')
	`, cycleID, tenantID, "Quý 4 / 2026", "2026-10-01", "2026-12-31")
	if err != nil {
		return err
	}

	objID := "obj-" + id.New()
	_, err = s.db.Exec(ctx, `
		INSERT INTO okr_objectives (id, tenant_id, cycle_id, title, description, level, department_name, owner_id, owner_name, status, progress)
		VALUES ($1, $2, $3, $4, $5, 'company', 'Ban Giám đốc', $6, $7, 'on_track', 72.5)
	`, objID, tenantID, cycleID, "Đột phá tăng trưởng doanh thu & mở rộng hệ sinh thái số LẠC tại Việt Nam", "Mục tiêu trọng tâm nhằm gia tăng gắn kết đội ngũ và số hoá toàn diện quy trình vận hành.", userID, userName)
	if err != nil {
		return err
	}

	kr1ID := "kr-" + id.New()
	kr2ID := "kr-" + id.New()
	_, _ = s.db.Exec(ctx, `
		INSERT INTO okr_key_results (id, tenant_id, objective_id, title, type, start_value, target_value, current_value, unit, confidence, owner_id, owner_name)
		VALUES
			($1, $2, $3, 'Cán mốc 15,000 người dùng hoạt động hàng tháng (MAU)', 'number', 8000, 15000, 11500, 'người dùng', 8.5, $4, $5),
			($6, $2, $3, 'Chỉ số hài lòng trải nghiệm nhân viên nội bộ (eNPS) đạt từ +65 điểm', 'number', 30, 65, 58, 'điểm', 9.0, $4, $5)
	`, kr1ID, tenantID, objID, userID, userName, kr2ID)

	return nil
}

func (s *store) Cycles(ctx context.Context, tenantID string) ([]Cycle, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, title, start_date::text, end_date::text, status, created_at
		FROM okr_cycles
		WHERE tenant_id = $1
		ORDER BY start_date DESC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Cycle
	for rows.Next() {
		var c Cycle
		if err := rows.Scan(&c.ID, &c.TenantID, &c.Title, &c.StartDate, &c.EndDate, &c.Status, &c.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	if list == nil {
		list = []Cycle{}
	}
	return list, nil
}

func (s *store) CreateCycle(ctx context.Context, tenantID string, in CreateCycleInput) (*Cycle, error) {
	cid := "cycle-" + id.New()
	status := in.Status
	if status == "" {
		status = "active"
	}
	var c Cycle
	err := s.db.QueryRow(ctx, `
		INSERT INTO okr_cycles (id, tenant_id, title, start_date, end_date, status)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, tenant_id, title, start_date::text, end_date::text, status, created_at
	`, cid, tenantID, in.Title, in.StartDate, in.EndDate, status).Scan(
		&c.ID, &c.TenantID, &c.Title, &c.StartDate, &c.EndDate, &c.Status, &c.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (s *store) Objectives(ctx context.Context, tenantID, cycleID, level, ownerID, search string) ([]Objective, error) {
	query := `
		SELECT id, tenant_id, cycle_id, title, description, level, department_id, department_name,
		       owner_id, owner_name, owner_avatar, status, progress, parent_id, created_at, updated_at
		FROM okr_objectives
		WHERE tenant_id = $1
	`
	args := []any{tenantID}

	if cycleID != "" {
		args = append(args, cycleID)
		query += ` AND cycle_id = $` + itoa(len(args))
	}
	if level != "" {
		args = append(args, level)
		query += ` AND level = $` + itoa(len(args))
	}
	if ownerID != "" {
		args = append(args, ownerID)
		query += ` AND owner_id = $` + itoa(len(args))
	}
	if search != "" {
		args = append(args, "%"+search+"%")
		query += ` AND (title ILIKE $` + itoa(len(args)) + ` OR description ILIKE $` + itoa(len(args)) + `)`
	}

	query += ` ORDER BY created_at DESC`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Objective
	for rows.Next() {
		var o Objective
		if err := rows.Scan(
			&o.ID, &o.TenantID, &o.CycleID, &o.Title, &o.Description, &o.Level,
			&o.DepartmentID, &o.DepartmentName, &o.OwnerID, &o.OwnerName, &o.OwnerAvatar,
			&o.Status, &o.Progress, &o.ParentID, &o.CreatedAt, &o.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, o)
	}

	if list == nil {
		list = []Objective{}
	}

	// Fetch KRs for all objectives
	for i := range list {
		krs, err := s.KeyResultsByObjective(ctx, tenantID, list[i].ID)
		if err == nil {
			list[i].KeyResults = krs
		} else {
			list[i].KeyResults = []KeyResult{}
		}
	}

	return list, nil
}

func (s *store) ObjectiveByID(ctx context.Context, tenantID, id string) (*Objective, error) {
	var o Objective
	err := s.db.QueryRow(ctx, `
		SELECT id, tenant_id, cycle_id, title, description, level, department_id, department_name,
		       owner_id, owner_name, owner_avatar, status, progress, parent_id, created_at, updated_at
		FROM okr_objectives
		WHERE tenant_id = $1 AND id = $2
	`, tenantID, id).Scan(
		&o.ID, &o.TenantID, &o.CycleID, &o.Title, &o.Description, &o.Level,
		&o.DepartmentID, &o.DepartmentName, &o.OwnerID, &o.OwnerName, &o.OwnerAvatar,
		&o.Status, &o.Progress, &o.ParentID, &o.CreatedAt, &o.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound.WithMessage("Objective not found")
		}
		return nil, err
	}

	krs, err := s.KeyResultsByObjective(ctx, tenantID, o.ID)
	if err == nil {
		o.KeyResults = krs
	} else {
		o.KeyResults = []KeyResult{}
	}

	return &o, nil
}

func (s *store) CreateObjective(ctx context.Context, tenantID, ownerID, ownerName string, in CreateObjectiveInput) (*Objective, error) {
	oid := "obj-" + id.New()
	deptName := in.DepartmentName
	if deptName == "" && in.Level == "company" {
		deptName = "Toàn công ty"
	}
	var o Objective
	err := s.db.QueryRow(ctx, `
		INSERT INTO okr_objectives (
			id, tenant_id, cycle_id, title, description, level, department_id, department_name,
			owner_id, owner_name, status, progress, parent_id
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8,
			$9, $10, 'on_track', 0, $11
		)
		RETURNING id, tenant_id, cycle_id, title, description, level, department_id, department_name,
		          owner_id, owner_name, owner_avatar, status, progress, parent_id, created_at, updated_at
	`, oid, tenantID, in.CycleID, in.Title, in.Description, in.Level, in.DepartmentID, deptName,
		ownerID, ownerName, in.ParentID).Scan(
		&o.ID, &o.TenantID, &o.CycleID, &o.Title, &o.Description, &o.Level,
		&o.DepartmentID, &o.DepartmentName, &o.OwnerID, &o.OwnerName, &o.OwnerAvatar,
		&o.Status, &o.Progress, &o.ParentID, &o.CreatedAt, &o.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	o.KeyResults = []KeyResult{}
	return &o, nil
}

func (s *store) UpdateObjective(ctx context.Context, tenantID, id string, in UpdateObjectiveInput) (*Objective, error) {
	current, err := s.ObjectiveByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	title := current.Title
	if in.Title != nil {
		title = *in.Title
	}
	description := current.Description
	if in.Description != nil {
		description = *in.Description
	}
	level := current.Level
	if in.Level != nil {
		level = *in.Level
	}
	deptName := current.DepartmentName
	if in.DepartmentName != nil {
		deptName = *in.DepartmentName
	}
	status := current.Status
	if in.Status != nil {
		status = *in.Status
	}
	progress := current.Progress
	if in.Progress != nil {
		progress = *in.Progress
	}

	var o Objective
	err = s.db.QueryRow(ctx, `
		UPDATE okr_objectives
		SET title = $1, description = $2, level = $3, department_name = $4,
		    status = $5, progress = $6, updated_at = NOW()
		WHERE tenant_id = $7 AND id = $8
		RETURNING id, tenant_id, cycle_id, title, description, level, department_id, department_name,
		          owner_id, owner_name, owner_avatar, status, progress, parent_id, created_at, updated_at
	`, title, description, level, deptName, status, progress, tenantID, id).Scan(
		&o.ID, &o.TenantID, &o.CycleID, &o.Title, &o.Description, &o.Level,
		&o.DepartmentID, &o.DepartmentName, &o.OwnerID, &o.OwnerName, &o.OwnerAvatar,
		&o.Status, &o.Progress, &o.ParentID, &o.CreatedAt, &o.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	krs, _ := s.KeyResultsByObjective(ctx, tenantID, o.ID)
	o.KeyResults = krs
	return &o, nil
}

func (s *store) DeleteObjective(ctx context.Context, tenantID, id string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM okr_objectives WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound.WithMessage("Objective not found")
	}
	return nil
}

func (s *store) KeyResultsByObjective(ctx context.Context, tenantID, objectiveID string) ([]KeyResult, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, objective_id, title, type, start_value, target_value, current_value,
		       unit, confidence, owner_id, owner_name, created_at, updated_at
		FROM okr_key_results
		WHERE tenant_id = $1 AND objective_id = $2
		ORDER BY created_at ASC
	`, tenantID, objectiveID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []KeyResult
	for rows.Next() {
		var kr KeyResult
		if err := rows.Scan(
			&kr.ID, &kr.TenantID, &kr.ObjectiveID, &kr.Title, &kr.Type,
			&kr.StartValue, &kr.TargetValue, &kr.CurrentValue, &kr.Unit,
			&kr.Confidence, &kr.OwnerID, &kr.OwnerName, &kr.CreatedAt, &kr.UpdatedAt,
		); err != nil {
			return nil, err
		}
		// calculate progress
		kr.Progress = computeKRProgress(kr.StartValue, kr.TargetValue, kr.CurrentValue)
		list = append(list, kr)
	}
	if list == nil {
		list = []KeyResult{}
	}
	return list, nil
}

func computeKRProgress(start, target, current float64) float64 {
	if target == start {
		if current >= target {
			return 100
		}
		return 0
	}
	p := ((current - start) / (target - start)) * 100.0
	if math.IsNaN(p) || math.IsInf(p, 0) {
		return 0
	}
	if p < 0 {
		return 0
	}
	if p > 100 {
		return 100
	}
	return math.Round(p*10) / 10
}

func (s *store) CreateKeyResult(ctx context.Context, tenantID, ownerID, ownerName string, in CreateKeyResultInput) (*KeyResult, error) {
	krid := "kr-" + id.New()
	targetVal := in.TargetValue
	if targetVal == 0 {
		targetVal = 100
	}
	unit := in.Unit
	if unit == "" {
		switch in.Type {
		case "percentage":
			unit = "%"
		case "currency":
			unit = "VND"
		default:
			unit = "điểm"
		}
	}
	conf := in.Confidence
	if conf <= 0 {
		conf = 7.0
	}

	var kr KeyResult
	err := s.db.QueryRow(ctx, `
		INSERT INTO okr_key_results (
			id, tenant_id, objective_id, title, type, start_value, target_value,
			current_value, unit, confidence, owner_id, owner_name
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
		)
		RETURNING id, tenant_id, objective_id, title, type, start_value, target_value,
		          current_value, unit, confidence, owner_id, owner_name, created_at, updated_at
	`, krid, tenantID, in.ObjectiveID, in.Title, in.Type, in.StartValue, targetVal,
		in.CurrentValue, unit, conf, ownerID, ownerName).Scan(
		&kr.ID, &kr.TenantID, &kr.ObjectiveID, &kr.Title, &kr.Type, &kr.StartValue, &kr.TargetValue,
		&kr.CurrentValue, &kr.Unit, &kr.Confidence, &kr.OwnerID, &kr.OwnerName, &kr.CreatedAt, &kr.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	kr.Progress = computeKRProgress(kr.StartValue, kr.TargetValue, kr.CurrentValue)
	_ = s.recalculateObjectiveProgress(ctx, tenantID, in.ObjectiveID)
	return &kr, nil
}

func (s *store) UpdateKeyResult(ctx context.Context, tenantID, id string, in UpdateKeyResultInput) (*KeyResult, error) {
	var kr KeyResult
	err := s.db.QueryRow(ctx, `
		SELECT id, tenant_id, objective_id, title, type, start_value, target_value,
		       current_value, unit, confidence, owner_id, owner_name, created_at, updated_at
		FROM okr_key_results
		WHERE tenant_id = $1 AND id = $2
	`, tenantID, id).Scan(
		&kr.ID, &kr.TenantID, &kr.ObjectiveID, &kr.Title, &kr.Type, &kr.StartValue, &kr.TargetValue,
		&kr.CurrentValue, &kr.Unit, &kr.Confidence, &kr.OwnerID, &kr.OwnerName, &kr.CreatedAt, &kr.UpdatedAt,
	)
	if err != nil {
		return nil, apperr.NotFound.WithMessage("Key result not found")
	}

	if in.Title != nil {
		kr.Title = *in.Title
	}
	if in.TargetValue != nil {
		kr.TargetValue = *in.TargetValue
	}
	if in.CurrentValue != nil {
		kr.CurrentValue = *in.CurrentValue
	}
	if in.Unit != nil {
		kr.Unit = *in.Unit
	}
	if in.Confidence != nil {
		kr.Confidence = *in.Confidence
	}

	err = s.db.QueryRow(ctx, `
		UPDATE okr_key_results
		SET title = $1, target_value = $2, current_value = $3, unit = $4, confidence = $5, updated_at = NOW()
		WHERE tenant_id = $6 AND id = $7
		RETURNING updated_at
	`, kr.Title, kr.TargetValue, kr.CurrentValue, kr.Unit, kr.Confidence, tenantID, id).Scan(&kr.UpdatedAt)
	if err != nil {
		return nil, err
	}

	kr.Progress = computeKRProgress(kr.StartValue, kr.TargetValue, kr.CurrentValue)
	_ = s.recalculateObjectiveProgress(ctx, tenantID, kr.ObjectiveID)
	return &kr, nil
}

func (s *store) DeleteKeyResult(ctx context.Context, tenantID, id string) error {
	var objectiveID string
	err := s.db.QueryRow(ctx, `SELECT objective_id FROM okr_key_results WHERE tenant_id = $1 AND id = $2`, tenantID, id).Scan(&objectiveID)
	if err != nil {
		return apperr.NotFound.WithMessage("Key result not found")
	}

	_, err = s.db.Exec(ctx, `DELETE FROM okr_key_results WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}

	_ = s.recalculateObjectiveProgress(ctx, tenantID, objectiveID)
	return nil
}

func (s *store) CreateCheckin(ctx context.Context, tenantID, keyResultID, userID, userName string, in CreateCheckinInput) (*Checkin, error) {
	var kr KeyResult
	err := s.db.QueryRow(ctx, `
		SELECT id, objective_id, current_value FROM okr_key_results WHERE tenant_id = $1 AND id = $2
	`, tenantID, keyResultID).Scan(&kr.ID, &kr.ObjectiveID, &kr.CurrentValue)
	if err != nil {
		return nil, apperr.NotFound.WithMessage("Key result not found")
	}

	chkid := "chk-" + id.New()
	var chk Checkin
	err = s.db.QueryRow(ctx, `
		INSERT INTO okr_checkins (
			id, tenant_id, key_result_id, objective_id, user_id, user_name,
			previous_value, new_value, confidence, note
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8, $9, $10
		)
		RETURNING id, tenant_id, key_result_id, objective_id, user_id, user_name,
		          previous_value, new_value, confidence, note, created_at
	`, chkid, tenantID, keyResultID, kr.ObjectiveID, userID, userName,
		kr.CurrentValue, in.NewValue, in.Confidence, in.Note).Scan(
		&chk.ID, &chk.TenantID, &chk.KeyResultID, &chk.ObjectiveID, &chk.UserID, &chk.UserName,
		&chk.PreviousValue, &chk.NewValue, &chk.Confidence, &chk.Note, &chk.CreatedAt,
	)
	if err != nil {
		return nil, err
	}

	// Update current value & confidence on key result
	_, _ = s.db.Exec(ctx, `
		UPDATE okr_key_results
		SET current_value = $1, confidence = $2, updated_at = NOW()
		WHERE tenant_id = $3 AND id = $4
	`, in.NewValue, in.Confidence, tenantID, keyResultID)

	_ = s.recalculateObjectiveProgress(ctx, tenantID, kr.ObjectiveID)
	return &chk, nil
}

func (s *store) CheckinsByKeyResult(ctx context.Context, tenantID, keyResultID string) ([]Checkin, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, key_result_id, objective_id, user_id, user_name,
		       previous_value, new_value, confidence, note, created_at
		FROM okr_checkins
		WHERE tenant_id = $1 AND key_result_id = $2
		ORDER BY created_at DESC
	`, tenantID, keyResultID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Checkin
	for rows.Next() {
		var c Checkin
		if err := rows.Scan(
			&c.ID, &c.TenantID, &c.KeyResultID, &c.ObjectiveID, &c.UserID, &c.UserName,
			&c.PreviousValue, &c.NewValue, &c.Confidence, &c.Note, &c.CreatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	if list == nil {
		list = []Checkin{}
	}
	return list, nil
}

func (s *store) recalculateObjectiveProgress(ctx context.Context, tenantID, objectiveID string) error {
	krs, err := s.KeyResultsByObjective(ctx, tenantID, objectiveID)
	if err != nil || len(krs) == 0 {
		return nil
	}

	var totalProgress float64
	for _, kr := range krs {
		totalProgress += kr.Progress
	}
	avgProgress := math.Round((totalProgress/float64(len(krs)))*10) / 10

	var newStatus string
	if avgProgress >= 100 {
		newStatus = "achieved"
	} else if avgProgress >= 70 {
		newStatus = "on_track"
	} else if avgProgress >= 40 {
		newStatus = "at_risk"
	} else {
		newStatus = "behind"
	}

	_, err = s.db.Exec(ctx, `
		UPDATE okr_objectives
		SET progress = $1, status = $2, updated_at = NOW()
		WHERE tenant_id = $3 AND id = $4
	`, avgProgress, newStatus, tenantID, objectiveID)
	return err
}

func (s *store) Stats(ctx context.Context, tenantID, cycleID string) (*OkrStats, error) {
	query := `SELECT status, progress FROM okr_objectives WHERE tenant_id = $1`
	args := []any{tenantID}
	if cycleID != "" {
		args = append(args, cycleID)
		query += ` AND cycle_id = $2`
	}

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var stats OkrStats
	var sumProgress float64
	for rows.Next() {
		var status string
		var progress float64
		if err := rows.Scan(&status, &progress); err != nil {
			return nil, err
		}
		stats.TotalObjectives++
		sumProgress += progress
		switch status {
		case "on_track":
			stats.OnTrackCount++
		case "at_risk":
			stats.AtRiskCount++
		case "behind":
			stats.BehindCount++
		case "achieved":
			stats.AchievedCount++
		}
	}

	if stats.TotalObjectives > 0 {
		stats.AverageProgress = math.Round((sumProgress/float64(stats.TotalObjectives))*10) / 10
	}

	return &stats, nil
}

func itoa(i int) string {
	var b [16]byte
	pos := len(b)
	for i >= 10 {
		pos--
		b[pos] = byte('0' + (i % 10))
		i /= 10
	}
	pos--
	b[pos] = byte('0' + i)
	return string(b[pos:])
}
