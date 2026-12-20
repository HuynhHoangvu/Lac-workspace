-- +goose Up
-- 00025_rooms.sql
-- Meeting Room Booking & Resource Scheduling module for multi-tenant LẠC platform.

CREATE TABLE IF NOT EXISTS meeting_rooms (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    building TEXT NOT NULL DEFAULT 'Trụ sở Chính LẠC',
    floor TEXT NOT NULL DEFAULT 'Tầng 3',
    capacity INT NOT NULL DEFAULT 10,
    equipment JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'available', -- available, maintenance, closed
    cover_url TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rooms_tenant_status ON meeting_rooms(tenant_id, status);

CREATE TABLE IF NOT EXISTS room_bookings (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    room_id TEXT NOT NULL REFERENCES meeting_rooms(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    attendee_count INT NOT NULL DEFAULT 4,
    status TEXT NOT NULL DEFAULT 'confirmed', -- confirmed, cancelled
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_bookings_room_time ON room_bookings(tenant_id, room_id, start_time, end_time);

-- Pre-seed demo rooms and bookings
INSERT INTO meeting_rooms (id, tenant_id, name, building, floor, capacity, equipment, status)
SELECT
    'room-demo-01', t.id, 'Phòng Hội nghị Thăng Long', 'Trụ sở Chính LẠC', 'Tầng 12', 30,
    '["Màn hình 85 inch", "Hệ thống Hội nghị truyền hình 4K", "Bảng trắng tương tác", "Micro đa hướng hội nghị"]'::jsonb,
    'available'
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO meeting_rooms (id, tenant_id, name, building, floor, capacity, equipment, status)
SELECT
    'room-demo-02', t.id, 'Phòng Sáng tạo & Thiết kế Đông Đô', 'Trụ sở Chính LẠC', 'Tầng 5', 12,
    '["Màn hình cảm ứng 65 inch", "Bảng vẽ kỹ thuật số", "Hệ thống âm thanh Hi-Fi"]'::jsonb,
    'available'
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO meeting_rooms (id, tenant_id, name, building, floor, capacity, equipment, status)
SELECT
    'room-demo-03', t.id, 'Phòng Đàm phán Chiến lược Lam Sơn', 'Trụ sở Chính LẠC', 'Tầng 10', 8,
    '["Camera theo dõi người nói", "Màn hình kép", "Bộ đàm thoại mã hóa"]'::jsonb,
    'available'
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO meeting_rooms (id, tenant_id, name, building, floor, capacity, equipment, status)
SELECT
    'room-demo-04', t.id, 'Studio Thu âm & Webinar LẠC', 'Trụ sở Chính LẠC', 'Tầng 3', 6,
    '["Micro Rode PodMic", "Cách âm chuyên dụng", "Mixer âm thanh số", "Đèn chiếu sáng studio"]'::jsonb,
    'available'
FROM tenants t LIMIT 1
ON CONFLICT (id) DO NOTHING;

INSERT INTO room_bookings (tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count)
SELECT
    t.id, 'room-demo-01', u.id, 'Nguyễn Văn An', 'Họp giao ban toàn thể Trưởng bộ phận Quý 4',
    'Đánh giá tiến độ triển khai sản phẩm và phân bổ ngân sách.',
    NOW() - INTERVAL '30 minutes', NOW() + INTERVAL '1 hour 30 minutes', 18
FROM tenants t LEFT JOIN users u ON TRUE LIMIT 1
ON CONFLICT DO NOTHING;

INSERT INTO room_bookings (tenant_id, room_id, user_id, user_name, title, description, start_time, end_time, attendee_count)
SELECT
    t.id, 'room-demo-02', u.id, 'Trần Minh Đức', 'Brainstorming Thiết kế Giao diện LẠC 2.0',
    'Thảo luận về phong cách đơn sắc tối giản và trải nghiệm người dùng.',
    NOW() + INTERVAL '2 hours', NOW() + INTERVAL '3 hours 30 minutes', 8
FROM tenants t LEFT JOIN users u ON TRUE LIMIT 1
ON CONFLICT DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS room_bookings;
DROP TABLE IF EXISTS meeting_rooms;
