import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/auth_store.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class AccountScreen extends StatefulWidget {
  const AccountScreen({super.key});

  @override
  State<AccountScreen> createState() => _AccountScreenState();
}

class _AccountScreenState extends State<AccountScreen> {
  late TextEditingController _nameCtrl;
  List<Map<String, dynamic>> _sessions = [];
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _nameCtrl = TextEditingController(
      text: context.read<AuthStore>().me?.displayName ?? '',
    );
    _loadSessions();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSessions() async {
    try {
      final list = await context.read<AuthStore>().api.get<List<dynamic>>('/auth/sessions');
      if (mounted) {
        setState(() {
          _sessions = list.whereType<Map<String, dynamic>>().toList();
        });
      }
    } catch (_) {}
  }

  Future<void> _saveName() async {
    if (_nameCtrl.text.trim().isEmpty) return;
    setState(() => _saving = true);
    try {
      await context.read<AuthStore>().updateDisplayName(_nameCtrl.text);
      if (mounted) showLacSnack(context, 'Đã cập nhật tên hiển thị');
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _revokeSession(String id) async {
    try {
      await context.read<AuthStore>().api.delete('/auth/sessions/$id');
      if (mounted) showLacSnack(context, 'Đã thu hồi phiên thiết bị');
      await _loadSessions();
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthStore>();
    return Scaffold(
      appBar: AppBar(title: const Text('Hồ sơ & Thiết bị', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: LacColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(auth.me?.email ?? '', style: const TextStyle(fontSize: 12, color: LacColors.slate500)),
                const SizedBox(height: 12),
                TextField(
                  controller: _nameCtrl,
                  decoration: const InputDecoration(labelText: 'Tên hiển thị'),
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: LacColors.black, foregroundColor: Colors.white),
                    onPressed: _saving ? null : _saveName,
                    child: Text(_saving ? 'Đang lưu...' : 'Lưu thông tin'),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          const Text(
            'PHIÊN THIẾT BỊ DI ĐỘNG',
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1.1, color: LacColors.slate400),
          ),
          const SizedBox(height: 8),
          ..._sessions.map((s) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  tileColor: Colors.white,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: LacColors.border)),
                  leading: const Icon(LucideIcons.smartphone, size: 20),
                  title: Text(s['device_label']?.toString() ?? 'Thiết bị di động', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                  subtitle: Text('ID: ${s['id']}', style: const TextStyle(fontSize: 11, color: LacColors.slate500)),
                  trailing: TextButton(
                    onPressed: () => _revokeSession(s['id'].toString()),
                    child: const Text('Thu hồi', style: TextStyle(fontSize: 12, color: LacColors.danger)),
                  ),
                ),
              )),
          const SizedBox(height: 20),
          OutlinedButton.icon(
            onPressed: () async {
              Navigator.of(context).pop();
              await auth.logout();
            },
            icon: const Icon(LucideIcons.logOut, size: 18, color: LacColors.danger),
            label: const Text('Đăng xuất', style: TextStyle(color: LacColors.danger, fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }
}
