-- +goose Up
CREATE TABLE IF NOT EXISTS meegle_projects (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    key TEXT NOT NULL, -- e.g. LAC, MKT, OPS
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'folder',
    color TEXT NOT NULL DEFAULT '#000000',
    status TEXT NOT NULL DEFAULT 'active', -- planning, active, on_hold, completed, archived
    owner_id TEXT NOT NULL,
    owner_name TEXT NOT NULL DEFAULT '',
    start_date DATE,
    target_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meegle_projects_tenant ON meegle_projects (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS meegle_sprints (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES meegle_projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    start_date DATE,
    end_date DATE,
    status TEXT NOT NULL DEFAULT 'active', -- planning, active, completed
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meegle_sprints_project ON meegle_sprints (tenant_id, project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS meegle_tasks (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES meegle_projects(id) ON DELETE CASCADE,
    sprint_id TEXT REFERENCES meegle_sprints(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo', -- todo, in_progress, review, done
    priority TEXT NOT NULL DEFAULT 'medium', -- urgent, high, medium, low
    assignee_id TEXT,
    assignee_name TEXT NOT NULL DEFAULT '',
    assignee_avatar TEXT NOT NULL DEFAULT '',
    reporter_id TEXT NOT NULL,
    reporter_name TEXT NOT NULL DEFAULT '',
    due_date DATE,
    estimate_hours NUMERIC(6,1) NOT NULL DEFAULT 0,
    logged_hours NUMERIC(6,1) NOT NULL DEFAULT 0,
    position DOUBLE PRECISION NOT NULL DEFAULT 0,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meegle_tasks_project ON meegle_tasks (tenant_id, project_id, status, position ASC);
CREATE INDEX IF NOT EXISTS idx_meegle_tasks_sprint ON meegle_tasks (tenant_id, sprint_id);

CREATE TABLE IF NOT EXISTS meegle_task_comments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    task_id TEXT NOT NULL REFERENCES meegle_tasks(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    user_avatar TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meegle_task_comments_task ON meegle_task_comments (tenant_id, task_id, created_at ASC);

-- Seed realistic demo project, sprint and tasks
INSERT INTO meegle_projects (id, tenant_id, name, key, description, status, owner_id, owner_name, start_date, target_date)
VALUES (
    'prj-lac-01',
    'default',
    'Hệ sinh thái Không gian Làm việc Số Hợp nhất LẠC 2.0',
    'LAC',
    'Dự án trọng điểm nâng cấp và tích hợp toàn diện các phân hệ vận hành, giao tiếp và quản trị số cho doanh nghiệp.',
    'active',
    'usr-cto',
    'Trần Minh Đức (CTO)',
    '2026-10-01',
    '2026-12-31'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO meegle_sprints (id, tenant_id, project_id, name, goal, start_date, end_date, status)
VALUES (
    'spr-42',
    'default',
    'prj-lac-01',
    'Sprint 42 — Hoàn thiện Trình chiếu, OKR & Quản lý Dự án',
    'Đưa vào vận hành hoàn chỉnh bộ giải pháp Trình chiếu trực quan, Quản lý Mục tiêu OKR và Bảng Kanban Quản lý Dự án.',
    '2026-10-10',
    '2026-10-24',
    'active'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO meegle_tasks (id, tenant_id, project_id, sprint_id, title, description, status, priority, assignee_id, assignee_name, reporter_id, reporter_name, due_date, estimate_hours, logged_hours, position, tags)
VALUES
    (
        'tsk-101',
        'default',
        'prj-lac-01',
        'spr-42',
        'Tối ưu hóa độ trễ phản hồi API P95 dưới 120ms trên toàn hệ thống',
        'Thực hiện tối ưu hóa chỉ mục PostgreSQL, chuẩn hóa connection pool pgx và tận dụng bộ đệm đĩa Redis.',
        'done',
        'urgent',
        'usr-cto',
        'Trần Minh Đức',
        'usr-ceo',
        'Nguyễn Thành Long',
        '2026-10-15',
        16.0,
        14.5,
        1.0,
        '["Backend","Performance","Database"]'::jsonb
    ),
    (
        'tsk-102',
        'default',
        'prj-lac-01',
        'spr-42',
        'Chuẩn hóa công cụ lưu trữ tệp tin đa người thuê bảo mật qua Presigned S3/MinIO',
        'Xây dựng thư viện lib/files.ts chuẩn hóa quy trình upload 3 bước, theo dõi tiến trình và cấp URL ký trước.',
        'done',
        'high',
        'usr-lead-infra',
        'Đặng Quốc Bảo',
        'usr-cto',
        'Trần Minh Đức',
        '2026-10-16',
        12.0,
        10.0,
        2.0,
        '["Storage","MinIO","Security"]'::jsonb
    ),
    (
        'tsk-103',
        'default',
        'prj-lac-01',
        'spr-42',
        'Xây dựng giao diện bảng Kanban tương tác cho phân hệ Quản lý Dự án Meegle',
        'Hỗ trợ 4 cột trạng thái chuẩn, chuyển đổi linh hoạt giữa Kanban và Danh sách, kéo thả/cập nhật nhanh trạng thái công việc.',
        'in_progress',
        'high',
        'usr-lead-eng',
        'Nguyễn Văn Tuấn',
        'usr-cto',
        'Trần Minh Đức',
        '2026-10-18',
        20.0,
        12.0,
        1.0,
        '["Frontend","Kanban","UX"]'::jsonb
    ),
    (
        'tsk-104',
        'default',
        'prj-lac-01',
        'spr-42',
        'Kiểm thử hồi quy tự động các module Chấm công, Phê duyệt, Khảo sát & Biên bản AI',
        'Đảm bảo không phát sinh lỗi giao diện, chạy pass 100% các bộ lint rules khắt khe và TypeScript compile sạch.',
        'review',
        'medium',
        'usr-cgo',
        'Lê Thị Hoàng Yến',
        'usr-cto',
        'Trần Minh Đức',
        '2026-10-19',
        8.0,
        6.5,
        1.0,
        '["QA","Testing","Regression"]'::jsonb
    ),
    (
        'tsk-105',
        'default',
        'prj-lac-01',
        'spr-42',
        'Chuẩn bị tài liệu hướng dẫn và video demo ra mắt bản phát hành mới',
        'Biên soạn cẩm nang sử dụng cho khách hàng SME và dựng video ngắn 3 phút giới thiệu tính năng nổi bật.',
        'todo',
        'low',
        'usr-cfo',
        'Vũ Hải Đăng',
        'usr-ceo',
        'Nguyễn Thành Long',
        '2026-10-22',
        10.0,
        0.0,
        1.0,
        '["Marketing","Documentation"]'::jsonb
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO meegle_task_comments (id, tenant_id, task_id, user_id, user_name, comment)
VALUES
    (
        'cmt-01',
        'default',
        'tsk-103',
        'usr-cto',
        'Trần Minh Đức',
        'Lưu ý thiết kế bảng Kanban theo đúng house style LẠC monochrome tối giản, màu nền slate và header cong chuẩn.'
    )
ON CONFLICT (id) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS meegle_task_comments;
DROP TABLE IF EXISTS meegle_tasks;
DROP TABLE IF EXISTS meegle_sprints;
DROP TABLE IF EXISTS meegle_projects;
