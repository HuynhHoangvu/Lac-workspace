package archives

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/fileaccess"
	"github.com/lark-platform/api/shared/ownership"
	"github.com/lark-platform/api/shared/reqctx"
)

type Service struct{ db *pgxpool.Pool }

type Record struct {
	ID                  string     `json:"id"`
	Code                string     `json:"record_code"`
	Title               string     `json:"title"`
	Category            string     `json:"category"`
	Department          string     `json:"department"`
	SecurityLevel       string     `json:"security_level"`
	RetentionPeriod     string     `json:"retention_period"`
	FileName            string     `json:"file_name"`
	FileID              *string    `json:"file_id,omitempty"`
	HasDigitalSignature bool       `json:"has_digital_signature"`
	SignedBy            *string    `json:"signed_by,omitempty"`
	SignedAt            *time.Time `json:"signed_at,omitempty"`
	BoxNumber           *string    `json:"box_number,omitempty"`
	Description         string     `json:"description"`
	CreatedBy           string     `json:"created_by"`
	CreatedAt           time.Time  `json:"created_at"`
	ExpiresAt           *time.Time `json:"expires_at,omitempty"`
}

type CreateInput struct {
	Title           string  `json:"title"`
	Category        string  `json:"category"`
	Department      string  `json:"department"`
	SecurityLevel   string  `json:"security_level"`
	RetentionPeriod string  `json:"retention_period"`
	FileName        string  `json:"file_name"`
	FileID          *string `json:"file_id"`
	BoxNumber       *string `json:"box_number"`
	Description     string  `json:"description"`
}

const cols = `id, code, title, category, department, security_level, retention_period, file_name, file_id,
	has_digital_signature, signed_by, signed_at, box_number, description, created_by, created_at, expires_at`

func scan(row pgx.Row) (Record, error) {
	var r Record
	err := row.Scan(&r.ID, &r.Code, &r.Title, &r.Category, &r.Department, &r.SecurityLevel, &r.RetentionPeriod,
		&r.FileName, &r.FileID, &r.HasDigitalSignature, &r.SignedBy, &r.SignedAt, &r.BoxNumber,
		&r.Description, &r.CreatedBy, &r.CreatedAt, &r.ExpiresAt)
	return r, err
}

// visible lists the security levels a role may read: guests see public, members add internal,
// admins and owners see everything.
func visible(role string) []string {
	switch role {
	case "OWNER", "ADMIN":
		return []string{"public", "internal", "confidential"}
	case "MEMBER":
		return []string{"public", "internal"}
	}
	return []string{"public"}
}

var (
	categoryPrefix = map[string]string{"phap_ly": "PL", "hop_dong": "HD", "nhan_su": "NS", "tai_chinh": "TC", "du_an": "DA"}
	retentionYears = map[string]int{"1_year": 1, "5_years": 5, "10_years": 10}
	levels         = map[string]bool{"public": true, "internal": true, "confidential": true}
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
	return apperr.Internal.WithCause(err)
}

func (s *Service) List(ctx context.Context, category, level, q string) ([]Record, error) {
	t, _ := reqctx.TenantFrom(ctx)
	rows, err := s.db.Query(ctx, `SELECT `+cols+` FROM archive_records
		WHERE tenant_id=$1 AND security_level = ANY($2)
		  AND ($3='' OR category=$3) AND ($4='' OR security_level=$4)
		  AND ($5='' OR title ILIKE '%'||$5||'%' OR code ILIKE '%'||$5||'%')
		ORDER BY created_at DESC LIMIT 500`, t.ID, visible(t.Role), category, level, q)
	if err != nil {
		return nil, wrap(err)
	}
	defer rows.Close()
	out := []Record{}
	for rows.Next() {
		r, err := scan(rows)
		if err != nil {
			return nil, wrap(err)
		}
		out = append(out, r)
	}
	return out, wrap(rows.Err())
}

func (s *Service) Get(ctx context.Context, id string) (Record, error) {
	t, _ := reqctx.TenantFrom(ctx)
	r, err := scan(s.db.QueryRow(ctx, `SELECT `+cols+` FROM archive_records
		WHERE tenant_id=$1 AND id=$2 AND security_level = ANY($3)`, t.ID, id, visible(t.Role)))
	return r, wrap(err)
}

