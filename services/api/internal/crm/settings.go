package crm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/lark-platform/api/shared/apperr"
	"github.com/lark-platform/api/shared/id"
	"github.com/lark-platform/api/shared/pglock"
	"github.com/lark-platform/api/shared/reqctx"
	"github.com/lark-platform/api/shared/tenantref"
)

type Stage struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
	Kind  string `json:"kind"` // open or won
}

// StageColors is the fixed palette (the web app holds the values). None of them is the red, amber
// or green that mean late, waiting and done.
var StageColors = []string{"slate", "blue", "indigo", "violet", "cyan", "won"}

// Templates are the starter stages per kind of company.
var Templates = map[string][]Stage{
	"goods": {
		{Name: "Mới", Color: "blue"}, {Name: "Liên hệ", Color: "indigo"}, {Name: "Báo giá", Color: "violet"},
		{Name: "Thương lượng", Color: "cyan"}, {Name: "Thắng", Color: "won", Kind: "won"},
	},
	"service": {
		{Name: "Mới", Color: "blue"}, {Name: "Khảo sát", Color: "indigo"}, {Name: "Gửi đề xuất", Color: "violet"},
		{Name: "Thương lượng", Color: "cyan"}, {Name: "Ký hợp đồng", Color: "won", Kind: "won"},
	},
}

func (s *Service) Stages(ctx context.Context) ([]Stage, error) {
	tid := reqctx.TenantID(ctx)
	if err := pglock.SeedOnce(ctx, s.db, "crm_stages", tid, func(tx pglock.DB) error { return seedStages(ctx, tx, tid, "goods") }); err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	return collect(ctx, s.db, `SELECT id, name, color, kind FROM crm_stages WHERE tenant_id=$1 ORDER BY kind = 'won', position, id`, scanStage, tid)
}

func scanStage(r pgx.Rows, st *Stage) error { return r.Scan(&st.ID, &st.Name, &st.Color, &st.Kind) }

func seedStages(ctx context.Context, tx pglock.DB, tid, template string) error {
	for i, st := range Templates[template] {
		if st.Kind == "" {
			st.Kind = "open"
		}
		if _, err := tx.Exec(ctx, `INSERT INTO crm_stages (id, tenant_id, name, color, kind, position) VALUES ($1,$2,$3,$4,$5,$6)`,
			id.New(), tid, st.Name, st.Color, st.Kind, i); err != nil {
			return err
		}
	}
	return nil
}

// pickStage finds a stage, or the first open one for "".
func pickStage(ctx context.Context, tx pgx.Tx, tid, stageID string) (Stage, error) {
	var st Stage
	err := tx.QueryRow(ctx, `SELECT id, name, color, kind FROM crm_stages WHERE tenant_id=$1 AND (id=$2 OR ($2='' AND kind='open'))
		ORDER BY position, id LIMIT 1`, tid, stageID).Scan(&st.ID, &st.Name, &st.Color, &st.Kind)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, apperr.Validation.WithMessage("Giai đoạn này không còn nữa. Hãy tải lại trang.")
	}
	return st, err
}

func (s *Service) stager(ctx context.Context) (Access, error) {
	a, err := s.caller(ctx)
	if err == nil && !a.Stages {
		err = apperr.Forbidden
	}
	return a, err
}

