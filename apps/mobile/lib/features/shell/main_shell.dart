import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/auth_store.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../approval/approval_screen.dart';
import '../attendance/attendance_screen.dart';
import '../copilot/copilot_screen.dart';
import '../drive/drive_screen.dart';
import '../messenger/messenger_screen.dart';
import '../settings/account_screen.dart';
import '../workplace/workplace_screen.dart';

class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _tabIndex = 0;
  int _unreadCount = 0;

  @override
  void initState() {
    super.initState();
    _fetchUnread();
  }

  Future<void> _fetchUnread() async {
    final auth = context.read<AuthStore>();
    try {
      final res = await auth.api.get<Map<String, dynamic>>('/notifications/unread-count');
      if (mounted) {
        setState(() => _unreadCount = (res['count'] as num?)?.toInt() ?? 0);
      }
    } catch (_) {}
  }

  void _openWorkplace() {
    Navigator.of(context).push(
      lacPageRoute(
        WorkplaceScreen(
          onSelectTab: (idx) {
            Navigator.of(context).pop();
            setState(() => _tabIndex = idx);
          },
        ),
      ),
    );
  }

  void _openWorkspaceSwitcher() {
    final auth = context.read<AuthStore>();
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Không gian làm việc',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 12),
              ...auth.workspaces.map((ws) {
                final active = ws.id == auth.activeWorkspaceId;
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(
                      color: active ? LacColors.black : const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      ws.name.isNotEmpty ? ws.name[0].toUpperCase() : 'L',
                      style: TextStyle(
                        color: active ? Colors.white : LacColors.ink,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  title: Text(ws.name, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                  subtitle: Text('Vai trò: ${ws.myRole}', style: const TextStyle(fontSize: 12, color: LacColors.slate500)),
                  trailing: active ? const Icon(LucideIcons.check, size: 18, color: LacColors.black) : null,
                  onTap: () {
                    Navigator.pop(context);
                    auth.setActiveWorkspace(ws.id);
                  },
                );
              }),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _openNotifications() async {
    final auth = context.read<AuthStore>();
    List<Map<String, dynamic>> items = [];
    try {
      final raw = await auth.api.get<List<dynamic>>('/notifications');
      items = raw.whereType<Map<String, dynamic>>().toList();
    } catch (_) {}

    if (!mounted) return;
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.55,
        maxChildSize: 0.85,
        builder: (_, ctrl) => Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 16, 10),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Thông báo',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                  TextButton(
                    onPressed: () async {
                      try {
                        await auth.api.post<dynamic>('/notifications/read-all', data: {});
                        if (mounted) setState(() => _unreadCount = 0);
                      } catch (_) {}
                      if (mounted) Navigator.pop(context);
                    },
                    child: const Text('Đã đọc hết', style: TextStyle(fontSize: 12, color: LacColors.slate700)),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: items.isEmpty
                  ? const LacEmptyState(
                      icon: LucideIcons.bell,
                      title: 'Chưa có thông báo mới',
                      subtitle: 'Các cập nhật về tin nhắn, phê duyệt và lịch họp sẽ hiện tại đây.',
                    )
                  : ListView.separated(
                      controller: ctrl,
                      itemCount: items.length,
                      separatorBuilder: (_, __) => const Divider(height: 1),
                      itemBuilder: (_, i) {
                        final n = items[i];
                        final unread = n['read_at'] == null;
                        return ListTile(
                          tileColor: unread ? const Color(0xFFF8FAFC) : Colors.white,
                          title: Text(
                            n['title']?.toString() ?? 'Thông báo',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: unread ? FontWeight.w700 : FontWeight.w500,
                            ),
                          ),
                          subtitle: Text(
                            n['body']?.toString() ?? '',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 12, color: LacColors.slate500),
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthStore>();
    final wsName = auth.activeWorkspace?.name ?? 'LẠC Workspace';
    final tabs = [
      (icon: LucideIcons.messageSquare, label: 'Tin nhắn'),
      (icon: LucideIcons.folder, label: 'Drive'),
      (icon: LucideIcons.clock, label: 'Chấm công'),
      (icon: LucideIcons.checkSquare, label: 'Phê duyệt'),
      (icon: LucideIcons.sparkles, label: 'Trợ lý'),
    ];

    final pages = const [
      MessengerScreen(),
      DriveScreen(),
      AttendanceScreen(),
      ApprovalScreen(),
      CopilotScreen(),
    ];

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: GestureDetector(
          onTap: _openWorkspaceSwitcher,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: LacColors.black,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'LẠC',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 1.5,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  wsName,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                ),
              ),
              const SizedBox(width: 2),
              const Icon(LucideIcons.chevronDown, size: 15, color: LacColors.slate500),
            ],
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Workplace (25+ Ứng dụng)',
            onPressed: _openWorkplace,
            icon: const Icon(LucideIcons.layoutGrid, size: 20),
          ),
          Stack(
            children: [
              IconButton(
                tooltip: 'Thông báo',
                onPressed: _openNotifications,
                icon: const Icon(LucideIcons.bell, size: 20),
              ),
              if (_unreadCount > 0)
                Positioned(
                  right: 8,
                  top: 8,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                    decoration: BoxDecoration(
                      color: LacColors.danger,
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Text(
                      '$_unreadCount',
                      style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
            ],
          ),
          IconButton(
            tooltip: 'Tài khoản & Thiết bị',
            onPressed: () => Navigator.of(context).push(lacPageRoute(const AccountScreen())),
            icon: const Icon(LucideIcons.user, size: 20),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: AnimatedSwitcher(
        duration: LacMotion.fast,
        switchInCurve: LacMotion.easeOut,
        child: KeyedSubtree(
          key: ValueKey(_tabIndex),
          child: pages[_tabIndex],
        ),
      ),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: LacColors.surface,
          border: Border(top: BorderSide(color: LacColors.border)),
        ),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 60,
            child: LayoutBuilder(
              builder: (_, constraints) {
                final itemW = constraints.maxWidth / tabs.length;
                return Stack(
                  children: [
                    AnimatedPositioned(
                      duration: LacMotion.normal,
                      curve: LacMotion.easeOut,
                      top: 0,
                      left: itemW * _tabIndex + (itemW - 32) / 2,
                      child: Container(
                        width: 32,
                        height: 2.5,
                        decoration: BoxDecoration(
                          color: LacColors.black,
                          borderRadius: BorderRadius.circular(99),
                        ),
                      ),
                    ),
                    Row(
                      children: List.generate(tabs.length, (i) {
                        final t = tabs[i];
                        final active = i == _tabIndex;
                        return Expanded(
                          child: InkWell(
                            onTap: () => setState(() => _tabIndex = i),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  t.icon,
                                  size: 20,
                                  color: active ? LacColors.black : LacColors.slate400,
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  t.label,
                                  style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                                    color: active ? LacColors.black : LacColors.slate400,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      }),
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}
