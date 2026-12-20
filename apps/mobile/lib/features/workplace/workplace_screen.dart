import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/auth_store.dart';
import '../../core/config.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class _AppItem {
  final String name;
  final String desc;
  final IconData icon;
  final String group;
  final String? productKey;
  final int? nativeTab;
  final String webPath;

  const _AppItem({
    required this.name,
    required this.desc,
    required this.icon,
    required this.group,
    this.productKey,
    this.nativeTab,
    required this.webPath,
  });
}

const _allApps = <_AppItem>[
  _AppItem(name: 'Tin nhắn', desc: 'Chat nhóm, luồng thảo luận realtime', icon: LucideIcons.messageSquare, group: 'Giao tiếp', productKey: 'chat', nativeTab: 0, webPath: '/messenger'),
  _AppItem(name: 'Hộp thư Email', desc: 'Webmail doanh nghiệp', icon: LucideIcons.mail, group: 'Giao tiếp', productKey: 'email', webPath: '/email'),
  _AppItem(name: 'Cuộc họp', desc: 'Họp video LiveKit, chia sẻ màn hình', icon: LucideIcons.video, group: 'Giao tiếp', productKey: 'meetings', webPath: '/meetings'),
  _AppItem(name: 'Đặt Phòng Họp', desc: 'Quản lý phòng họp & thiết bị', icon: LucideIcons.doorOpen, group: 'Giao tiếp', productKey: 'rooms', webPath: '/rooms'),
  _AppItem(name: 'Lịch', desc: 'Lịch làm việc, mời họp', icon: LucideIcons.calendar, group: 'Giao tiếp', productKey: 'calendar', webPath: '/calendar'),
  _AppItem(name: 'Kho Drive & Tệp', desc: 'Tạo thư mục, tải tệp tới 1 GB', icon: LucideIcons.folder, group: 'Làm việc', nativeTab: 1, webPath: '/drive'),
  _AppItem(name: 'Tài liệu Docs', desc: 'Soạn thảo Docs & Wiki cộng tác', icon: LucideIcons.fileText, group: 'Làm việc', productKey: 'docs', webPath: '/docs'),
  _AppItem(name: 'Hồ sơ & Lưu trữ', desc: 'Tủ hồ sơ số hóa doanh nghiệp', icon: LucideIcons.archive, group: 'Làm việc', productKey: 'records', webPath: '/records'),
  _AppItem(name: 'Bảng Base', desc: 'Bảng dữ liệu, Kanban, biểu mẫu', icon: LucideIcons.table, group: 'Làm việc', productKey: 'base', webPath: '/base'),
  _AppItem(name: 'Dự án Agile', desc: 'Quản lý sprint & nhiệm vụ', icon: LucideIcons.kanban, group: 'Làm việc', productKey: 'meegle', webPath: '/meegle'),
  _AppItem(name: 'Mục tiêu OKR', desc: 'Mục tiêu & kết quả then chốt', icon: LucideIcons.target, group: 'Chiến lược', productKey: 'okr', webPath: '/okr'),
  _AppItem(name: 'Chấm công', desc: 'Chấm vào/ra theo khu vực GPS', icon: LucideIcons.clock, group: 'Nhân sự', productKey: 'attendance', nativeTab: 2, webPath: '/attendance'),
  _AppItem(name: 'Phê duyệt', desc: 'Đơn từ, nghỉ phép, tạm ứng', icon: LucideIcons.checkSquare, group: 'Nhân sự', productKey: 'approval', nativeTab: 3, webPath: '/approval'),
  _AppItem(name: 'Logistics', desc: 'Vận đơn, đội xe & kho bãi', icon: LucideIcons.truck, group: 'Vận hành', productKey: 'logistics', webPath: '/logistics'),
  _AppItem(name: 'Trợ lý AI', desc: 'Hỏi đáp & thao tác bằng AI', icon: LucideIcons.sparkles, group: 'Trợ lý', productKey: 'copilot', nativeTab: 4, webPath: '/copilot'),
];

