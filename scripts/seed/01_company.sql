-- Seed 10 Company Employees, Departments, Channels and Messages for LẠC Platform

DO $$
DECLARE
    tid TEXT := 'demo-lac';
    pwhash TEXT := '$argon2id$v=19$m=65536,t=2,p=4$jRyxMPokIR7Ng6Szjueyug$VsHiZOz9RXhBwoiaqQFe3colWmhx1nzJKILRAQMBfM8'; -- password123
    d_board TEXT := 'dept_board_01';
    d_tech TEXT := 'dept_tech_01';
    d_mkt TEXT := 'dept_mkt_01';
    d_hr TEXT := 'dept_hr_01';
    d_fin TEXT := 'dept_fin_01';
    
    u1 TEXT := 'usr_emp_01';
    u2 TEXT := 'usr_emp_02';
    u3 TEXT := 'usr_emp_03';
    u4 TEXT := 'usr_emp_04';
    u5 TEXT := 'usr_emp_05';
    u6 TEXT := 'usr_emp_06';
    u7 TEXT := 'usr_emp_07';
    u8 TEXT := 'usr_emp_08';
    u9 TEXT := 'usr_emp_09';
    u10 TEXT := 'usr_emp_10';

    c_all TEXT := 'conv_chan_general';
    c_tech TEXT := 'conv_chan_tech';
    c_mkt TEXT := 'conv_chan_mkt';
    c_hr TEXT := 'conv_chan_hr';
