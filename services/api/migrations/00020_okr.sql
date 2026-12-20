-- +goose Up
CREATE TABLE IF NOT EXISTS okr_cycles (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    title TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_okr_cycles_tenant ON okr_cycles (tenant_id, status);

CREATE TABLE IF NOT EXISTS okr_objectives (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    cycle_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    level TEXT NOT NULL DEFAULT 'company', -- company, department, individual
    department_id TEXT,
    department_name TEXT NOT NULL DEFAULT '',
    owner_id TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    owner_avatar TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'on_track', -- on_track, at_risk, behind, achieved
    progress NUMERIC(5,2) NOT NULL DEFAULT 0,
    parent_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_okr_objectives_tenant_cycle ON okr_objectives (tenant_id, cycle_id);
CREATE INDEX IF NOT EXISTS idx_okr_objectives_level ON okr_objectives (tenant_id, level);

CREATE TABLE IF NOT EXISTS okr_key_results (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    objective_id TEXT NOT NULL REFERENCES okr_objectives(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'percentage', -- percentage, number, currency, boolean
    start_value NUMERIC(12,2) NOT NULL DEFAULT 0,
    target_value NUMERIC(12,2) NOT NULL DEFAULT 100,
    current_value NUMERIC(12,2) NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT '%',
    confidence NUMERIC(3,1) NOT NULL DEFAULT 5.0,
    owner_id TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_okr_kr_objective ON okr_key_results (tenant_id, objective_id);

CREATE TABLE IF NOT EXISTS okr_checkins (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    key_result_id TEXT NOT NULL REFERENCES okr_key_results(id) ON DELETE CASCADE,
    objective_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    previous_value NUMERIC(12,2) NOT NULL,
    new_value NUMERIC(12,2) NOT NULL,
    confidence NUMERIC(3,1) NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_okr_checkins_kr ON okr_checkins (tenant_id, key_result_id);

-- Seed demo OKR cycle and data
INSERT INTO okr_cycles (id, tenant_id, title, start_date, end_date, status)
VALUES
    ('cycle-2026-q4', 'default', 'Quý 4 / 2026', '2026-10-01', '2026-12-31', 'active'),
    ('cycle-2027-q1', 'default', 'Quý 1 / 2027', '2027-01-01', '2027-03-31', 'upcoming')
ON CONFLICT (id) DO NOTHING;

INSERT INTO okr_objectives (id, tenant_id, cycle_id, title, description, level, department_name, owner_id, owner_name, status, progress, parent_id)
VALUES
    (
        'obj-comp-1',
        'default',
        'cycle-2026-q4',
        'Đột phá tăng trưởng người dùng & khẳng định vị thế không gian làm việc số tích hợp',
        'Thúc đẩy mở rộng mạng lưới doanh nghiệp SME và nâng tầm trải nghiệm gắn kết số trong tổ chức.',
        'company',
        'Ban Giám đốc',
        'usr-ceo',
        'Nguyễn Thành Long (CEO)',
        'on_track',
        68.5,
        NULL
    ),
    (
        'obj-dept-1',
        'default',
        'cycle-2026-q4',
        'Tối ưu hóa hiệu năng nền tảng và hoàn thiện các giải pháp quy trình LẠC cốt lõi',
        'Nâng cấp hạ tầng xử lý thời gian thực, ra mắt các phân hệ Chấm công, Phê duyệt, Khảo sát, Biên bản AI và OKR.',
        'department',
        'Khối Kỹ thuật & Sản phẩm',
        'usr-cto',
        'Trần Minh Đức (CTO)',
        'on_track',
        82.0,
        'obj-comp-1'
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO okr_key_results (id, tenant_id, objective_id, title, type, start_value, target_value, current_value, unit, confidence, owner_id, owner_name)
VALUES
    (
        'kr-101',
        'default',
        'obj-comp-1',
        'Đạt mốc 15,000 người dùng hoạt động hàng tháng (MAU) trên toàn hệ thống',
        'number',
        8000,
        15000,
        11500,
        'người dùng',
        8.0,
        'usr-cgo',
        'Lê Thị Hoàng Yến'
    ),
    (
        'kr-102',
        'default',
        'obj-comp-1',
        'Đạt doanh thu định kỳ hàng năm (ARR) cán mốc 5.0 tỷ VND',
        'currency',
        2.5,
        5.0,
        3.8,
        'tỷ VND',
        7.5,
        'usr-cfo',
        'Vũ Hải Đăng'
    ),
    (
        'kr-103',
        'default',
        'obj-comp-1',
        'Chỉ số hài lòng khách hàng doanh nghiệp (CSAT) đạt trên 92%',
        'percentage',
        80,
        92,
        89,
        '%',
        9.0,
        'usr-cso',
        'Phạm Quỳnh Nga'
    ),
    (
        'kr-201',
        'default',
        'obj-dept-1',
        'Thời gian phản hồi API P95 giảm xuống dưới 120ms trên toàn hệ thống',
        'number',
        300,
        120,
        150,
        'ms',
        8.5,
        'usr-lead-infra',
        'Đặng Quốc Bảo'
    ),
    (
        'kr-202',
        'default',
        'obj-dept-1',
        'Hoàn thành 100% triển khai các module Chấm công, Phê duyệt, Khảo sát, Biên bản AI & OKR',
        'percentage',
        0,
        100,
        85,
        '%',
        9.5,
        'usr-lead-eng',
        'Nguyễn Văn Tuấn'
    ),
    (
        'kr-203',
        'default',
        'obj-dept-1',
        'Độ ổn định hệ thống (System Uptime) duy trì trên 99.95%',
        'percentage',
        99.5,
        99.95,
        99.92,
        '%',
        9.0,
        'usr-lead-infra',
        'Đặng Quốc Bảo'
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO okr_checkins (id, tenant_id, key_result_id, objective_id, user_id, user_name, previous_value, new_value, confidence, note)
VALUES
    (
        'chk-01',
        'default',
        'kr-202',
        'obj-dept-1',
        'usr-lead-eng',
        'Nguyễn Văn Tuấn',
        65,
        85,
        9.5,
        'Đã bàn giao hoàn tất module Chấm công, Phê duyệt, Khảo sát và Biên bản AI. Đang trong giai đoạn hoàn thiện giao diện và API OKR.'
    )
ON CONFLICT (id) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS okr_checkins;
DROP TABLE IF EXISTS okr_key_results;
DROP TABLE IF EXISTS okr_objectives;
DROP TABLE IF EXISTS okr_cycles;
