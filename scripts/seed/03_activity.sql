-- Demo activity relative to today, so every screen has something real to show. Run after 01 and 02,
-- as often as wanted: it removes its own rows (ids starting with 'act-') and writes them again.
DO $$
DECLARE
  t   text := 'demo-lac';
  tz  text := 'Asia/Ho_Chi_Minh';
  d0  date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  mon date := date_trunc('week', (now() AT TIME ZONE 'Asia/Ho_Chi_Minh'))::date;
  d date; u record; h int; m int; r record;
  mgr jsonb := '[{"type":"manager"}]';
BEGIN
  PERFORM set_config('app.tenant_id', t, true);

  -- Seats for everyone in the demo company, with some to spare.
  INSERT INTO billing_subscriptions (tenant_id, seats_purchased) VALUES (t, 20) ON CONFLICT (tenant_id) DO UPDATE SET seats_purchased = 20;

  -- Approval templates: the head decides, large sums go on to an administrator, each with a deadline.
  UPDATE approval_definitions SET steps = mgr, sla_hours = 24 WHERE tenant_id = t AND id IN ('def_leave_01', 'def_trip_01');
  UPDATE approval_definitions SET steps = '[{"type":"manager"},{"type":"admin","when":{"field":"amount","min":5000000}}]', sla_hours = 48
   WHERE tenant_id = t AND id = 'def_payment_01';
  INSERT INTO approval_definitions (id, tenant_id, name, description, icon, group_name, form_schema, approver_type, approver_ids, active, steps, sla_hours)
  VALUES ('def_purchase_01', t, 'Đề nghị mua sắm', 'Mua thiết bị, vật tư hoặc dịch vụ; từ 5 triệu cần thêm quản trị duyệt', 'cart', 'Mua sắm',
    '[{"id":"item","label":"Hàng hóa, dịch vụ cần mua","type":"text","required":true},{"id":"quantity","label":"Số lượng","type":"number","required":true},{"id":"amount","label":"Tổng chi phí dự kiến (VNĐ)","type":"number","required":true},{"id":"reason","label":"Lý do mua","type":"textarea","required":true}]',
    'admin', ARRAY[]::text[], true, '[{"type":"manager"},{"type":"admin","when":{"field":"amount","min":5000000}}]', 48)
  ON CONFLICT (id) DO UPDATE SET steps = EXCLUDED.steps, sla_hours = EXCLUDED.sla_hours, form_schema = EXCLUDED.form_schema;

  -- Attendance: one office, office hours, ten weeks of clock-ins.
  DELETE FROM attendance_records WHERE tenant_id = t AND id LIKE 'act-%';
  INSERT INTO attendance_zones (id, tenant_id, name, lat, lng, radius_m, active)
    VALUES ('act-zone', t, 'Văn phòng Quận 1', 10.7769, 106.7009, 200, true) ON CONFLICT (id) DO NOTHING;
  INSERT INTO attendance_shifts (id, tenant_id, dept_id, name, start_min, end_min, grace_min, weekdays)
    VALUES ('act-shift', t, NULL, 'Giờ hành chính', 510, 1050, 10, ARRAY[1,2,3,4,5]) ON CONFLICT (id) DO NOTHING;
  FOR d IN SELECT g::date FROM generate_series(d0 - 70, d0, interval '1 day') g WHERE extract(isodow FROM g) < 6 LOOP
    FOR u IN SELECT user_id FROM memberships WHERE tenant_id = t AND user_id LIKE 'usr_emp_%' LOOP
      h := abs(hashtext(u.user_id || d::text)) % 100;
      CONTINUE WHEN h < 3;                                       -- a missed day now and then
      m := CASE WHEN h < 12 THEN 525 + h * 3 ELSE 485 + h / 4 END; -- about one day in ten is late
      IF ((d + make_interval(mins => m)) AT TIME ZONE tz) < now() THEN
        INSERT INTO attendance_records (id, tenant_id, user_id, kind, at, lat, lng, accuracy_m, zone_id, distance_m, inside_zone, status, source)
        VALUES ('act-in-' || u.user_id || d, t, u.user_id, 'in', (d + make_interval(mins => m)) AT TIME ZONE tz, 10.7769, 106.7009, 12, 'act-zone', 8, true, 'ok', 'tap');
      END IF;
      m := CASE WHEN h > 95 THEN 1005 ELSE 1052 + h / 3 END;
      IF d < d0 OR (((d + make_interval(mins => m)) AT TIME ZONE tz) < now()) THEN
        INSERT INTO attendance_records (id, tenant_id, user_id, kind, at, lat, lng, accuracy_m, zone_id, distance_m, inside_zone, status, source)
        VALUES ('act-out-' || u.user_id || d, t, u.user_id, 'out', (d + make_interval(mins => m)) AT TIME ZONE tz, 10.7769, 106.7009, 12, 'act-zone', 8, true, 'ok', 'tap');
      END IF;
    END LOOP;
  END LOOP;
  -- One clock-in away from the office waits for a decision.
  UPDATE attendance_records SET lat = 10.8231, lng = 106.6297, zone_id = NULL, distance_m = 9300, inside_zone = false, status = 'pending', reason = 'Gặp khách hàng ở quận Tân Bình'
   WHERE id = (SELECT id FROM attendance_records WHERE tenant_id = t AND user_id = 'usr_emp_04' AND kind = 'in' ORDER BY at DESC LIMIT 1);

  -- Requests: decided ones feed the processing-time report, open ones fill the approvers' lists.
  DELETE FROM approval_requests WHERE tenant_id = t AND (id LIKE 'act-%' OR id IN ('req_01', 'req_02', 'req_03'));
  FOR r IN SELECT * FROM (VALUES
    (1, 'usr_emp_04', 'usr_emp_03', 'def_leave_01', 'Nghỉ phép năm, việc gia đình', jsonb_build_object('leave_type','Nghỉ phép năm','start_date',d0-20,'end_date',d0-19,'reason','Về quê có việc gia đình'), 'approved', 26, 4),
    (2, 'usr_emp_02', 'usr_emp_03', 'def_purchase_01', 'Mua 2 màn hình 27 inch', '{"item":"Màn hình Dell 27 inch","quantity":2,"amount":4800000,"reason":"Thay màn hình hỏng"}', 'approved', 24, 9),
    (3, 'usr_emp_06', 'usr_emp_05', 'def_trip_01', 'Công tác Đà Nẵng gặp đối tác', jsonb_build_object('destination','Đà Nẵng','start_date',d0-12,'end_date',d0-10,'objective','Ký hợp đồng phân phối'), 'approved', 18, 30),
    (4, 'usr_emp_07', 'usr_emp_05', 'def_payment_01', 'Thanh toán quảng cáo tháng trước', '{"amount":3200000,"category":"Tiếp thị & Quảng cáo","beneficiary":"Công ty Quảng cáo Mẫu","note":"Hóa đơn 0012"}', 'approved', 15, 6),
    (5, 'usr_emp_09', 'usr_emp_08', 'def_leave_01', 'Nghỉ ốm', jsonb_build_object('leave_type','Nghỉ ốm hưởng BHXH','start_date',d0-14,'end_date',d0-14,'reason','Sốt'), 'approved', 14, 1),
    (6, 'usr_emp_04', 'usr_emp_03', 'def_purchase_01', 'Mua bàn phím cơ', '{"item":"Bàn phím cơ","quantity":1,"amount":3900000,"reason":"Dùng cá nhân"}', 'rejected', 10, 5),
    (7, 'usr_emp_07', 'usr_emp_05', 'def_leave_01', 'Nghỉ phép năm cuối tuần', jsonb_build_object('leave_type','Nghỉ phép năm','start_date',d0,'end_date',d0+1,'reason','Du lịch cùng gia đình'), 'approved', 6, 3),
    (8, 'usr_emp_02', 'usr_emp_03', 'def_leave_01', 'Nghỉ việc riêng', jsonb_build_object('leave_type','Nghỉ việc riêng','start_date',d0+3,'end_date',d0+4,'reason','Làm giấy tờ'), 'approved', 3, 7),
    (9, 'usr_emp_04', 'usr_emp_03', 'def_payment_01', 'Tạm ứng công tác phí khách hàng miền Tây', '{"amount":2500000,"category":"Công tác phí","beneficiary":"Nguyễn Văn An","note":"Đi lại và lưu trú 2 ngày"}', 'pending', 3, 0),
    (10, 'usr_emp_02', 'usr_emp_03', 'def_purchase_01', 'Mua máy chủ thử nghiệm', '{"item":"Mini PC 32 GB RAM","quantity":1,"amount":14500000,"reason":"Chạy thử bản phát hành mới"}', 'pending', 0, 0),
    (11, 'usr_emp_06', 'usr_emp_05', 'def_leave_01', 'Nghỉ phép năm đầu tháng sau', jsonb_build_object('leave_type','Nghỉ phép năm','start_date',d0+8,'end_date',d0+9,'reason','Việc nhà'), 'pending', 0, 0)
  ) v(n, who, boss, def, title, form, status, ago, took) LOOP
    INSERT INTO approval_requests (id, tenant_id, definition_id, applicant_id, title, form_data, status, current_step, step_approvers, step_modes, created_at, updated_at, due_at, decided_at)
    SELECT 'act-req-' || r.n, t, r.def, r.who, r.title, r.form, r.status, 1,
      CASE WHEN r.n = 10 THEN jsonb_build_array(jsonb_build_array(r.boss), '["usr_emp_01","demo-owner"]'::jsonb) ELSE jsonb_build_array(jsonb_build_array(r.boss)) END,
      CASE WHEN r.n = 10 THEN '["any","any"]'::jsonb ELSE '["any"]'::jsonb END,
      c, c + make_interval(hours => r.took), CASE WHEN r.status = 'pending' THEN c + interval '48 hours' END,
      CASE WHEN r.status <> 'pending' THEN c + make_interval(hours => r.took) END
    FROM (SELECT now() - make_interval(days => r.ago, hours => 1) AS c) x;
    INSERT INTO approval_timeline (id, tenant_id, request_id, actor_id, action, comment, created_at)
      VALUES ('act-tl-' || r.n || 's', t, 'act-req-' || r.n, r.who, 'submit', '', now() - make_interval(days => r.ago, hours => 1));
    IF r.status <> 'pending' THEN
      INSERT INTO approval_timeline (id, tenant_id, request_id, actor_id, action, comment, created_at)
        VALUES ('act-tl-' || r.n || 'd', t, 'act-req-' || r.n, r.boss, CASE r.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,
          CASE r.status WHEN 'approved' THEN 'Đồng ý' ELSE 'Thiết bị hiện tại vẫn dùng tốt' END, now() - make_interval(days => r.ago, hours => 1 - r.took));
    END IF;
  END LOOP;

  -- Meeting rooms and this week's calendar. Meetings carry a video room.
  DELETE FROM calendar_events WHERE tenant_id = t AND id LIKE 'act-%';
  DELETE FROM meetings WHERE tenant_id = t AND id LIKE 'act-%';
  INSERT INTO meeting_rooms (id, tenant_id, name, building, floor, capacity) VALUES
    ('act-room-1', t, 'Phòng Sen', 'Tòa A', '3', 12), ('act-room-2', t, 'Phòng Cúc', 'Tòa A', '3', 6), ('act-room-3', t, 'Phòng Hội đồng', 'Tòa A', '5', 24)
    ON CONFLICT (id) DO NOTHING;
  FOR r IN SELECT * FROM (VALUES
    (1, 'usr_emp_03', 'Họp giao ban khối Công nghệ', 0, 540, 45, true, ARRAY['usr_emp_02','usr_emp_03','usr_emp_04'], 'Phòng Sen'),
    (2, 'usr_emp_01', 'Họp ban giám đốc và trưởng phòng', 0, 840, 60, true, ARRAY['usr_emp_01','usr_emp_03','usr_emp_05','usr_emp_08','usr_emp_10','demo-owner'], 'Phòng Hội đồng'),
    (3, 'usr_emp_05', 'Duyệt kế hoạch quảng cáo', 1, 600, 60, true, ARRAY['usr_emp_05','usr_emp_06','usr_emp_07'], 'Phòng Cúc'),
    (4, 'usr_emp_04', 'Demo tính năng mới cho khách hàng', 1, 870, 60, true, ARRAY['usr_emp_04','usr_emp_03','usr_emp_05'], ''),
    (5, 'usr_emp_08', 'Phỏng vấn lập trình viên', 2, 570, 60, false, ARRAY['usr_emp_08','usr_emp_03'], 'Phòng Cúc'),
    (6, 'usr_emp_10', 'Chốt sổ cuối tháng', 3, 930, 90, false, ARRAY['usr_emp_10','usr_emp_01'], '')
  ) v(n, org, title, off, mins, len, video, who, loc) LOOP
    IF r.video THEN
      INSERT INTO meetings (id, tenant_id, created_by, title, room_name) VALUES ('act-meet-' || r.n, t, r.org, r.title, 'act-meet-' || r.n);
    END IF;
    INSERT INTO calendar_events (id, tenant_id, organizer_id, title, location, start_at, end_at, meeting_id)
      VALUES ('act-ev-' || r.n, t, r.org, r.title, r.loc, ((d0 + r.off) + make_interval(mins => r.mins)) AT TIME ZONE tz,
        ((d0 + r.off) + make_interval(mins => r.mins + r.len)) AT TIME ZONE tz, CASE WHEN r.video THEN 'act-meet-' || r.n END);
    INSERT INTO calendar_attendees (event_id, user_id, tenant_id, rsvp, is_organizer)
      SELECT 'act-ev-' || r.n, w, t, CASE WHEN w = r.org THEN 'accepted' ELSE 'needs_action' END, w = r.org FROM unnest(r.who) w WHERE EXISTS (SELECT 1 FROM users WHERE id = w);
  END LOOP;

  -- Announcements: one read by most people, one that still needs confirming.
  DELETE FROM announcements WHERE tenant_id = t AND id LIKE 'act-%';
  INSERT INTO announcements (id, tenant_id, sender_id, title, body, scope, dept_ids, require_ack, created_at) VALUES
    ('act-ann-1', t, 'usr_emp_08', 'Lịch nghỉ Tết Dương lịch', 'Công ty nghỉ ngày 1 tháng 1. Các phòng sắp xếp người trực và báo về phòng Nhân sự.', 'company', '{}', true, now() - interval '5 hours'),
    ('act-ann-2', t, 'usr_emp_01', 'Quy định mới về đề nghị mua sắm', 'Từ tháng này, đề nghị từ 5 triệu đồng cần thêm quản trị duyệt sau trưởng phòng.', 'company', '{}', false, now() - interval '2 days'),
    ('act-ann-3', t, 'usr_emp_03', 'Bảo trì máy chủ tối thứ Sáu', 'Hệ thống thử nghiệm ngừng từ 22 giờ đến 24 giờ.', 'departments', ARRAY['dept_tech_01'], true, now() - interval '1 day');
  INSERT INTO announcement_recipients (announcement_id, tenant_id, user_id, read_at, acked_at)
    SELECT 'act-ann-1', t, user_id, CASE WHEN user_id IN ('usr_emp_05','usr_emp_06') THEN now() - interval '2 hours' END, CASE WHEN user_id = 'usr_emp_05' THEN now() - interval '2 hours' END
      FROM memberships WHERE tenant_id = t AND status = 'active' AND user_id <> 'usr_emp_08'
    UNION ALL SELECT 'act-ann-2', t, user_id, now() - interval '1 day', NULL FROM memberships WHERE tenant_id = t AND status = 'active' AND user_id <> 'usr_emp_01'
    UNION ALL SELECT 'act-ann-3', t, w, NULL, NULL FROM unnest(ARRAY['usr_emp_02','usr_emp_04']) w;

  -- A project with work due now, soon and late.
  DELETE FROM meegle_projects WHERE tenant_id = t AND id = 'act-prj';
  INSERT INTO meegle_projects (id, tenant_id, name, key, description, status, owner_id, owner_name, start_date, target_date)
    VALUES ('act-prj', t, 'Ứng dụng đặt lịch cho khách hàng', 'DLKH', 'Khách tự đặt lịch hẹn trên web và điện thoại.', 'active', 'usr_emp_03', 'Phạm Hoàng Nam', d0 - 30, d0 + 45);
  INSERT INTO meegle_project_members (project_id, tenant_id, user_id) SELECT 'act-prj', t, w FROM unnest(ARRAY['usr_emp_02','usr_emp_03','usr_emp_04','usr_emp_05']) w ON CONFLICT DO NOTHING;
  INSERT INTO meegle_sprints (id, tenant_id, project_id, name, goal, start_date, end_date, status)
    VALUES ('act-spr', t, 'act-prj', 'Đợt 3', 'Khách đặt và đổi lịch được', mon - 7, mon + 6, 'active');
  INSERT INTO meegle_tasks (id, tenant_id, project_id, sprint_id, title, status, priority, assignee_id, assignee_name, reporter_id, reporter_name, due_date, position)
    SELECT 'DLKH-' || n, t, 'act-prj', 'act-spr', title, st, pr, who, (SELECT display_name FROM users WHERE id = who), 'usr_emp_03', 'Phạm Hoàng Nam', d0 + due, n
    FROM (VALUES
      (1, 'Màn hình chọn giờ trống', 'in_progress', 'high', 'usr_emp_04', 0), (2, 'Gửi tin nhắc trước giờ hẹn', 'todo', 'medium', 'usr_emp_04', 2),
      (3, 'Sửa lỗi lệch múi giờ', 'in_progress', 'high', 'usr_emp_04', -2), (4, 'API đổi và hủy lịch', 'review', 'high', 'usr_emp_02', 1),
      (5, 'Sao lưu dữ liệu hằng đêm', 'done', 'medium', 'usr_emp_02', -4), (6, 'Viết hướng dẫn cho khách', 'todo', 'low', 'usr_emp_05', 6),
      (7, 'Kiểm thử trên điện thoại', 'todo', 'medium', 'usr_emp_02', 4), (8, 'Trang thống kê lượt đặt', 'todo', 'low', 'usr_emp_03', 9)
    ) v(n, title, st, pr, who, due);
END $$;