BEGIN
    -- 0. Apps this company does not use. Their data stays, and the owner can switch them on.
    INSERT INTO tenant_settings (tenant_id, products)
    VALUES (tid, '{"okr":false,"forms":false,"base":false,"copilot":false}')
    ON CONFLICT (tenant_id) DO UPDATE SET products = tenant_settings.products || EXCLUDED.products, updated_at = now();

    -- 1. Departments
    INSERT INTO departments (id, tenant_id, name, path)
    VALUES
        (d_board, tid, 'Ban Giám Đốc', '/' || d_board),
        (d_tech, tid, 'Khối Công nghệ & Kỹ thuật', '/' || d_tech),
        (d_mkt, tid, 'Phòng Kinh doanh & Marketing', '/' || d_mkt),
        (d_hr, tid, 'Phòng Hành chính Nhân sự', '/' || d_hr),
        (d_fin, tid, 'Phòng Tài chính Kế toán', '/' || d_fin)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

    -- 2. Users (10 employees)
    INSERT INTO users (id, email, display_name, password_hash, status, email_verified_at)
    VALUES
        (u1, 'long.nguyen@alpha-corp.vn', 'Nguyễn Thành Long', pwhash, 'active', NOW()),
        (u2, 'duc.tran@alpha-corp.vn', 'Trần Minh Đức', pwhash, 'active', NOW()),
        (u3, 'nam.pham@alpha-corp.vn', 'Phạm Hoàng Nam', pwhash, 'active', NOW()),
        (u4, 'an.nguyen@alpha-corp.vn', 'Nguyễn Văn An', pwhash, 'active', NOW()),
        (u5, 'mai.le@alpha-corp.vn', 'Lê Thị Mai', pwhash, 'active', NOW()),
        (u6, 'hung.vu@alpha-corp.vn', 'Vũ Mạnh Hùng', pwhash, 'active', NOW()),
        (u7, 'huong.do@alpha-corp.vn', 'Đỗ Thu Hương', pwhash, 'active', NOW()),
        (u8, 'lan.hoang@alpha-corp.vn', 'Hoàng Bích Lan', pwhash, 'active', NOW()),
        (u9, 'quang.dang@alpha-corp.vn', 'Đặng Nhật Quang', pwhash, 'active', NOW()),
        (u10, 'thao.trinh@alpha-corp.vn', 'Trịnh Phương Thảo', pwhash, 'active', NOW())
    ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, email = EXCLUDED.email;

    -- 3. Workspace Memberships
    INSERT INTO memberships (id, tenant_id, user_id, role, status, joined_at)
    VALUES
        ('mem_01', tid, u1, 'ADMIN', 'active', NOW()),
        ('mem_02', tid, u2, 'ADMIN', 'active', NOW()),
        ('mem_03', tid, u3, 'MEMBER', 'active', NOW()),
        ('mem_04', tid, u4, 'MEMBER', 'active', NOW()),
        ('mem_05', tid, u5, 'MEMBER', 'active', NOW()),
        ('mem_06', tid, u6, 'MEMBER', 'active', NOW()),
        ('mem_07', tid, u7, 'MEMBER', 'active', NOW()),
        ('mem_08', tid, u8, 'MEMBER', 'active', NOW()),
        ('mem_09', tid, u9, 'MEMBER', 'active', NOW()),
        ('mem_10', tid, u10, 'MEMBER', 'active', NOW())
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role;

    -- 4. Department Members
    INSERT INTO department_members (department_id, user_id, tenant_id)
    VALUES
        (d_board, u1, tid),
        (d_tech, u2, tid),
        (d_tech, u3, tid),
        (d_tech, u4, tid),
        (d_mkt, u5, tid),
        (d_mkt, u6, tid),
        (d_mkt, u7, tid),
        (d_hr, u8, tid),
        (d_hr, u9, tid),
        (d_fin, u10, tid)
    ON CONFLICT DO NOTHING;

    -- Heads and HR, so approvals and attendance reviews follow the org chart.
    UPDATE department_members SET role = 'HEAD'
        WHERE tenant_id = tid AND (department_id, user_id) IN ((d_board, u1), (d_tech, u3), (d_mkt, u5), (d_hr, u8), (d_fin, u10));
    UPDATE memberships SET is_hr = true WHERE tenant_id = tid AND user_id IN (u8, u9);

    -- 5. Company Channels in Conversations
    INSERT INTO conversations (id, tenant_id, type, title, created_by, last_message_at)
    VALUES
        (c_all, tid, 'CHANNEL', '#thong-bao-chung', u1, NOW() - INTERVAL '10 minutes'),
        (c_tech, tid, 'CHANNEL', '#khoi-cong-nghe', u2, NOW() - INTERVAL '25 minutes'),
        (c_mkt, tid, 'CHANNEL', '#kinh-doanh-marketing', u5, NOW() - INTERVAL '1 hour'),
        (c_hr, tid, 'CHANNEL', '#hanh-chinh-nhan-su', u8, NOW() - INTERVAL '2 hours')
    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, last_message_at = EXCLUDED.last_message_at;

    -- 6. Add members to channels
    INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role)
    SELECT c_all, u.id, tid, 'member' FROM users u WHERE u.id IN (u1,u2,u3,u4,u5,u6,u7,u8,u9,u10, '01M519CDATBR06DZ4AHCCJ0X8T', '01M3NS6EJGY4FFV4WB86J32NJ6')
    ON CONFLICT DO NOTHING;

    INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role)
    SELECT c_tech, u.id, tid, 'member' FROM users u WHERE u.id IN (u2, u3, u4, '01M519CDATBR06DZ4AHCCJ0X8T', '01M3NS6EJGY4FFV4WB86J32NJ6')
    ON CONFLICT DO NOTHING;

    INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role)
    SELECT c_mkt, u.id, tid, 'member' FROM users u WHERE u.id IN (u5, u6, u7, '01M519CDATBR06DZ4AHCCJ0X8T', '01M3NS6EJGY4FFV4WB86J32NJ6')
    ON CONFLICT DO NOTHING;

    INSERT INTO conversation_members (conversation_id, user_id, tenant_id, role)
    SELECT c_hr, u.id, tid, 'member' FROM users u WHERE u.id IN (u8, u9, '01M519CDATBR06DZ4AHCCJ0X8T', '01M3NS6EJGY4FFV4WB86J32NJ6')
    ON CONFLICT DO NOTHING;

    -- 7. Seed sample messages in channels. Messages are listed by id, so these ids sort before any real one.
    DELETE FROM messages WHERE tenant_id = tid AND id LIKE 'msg\_%';
    INSERT INTO messages (id, conversation_id, tenant_id, sender_id, type, content, created_at)
    VALUES
        ('00msg_gen_01', c_all, tid, u1, 'TEXT', 'Chào mừng toàn thể anh chị em nhân sự đến với không gian làm việc số LẠC! Chúc mọi người một ngày làm việc tràn đầy năng lượng.', NOW() - INTERVAL '1 day'),
        ('00msg_gen_02', c_all, tid, u8, 'TEXT', 'Nhắc nhở toàn thể nhân viên: Hệ thống chấm công nhận diện GPS và mạng văn phòng đã hoạt động ổn định. Mọi người nhớ check-in vào ca đầy đủ nhé.', NOW() - INTERVAL '3 hours'),
        ('00msg_gen_03', c_all, tid, u2, 'TEXT', 'Phần Quản lý dự án đã sẵn sàng phục vụ các khối phòng ban.', NOW() - INTERVAL '10 minutes'),

        ('00msg_tech_01', c_tech, tid, u2, 'TEXT', 'Team Tech đã hoàn tất cập nhật phiên bản 2.0 và kiểm thử phân quyền RBAC thành công.', NOW() - INTERVAL '1 hour'),
        ('00msg_tech_02', c_tech, tid, u3, 'TEXT', 'Các API Gateway, Redis Pub/Sub và LiveKit Server đang chạy 100% tài nguyên mượt mà.', NOW() - INTERVAL '25 minutes'),

        ('00msg_mkt_01', c_mkt, tid, u5, 'TEXT', 'Webinar chiến lược tiếp cận khách hàng doanh nghiệp cuối tuần này đã có hơn 80 lượt đăng ký tham gia.', NOW() - INTERVAL '1 hour')
    ON CONFLICT (id) DO NOTHING;
END $$;
