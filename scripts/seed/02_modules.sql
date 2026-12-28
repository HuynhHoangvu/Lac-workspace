-- Seed sample Approval Requests, Forms, and Meeting Minutes for Alpha Corp
DO $$
DECLARE
    v_tenant_id text := 'demo-lac';
    v_admin_id text;
    v_emp1_id text := 'usr_emp_01';
    v_emp2_id text := 'usr_emp_02';
    v_emp3_id text := 'usr_emp_03';
BEGIN
    SELECT id INTO v_admin_id FROM users WHERE email = 'admin@lacplatform.com' LIMIT 1;
    IF v_admin_id IS NULL THEN
        SELECT id INTO v_admin_id FROM users ORDER BY created_at ASC LIMIT 1;
    END IF;

    -- 1. Ensure approval definitions exist
    INSERT INTO approval_definitions (id, tenant_id, name, description, icon, group_name, form_schema, approver_type, approver_ids, active)
    VALUES 
    ('def_leave_01', v_tenant_id, 'Đơn xin nghỉ phép', 'Đề xuất nghỉ phép năm, nghỉ ốm hoặc việc riêng', 'calendar', 'Nhân sự', 
     '[{"id":"leave_type","label":"Loại nghỉ phép","type":"select","required":true,"options":["Nghỉ phép năm","Nghỉ ốm hưởng BHXH","Nghỉ việc riêng","Nghỉ không lương"]},{"id":"start_date","label":"Ngày bắt đầu","type":"date","required":true},{"id":"end_date","label":"Ngày kết thúc","type":"date","required":true},{"id":"reason","label":"Lý do nghỉ cụ thể","type":"textarea","required":true,"placeholder":"Chi tiết bàn giao công việc..."}]'::jsonb,
     'admin', ARRAY[]::text[], true),
    ('def_payment_01', v_tenant_id, 'Đề xuất thanh toán', 'Tạm ứng hoặc thanh toán công tác phí, hóa đơn đối tác', 'credit-card', 'Tài chính',
     '[{"id":"amount","label":"Số tiền (VNĐ)","type":"number","required":true,"placeholder":"VD: 5000000"},{"id":"category","label":"Hạng mục chi phí","type":"select","required":true,"options":["Công tác phí","Chi phí tiếp khách","Mua sắm thiết bị văn phòng","Tiếp thị & Quảng cáo"]},{"id":"beneficiary","label":"Người thụ hưởng / Số tài khoản","type":"text","required":true,"placeholder":"Tên chủ TK, Số TK, Ngân hàng"},{"id":"note","label":"Nội dung giải trình","type":"textarea","required":true,"placeholder":"Chi tiết hóa đơn và mục đích chi..."}]'::jsonb,
     'admin', ARRAY[]::text[], true),
    ('def_trip_01', v_tenant_id, 'Đơn cử đi công tác', 'Kế hoạch công tác ngoại tỉnh hoặc nước ngoài', 'plane', 'Hành chính',
     '[{"id":"destination","label":"Địa điểm công tác","type":"text","required":true,"placeholder":"VD: Đà Nẵng, Singapore..."},{"id":"start_date","label":"Từ ngày","type":"date","required":true},{"id":"end_date","label":"Đến ngày","type":"date","required":true},{"id":"objective","label":"Mục tiêu chuyến công tác","type":"textarea","required":true,"placeholder":"Gặp gỡ khách hàng, nghiệm thu dự án..."}]'::jsonb,
     'admin', ARRAY[]::text[], true)
    ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        form_schema = EXCLUDED.form_schema;
    -- Attendance reads approved leave from definitions of kind 'leave'.
    UPDATE approval_definitions SET kind = 'leave' WHERE id = 'def_leave_01';

    -- 2. Seed Approval Requests
    INSERT INTO approval_requests (id, tenant_id, definition_id, applicant_id, title, form_data, status, current_step, created_at)
    VALUES
    ('req_01', v_tenant_id, 'def_leave_01', v_emp1_id, 'Nghỉ phép năm 2 ngày giải quyết việc gia đình',
     '{"leave_type":"Nghỉ phép năm","start_date":"2026-10-20","end_date":"2026-10-21","reason":"Tôi xin nghỉ phép 2 ngày để giải quyết việc gia đình. Toàn bộ công việc sprint đã bàn giao cho anh Trần Minh Đức."}'::jsonb,
     'pending', 1, now() - interval '2 hours'),
    ('req_02', v_tenant_id, 'def_payment_01', v_emp2_id, 'Tạm ứng chi phí tiếp khách đối tác công nghệ AI',
     '{"amount":4500000,"category":"Chi phí tiếp khách","beneficiary":"Trần Minh Đức - Techcombank 19034567890","note":"Chiêu đãi đoàn đối tác giải pháp Server AI từ Singapore trong buổi họp ký kết hợp đồng."}'::jsonb,
     'pending', 1, now() - interval '5 hours'),
    ('req_03', v_tenant_id, 'def_trip_01', v_emp3_id, 'Công tác tham dự Vietnam Tech Summit Đà Nẵng',
     '{"destination":"Furama Resort, Đà Nẵng","start_date":"2026-11-05","end_date":"2026-11-08","objective":"Đại diện công ty thuyết trình giải pháp LẠC Enterprise Platform tại phiên hội thảo Chuyển đổi số."}'::jsonb,
     'approved', 1, now() - interval '1 day')
    ON CONFLICT (id) DO NOTHING;

    -- Seed Timeline for requests
    INSERT INTO approval_timeline (id, tenant_id, request_id, actor_id, action, comment, created_at)
    VALUES
    ('tl_01_sub', v_tenant_id, 'req_01', v_emp1_id, 'submit', 'Đã nộp đơn xin nghỉ phép', now() - interval '2 hours'),
    ('tl_02_sub', v_tenant_id, 'req_02', v_emp2_id, 'submit', 'Đã nộp đề xuất tạm ứng thanh toán', now() - interval '5 hours'),
    ('tl_03_sub', v_tenant_id, 'req_03', v_emp3_id, 'submit', 'Đã nộp kế hoạch công tác', now() - interval '1 day'),
    ('tl_03_app', v_tenant_id, 'req_03', v_admin_id, 'approve', 'Đã duyệt kế hoạch công tác. Chúc bạn có chuyến công tác thành công!', now() - interval '18 hours')
    ON CONFLICT (id) DO NOTHING;

    -- 3. Seed Forms
    INSERT INTO forms (id, tenant_id, creator_id, title, description, schema, settings, status, created_at)
    VALUES
    ('form_01', v_tenant_id, v_admin_id, 'Khảo sát mức độ hài lòng nhân viên Quý 4/2026',
     'Nhằm không ngừng cải thiện môi trường làm việc, văn hóa doanh nghiệp và chế độ phúc lợi, Ban Giám Đốc mong nhận được ý kiến đóng góp chân thành từ bạn.',
     '[
       {"id":"f1_q1","label":"Bạn đánh giá môi trường làm việc tại Alpha Corp thế nào?","type":"single_choice","required":true,"options":["Rất hài lòng","Hài lòng","Bình thường","Cần cải thiện"]},
       {"id":"f1_q2","label":"Mức độ hài lòng về thiết bị và công cụ hỗ trợ công việc hiện tại","type":"rating","required":true,"options":["1","2","3","4","5"]},
       {"id":"f1_q3","label":"Chế độ đãi ngộ và lộ trình thăng tiến của công ty có rõ ràng với bạn không?","type":"single_choice","required":true,"options":["Rất rõ ràng","Khá rõ ràng","Chưa rõ ràng"]},
       {"id":"f1_q4","label":"Đóng góp hoặc đề xuất ý kiến để công ty phát triển tốt hơn","type":"textarea","required":false,"placeholder":"Gợi ý về pantry, hoạt động teambuilding, đào tạo..."}
     ]'::jsonb,
     '{"anonymous":true,"allow_multiple":false,"notification_emails":["hr@alpha-corp.vn"]}'::jsonb,
     'published', now() - interval '3 days'),

    ('form_02', v_tenant_id, v_admin_id, 'Đăng ký đồng phục & thiết bị làm việc năm 2026',
     'Biểu mẫu tiếp nhận đăng ký size áo đồng phục, thẻ nhân viên và đề xuất nâng cấp thiết bị phần cứng cá nhân.',
     '[
       {"id":"f2_q1","label":"Họ và tên nhân viên","type":"text","required":true,"placeholder":"Nguyễn Văn A"},
       {"id":"f2_q2","label":"Size áo thun đồng phục của bạn","type":"single_choice","required":true,"options":["Size S","Size M","Size L","Size XL","Size XXL"]},
       {"id":"f2_q3","label":"Nhu cầu trang bị thêm thiết bị làm việc","type":"multiple_choice","required":false,"options":["Màn hình rời 27 inch 4K","Bàn phím cơ & Chuột công thái học","Tai nghe chống ồn","Ghế công thái học"]},
       {"id":"f2_q4","label":"Ghi chú bổ sung (nếu có)","type":"textarea","required":false,"placeholder":"Ghi chú về cổng kết nối type-C..."}
     ]'::jsonb,
     '{"anonymous":false,"allow_multiple":false,"notification_emails":[]}'::jsonb,
     'published', now() - interval '1 day'),

    ('form_03', v_tenant_id, v_admin_id, 'Khảo sát địa điểm Team Building Mùa Thu 2026',
     'Bình chọn địa điểm và các hoạt động dã ngoại gắn kết toàn thể cán bộ công nhân viên.',
     '[
       {"id":"f3_q1","label":"Bạn muốn chuyến đi kéo dài bao nhiêu ngày?","type":"single_choice","required":true,"options":["2 ngày 1 đêm (Cuối tuần)","3 ngày 2 đêm","Chỉ đi trong ngày"]},
       {"id":"f3_q2","label":"Điểm đến mà bạn yêu thích nhất","type":"single_choice","required":true,"options":["Đà Lạt mộng mơ","Phú Quốc biển xanh","Quy Nhơn - Phú Yên","Hạ Long du thuyền"]},
       {"id":"f3_q3","label":"Hoạt động thể thao / giải trí muốn tham gia","type":"multiple_choice","required":false,"options":["Gala Dinner & DJ Night","Trekking leo núi","Chèo thuyền SUP / Kayak","Trò chơi vận động bãi biển"]}
     ]'::jsonb,
     '{"anonymous":false,"allow_multiple":true,"notification_emails":[]}'::jsonb,
     'draft', now() - interval '5 days')
    ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        schema = EXCLUDED.schema;

    -- 4. Seed Meeting Minutes
    INSERT INTO meeting_minutes (id, tenant_id, creator_id, title, duration_seconds, status, summary, key_points, action_items, transcript, notes, created_at)
    VALUES
    ('min_01', v_tenant_id, v_admin_id, 'Họp Kick-off Dự án Nền tảng Doanh nghiệp LẠC Q4/2026', 2700, 'ready',
     'Cuộc họp thống nhất mục tiêu ra mắt phiên bản toàn diện cho doanh nghiệp LẠC Platform với 15 phân hệ tích hợp. Phân công trách nhiệm hoàn thiện module Chấm công GPS, Biên bản họp AI và Bộ công cụ Office Document / Presentation chuyên nghiệp.',
     '["Thống nhất lộ trình phát hành Sprint 1 hoàn chỉnh trong tháng 10/2026.", "Phân hệ Chấm công hoàn tất bán kính định vị Zone với hỗ trợ toạ độ GPS chính xác và lấy toạ độ hiện tại tức thì.", "Tích hợp trợ lý LẠC Copilot trò chuyện đa năng cho nhân viên.", "Nâng cấp giao diện biên tập Docs & Slides lên chuẩn công nghiệp hiện đại."]'::jsonb,
     '[
       {"id":"act_1","task":"Tối ưu hóa bảng danh mục biểu mẫu và luồng duyệt đơn","assignee":"Nguyễn Thành Long","due_date":"2026-10-25","completed":true},
       {"id":"act_2","task":"Triển khai bộ thư viện Office chuẩn A4 Canvas cho Word và Slide Canvas đa năng","assignee":"Trần Minh Đức","due_date":"2026-10-28","completed":false},
       {"id":"act_3","task":"Hoàn thiện tài liệu đào tạo nội bộ cho 5 phòng ban","assignee":"Phạm Hoàng Nam","due_date":"2026-10-30","completed":false}
     ]'::jsonb,
     '[
       {"speaker":"Nguyễn Thành Long","timestamp":"00:02:15","text":"Chào toàn thể đội ngũ, hôm nay chúng ta rà soát lại tiến độ các tính năng cốt lõi."},
       {"speaker":"Trần Minh Đức","timestamp":"00:05:40","text":"Phần chấm công định vị Zone đã chạy tốt, toạ độ GPS chính xác tới từng mét."},
       {"speaker":"LẠC AI","timestamp":"00:15:30","text":"AI đã trích xuất danh sách 3 đầu việc quan trọng và thời hạn tương ứng cho các thành viên."}
     ]'::jsonb,
     'Biên bản họp đã được gửi tự động vào kênh #khoi-cong-nghe và lưu trữ vào hồ sơ dự án.',
     now() - interval '1 day'),

    ('min_02', v_tenant_id, v_admin_id, 'Họp Chiến lược Kinh doanh & Marketing Tháng 11/2026', 3600, 'ready',
     'Rà soát doanh thu Quý 3, chốt chỉ tiêu doanh số 15 tỷ VNĐ cho Quý 4. Kế hoạch triển khai chuỗi hội thảo trực tuyến Webinar và tiếp cận các doanh nghiệp sản xuất và bán lẻ.',
     '["Doanh thu tháng 9 đạt 115% kế hoạch đề ra.", "Tập trung đẩy mạnh bán gói giải pháp doanh nghiệp Enterprise trọn gói.", "Khởi động chiến dịch truyền thông Chuyển đổi số toàn diện cho doanh nghiệp Việt."]'::jsonb,
     '[
       {"id":"act_b1","task":"Chuẩn bị kịch bản và slide thuyết trình cho chuỗi Webinar tuần tới","assignee":"Phạm Hoàng Nam","due_date":"2026-11-02","completed":false},
       {"id":"act_b2","task":"Gửi báo cáo phân tích đối thủ cạnh tranh cho Ban Giám Đốc","assignee":"Nguyễn Văn An","due_date":"2026-11-04","completed":false}
     ]'::jsonb,
     '[
       {"speaker":"Phạm Hoàng Nam","timestamp":"00:01:20","text":"Chúng tôi đã chuẩn bị xong danh sách 500 khách hàng tiềm năng cho đợt ra mắt tới."},
       {"speaker":"LẠC Admin","timestamp":"00:12:00","text":"Cần đảm bảo chất lượng demo sản phẩm mượt mà, nhất là các tính năng tài liệu và báo cáo."}
     ]'::jsonb,
     'Đã phê duyệt ngân sách marketing 150 triệu VNĐ.',
     now() - interval '3 hours')
    ON CONFLICT (id) DO NOTHING;
END $$;
