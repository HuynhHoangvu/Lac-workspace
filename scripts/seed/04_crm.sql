-- Demo customers and deals, relative to today. Run after 01, as often as wanted: it removes its own
-- rows (ids starting with 'act-') and writes them again. Every name and number is made up.
DO $$
DECLARE
  t   text := 'demo-lac';
  d0  date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  m0  timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh';
  mon text := to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM');
  won text; opens text[]; st text; r record; n int := 0;
BEGIN
  PERFORM set_config('app.tenant_id', t, true);

  DELETE FROM record_activities WHERE tenant_id = t AND id LIKE 'act-%';
  DELETE FROM crm_customers WHERE tenant_id = t AND id LIKE 'act-%';

  INSERT INTO crm_stages (id, tenant_id, name, color, kind, position)
    SELECT 'act-st-' || p, t, name, color, kind, p
    FROM (VALUES (0, 'Mới', 'blue', 'open'), (1, 'Liên hệ', 'indigo', 'open'), (2, 'Báo giá', 'violet', 'open'),
                 (3, 'Thương lượng', 'cyan', 'open'), (4, 'Thắng', 'won', 'won')) v(p, name, color, kind)
    WHERE NOT EXISTS (SELECT 1 FROM crm_stages WHERE tenant_id = t);
  SELECT id INTO won FROM crm_stages WHERE tenant_id = t AND kind = 'won';
  SELECT array_agg(id ORDER BY position) INTO opens FROM crm_stages WHERE tenant_id = t AND kind = 'open';

  INSERT INTO crm_roles (tenant_id, user_id, role) VALUES
    (t, 'usr_emp_03', 'lead'), (t, 'usr_emp_04', 'seller'), (t, 'usr_emp_05', 'lead'), (t, 'usr_emp_06', 'seller'), (t, 'usr_emp_07', 'seller')
  ON CONFLICT DO NOTHING;
  INSERT INTO crm_targets (tenant_id, user_id, month, amount) VALUES
    (t, 'usr_emp_03', mon, 100000000), (t, 'usr_emp_04', mon, 250000000), (t, 'usr_emp_06', mon, 200000000), (t, 'usr_emp_07', mon, 300000000)
  ON CONFLICT DO NOTHING;

  -- stage: 0 to 3 are the open steps, 4 won, 5 lost. due: days from today, NULL when nothing is planned.
  FOR r IN SELECT * FROM (VALUES
    ('Cty Minh An', '0903 118 224', 'Chị Thu', 'Mua hàng', '12 Cộng Hòa, Tân Bình', 'Giới thiệu', 'usr_emp_04', 2, 50, 'Gửi báo giá máy in', -1, NULL, 1, 'Chị Thu cần 5 máy in cho văn phòng mới, muốn giảm giá'),
    ('Hoa Sen Spa', '0912 445 901', 'Anh Khoa', 'Chủ cửa hàng', '88 Lê Lợi, Quận 1', 'Facebook', 'usr_emp_04', 1, 30, 'Gặp tại cửa hàng', 0, '14:00', 2, 'Anh Khoa muốn xem máy tại cửa hàng'),
    ('Phú Cường', '0987 220 116', 'Chị Hạnh', '', '5 Quang Trung, Gò Vấp', 'Khách cũ', 'usr_emp_04', 3, 150, NULL, NULL, NULL, 8, 'Đang so giá với bên khác'),
    ('Bảo Hân', '0909 331 870', 'Anh Bảo', '', '9 Phan Xích Long, Phú Nhuận', 'Website', 'usr_emp_04', 0, 12, 'Gọi lần đầu', 0, NULL, 0, 'Khách để lại số qua biểu mẫu trên web'),
    ('Gia Phát Decor', '0901 552 310', 'Anh Phát', '', 'Quận 7', 'Giới thiệu', 'usr_emp_04', 0, 18, 'Gọi lần đầu', 0, '16:30', 0, 'Đại Kim giới thiệu, cần máy in khổ lớn'),
    ('Trà Sữa Mộc', '0933 207 118', 'Chị Mộc', '', 'Quận 3', 'Facebook', 'usr_emp_04', 0, 9, 'Gửi bảng giá', 1, NULL, 1, 'Hỏi giá máy in hóa đơn'),
    ('Nha khoa Việt Mỹ', '0918 640 272', 'BS Quân', 'Giám đốc', 'Quận 10', 'Hội chợ', 'usr_emp_04', 1, 72, 'Gửi mẫu máy quét', 0, NULL, 1, 'Bác sĩ muốn dùng thử trước khi mua'),
    ('In ấn Sao Mai', '0906 118 903', 'Chị Mai Anh', '', 'Tân Phú', 'Website', 'usr_emp_04', 1, 35, 'Gọi lại', -2, NULL, 4, 'Không nghe máy, hẹn gọi lại'),
    ('Trường Tân Phú', '0283 812 4400', 'Thầy Lộc', 'Hiệu phó', 'Tân Phú', 'Khách cũ', 'usr_emp_04', 2, 120, 'Hỏi kết quả báo giá', 2, NULL, 2, 'Trường đã nhận báo giá, chờ hiệu trưởng ký'),
    ('Khách sạn Sông Trà', '0905 771 206', 'Anh Vũ', 'Quản lý', 'Quận 1', 'Giới thiệu', 'usr_emp_04', 3, 88, 'Chốt điều khoản bảo hành', 1, '09:30', 1, 'Khách muốn bảo hành 24 tháng'),
    ('Phòng khám An Bình', '0912 008 645', 'Chị Ngân', '', 'Bình Thạnh', 'Khách cũ', 'usr_emp_04', 4, 145, 'Hỏi thăm sau giao', 4, NULL, 2, 'Đã nhận đủ máy, chạy tốt'),
    ('Đại Kim', '0966 010 338', 'Chị Kim', 'Giám đốc', '3 Hậu Giang, Quận 6', 'Khách cũ', 'usr_emp_03', 4, 95, 'Hỏi thăm sau giao', 3, NULL, 1, 'Khách hài lòng, sẽ giới thiệu thêm'),
    ('Nam Giang', '0977 602 443', 'Anh Giang', 'Giám đốc', 'KCN Tân Tạo, Bình Tân', 'Hội chợ', 'usr_emp_03', 3, 210, 'Gửi hợp đồng mẫu', 0, NULL, 1, 'Đồng ý giá, chờ xem hợp đồng'),
    ('Thiên Long Edu', '0938 700 512', 'Cô Mỹ', '', '41 Nguyễn Trãi, Quận 5', 'Website', 'usr_emp_07', 2, 85, 'Gọi hỏi kết quả', 0, '10:00', 3, 'Cần thêm phần đào tạo giáo viên'),
    ('Vạn Phát', '0918 554 007', 'Chị Phát', '', '200 Kinh Dương Vương', 'Facebook', 'usr_emp_07', 0, 40, 'Gọi lần đầu', 1, NULL, 0, 'Khách nhắn hỏi trên trang'),
    ('Bao bì Đông Á', '0908 445 221', 'Anh Đông', '', 'Bình Tân', 'Hội chợ', 'usr_emp_07', 0, 55, 'Gọi lần đầu', 1, NULL, 1, 'Lấy danh thiếp ở hội chợ'),
    ('Cà phê Phin Việt', '0935 610 077', 'Chị Hà', 'Chủ quán', 'Quận 4', 'Facebook', 'usr_emp_07', 1, 22, 'Hẹn xem máy', 2, NULL, 2, 'Mở thêm hai chi nhánh tháng tới'),
    ('Logistics Hải Vân', '0903 902 415', 'Anh Hải', 'Trưởng phòng', 'Thủ Đức', 'Giới thiệu', 'usr_emp_07', 2, 180, 'Gửi báo giá lần 2', -1, NULL, 3, 'Muốn tách riêng phần lắp đặt'),
    ('Dược Minh Châu', '0917 336 508', 'Chị Châu', '', 'Quận 11', 'Khách cũ', 'usr_emp_07', 4, 230, 'Bàn giao tài liệu', 3, NULL, 1, 'Đã ký, chờ bàn giao'),
    ('Xây dựng Hưng Phú', '0902 714 639', 'Anh Hưng', '', 'Quận 12', 'Website', 'usr_emp_06', 0, 60, 'Gọi lần đầu', 0, NULL, 0, 'Xin tư vấn cho công trường'),
    ('May mặc Thành Công', '0938 225 914', 'Chị Thành', '', 'Tân Bình', 'Khách cũ', 'usr_emp_06', 1, 48, 'Gọi lại', 1, NULL, 3, 'Đang chờ duyệt ngân sách'),
    ('Nội thất Mộc Lan', '0909 580 162', 'Anh Lâm', '', 'Quận 2', 'Giới thiệu', 'usr_emp_06', 2, 76, NULL, NULL, NULL, 9, 'Hẹn trả lời sau, chưa thấy gọi'),
    ('Siêu thị Phúc Lộc', '0944 317 850', 'Chị Lộc', 'Giám đốc', 'Bình Chánh', 'Hội chợ', 'usr_emp_06', 3, 240, 'Gặp chốt giá', 0, '15:00', 2, 'Muốn thanh toán làm hai đợt'),
    ('An Hòa', '0934 889 120', 'Anh Hòa', '', '17 Trường Chinh', 'Website', NULL, 0, 64, NULL, NULL, NULL, 1, 'Khách để lại số qua biểu mẫu trên web'),
    ('Quán Bếp Nhà', '0971 640 225', 'Chị Ngọc', '', 'Quận 8', 'Website', NULL, 0, 15, NULL, NULL, NULL, 0, 'Khách để lại số qua biểu mẫu trên web'),
    ('Vận tải Kim Long', '0916 203 774', 'Anh Long', '', 'Hóc Môn', 'Hội chợ', 'usr_emp_04', 5, 70, NULL, NULL, NULL, 3, 'Bên khác rẻ hơn 8 phần trăm'),
    ('Gốm Bát Hưng', '0962 418 530', 'Chị Hưng', '', 'Quận 9', 'Facebook', 'usr_emp_06', 5, 28, NULL, NULL, NULL, 5, 'Dời sang quý sau'),
    ('Thể thao Bình Minh', '0945 120 668', 'Anh Minh', '', 'Gò Vấp', 'Giới thiệu', 'usr_emp_07', 5, 190, NULL, NULL, NULL, 2, 'Chọn nhà cung cấp đang dùng')
  ) v(name, phone, contact, title, addr, source, who, stage, value, todo, due, at, idle, note) LOOP
    n := n + 1;
    st := CASE WHEN r.stage = 4 THEN won ELSE opens[least(CASE WHEN r.stage = 5 THEN 2 ELSE r.stage END, array_length(opens, 1) - 1) + 1] END;
    INSERT INTO crm_customers (id, tenant_id, name, phone, phone_norm, address, source, owner_id, created_by, created_at)
      VALUES ('act-cu-' || n, t, r.name, r.phone, replace(r.phone, ' ', ''), r.addr, r.source, r.who, coalesce(r.who, 'usr_emp_05'), now() - make_interval(days => 12 + n % 9));
    INSERT INTO crm_contacts (id, tenant_id, customer_id, name, title, phone) VALUES ('act-ct-' || n, t, 'act-cu-' || n, r.contact, r.title, r.phone);
    INSERT INTO crm_deals (id, tenant_id, customer_id, stage_id, value, owner_id, position, expected_close, stage_since, last_activity_at, won_at, lost_at, lost_reason, created_by, created_at)
      VALUES ('act-de-' || n, t, 'act-cu-' || n, st, r.value * 1000000::bigint, r.who, n * 1024, CASE WHEN r.stage < 4 THEN d0 + 5 + n % 20 END,
        now() - make_interval(days => r.idle + n % 4), now() - make_interval(days => r.idle),
        CASE WHEN r.stage = 4 THEN greatest(m0, now() - make_interval(days => r.idle)) END,
        CASE WHEN r.stage = 5 THEN greatest(m0, now() - make_interval(days => r.idle)) END,
        CASE WHEN r.stage = 5 THEN (ARRAY['Giá cao', 'Hoãn mua', 'Chọn bên khác'])[n % 3 + 1] ELSE '' END,
        coalesce(r.who, 'usr_emp_05'), now() - make_interval(days => 12 + n % 9));
    INSERT INTO record_activities (id, tenant_id, record_type, record_id, actor_id, kind, body, created_at) VALUES
      ('act-ra-' || n || 'a', t, 'crm_deal', 'act-de-' || n, coalesce(r.who, 'usr_emp_05'), 'event', 'Tạo cơ hội ở Mới', now() - make_interval(days => 12 + n % 9)),
      ('act-ra-' || n || 'b', t, 'crm_deal', 'act-de-' || n, coalesce(r.who, 'usr_emp_05'), 'note', r.note, now() - make_interval(days => r.idle));
    -- reminded_at is set, or a fresh demo would send all of these reminders at once.
    IF r.todo IS NOT NULL THEN
      INSERT INTO crm_tasks (id, tenant_id, deal_id, title, assignee_id, due_on, due_time, reminded_at, created_by)
        VALUES ('act-ta-' || n, t, 'act-de-' || n, r.todo, r.who, d0 + r.due, r.at::time, now(), r.who);
    END IF;
  END LOOP;

  -- Earlier months, so this month has something to be compared with.
  INSERT INTO crm_deals (id, tenant_id, customer_id, stage_id, title, value, owner_id, position, stage_since, last_activity_at, won_at, created_by, created_at)
    SELECT 'act-dp-' || row_number() OVER (), t, c.id, won, v.title, v.value * 1000000::bigint, c.owner_id, 0, w, w, w, c.owner_id, w - interval '20 days'
    FROM (VALUES ('Phú Cường', 'Máy in đợt 1', 110, 12), ('Trường Tân Phú', 'Phòng máy', 90, 20), ('Đại Kim', 'Mực in quý trước', 60, 9),
                 ('Dược Minh Châu', 'Máy quét kho', 105, 16), ('May mặc Thành Công', 'Máy in tem', 55, 6),
                 ('Phòng khám An Bình', 'Máy in hồ sơ', 80, 44), ('Dược Minh Châu', 'Máy in nhãn', 150, 39)) v(name, title, value, back)
    JOIN crm_customers c ON c.tenant_id = t AND c.id LIKE 'act-%' AND c.name = v.name
    CROSS JOIN LATERAL (SELECT m0 - make_interval(days => v.back) AS w) x;
END $$;
