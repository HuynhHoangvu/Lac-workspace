package slides

import (
	"context"
	"encoding/json"
	"errors"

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
	return pglock.SeedOnce(ctx, s.db, "slide_decks", tenantID, func(tx pglock.DB) error {
		return (&store{db: tx}).seedDefaults(ctx, tenantID, userID, userName)
	})
}

func (s *store) seedDefaults(ctx context.Context, tenantID, userID, userName string) error {
	deckID := "deck-" + id.New()
	_, err := s.db.Exec(ctx, `
		INSERT INTO slide_decks (id, tenant_id, title, description, theme, aspect_ratio, visibility, created_by, creator_name)
		VALUES ($1, $2, $3, $4, 'light', '16:9', 'workspace', $5, $6)
	`, deckID, tenantID, "Chiến lược Phát triển & Tăng trưởng Hệ sinh thái LẠC 2026 - 2027",
		"Bản trình chiếu định hướng phát triển sản phẩm, mục tiêu tăng trưởng và lộ trình tính năng toàn diện cho doanh nghiệp.",
		userID, userName)
	if err != nil {
		return err
	}

	sld1 := "sld-" + id.New()
	sld2 := "sld-" + id.New()
	sld3 := "sld-" + id.New()

	c1, _ := json.Marshal(map[string]any{"presenter": "Ban Giám đốc & Đội ngũ Sản phẩm", "date": "Quý 4, 2026"})
	bg1, _ := json.Marshal(map[string]any{"type": "color", "value": "#000000", "text_color": "#ffffff"})
	_, _ = s.db.Exec(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
		VALUES ($1, $2, $3, 0, 'title_slide', $4, $5, $6, $7, $8)
	`, sld1, tenantID, deckID, "Hệ sinh thái Số Toàn diện LẠC", "Kết nối để cùng tiến xa · Kế hoạch Hành động & Đột phá 2026 - 2027",
		c1, "Chào mừng toàn thể đội ngũ đến với buổi thuyết trình chiến lược phát triển LẠC giai đoạn mới.", bg1)

	c2, _ := json.Marshal(map[string]any{"metric": "15,000+", "metric_label": "Người dùng hoạt động hàng tháng (MAU)", "detail": "Thời gian phản hồi P95 đạt dưới 120ms với tỷ lệ sẵn sàng 99.95%"})
	bg2, _ := json.Marshal(map[string]any{"type": "color", "value": "#ffffff", "text_color": "#000000"})
	_, _ = s.db.Exec(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
		VALUES ($1, $2, $3, 1, 'metric_highlight', $4, $5, $6, $7, $8)
	`, sld2, tenantID, deckID, "Cột mốc Tăng trưởng Vượt bậc", "Chỉ số hoạt động thực tế quý 4 năm 2026",
		c2, "Nhấn mạnh vào nỗ lực tối ưu hạ tầng và mức độ đón nhận mạnh mẽ từ các doanh nghiệp SME tại Việt Nam.", bg2)

	c3, _ := json.Marshal(map[string]any{"bullets": []string{
		"Chấm công GPS & Khu vực thông minh (Attendance)",
		"Quy trình Phê duyệt điện tử đa cấp (Approval)",
		"Biểu mẫu Khảo sát & Thu thập phản hồi (Forms)",
		"Biên bản họp & Trợ lý tóm tắt thông minh (Minutes AI)",
		"Quản lý Mục tiêu & Kết quả then chốt (OKR)",
	}})
	_, _ = s.db.Exec(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
		VALUES ($1, $2, $3, 2, 'bullets', $4, $5, $6, $7, $8)
	`, sld3, tenantID, deckID, "Các Phân hệ Trọng tâm Đã Hoàn thiện", "Chuẩn hóa trải nghiệm vận hành số đồng nhất",
		c3, "Đi qua từng module cốt lõi đã sẵn sàng phục vụ toàn diện doanh nghiệp.", bg2)

	return nil
}

func (s *store) Decks(ctx context.Context, tenantID, search string) ([]SlideDeck, error) {
	query := `
		SELECT d.id, d.tenant_id, d.space_id, d.title, d.description, d.theme, d.aspect_ratio,
		       d.visibility, d.created_by, d.creator_name, d.created_at, d.updated_at,
		       COALESCE((SELECT COUNT(*) FROM slides WHERE slides.deck_id = d.id AND slides.tenant_id = d.tenant_id), 0) AS slide_count
		FROM slide_decks d
		WHERE d.tenant_id = $1
	`
	args := []any{tenantID}
	if search != "" {
		args = append(args, "%"+search+"%")
		query += ` AND (d.title ILIKE $2 OR d.description ILIKE $2)`
	}
	query += ` ORDER BY d.updated_at DESC`

	rows, err := s.db.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []SlideDeck
	for rows.Next() {
		var d SlideDeck
		if err := rows.Scan(
			&d.ID, &d.TenantID, &d.SpaceID, &d.Title, &d.Description, &d.Theme,
			&d.AspectRatio, &d.Visibility, &d.CreatedBy, &d.CreatorName,
			&d.CreatedAt, &d.UpdatedAt, &d.SlideCount,
		); err != nil {
			return nil, err
		}
		list = append(list, d)
	}
	if list == nil {
		list = []SlideDeck{}
	}
	return list, nil
}

func (s *store) DeckByID(ctx context.Context, tenantID, id string) (*SlideDeck, error) {
	var d SlideDeck
	err := s.db.QueryRow(ctx, `
		SELECT d.id, d.tenant_id, d.space_id, d.title, d.description, d.theme, d.aspect_ratio,
		       d.visibility, d.created_by, d.creator_name, d.created_at, d.updated_at,
		       COALESCE((SELECT COUNT(*) FROM slides WHERE slides.deck_id = d.id AND slides.tenant_id = d.tenant_id), 0) AS slide_count
		FROM slide_decks d
		WHERE d.tenant_id = $1 AND d.id = $2
	`, tenantID, id).Scan(
		&d.ID, &d.TenantID, &d.SpaceID, &d.Title, &d.Description, &d.Theme,
		&d.AspectRatio, &d.Visibility, &d.CreatedBy, &d.CreatorName,
		&d.CreatedAt, &d.UpdatedAt, &d.SlideCount,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound.WithMessage("Slide deck not found")
		}
		return nil, err
	}

	slides, err := s.SlidesByDeck(ctx, tenantID, d.ID)
	if err == nil {
		d.Slides = slides
	} else {
		d.Slides = []Slide{}
	}

	return &d, nil
}

func (s *store) CreateDeck(ctx context.Context, tenantID, userID, userName string, in CreateDeckInput) (*SlideDeck, error) {
	did := "deck-" + id.New()
	theme := in.Theme
	if theme == "" {
		theme = "light"
	}
	ratio := in.AspectRatio
	if ratio == "" {
		ratio = "16:9"
	}
	vis := in.Visibility
	if vis == "" {
		vis = "workspace"
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var d SlideDeck
	err = tx.QueryRow(ctx, `
		INSERT INTO slide_decks (id, tenant_id, space_id, title, description, theme, aspect_ratio, visibility, created_by, creator_name)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		RETURNING id, tenant_id, space_id, title, description, theme, aspect_ratio, visibility, created_by, creator_name, created_at, updated_at
	`, did, tenantID, in.SpaceID, in.Title, in.Description, theme, ratio, vis, userID, userName).Scan(
		&d.ID, &d.TenantID, &d.SpaceID, &d.Title, &d.Description, &d.Theme,
		&d.AspectRatio, &d.Visibility, &d.CreatedBy, &d.CreatorName, &d.CreatedAt, &d.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	// Create initial title slide
	sldID := "sld-" + id.New()
	cJSON, _ := json.Marshal(map[string]any{"presenter": userName, "date": "Hôm nay"})
	bgJSON, _ := json.Marshal(map[string]any{"type": "color", "value": "#000000", "text_color": "#ffffff"})

	_, err = tx.Exec(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
		VALUES ($1, $2, $3, 0, 'title_slide', $4, $5, $6, '', $7)
	`, sldID, tenantID, did, in.Title, "Bản trình chiếu mới", cJSON, bgJSON)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return s.DeckByID(ctx, tenantID, did)
}

