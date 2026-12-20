import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import '../../core/auth_store.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key});

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulseCtrl;
  List<Map<String, dynamic>> _records = [];
  bool _loading = true;
  bool _clocking = false;

  @override
  void initState() {
    super.initState();
    _pulseCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    )..repeat(reverse: true);
    _loadToday();
  }

  @override
  void dispose() {
    _pulseCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadToday() async {
    final auth = context.read<AuthStore>();
    setState(() => _loading = true);
    try {
      final res = await auth.api.get<Map<String, dynamic>>('/attendance/today');
      if (mounted) {
        setState(() {
          _records = (res['records'] as List? ?? []).whereType<Map<String, dynamic>>().toList();
        });
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _clock(String kind) async {
    setState(() => _clocking = true);
    try {
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
        throw Exception('Cần cấp quyền vị trí GPS để chấm công');
      }

      final pos = await Geolocator.getCurrentPosition();
      final auth = context.read<AuthStore>();

      try {
        await auth.api.post<Map<String, dynamic>>(
          '/attendance/clock',
          data: {
            'kind': kind,
            'lat': pos.latitude,
            'lng': pos.longitude,
            'accuracy_m': pos.accuracy,
          },
        );
        if (mounted) {
          showLacSnack(context, kind == 'in' ? 'Chấm công vào ca thành công' : 'Chấm công tan ca thành công');
        }
        await _loadToday();
      } catch (err) {
        // Out of zone requires photo + reason
        if (mounted) {
          await _handleOutOfZone(kind, pos.latitude, pos.longitude, pos.accuracy);
        }
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _clocking = false);
    }
  }

  Future<void> _handleOutOfZone(String kind, double lat, double lng, double acc) async {
    final reasonCtrl = TextEditingController();
    XFile? picked;

    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(20, 20, 20, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Ngoài vùng GPS — Cần ảnh & lý do',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: reasonCtrl,
                decoration: const InputDecoration(hintText: 'Lý do chấm công ngoài vùng...'),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  final img = await ImagePicker().pickImage(source: ImageSource.camera, imageQuality: 75);
                  if (img != null) setModalState(() => picked = img);
                },
                icon: const Icon(LucideIcons.camera, size: 18),
                label: Text(picked == null ? 'Chụp ảnh xác thực' : 'Đã chụp ảnh ✓'),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: LacColors.black, foregroundColor: Colors.white),
                  onPressed: () => Navigator.pop(ctx, picked != null && reasonCtrl.text.trim().isNotEmpty),
                  child: const Text('Gửi yêu cầu duyệt'),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (confirmed != true || picked == null || !mounted) return;
    final auth = context.read<AuthStore>();
    final file = File(picked!.path);
    final size = await file.length();
    final pending = await auth.api.post<Map<String, dynamic>>(
      '/files',
      data: {'filename': 'attendance.jpg', 'content_type': 'image/jpeg', 'size_bytes': size},
    );
    final fid = (pending['file'] as Map<String, dynamic>)['id'].toString();
    await Dio().put(
      pending['upload_url'].toString(),
      data: file.openRead(),
      options: Options(headers: {Headers.contentLengthHeader: size, Headers.contentTypeHeader: 'image/jpeg'}),
    );
    await auth.api.post<Map<String, dynamic>>('/files/$fid/confirm', data: {'size_bytes': size});
    await auth.api.post<Map<String, dynamic>>(
      '/attendance/clock',
      data: {
        'kind': kind,
        'lat': lat,
        'lng': lng,
        'accuracy_m': acc,
        'photo_file_id': fid,
        'reason': reasonCtrl.text.trim(),
      },
    );
    if (mounted) showLacSnack(context, 'Đã gửi chấm công chờ quản trị viên duyệt');
    await _loadToday();
  }

  @override
  Widget build(BuildContext context) {
    final last = _records.isNotEmpty ? _records.last : null;
    final nextKind = last?['kind'] == 'in' ? 'out' : 'in';

    return Column(
      children: [
        LacCurvedHeader(
          child: Column(
            children: [
              Text(
                nextKind == 'in' ? 'Sẵn sàng vào ca' : 'Đang trong ca làm việc',
                style: TextStyle(color: Colors.white.withValues(alpha: 0.7), fontSize: 13),
              ),
              const SizedBox(height: 18),
              AnimatedBuilder(
                animation: _pulseCtrl,
                builder: (_, child) {
                  final scale = 1.0 + _pulseCtrl.value * 0.04;
                  return Transform.scale(scale: scale, child: child);
                },
                child: LacScaleButton(
                  onTap: _clocking ? null : () => _clock(nextKind),
                  child: Container(
                    width: 124,
                    height: 124,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      shape: BoxShape.circle,
                      boxShadow: [
                        BoxShadow(
                          color: Colors.white.withValues(alpha: 0.2),
                          blurRadius: 24,
                          spreadRadius: 4,
                        ),
                      ],
                    ),
                    alignment: Alignment.center,
                    child: _clocking
                        ? const CircularProgressIndicator(color: LacColors.black, strokeWidth: 2.5)
                        : Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                nextKind == 'in' ? LucideIcons.logIn : LucideIcons.logOut,
                                color: LacColors.black,
                                size: 26,
                              ),
                              const SizedBox(height: 6),
                              Text(
                                nextKind == 'in' ? 'CHẤM VÀO' : 'CHẤM RA',
                                style: const TextStyle(
                                  color: LacColors.black,
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1,
                                ),
                              ),
                            ],
                          ),
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const LacShimmerList(count: 4, height: 60)
              : _records.isEmpty
                  ? const LacEmptyState(
                      icon: LucideIcons.clock,
                      title: 'Chưa có lượt chấm công hôm nay',
                      subtitle: 'Nhấn nút CHẤM VÀO phía trên để ghi nhận ca làm việc.',
                    )
                  : ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: _records.length,
                      separatorBuilder: (_, __) => const SizedBox(height: 8),
                      itemBuilder: (_, i) {
                        final r = _records[i];
                        return ListTile(
                          tileColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: const BorderSide(color: LacColors.border),
                          ),
                          leading: Icon(
                            r['kind'] == 'in' ? LucideIcons.logIn : LucideIcons.logOut,
                            color: LacColors.black,
                          ),
                          title: Text(
                            r['kind'] == 'in' ? 'Vào ca' : 'Tan ca',
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                          ),
                          subtitle: Text(
                            '${r['zone_name'] ?? 'Ngoài vùng'} · ${r['status']}',
                            style: const TextStyle(fontSize: 12, color: LacColors.slate500),
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
