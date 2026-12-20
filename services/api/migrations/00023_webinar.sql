-- +goose Up
-- 00023_webinar.sql
-- Enterprise Webinar & Live Stage module for multi-tenant LẠC platform.

CREATE TABLE IF NOT EXISTS webinars (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    speaker_name TEXT NOT NULL DEFAULT '',
    speaker_title TEXT NOT NULL DEFAULT '',
    speaker_avatar TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'scheduled', -- draft, scheduled, live, ended
    scheduled_start TIMESTAMPTZ NOT NULL,
    scheduled_end TIMESTAMPTZ NOT NULL,
    stream_url TEXT NOT NULL DEFAULT '',
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    max_attendees INT NOT NULL DEFAULT 500,
    recording_file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webinars_tenant_status ON webinars(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_webinars_tenant_start ON webinars(tenant_id, scheduled_start);

CREATE TABLE IF NOT EXISTS webinar_registrations (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    webinar_id TEXT NOT NULL REFERENCES webinars(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attended BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT uq_webinar_registration UNIQUE (tenant_id, webinar_id, email)
);

CREATE INDEX IF NOT EXISTS idx_webinar_reg_webinar ON webinar_registrations(tenant_id, webinar_id);

CREATE TABLE IF NOT EXISTS webinar_qa (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    webinar_id TEXT NOT NULL REFERENCES webinars(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL,
    question TEXT NOT NULL,
    upvotes INT NOT NULL DEFAULT 0,
    is_answered BOOLEAN NOT NULL DEFAULT FALSE,
    answer TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webinar_qa_webinar ON webinar_qa(tenant_id, webinar_id, created_at DESC);

CREATE TABLE IF NOT EXISTS webinar_polls (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    webinar_id TEXT NOT NULL REFERENCES webinars(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'active', -- active, closed
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webinar_polls_webinar ON webinar_polls(tenant_id, webinar_id);

-- Demo seed webinar for testing
INSERT INTO webinars (
    id, tenant_id, title, description, cover_url,
    speaker_name, speaker_title, speaker_avatar,
    status, scheduled_start, scheduled_end, stream_url,
    is_public, max_attendees, created_by
)
SELECT
    'webinar-demo-01',
    t.id,
    'Hội thảo trực tuyến: Tối ưu hoá quy trình Doanh nghiệp với LẠC 2026',
    'Chiến lược chuyển đổi số, tự động hoá phê duyệt và quản trị mục tiêu OKR hiệu quả trong doanh nghiệp hiện đại.',
    '',
    'Nguyễn Văn An',
    'Giám đốc Chuyển đổi số LẠC',
    '',
    'live',
    NOW() - INTERVAL '15 minutes',
    NOW() + INTERVAL '45 minutes',
    'https://live.lacplatform.com/stage-alpha',
    TRUE,
    1000,
    u.id
FROM tenants t
LEFT JOIN users u ON TRUE
LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO webinar_registrations (tenant_id, webinar_id, user_id, name, email, company, attended)
SELECT t.id, 'webinar-demo-01', u.id, 'Trần Minh Đức', 'duc.tran@example.com', 'Tập đoàn Alpha', TRUE
FROM tenants t LEFT JOIN users u ON TRUE LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO webinar_registrations (tenant_id, webinar_id, user_id, name, email, company, attended)
SELECT t.id, 'webinar-demo-01', u.id, 'Lê Thị Mai', 'mai.le@example.com', 'FinTech Việt Nam', TRUE
FROM tenants t LEFT JOIN users u ON TRUE LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO webinar_registrations (tenant_id, webinar_id, user_id, name, email, company, attended)
SELECT t.id, 'webinar-demo-01', u.id, 'Phạm Hoàng Nam', 'nam.pham@example.com', 'Sáng tạo Số', FALSE
FROM tenants t LEFT JOIN users u ON TRUE LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO webinar_qa (tenant_id, webinar_id, user_name, question, upvotes, is_answered, answer)
SELECT t.id, 'webinar-demo-01', 'Trần Minh Đức', 'LẠC có hỗ trợ tích hợp với các hệ thống ERP kế toán hiện hành không?', 12, TRUE, 'Dạ có, LẠC cung cấp Open API chuẩn và Webhook 2 chiều kết nối mọi ERP.'
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO webinar_qa (tenant_id, webinar_id, user_name, question, upvotes, is_answered, answer)
SELECT t.id, 'webinar-demo-01', 'Lê Thị Mai', 'Quy trình phê duyệt nhiều cấp có thể cấu hình điều kiện linh hoạt không?', 8, FALSE, ''
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO webinar_polls (tenant_id, webinar_id, question, options, status)
SELECT
    t.id, 'webinar-demo-01',
    'Doanh nghiệp của bạn đang ưu tiên chuyển đổi số mảng nào nhất?',
    '[{"id": "opt1", "text": "Số hoá quy trình & Phê duyệt", "votes": 18}, {"id": "opt2", "text": "Quản trị mục tiêu OKR & KPI", "votes": 12}, {"id": "opt3", "text": "Họp trực tuyến & Biên bản AI", "votes": 7}, {"id": "opt4", "text": "Quản lý tiến độ dự án Agile", "votes": 15}]'::jsonb,
    'active'
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS webinar_polls;
DROP TABLE IF EXISTS webinar_qa;
DROP TABLE IF EXISTS webinar_registrations;
DROP TABLE IF EXISTS webinars;