func (s *store) UpdateDeck(ctx context.Context, tenantID, id string, in UpdateDeckInput) (*SlideDeck, error) {
	current, err := s.DeckByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	title := current.Title
	if in.Title != nil {
		title = *in.Title
	}
	desc := current.Description
	if in.Description != nil {
		desc = *in.Description
	}
	theme := current.Theme
	if in.Theme != nil {
		theme = *in.Theme
	}
	ratio := current.AspectRatio
	if in.AspectRatio != nil {
		ratio = *in.AspectRatio
	}
	vis := current.Visibility
	if in.Visibility != nil {
		vis = *in.Visibility
	}

	var d SlideDeck
	err = s.db.QueryRow(ctx, `
		UPDATE slide_decks
		SET title = $1, description = $2, theme = $3, aspect_ratio = $4, visibility = $5, updated_at = NOW()
		WHERE tenant_id = $6 AND id = $7
		RETURNING id, tenant_id, space_id, title, description, theme, aspect_ratio, visibility, created_by, creator_name, created_at, updated_at
	`, title, desc, theme, ratio, vis, tenantID, id).Scan(
		&d.ID, &d.TenantID, &d.SpaceID, &d.Title, &d.Description, &d.Theme,
		&d.AspectRatio, &d.Visibility, &d.CreatedBy, &d.CreatorName, &d.CreatedAt, &d.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	slides, _ := s.SlidesByDeck(ctx, tenantID, d.ID)
	d.Slides = slides
	d.SlideCount = len(slides)
	return &d, nil
}

func (s *store) DeleteDeck(ctx context.Context, tenantID, id string) error {
	res, err := s.db.Exec(ctx, `DELETE FROM slide_decks WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}
	if res.RowsAffected() == 0 {
		return apperr.NotFound.WithMessage("Slide deck not found")
	}
	return nil
}

func (s *store) SlidesByDeck(ctx context.Context, tenantID, deckID string) ([]Slide, error) {
	rows, err := s.db.Query(ctx, `
		SELECT id, tenant_id, deck_id, slide_order, layout, title, subtitle,
		       content, notes, background, attachments, created_at, updated_at
		FROM slides
		WHERE tenant_id = $1 AND deck_id = $2
		ORDER BY slide_order ASC
	`, tenantID, deckID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Slide
	for rows.Next() {
		var sld Slide
		var cBytes, bgBytes, attBytes []byte
		if err := rows.Scan(
			&sld.ID, &sld.TenantID, &sld.DeckID, &sld.SlideOrder, &sld.Layout,
			&sld.Title, &sld.Subtitle, &cBytes, &sld.Notes, &bgBytes, &attBytes,
			&sld.CreatedAt, &sld.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(cBytes, &sld.Content)
		if sld.Content == nil {
			sld.Content = map[string]any{}
		}
		_ = json.Unmarshal(bgBytes, &sld.Background)
		if sld.Background == nil {
			sld.Background = map[string]any{"type": "color", "value": "#ffffff"}
		}
		_ = json.Unmarshal(attBytes, &sld.Attachments)
		if sld.Attachments == nil {
			sld.Attachments = []string{}
		}
		list = append(list, sld)
	}
	if list == nil {
		list = []Slide{}
	}
	return list, nil
}

func (s *store) SlideByID(ctx context.Context, tenantID, id string) (*Slide, error) {
	var sld Slide
	var cBytes, bgBytes, attBytes []byte
	err := s.db.QueryRow(ctx, `
		SELECT id, tenant_id, deck_id, slide_order, layout, title, subtitle,
		       content, notes, background, attachments, created_at, updated_at
		FROM slides
		WHERE tenant_id = $1 AND id = $2
	`, tenantID, id).Scan(
		&sld.ID, &sld.TenantID, &sld.DeckID, &sld.SlideOrder, &sld.Layout,
		&sld.Title, &sld.Subtitle, &cBytes, &sld.Notes, &bgBytes, &attBytes,
		&sld.CreatedAt, &sld.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, apperr.NotFound.WithMessage("Slide not found")
		}
		return nil, err
	}
	_ = json.Unmarshal(cBytes, &sld.Content)
	if sld.Content == nil {
		sld.Content = map[string]any{}
	}
	_ = json.Unmarshal(bgBytes, &sld.Background)
	if sld.Background == nil {
		sld.Background = map[string]any{"type": "color", "value": "#ffffff"}
	}
	_ = json.Unmarshal(attBytes, &sld.Attachments)
	if sld.Attachments == nil {
		sld.Attachments = []string{}
	}
	return &sld, nil
}

func (s *store) CreateSlide(ctx context.Context, tenantID, deckID string, in CreateSlideInput) (*Slide, error) {
	var maxOrder int
	err := s.db.QueryRow(ctx, `
		SELECT COALESCE(MAX(slide_order), -1) FROM slides WHERE tenant_id = $1 AND deck_id = $2
	`, tenantID, deckID).Scan(&maxOrder)
	if err != nil {
		return nil, err
	}

	sid := "sld-" + id.New()
	layout := in.Layout
	if layout == "" {
		layout = "bullets"
	}
	content := in.Content
	if content == nil {
		content = map[string]any{"bullets": []string{"Ý chính thứ nhất", "Ý chính thứ hai"}}
	}
	cBytes, _ := json.Marshal(content)

	bg := in.Background
	if bg == nil {
		bg = map[string]any{"type": "color", "value": "#ffffff", "text_color": "#000000"}
	}
	bgBytes, _ := json.Marshal(bg)

	var sld Slide
	var outC, outBG, outAtt []byte
	err = s.db.QueryRow(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		RETURNING id, tenant_id, deck_id, slide_order, layout, title, subtitle,
		          content, notes, background, attachments, created_at, updated_at
	`, sid, tenantID, deckID, maxOrder+1, layout, in.Title, in.Subtitle, cBytes, in.Notes, bgBytes).Scan(
		&sld.ID, &sld.TenantID, &sld.DeckID, &sld.SlideOrder, &sld.Layout,
		&sld.Title, &sld.Subtitle, &outC, &sld.Notes, &outBG, &outAtt,
		&sld.CreatedAt, &sld.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	_ = json.Unmarshal(outC, &sld.Content)
	_ = json.Unmarshal(outBG, &sld.Background)
	_ = json.Unmarshal(outAtt, &sld.Attachments)

	_, _ = s.db.Exec(ctx, `UPDATE slide_decks SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, deckID)
	return &sld, nil
}

func (s *store) UpdateSlide(ctx context.Context, tenantID, id string, in UpdateSlideInput) (*Slide, error) {
	current, err := s.SlideByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	layout := current.Layout
	if in.Layout != nil {
		layout = *in.Layout
	}
	title := current.Title
	if in.Title != nil {
		title = *in.Title
	}
	subtitle := current.Subtitle
	if in.Subtitle != nil {
		subtitle = *in.Subtitle
	}
	notes := current.Notes
	if in.Notes != nil {
		notes = *in.Notes
	}

	content := current.Content
	if in.Content != nil {
		content = in.Content
	}
	cBytes, _ := json.Marshal(content)

	bg := current.Background
	if in.Background != nil {
		bg = in.Background
	}
	bgBytes, _ := json.Marshal(bg)

	att := current.Attachments
	if in.Attachments != nil {
		att = in.Attachments
	}
	attBytes, _ := json.Marshal(att)

	var sld Slide
	var outC, outBG, outAtt []byte
	err = s.db.QueryRow(ctx, `
		UPDATE slides
		SET layout = $1, title = $2, subtitle = $3, content = $4, notes = $5,
		    background = $6, attachments = $7, updated_at = NOW()
		WHERE tenant_id = $8 AND id = $9
		RETURNING id, tenant_id, deck_id, slide_order, layout, title, subtitle,
		          content, notes, background, attachments, created_at, updated_at
	`, layout, title, subtitle, cBytes, notes, bgBytes, attBytes, tenantID, id).Scan(
		&sld.ID, &sld.TenantID, &sld.DeckID, &sld.SlideOrder, &sld.Layout,
		&sld.Title, &sld.Subtitle, &outC, &sld.Notes, &outBG, &outAtt,
		&sld.CreatedAt, &sld.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	_ = json.Unmarshal(outC, &sld.Content)
	_ = json.Unmarshal(outBG, &sld.Background)
	_ = json.Unmarshal(outAtt, &sld.Attachments)

	_, _ = s.db.Exec(ctx, `UPDATE slide_decks SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, sld.DeckID)
	return &sld, nil
}

func (s *store) DeleteSlide(ctx context.Context, tenantID, id string) error {
	var deckID string
	err := s.db.QueryRow(ctx, `SELECT deck_id FROM slides WHERE tenant_id = $1 AND id = $2`, tenantID, id).Scan(&deckID)
	if err != nil {
		return apperr.NotFound.WithMessage("Slide not found")
	}

	_, err = s.db.Exec(ctx, `DELETE FROM slides WHERE tenant_id = $1 AND id = $2`, tenantID, id)
	if err != nil {
		return err
	}

	// Re-compact slide_order
	_, _ = s.db.Exec(ctx, `
		WITH ordered AS (
			SELECT id, ROW_NUMBER() OVER (ORDER BY slide_order ASC) - 1 AS new_order
			FROM slides
			WHERE tenant_id = $1 AND deck_id = $2
		)
		UPDATE slides
		SET slide_order = ordered.new_order
		FROM ordered
		WHERE slides.id = ordered.id
	`, tenantID, deckID)

	_, _ = s.db.Exec(ctx, `UPDATE slide_decks SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, deckID)
	return nil
}

func (s *store) DuplicateSlide(ctx context.Context, tenantID, slideID string) (*Slide, error) {
	orig, err := s.SlideByID(ctx, tenantID, slideID)
	if err != nil {
		return nil, err
	}

	// shift subsequent slides up
	_, _ = s.db.Exec(ctx, `
		UPDATE slides SET slide_order = slide_order + 1
		WHERE tenant_id = $1 AND deck_id = $2 AND slide_order > $3
	`, tenantID, orig.DeckID, orig.SlideOrder)

	newID := "sld-" + id.New()
	cBytes, _ := json.Marshal(orig.Content)
	bgBytes, _ := json.Marshal(orig.Background)
	attBytes, _ := json.Marshal(orig.Attachments)

	var sld Slide
	var outC, outBG, outAtt []byte
	err = s.db.QueryRow(ctx, `
		INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background, attachments)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		RETURNING id, tenant_id, deck_id, slide_order, layout, title, subtitle,
		          content, notes, background, attachments, created_at, updated_at
	`, newID, tenantID, orig.DeckID, orig.SlideOrder+1, orig.Layout, orig.Title+" (Bản sao)",
		orig.Subtitle, cBytes, orig.Notes, bgBytes, attBytes).Scan(
		&sld.ID, &sld.TenantID, &sld.DeckID, &sld.SlideOrder, &sld.Layout,
		&sld.Title, &sld.Subtitle, &outC, &sld.Notes, &outBG, &outAtt,
		&sld.CreatedAt, &sld.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	_ = json.Unmarshal(outC, &sld.Content)
	_ = json.Unmarshal(outBG, &sld.Background)
	_ = json.Unmarshal(outAtt, &sld.Attachments)

	_, _ = s.db.Exec(ctx, `UPDATE slide_decks SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, orig.DeckID)
	return &sld, nil
}

func (s *store) ReorderSlides(ctx context.Context, tenantID, deckID string, slideIDs []string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	for order, sid := range slideIDs {
		_, err := tx.Exec(ctx, `
			UPDATE slides SET slide_order = $1, updated_at = NOW()
			WHERE tenant_id = $2 AND deck_id = $3 AND id = $4
		`, order, tenantID, deckID, sid)
		if err != nil {
			return err
		}
	}

	_, _ = tx.Exec(ctx, `UPDATE slide_decks SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2`, tenantID, deckID)
	return tx.Commit(ctx)
}
