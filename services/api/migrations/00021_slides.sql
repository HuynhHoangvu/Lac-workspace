-- +goose Up
CREATE TABLE IF NOT EXISTS slide_decks (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    space_id TEXT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT 'light', -- light, dark, minimal, slate
    aspect_ratio TEXT NOT NULL DEFAULT '16:9', -- 16:9, 4:3
    visibility TEXT NOT NULL DEFAULT 'workspace', -- workspace, private
    created_by TEXT NOT NULL,
    creator_name TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_slide_decks_tenant ON slide_decks (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS slides (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    deck_id TEXT NOT NULL REFERENCES slide_decks(id) ON DELETE CASCADE,
    slide_order INT NOT NULL DEFAULT 0,
    layout TEXT NOT NULL DEFAULT 'title_slide', -- title_slide, bullets, two_columns, metric_highlight, quote, blank
    title TEXT NOT NULL DEFAULT '',
    subtitle TEXT NOT NULL DEFAULT '',
    content JSONB NOT NULL DEFAULT '{}'::jsonb,
    notes TEXT NOT NULL DEFAULT '', -- Speaker notes
    background JSONB NOT NULL DEFAULT '{"type":"color","value":"#ffffff"}'::jsonb,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_slides_deck ON slides (tenant_id, deck_id, slide_order ASC);

-- Seed demo Slide Deck
INSERT INTO slide_decks (id, tenant_id, title, description, theme, aspect_ratio, visibility, created_by, creator_name)
VALUES (
    'deck-demo-01',
    'default',
    'Chiến lược Phát triển & Tăng trưởng Hệ sinh thái LẠC 2026 - 2027',
    'Bản trình chiếu định hướng phát triển sản phẩm, mục tiêu tăng trưởng và lộ trình tính năng toàn diện cho doanh nghiệp.',
    'light',
    '16:9',
    'workspace',
    'usr-ceo',
    'Nguyễn Thành Long (CEO)'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO slides (id, tenant_id, deck_id, slide_order, layout, title, subtitle, content, notes, background)
VALUES
    (
        'sld-01',
        'default',
        'deck-demo-01',
        0,
        'title_slide',
        'Hệ sinh thái Số Toàn diện LẠC',
        'Kết nối để cùng tiến xa · Kế hoạch Hành động & Đột phá 2026 - 2027',
        '{"presenter":"Ban Giám đốc & Đội ngũ Sản phẩm","date":"Tháng 10, 2026"}'::jsonb,
        'Chào mừng toàn thể đội ngũ đến với buổi thuyết trình chiến lược phát triển LẠC giai đoạn mới.',
        '{"type":"color","value":"#000000","text_color":"#ffffff"}'::jsonb
    ),
    (
        'sld-02',
        'default',
        'deck-demo-01',
        1,
        'metric_highlight',
        'Cột mốc Tăng trưởng Vượt bậc',
        'Chỉ số hoạt động thực tế quý 4 năm 2026',
        '{"metric":"15,000+","metric_label":"Người dùng hoạt động hàng tháng (MAU)","detail":"Thời gian phản hồi P95 đạt dưới 120ms với tỷ lệ sẵn sàng 99.95%"}'::jsonb,
        'Nhấn mạnh vào nỗ lực tối ưu hạ tầng và mức độ đón nhận mạnh mẽ từ các doanh nghiệp SME tại Việt Nam.',
        '{"type":"color","value":"#ffffff","text_color":"#000000"}'::jsonb
    ),
    (
        'sld-03',
        'default',
        'deck-demo-01',
        2,
        'bullets',
        'Các Phân hệ Trọng tâm Đã Hoàn thiện',
        'Chuẩn hóa trải nghiệm vận hành số đồng nhất',
        '{"bullets":["Chấm công GPS & Khu vực thông minh (Attendance)","Quy trình Phê duyệt điện tử đa cấp (Approval)","Biểu mẫu Khảo sát & Thu thập phản hồi (Forms)","Biên bản họp & Trợ lý tóm tắt thông minh (Minutes AI)","Quản lý Mục tiêu & Kết quả then chốt (OKR)"]}'::jsonb,
        'Đi qua từng module cốt lõi đã sẵn sàng phục vụ toàn diện doanh nghiệp.',
        '{"type":"color","value":"#ffffff","text_color":"#000000"}'::jsonb
    ),
    (
        'sld-04',
        'default',
        'deck-demo-01',
        3,
        'two_columns',
        'Định hướng Kiến trúc & Trải nghiệm Người dùng',
        'Kết hợp nền tảng kỹ thuật vững chắc với ngôn ngữ thiết kế tối giản',
        '{"col1_title":"Nền tảng Kỹ thuật Hiện đại","col1_text":"Xây dựng trên Go Chi hiệu năng cao, PostgreSQL với multi-tenant cách ly tuyệt đối, phân hệ lưu trữ tệp tin S3/MinIO và WebSockets thời gian thực.","col2_title":"Bản sắc Thiết kế LẠC Monochrome","col2_text":"Ngôn ngữ thiết kế tối giản, tinh tế với gam màu đen/trắng thanh lịch, thao tác phím tắt nhanh và phản hồi tức thời trên mọi độ phân giải màn hình."}'::jsonb,
        'Làm rõ triết lý thiết kế và nguyên tắc phát triển bền vững của dự án.',
        '{"type":"color","value":"#ffffff","text_color":"#000000"}'::jsonb
    ),
    (
        'sld-05',
        'default',
        'deck-demo-01',
        4,
        'quote',
        'Cam kết Đồng hành cùng Doanh nghiệp Việt',
        'Tuyên ngôn sứ mệnh và tầm nhìn tương lai',
        '{"quote":"Công nghệ hiệu quả nhất là công nghệ phục vụ con người một cách tự nhiên, trực quan và tối giản nhất.","author":"Đội ngũ Sáng lập LẠC Platform"}'::jsonb,
        'Kết thúc buổi thuyết trình bằng cam kết chất lượng sản phẩm.',
        '{"type":"color","value":"#0a0a0a","text_color":"#ffffff"}'::jsonb
    )
ON CONFLICT (id) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS slides;
DROP TABLE IF EXISTS slide_decks;