// SaveStages replaces names, colours and order in one go. Stages left out must be empty: a stage
// that still holds deals is removed through DeleteStage, which asks where they should go.
func (s *Service) SaveStages(ctx context.Context, in []Stage) ([]Stage, error) {
	if _, err := s.stager(ctx); err != nil {
		return nil, err
	}
	old, err := s.Stages(ctx)
	if err != nil {
		return nil, err
	}
	won, seen := 0, map[string]bool{}
	for i := range in {
		in[i].Name = strings.TrimSpace(in[i].Name)
		if n := len([]rune(in[i].Name)); n == 0 || n > 40 {
			return nil, apperr.Validation.WithMessage("Tên giai đoạn từ 1 đến 40 ký tự.")
		}
		if !slices.Contains(StageColors, in[i].Color) {
			return nil, apperr.Validation.WithMessage("Màu giai đoạn không có trong bảng màu.")
		}
		at := slices.IndexFunc(old, func(o Stage) bool { return o.ID == in[i].ID })
		switch {
		case in[i].ID == "":
			in[i].Kind = "open"
		case at < 0 || seen[in[i].ID]:
			return nil, apperr.Conflict.WithMessage("Danh sách giai đoạn vừa thay đổi. Hãy tải lại trang.")
		default:
			in[i].Kind = old[at].Kind
			seen[in[i].ID] = true
		}
		if in[i].Kind == "won" {
			won++
		}
	}
	if len(in) > 12 || len(in) < 2 || won != 1 || len(seen) != len(old) {
		return nil, apperr.Validation.WithMessage("Cần ít nhất một giai đoạn đang làm và đúng một giai đoạn thắng, tối đa 12.")
	}
	err = s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		for i, st := range in {
			if st.ID == "" {
				st.ID = id.New()
			}
			if _, err := tx.Exec(ctx, `INSERT INTO crm_stages (id, tenant_id, name, color, kind, position) VALUES ($1,$2,$3,$4,$5,$6)
				ON CONFLICT (id) DO UPDATE SET name=$3, color=$4, position=$6`, st.ID, reqctx.TenantID(ctx), st.Name, st.Color, st.Kind, i); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	s.audit.Record(ctx, "crm.stages_changed", "crm", "stages", map[string]any{"before": names(old), "after": names(in)})
	return s.Stages(ctx)
}

func names(in []Stage) string {
	out := make([]string, len(in))
	for i, st := range in {
		out[i] = st.Name
	}
	return strings.Join(out, ", ")
}

// DeleteStage removes a stage after moving its deals to another one.
func (s *Service) DeleteStage(ctx context.Context, stageID, moveTo string) ([]Stage, error) {
	if _, err := s.stager(ctx); err != nil {
		return nil, err
	}
	tid := reqctx.TenantID(ctx)
	var gone, to Stage
	var n int64
	err := s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		// Moves into this stage wait here, then find it gone.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, "crm-col:"+stageID); err != nil {
			return err
		}
		var err error
		if gone, err = pickStage(ctx, tx, tid, stageID); err != nil {
			return err
		}
		if gone.Kind == "won" {
			return apperr.Validation.WithMessage("Giai đoạn thắng không xóa được, chỉ đổi tên.")
		}
		if to, err = pickStage(ctx, tx, tid, moveTo); err != nil {
			return err
		}
		if to.ID == gone.ID || to.Kind == "won" {
			return apperr.Validation.WithMessage("Hãy chọn một giai đoạn đang làm khác để chuyển khách sang.")
		}
		tag, err := tx.Exec(ctx, `UPDATE crm_deals SET stage_id=$3, stage_since=now(), version=version+1 WHERE tenant_id=$1 AND stage_id=$2`, tid, gone.ID, to.ID)
		if err != nil {
			return err
		}
		n = tag.RowsAffected()
		_, err = tx.Exec(ctx, `DELETE FROM crm_stages WHERE tenant_id=$1 AND id=$2`, tid, gone.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.audit.Record(ctx, "crm.stage_deleted", "crm", "stages", map[string]any{"before": gone.Name, "after": fmt.Sprintf("%d khách sang %s", n, to.Name)})
	return s.Stages(ctx)
}

// UseTemplate swaps in the starter stages of a kind of company, while there are no deals yet.
func (s *Service) UseTemplate(ctx context.Context, template string) ([]Stage, error) {
	if _, err := s.configurer(ctx); err != nil {
		return nil, err
	}
	if _, ok := Templates[template]; !ok {
		return nil, apperr.Validation
	}
	tid := reqctx.TenantID(ctx)
	err := s.change(ctx, func(tx pgx.Tx, _ func(string, string, map[string]any) error) error {
		var used bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM crm_deals WHERE tenant_id=$1)`, tid).Scan(&used); err != nil {
			return err
		}
		if used {
			return apperr.Conflict.WithMessage("Đã có khách trong bảng nên không thay cả bộ được. Hãy sửa từng giai đoạn.")
		}
		if _, err := tx.Exec(ctx, `DELETE FROM crm_stages WHERE tenant_id=$1`, tid); err != nil {
			return err
		}
		return seedStages(ctx, tx, tid, template)
	})
	if err != nil {
		return nil, err
	}
	s.audit.Record(ctx, "crm.stages_changed", "crm", "stages", map[string]any{"before": "", "after": names(Templates[template])})
	return s.Stages(ctx)
}

// ── what the web app needs first ──────────────────────────────────────────

type Person struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

type Me struct {
	Role        string   `json:"role"`
	See         string   `json:"see"` // own, dept or all, as it applies to this person
	Leads       bool     `json:"leads"`
	Sells       bool     `json:"sells"`
	Export      bool     `json:"export"`
	Delete      bool     `json:"delete"`
	Stages      bool     `json:"stages"`
	Configure   bool     `json:"configure"`
	IdleDays    int      `json:"idle_days"`
	RequireNext bool     `json:"require_next"`
	StageList   []Stage  `json:"stage_list"`
	People      []Person `json:"people"` // whose customers this person may open
	LostReasons []string `json:"lost_reasons"`
}

// Me never fails for lack of a role: the menu asks it whether to show the CRM at all.
func (s *Service) Me(ctx context.Context) (Me, error) {
	a, err := s.caller(ctx)
	if err != nil {
		return Me{}, err
	}
	m := Me{Role: a.Role, Leads: a.leads(), Sells: a.Sells(), Export: a.Export, Delete: a.Delete, Stages: a.Stages, Configure: a.Configure,
		IdleDays: a.Policy.IdleDays, RequireNext: a.Policy.RequireNext, StageList: []Stage{}, People: []Person{}, LostReasons: LostReasons}
	if a.Role == "" {
		return m, nil
	}
	switch {
	case a.SeeAll:
		m.See = "all"
	case len(a.See) > 1:
		m.See = "dept"
	default:
		m.See = "own"
	}
	if m.StageList, err = s.Stages(ctx); err != nil {
		return m, err
	}
	m.People, err = collect(ctx, s.db, `SELECT u.id, u.display_name, COALESCE(r.role, '') FROM users u
		JOIN memberships ms ON ms.user_id=u.id AND ms.tenant_id=$1 AND ms.status='active'
		LEFT JOIN crm_roles r ON r.tenant_id=$1 AND r.user_id=u.id
		WHERE ($2 OR u.id = ANY($3)) AND (r.role IN ('seller','lead') OR u.id=$4
			OR EXISTS (SELECT 1 FROM crm_customers c WHERE c.tenant_id=$1 AND c.owner_id=u.id AND c.deleted_at IS NULL))
		ORDER BY u.display_name`, func(r pgx.Rows, p *Person) error { return r.Scan(&p.ID, &p.Name, &p.Role) },
		reqctx.TenantID(ctx), a.SeeAll, a.See, a.UserID)
	return m, err
}

// ── policy ────────────────────────────────────────────────────────────────

type PolicyView struct {
	Policy Policy   `json:"policy"`
	Impact []string `json:"impact"` // what saving would change, in plain words
}

func (s *Service) GetPolicy(ctx context.Context) (Policy, error) {
	a, err := s.configurer(ctx)
	return a.Policy, err
}

// SetPolicy saves the rules, or with dryRun only says whom the change would touch. It takes effect
// on the next request: the rules are read from the database every time.
func (s *Service) SetPolicy(ctx context.Context, p Policy, dryRun bool) (PolicyView, error) {
	a, err := s.configurer(ctx)
	if err != nil {
		return PolicyView{}, err
	}
	old := a.Policy
	t, _ := reqctx.TenantFrom(ctx)
	if p.AdminSees != old.AdminSees && t.Role != "OWNER" {
		return PolicyView{}, apperr.Forbidden.WithMessage("Chỉ chủ công ty đổi được quyền xem khách của Quản trị.")
	}
	v := PolicyView{Policy: p}
	if v.Impact, err = s.impact(ctx, old, p); err != nil || dryRun || old == p {
		return v, err
	}
	raw, _ := json.Marshal(p)
	if _, err := s.db.Exec(ctx, `INSERT INTO tenant_settings (tenant_id, crm) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET crm=$2`, t.ID, raw); err != nil {
		return v, apperr.Internal.WithCause(err)
	}
	before, after := diff(old, p)
	s.audit.Record(ctx, "crm.policy_changed", "crm", "policy", map[string]any{"before": before, "after": after})
	s.changed(ctx, t.ID)
	return v, nil
}

func (s *Service) impact(ctx context.Context, old, p Policy) ([]string, error) {
	tid := reqctx.TenantID(ctx)
	var sellers, leads, viewers, admins, idleOld, idleNew int
	err := s.db.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM crm_roles r JOIN memberships m USING (tenant_id, user_id) WHERE r.tenant_id=$1 AND m.status='active' AND r.role='seller'),
		(SELECT count(*) FROM crm_roles r JOIN memberships m USING (tenant_id, user_id) WHERE r.tenant_id=$1 AND m.status='active' AND r.role='lead'),
		(SELECT count(*) FROM crm_roles r JOIN memberships m USING (tenant_id, user_id) WHERE r.tenant_id=$1 AND m.status='active' AND r.role='viewer'),
		(SELECT count(*) FROM memberships WHERE tenant_id=$1 AND status='active' AND role='ADMIN'),
		count(*) FILTER (WHERE d.last_activity_at < now() - make_interval(days => $2)),
		count(*) FILTER (WHERE d.last_activity_at < now() - make_interval(days => $3))
		FROM crm_deals d JOIN crm_customers c ON c.id=d.customer_id
		WHERE d.tenant_id=$1 AND d.won_at IS NULL AND d.lost_at IS NULL AND c.deleted_at IS NULL`, tid, old.IdleDays, p.IdleDays).
		Scan(&sellers, &leads, &viewers, &admins, &idleOld, &idleNew)
	if err != nil {
		return nil, apperr.Internal.WithCause(err)
	}
	out := []string{}
	add := func(changed bool, format string, args ...any) {
		if changed {
			out = append(out, fmt.Sprintf(format, args...))
		}
	}
	add(p.See != old.See, "%d nhân viên bán hàng sẽ thấy %s", sellers, map[string]string{"own": "chỉ khách của mình", "dept": "khách của cả phòng", "all": "khách của cả công ty"}[p.See])
	add(p.LeadExport != old.LeadExport, "%d trưởng nhóm %s xuất Excel", leads, may(p.LeadExport))
	add(p.LeadDelete != old.LeadDelete, "%d trưởng nhóm %s xóa khách", leads, may(p.LeadDelete))
	add(p.MaskPhone != old.MaskPhone, "%d người chỉ xem %s đủ số điện thoại", viewers, map[bool]string{true: "không còn thấy", false: "sẽ thấy"}[p.MaskPhone])
	add(p.AdminSees != old.AdminSees, "%d quản trị viên %s xem khách và doanh số", admins, may(p.AdminSees))
	add(p.RequireNext != old.RequireNext, "chuyển giai đoạn %s có việc tiếp theo", map[bool]string{true: "bắt buộc phải", false: "không cần"}[p.RequireNext])
	add(p.IdleDays != old.IdleDays, "%d khách sẽ bị báo im lâu, hiện là %d", idleNew, idleOld)
	add(p.RemindHour != old.RemindHour, "nhắc việc trong ngày lúc %d giờ", p.RemindHour)
	return out, nil
}

func may(yes bool) string {
	if yes {
		return "được"
	}
	return "không còn được"
}

// diff names the changed rules for the log, before and after.
func diff(old, p Policy) (string, string) {
	view := func(x Policy) [][2]string {
		yn := func(b bool) string { return map[bool]string{true: "bật", false: "tắt"}[b] }
		return [][2]string{
			{"Ai xem được khách", map[string]string{"own": "của mình", "dept": "cả phòng", "all": "cả công ty"}[x.See]},
			{"Trưởng nhóm xuất Excel", yn(x.LeadExport)}, {"Trưởng nhóm xóa khách", yn(x.LeadDelete)},
			{"Che số điện thoại", yn(x.MaskPhone)}, {"Quản trị xem khách", yn(x.AdminSees)},
			{"Bắt buộc việc tiếp theo", yn(x.RequireNext)}, {"Số ngày coi là im", fmt.Sprint(x.IdleDays)}, {"Giờ nhắc", fmt.Sprint(x.RemindHour)},
		}
	}
	a, b := view(old), view(p)
	var was, now []string
	for i := range a {
		if a[i] != b[i] {
			was, now = append(was, a[i][0]+": "+a[i][1]), append(now, b[i][0]+": "+b[i][1])
		}
	}
	return strings.Join(was, "; "), strings.Join(now, "; ")
}

// ── roles, targets, "what may this person do" ─────────────────────────────

type RoleRow struct {
	UserID     string `json:"user_id"`
	Name       string `json:"name"`
	Email      string `json:"email"`
	WsRole     string `json:"ws_role"`
	Department string `json:"department"`
	Role       string `json:"role"`
	Customers  int    `json:"customers"`
	Target     int64  `json:"target"` // this month
}

func (s *Service) Roles(ctx context.Context) ([]RoleRow, error) {
	if _, err := s.configurer(ctx); err != nil {
		return nil, err
	}
	return collect(ctx, s.db, `
		SELECT u.id, u.display_name, u.email, m.role,
		       COALESCE((SELECT string_agg(d.name, ', ' ORDER BY d.name) FROM department_members dm JOIN departments d ON d.id=dm.department_id
		                 WHERE dm.tenant_id=$1 AND dm.user_id=u.id), ''),
		       COALESCE(r.role, ''),
		       (SELECT count(*) FROM crm_customers c WHERE c.tenant_id=$1 AND c.owner_id=u.id AND c.deleted_at IS NULL),
		       COALESCE((SELECT amount FROM crm_targets t WHERE t.tenant_id=$1 AND t.user_id=u.id AND t.month=$2), 0)
		FROM memberships m JOIN users u ON u.id=m.user_id
		LEFT JOIN crm_roles r ON r.tenant_id=$1 AND r.user_id=u.id
		WHERE m.tenant_id=$1 AND m.status='active' AND m.role <> 'GUEST'
		ORDER BY r.role IS NULL, 5, u.display_name`,
		func(r pgx.Rows, x *RoleRow) error {
			return r.Scan(&x.UserID, &x.Name, &x.Email, &x.WsRole, &x.Department, &x.Role, &x.Customers, &x.Target)
		}, reqctx.TenantID(ctx), s.now().In(vn).Format("2006-01"))
}

// SetRole gives, changes or ("") removes someone's CRM role.
func (s *Service) SetRole(ctx context.Context, userID, role string) error {
	if _, err := s.configurer(ctx); err != nil {
		return err
	}
	tid := reqctx.TenantID(ctx)
	if err := tenantref.CheckMember(ctx, s.db, tid, userID); err != nil {
		return err
	}
	if role == "" || role == "viewer" {
		if err := s.HoldsCustomers(ctx, userID); err != nil {
			return apperr.As(err).WithMessage(strings.Replace(apperr.As(err).Message, "rồi khóa", "rồi đổi vai trò", 1))
		}
	}
	var old string
	err := s.db.QueryRow(ctx, `SELECT role FROM crm_roles WHERE tenant_id=$1 AND user_id=$2`, tid, userID).Scan(&old)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return apperr.Internal.WithCause(err)
	}
	if old == role {
		return nil
	}
	if role == "" {
		_, err = s.db.Exec(ctx, `DELETE FROM crm_roles WHERE tenant_id=$1 AND user_id=$2`, tid, userID)
	} else {
		_, err = s.db.Exec(ctx, `INSERT INTO crm_roles (tenant_id, user_id, role) VALUES ($1,$2,$3)
			ON CONFLICT (tenant_id, user_id) DO UPDATE SET role=$3, updated_at=now()`, tid, userID, role)
	}
	if err != nil {
		return apperr.Internal.WithCause(err)
	}
	who := s.name(ctx, userID)
	s.audit.Record(ctx, "crm.role_changed", "crm", userID, map[string]any{"before": who + ": " + roleName[old], "after": who + ": " + roleName[role]})
	s.changed(ctx, tid)
	if s.live != nil {
		s.live(ctx, tid, []string{userID}, "crm") // also when the role was just taken away
	}
	return nil
}

