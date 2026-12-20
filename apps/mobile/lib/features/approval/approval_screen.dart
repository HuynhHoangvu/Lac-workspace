import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/auth_store.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class ApprovalScreen extends StatefulWidget {
  const ApprovalScreen({super.key});

  @override
  State<ApprovalScreen> createState() => _ApprovalScreenState();
}

class _ApprovalScreenState extends State<ApprovalScreen> {
  String _tab = 'to_review';
  List<Map<String, dynamic>> _requests = [];
  List<Map<String, dynamic>> _definitions = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final auth = context.read<AuthStore>();
    setState(() => _loading = true);
    try {
      if (_tab == 'templates') {
        final defs = await auth.api.get<List<dynamic>>('/approval/definitions');
        if (mounted) _definitions = defs.whereType<Map<String, dynamic>>().toList();
      } else {
        final reqs = await auth.api.get<List<dynamic>>('/approval/requests', query: {'tab': _tab});
        if (mounted) _requests = reqs.whereType<Map<String, dynamic>>().toList();
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _act(String id, String action) async {
    try {
      await context.read<AuthStore>().api.post<Map<String, dynamic>>(
        '/approval/requests/$id/action',
        data: {'action': action},
      );
      if (mounted) showLacSnack(context, action == 'approve' ? 'Đã phê duyệt' : 'Đã từ chối');
      await _load();
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  Future<void> _createFromTemplate(Map<String, dynamic> def) async {
    final titleCtrl = TextEditingController(text: def['name']?.toString() ?? 'Đề xuất mới');
    final noteCtrl = TextEditingController();
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(def['name']?.toString() ?? 'Tạo đơn', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Tiêu đề đơn')),
            const SizedBox(height: 12),
            TextField(controller: noteCtrl, maxLines: 3, decoration: const InputDecoration(labelText: 'Nội dung / Lý do')),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(backgroundColor: LacColors.black, foregroundColor: Colors.white),
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Gửi đơn phê duyệt'),
              ),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await context.read<AuthStore>().api.post<Map<String, dynamic>>(
        '/approval/requests',
        data: {
          'definition_id': def['id'],
          'title': titleCtrl.text.trim(),
          'form_data': {'note': noteCtrl.text.trim()},
        },
      );
      if (mounted) {
        showLacSnack(context, 'Đã gửi đơn phê duyệt');
        setState(() => _tab = 'submitted');
      }
      await _load();
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tabs = [
      (id: 'to_review', label: 'Cần duyệt'),
      (id: 'submitted', label: 'Đơn của tôi'),
      (id: 'templates', label: 'Tạo đơn mới'),
    ];
    return Column(
      children: [
        Container(
          color: Colors.white,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: Row(
            children: tabs.map((t) {
              final active = _tab == t.id;
              return Expanded(
                child: GestureDetector(
                  onTap: () {
                    setState(() => _tab = t.id);
                    _load();
                  },
                  child: AnimatedContainer(
                    duration: LacMotion.fast,
                    margin: const EdgeInsets.symmetric(horizontal: 4),
                    padding: const EdgeInsets.symmetric(vertical: 9),
                    decoration: BoxDecoration(
                      color: active ? LacColors.black : LacColors.background,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      t.label,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: active ? Colors.white : LacColors.slate700,
                      ),
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
        ),
        const Divider(height: 1),
        Expanded(
          child: _loading
              ? const LacShimmerList(count: 4, height: 84)
              : _tab == 'templates'
                  ? ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _definitions.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 10),
                      itemBuilder: (_, i) {
                        final d = _definitions[i];
                        return ListTile(
                          tileColor: Colors.white,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: LacColors.border)),
                          leading: const Icon(LucideIcons.filePlus, color: LacColors.black),
                          title: Text(d['name']?.toString() ?? '', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                          subtitle: Text(d['description']?.toString() ?? '', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: LacColors.slate500)),
                          trailing: const Icon(LucideIcons.chevronRight, size: 16),
                          onTap: () => _createFromTemplate(d),
                        );
                      },
                    )
                  : _requests.isEmpty
                      ? const LacEmptyState(
                          icon: LucideIcons.checkSquare,
                          title: 'Không có đơn từ nào',
                          subtitle: 'Chuyển sang tab "Tạo đơn mới" để gửi đề xuất.',
                        )
                      : RefreshIndicator(
                          color: LacColors.black,
                          onRefresh: _load,
                          child: ListView.separated(
                            padding: const EdgeInsets.all(16),
                            itemCount: _requests.length,
                            separatorBuilder: (_, __) => const SizedBox(height: 10),
                            itemBuilder: (_, i) {
                              final r = _requests[i];
                              final pending = r['status'] == 'pending';
                              return Container(
                                padding: const EdgeInsets.all(14),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(color: LacColors.border),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                      children: [
                                        Expanded(
                                          child: Text(r['title']?.toString() ?? '', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                          decoration: BoxDecoration(
                                            color: pending ? LacColors.black : const Color(0xFFF1F5F9),
                                            borderRadius: BorderRadius.circular(99),
                                          ),
                                          child: Text(
                                            r['status']?.toString() ?? '',
                                            style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: pending ? Colors.white : LacColors.slate700),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Text('${r['definition_name'] ?? ''} · ${r['applicant_name'] ?? ''}', style: const TextStyle(fontSize: 12, color: LacColors.slate500)),
                                    if (pending && _tab == 'to_review') ...[
                                      const SizedBox(height: 12),
                                      Row(
                                        children: [
                                          Expanded(
                                            child: OutlinedButton(
                                              onPressed: () => _act(r['id'].toString(), 'reject'),
                                              child: const Text('Từ chối', style: TextStyle(fontSize: 12)),
                                            ),
                                          ),
                                          const SizedBox(width: 10),
                                          Expanded(
                                            child: ElevatedButton(
                                              style: ElevatedButton.styleFrom(backgroundColor: LacColors.black, foregroundColor: Colors.white),
                                              onPressed: () => _act(r['id'].toString(), 'approve'),
                                              child: const Text('Phê duyệt', style: TextStyle(fontSize: 12)),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              );
                            },
                          ),
                        ),
        ),
      ],
    );
  }
}
