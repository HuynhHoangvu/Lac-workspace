-- +goose Up
-- 00024_email.sql
-- Enterprise Webmail & Communications module for multi-tenant LẠC platform.

CREATE TABLE IF NOT EXISTS email_threads (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    snippet TEXT NOT NULL DEFAULT '',
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    message_count INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_threads_tenant ON email_threads(tenant_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS email_messages (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    thread_id TEXT NOT NULL REFERENCES email_threads(id) ON DELETE CASCADE,
    folder TEXT NOT NULL DEFAULT 'inbox', -- inbox, sent, drafts, trash
    sender_email TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    recipients JSONB NOT NULL DEFAULT '[]'::jsonb,
    subject TEXT NOT NULL,
    body_html TEXT NOT NULL DEFAULT '',
    body_text TEXT NOT NULL DEFAULT '',
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    is_starred BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_messages_folder ON email_messages(tenant_id, folder, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_messages_thread ON email_messages(tenant_id, thread_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_email_messages_starred ON email_messages(tenant_id, is_starred) WHERE is_starred = TRUE;

-- Pre-seed demo emails
INSERT INTO email_threads (id, tenant_id, subject, snippet, last_message_at, message_count)
SELECT
    'email-th-demo-01', t.id,
    'Chào mừng bạn đến với Hệ sinh thái Doanh nghiệp LẠC',
    'Chào mừng bạn đã kích hoạt không gian làm việc số tích hợp toàn diện...',
    NOW() - INTERVAL '1 hour', 1
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO email_threads (id, tenant_id, subject, snippet, last_message_at, message_count)
SELECT
    'email-th-demo-02', t.id,
    'Thông báo lịch họp Hội đồng Quản trị Quý 4/2026',
    'Kính gửi toàn thể thành viên, cuộc họp thường niên sẽ diễn ra vào lúc 09:00...',
    NOW() - INTERVAL '3 hours', 1
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO email_threads (id, tenant_id, subject, snippet, last_message_at, message_count)
SELECT
    'email-th-demo-03', t.id,
    'Xác nhận đăng ký tham dự Hội thảo Chuyển đổi số',
    'Cảm ơn bạn đã đăng ký tham gia hội thảo trực tuyến LẠC Live Stage...',
    NOW() - INTERVAL '1 day', 1
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO email_messages (
    tenant_id, thread_id, folder, sender_email, sender_name,
    recipients, subject, body_html, body_text, is_read, is_starred, created_at
)
SELECT
    t.id, 'email-th-demo-01', 'inbox', 'support@lacplatform.com', 'LẠC Hệ Thống',
    '[{"email": "admin@lacplatform.com", "name": "Quản trị viên"}]'::jsonb,
    'Chào mừng bạn đến với Hệ sinh thái Doanh nghiệp LẠC',
    '<p>Xin chào,</p><p>Hệ thống số hóa LẠC đã sẵn sàng vận hành. Với thiết kế đơn sắc tối giản, hỗ trợ đầy đủ Quy trình phê duyệt, OKR, Hội thảo Live, Phòng họp số và Điểm danh GPS.</p><p>Trân trọng,<br>Đội ngũ LẠC Việt Nam</p>',
    'Xin chào, Hệ thống số hóa LẠC đã sẵn sàng vận hành...',
    TRUE, TRUE, NOW() - INTERVAL '1 hour'
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO email_messages (
    tenant_id, thread_id, folder, sender_email, sender_name,
    recipients, subject, body_html, body_text, is_read, is_starred, created_at
)
SELECT
    t.id, 'email-th-demo-02', 'inbox', 'board@alpha-group.vn', 'Văn phòng HĐQT',
    '[{"email": "admin@lacplatform.com", "name": "Quản trị viên"}]'::jsonb,
    'Thông báo lịch họp Hội đồng Quản trị Quý 4/2026',
    '<p>Kính gửi quý thành viên,</p><p>Cuộc họp đánh giá kết quả kinh doanh quý 4 và định hướng phát triển ngân sách 2027 sẽ được tổ chức qua phòng họp trực tuyến LẠC Meetings.</p><p>Rất mong quý vị tham dự đúng giờ.</p>',
    'Kính gửi quý thành viên, Cuộc họp đánh giá kết quả kinh doanh quý 4...',
    FALSE, FALSE, NOW() - INTERVAL '3 hours'
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO email_messages (
    tenant_id, thread_id, folder, sender_email, sender_name,
    recipients, subject, body_html, body_text, is_read, is_starred, created_at
)
SELECT
    t.id, 'email-th-demo-03', 'sent', 'admin@lacplatform.com', 'Tôi',
    '[{"email": "webinar@lacplatform.com", "name": "Ban Tổ Chức Webinar"}]'::jsonb,
    'Xác nhận đăng ký tham dự Hội thảo Chuyển đổi số',
    '<p>Xin chào Ban tổ chức,</p><p>Tôi xin gửi danh sách đăng ký tham dự từ khối Công nghệ và khối Vận hành gồm 15 nhân sự.</p><p>Trân trọng!</p>',
    'Xin chào Ban tổ chức, Tôi xin gửi danh sách đăng ký tham dự...',
    TRUE, FALSE, NOW() - INTERVAL '1 day'
FROM tenants t LIMIT 1
ON CONFLICT DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS email_messages;
DROP TABLE IF EXISTS email_threads;