var roleName = map[string]string{"": "chưa có", "seller": "Nhân viên bán hàng", "lead": "Trưởng nhóm bán hàng", "viewer": "Chỉ xem",
	"owner": "Chủ công ty", "admin": "Quản trị"}

// SetTarget sets someone's sales target for a month. A lead sets them for their own people.
func (s *Service) SetTarget(ctx context.Context, userID, month string, amount int64) error {
	a, err := s.stager(ctx)
	if err != nil {
		return err
	}
	if _, err := time.Parse("2006-01", month); err != nil {
		return apperr.Validation.WithMessage("Tháng chưa đúng.")
	}
	if !a.Configure && !a.canEdit(&userID) {
		return apperr.Forbidden.WithMessage("Chỉ đặt được mục tiêu cho người trong nhóm mình.")
	}
	tid := reqctx.TenantID(ctx)
	if err := tenantref.CheckMember(ctx, s.db, tid, userID); err != nil {
		return err
	}
	if _, err := s.db.Exec(ctx, `INSERT INTO crm_targets (tenant_id, user_id, month, amount) VALUES ($1,$2,$3,$4)
		ON CONFLICT (tenant_id, month, user_id) DO UPDATE SET amount=$4`, tid, userID, month, amount); err != nil {
		return apperr.Internal.WithCause(err)
	}
	s.audit.Record(ctx, "crm.target_changed", "crm", userID, map[string]any{"before": "", "after": s.name(ctx, userID) + ", tháng " + month + ": " + dong(amount)})
	s.changed(ctx, tid)
	return nil
}