class WorkplaceScreen extends StatefulWidget {
  final void Function(int tabIndex) onSelectTab;
  const WorkplaceScreen({super.key, required this.onSelectTab});

  @override
  State<WorkplaceScreen> createState() => _WorkplaceScreenState();
}

class _WorkplaceScreenState extends State<WorkplaceScreen> {
  String _query = '';

  Future<void> _openWebModule(_AppItem app) async {
    final uri = Uri.parse('${LacConfig.apiBaseUrl.replaceFirst(':8080', ':5173')}${app.webPath}');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else if (mounted) {
      showLacSnack(context, 'Phân hệ ${app.name} khả dụng trên LẠC Web (${app.webPath})');
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthStore>();
    final visible = _allApps.where((a) {
      if (a.productKey != null && !auth.isProductEnabled(a.productKey!)) return false;
      if (_query.trim().isEmpty) return true;
      final term = _query.trim().toLowerCase();
      return a.name.toLowerCase().contains(term) || a.desc.toLowerCase().contains(term);
    }).toList();

    final groups = <String, List<_AppItem>>{};
    for (final a in visible) {
      groups.putIfAbsent(a.group, () => []).add(a);
    }

    return Scaffold(
      appBar: AppBar(
        backgroundColor: LacColors.black,
        foregroundColor: Colors.white,
        title: const Text('Workplace', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
      ),
      body: ListView(
        children: [
          LacCurvedHeader(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 26),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Xin chào, ${auth.me?.displayName ?? 'Bạn'}',
                  style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w300),
                ),
                const SizedBox(height: 4),
                Text(
                  '${auth.activeWorkspace?.name ?? 'LẠC Enterprise'} · Kết nối để cùng tiến xa.',
                  style: TextStyle(color: Colors.white.withValues(alpha: 0.6), fontSize: 12),
                ),
                const SizedBox(height: 16),
                TextField(
                  onChanged: (v) => setState(() => _query = v),
                  style: const TextStyle(fontSize: 13),
                  decoration: InputDecoration(
                    hintText: 'Tìm ứng dụng...',
                    prefixIcon: const Icon(LucideIcons.search, size: 18, color: LacColors.slate400),
                    fillColor: Colors.white,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(999),
                      borderSide: BorderSide.none,
                    ),
                    enabledBorder: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(999),
                      borderSide: BorderSide.none,
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: groups.entries.map((entry) {
                return Padding(
                  padding: const EdgeInsets.only(bottom: 20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        entry.key.toUpperCase(),
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 1.2,
                          color: LacColors.slate400,
                        ),
                      ),
                      const SizedBox(height: 10),
                      GridView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: entry.value.length,
                        gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 2,
                          mainAxisSpacing: 10,
                          crossAxisSpacing: 10,
                          childAspectRatio: 1.45,
                        ),
                        itemBuilder: (_, idx) {
                          final app = entry.value[idx];
                          return LacFadeSlideIn(
                            delayMs: (idx % 6) * 40,
                            child: LacScaleButton(
                              onTap: () {
                                if (app.nativeTab != null) {
                                  widget.onSelectTab(app.nativeTab!);
                                } else {
                                  _openWebModule(app);
                                }
                              },
                              child: Container(
                                padding: const EdgeInsets.all(14),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(18),
                                  border: Border.all(color: LacColors.border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Container(
                                          width: 34,
                                          height: 34,
                                          decoration: BoxDecoration(
                                            color: LacColors.black,
                                            borderRadius: BorderRadius.circular(10),
                                          ),
                                          child: Icon(app.icon, size: 17, color: Colors.white),
                                        ),
                                        if (app.nativeTab == null)
                                          const Icon(LucideIcons.externalLink, size: 13, color: LacColors.slate400),
                                      ],
                                    ),
                                    Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          app.name,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                                        ),
                                        Text(
                                          app.desc,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 10.5, color: LacColors.slate500),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
          ),
        ],
      ),
    );
  }
}