func (s *Service) Create(ctx context.Context, in CreateInput) (Record, error) {
	t, _ := reqctx.TenantFrom(ctx)
	ident, _ := reqctx.IdentityFrom(ctx)
	in.Title = strings.TrimSpace(in.Title)
	if in.SecurityLevel == "" {
		in.SecurityLevel = "internal"
	}
	if in.RetentionPeriod == "" {
		in.RetentionPeriod = "5_years"
	}
	prefix, okCat := categoryPrefix[in.Category]
	okRet := in.RetentionPeriod == "permanent" || retentionYears[in.RetentionPeriod] > 0
	if in.Title == "" || len(in.Title) > 300 || !okCat || !okRet || !levels[in.SecurityLevel] {
		return Record{}, apperr.Validation
	}
	// Nobody may file a record above their own reading level.
	if !contains(visible(t.Role), in.SecurityLevel) {
		return Record{}, apperr.Forbidden
	}
	if in.FileID != nil && *in.FileID != "" {
		if err := fileaccess.Check(ctx, s.db, *in.FileID); err != nil {
			return Record{}, apperr.Validation.WithFields(map[string]any{"file_id": "not found"})
		}
	}
	now := time.Now()
	var expires *time.Time
	if y, ok := retentionYears[in.RetentionPeriod]; ok {
		e := now.AddDate(y, 0, 0)
		expires = &e
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return Record{}, wrap(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var n int
	// Atomic per-tenant per-year counter so concurrent filings never share a code.
	if err := tx.QueryRow(ctx, `INSERT INTO archive_counters(tenant_id, year, n) VALUES ($1,$2,1)
		ON CONFLICT (tenant_id, year) DO UPDATE SET n = archive_counters.n + 1 RETURNING n`, t.ID, now.Year()).Scan(&n); err != nil {
		return Record{}, wrap(err)
	}
	code := fmt.Sprintf("HS-%s-%d-%03d", prefix, now.Year(), n)
	r, err := scan(tx.QueryRow(ctx, `INSERT INTO archive_records(tenant_id, code, title, category, department, security_level,
		retention_period, file_name, file_id, box_number, description, created_by, expires_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING `+cols,
		t.ID, code, in.Title, in.Category, in.Department, in.SecurityLevel, in.RetentionPeriod,
		in.FileName, in.FileID, in.BoxNumber, in.Description, ident.UserID, expires))
	if err != nil {
		return Record{}, wrap(err)
	}
	return r, wrap(tx.Commit(ctx))
}

// Sign records who signed and when. shortcut: no certificate authority yet, so this is an
// attestation by the logged-in user, not a qualified e-signature; upgrade with a CA in Phase D.
func (s *Service) Sign(ctx context.Context, id string) (Record, error) {
	t, _ := reqctx.TenantFrom(ctx)
	// Read first: a record above the caller's level stays NotFound.
	if _, err := s.Get(ctx, id); err != nil {
		return Record{}, err
	}
	if err := ownership.Require(ctx, s.db, `SELECT ARRAY[created_by] FROM archive_records WHERE id = $1 AND tenant_id = $2`, id); err != nil {
		return Record{}, err
	}
	ident, _ := reqctx.IdentityFrom(ctx)
	r, err := scan(s.db.QueryRow(ctx, `UPDATE archive_records SET has_digital_signature=true, signed_by=$3, signed_at=now()
		WHERE tenant_id=$1 AND id=$2 AND security_level = ANY($4) AND NOT has_digital_signature RETURNING `+cols,
		t.ID, id, ident.UserID, visible(t.Role)))
	return r, wrap(err)
}

func (s *Service) Delete(ctx context.Context, id string) error {
	t, _ := reqctx.TenantFrom(ctx)
	if t.Role != "OWNER" && t.Role != "ADMIN" {
		return apperr.Forbidden
	}
	tag, err := s.db.Exec(ctx, `DELETE FROM archive_records WHERE tenant_id=$1 AND id=$2`, t.ID, id)
	if err != nil {
		return wrap(err)
	}
	if tag.RowsAffected() == 0 {
		return apperr.NotFound
	}
	return nil
}

func contains(l []string, v string) bool {
	for _, x := range l {
		if x == v {
			return true
		}
	}
	return false
}