type Rule struct {
	What    string `json:"what"`
	Allowed bool   `json:"allowed"`
	Detail  string `json:"detail"`
	Why     string `json:"why"`
}

// Explain says what one person may do and which role or rule makes it so. It asks accessOf, the
// same function every request goes through.
func (s *Service) Explain(ctx context.Context, userID string) ([]Rule, error) {
	me, err := s.configurer(ctx)
	if err != nil {
		return nil, err
	}
	a, err := s.accessOf(ctx, reqctx.TenantID(ctx), userID, me.Policy)
	if err != nil {
		return nil, err
	}
	role := "Vai trò " + roleName[a.Role]
	if a.Role == "" {
		why := "Chưa được giao vai trò trong Bán hàng"
		if a.Configure {
			why = "Chính sách Quản trị xem khách đang tắt"
		}
		return []Rule{{"Xem khách", false, "", why}, {"Đổi chính sách và vai trò", a.Configure, "", "Vai trò trong công ty"}}, nil
	}
	seeWhy, seeWhat := role, "Cả công ty"
	if a.Role == "seller" || a.Role == "viewer" || (a.Role == "lead" && a.SeeAll) {
		seeWhy = "Chính sách Ai xem được khách"
	}
	if !a.SeeAll {
		seeWhat = "Chỉ khách của mình"
		if n := len(a.See); a.Role == "lead" {
			seeWhat = fmt.Sprintf("Khách của %d người trong nhóm và khách chưa ai nhận", n)
		} else if n > 1 {
			seeWhat = "Khách của cả phòng"
		}
	}
	editWhat := map[string]string{"owner": "Mọi khách", "admin": "Mọi khách", "lead": "Khách của nhóm", "seller": "Khách của mình"}[a.Role]
	byPolicy := func(rule string) string {
		if a.Role == "lead" {
			return "Chính sách " + rule
		}
		return role
	}
	return []Rule{
		{"Xem khách", true, seeWhat, seeWhy},
		{"Thêm và sửa khách", a.Sells(), editWhat, role},
		{"Giao khách cho người khác", a.leads(), "", role},
		{"Xem đủ số điện thoại", !a.MaskPhone, "", map[bool]string{true: "Chính sách Che số điện thoại", false: role}[a.Role == "viewer"]},
		{"Xuất Excel", a.Export, "", byPolicy("Trưởng nhóm xuất Excel")},
		{"Xóa khách", a.Delete, "", byPolicy("Trưởng nhóm xóa khách")},
		{"Đổi giai đoạn và mục tiêu", a.Stages, "", role},
		{"Đổi chính sách và vai trò", a.Configure, "", "Vai trò trong công ty"},
	}, nil
}

type LogEntry struct {
	ID        string          `json:"id"`
	Action    string          `json:"action"`
	ActorName string          `json:"actor_name"`
	Metadata  json.RawMessage `json:"metadata"`
	CreatedAt time.Time       `json:"created_at"`
}

func (s *Service) Log(ctx context.Context) ([]LogEntry, error) {
	if _, err := s.configurer(ctx); err != nil {
		return nil, err
	}
	return collect(ctx, s.db, `SELECT l.id, l.action, COALESCE(u.display_name, ''), l.metadata, l.created_at
		FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id
		WHERE l.tenant_id=$1 AND l.resource_type='crm' ORDER BY l.created_at DESC LIMIT 200`,
		func(r pgx.Rows, x *LogEntry) error {
			return r.Scan(&x.ID, &x.Action, &x.ActorName, &x.Metadata, &x.CreatedAt)
		}, reqctx.TenantID(ctx))
}
