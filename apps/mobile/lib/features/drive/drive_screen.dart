import 'dart:io';
import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/auth_store.dart';
import '../../core/config.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class DriveScreen extends StatefulWidget {
  const DriveScreen({super.key});

  @override
  State<DriveScreen> createState() => _DriveScreenState();
}

class _DriveScreenState extends State<DriveScreen> {
  String? _currentFolderId;
  List<Map<String, dynamic>> _folders = [];
  List<Map<String, dynamic>> _files = [];
  List<Map<String, dynamic>> _breadcrumbs = [];
  int _totalFiles = 0;
  int _totalBytes = 0;
  bool _loading = true;
  double? _uploadProgress;
  String? _uploadingName;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final auth = context.read<AuthStore>();
    setState(() => _loading = true);
    try {
      final res = await auth.api.get<Map<String, dynamic>>(
        '/files/drive',
        query: _currentFolderId != null ? {'folder_id': _currentFolderId} : null,
      );
      if (mounted) {
        setState(() {
          _folders = (res['folders'] as List? ?? []).whereType<Map<String, dynamic>>().toList();
          _files = (res['files'] as List? ?? []).whereType<Map<String, dynamic>>().toList();
          _breadcrumbs = (res['breadcrumbs'] as List? ?? []).whereType<Map<String, dynamic>>().toList();
          final stats = res['stats'] as Map<String, dynamic>? ?? {};
          _totalFiles = (stats['total_files'] as num?)?.toInt() ?? _files.length;
          _totalBytes = (stats['total_bytes'] as num?)?.toInt() ?? 0;
        });
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _formatBytes(int bytes) {
    if (bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    var v = bytes.toDouble();
    var idx = 0;
    while (v >= 1024 && idx < units.length - 1) {
      v /= 1024;
      idx++;
    }
    return '${v.toStringAsFixed(idx == 0 ? 0 : 1)} ${units[idx]}';
  }

  Future<void> _createFolder() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Tạo thư mục mới', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'VD: Hợp đồng 2026'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('Huỷ')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: LacColors.black, foregroundColor: Colors.white),
            onPressed: () => Navigator.pop(context, ctrl.text.trim()),
            child: const Text('Tạo'),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || !mounted) return;
    try {
      await context.read<AuthStore>().api.post<Map<String, dynamic>>(
        '/files/folders',
        data: {
          'name': name,
          if (_currentFolderId != null) 'parent_id': _currentFolderId,
        },
      );
      if (mounted) showLacSnack(context, 'Đã tạo thư mục "$name"');
      await _load();
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  Future<void> _pickAndUpload() async {
    final result = await FilePicker.platform.pickFiles(allowMultiple: true);
    if (result == null || result.files.isEmpty || !mounted) return;

    final auth = context.read<AuthStore>();
    final rawDio = Dio();

    for (final pf in result.files) {
      if (pf.path == null) continue;
      final file = File(pf.path!);
      final size = await file.length();
      if (size <= 0 || size > LacConfig.maxUploadBytes) {
        if (mounted) {
          showLacSnack(context, 'Tệp "${pf.name}" vượt quá giới hạn 1 GB hoặc rỗng', isError: true);
        }
        continue;
      }

      setState(() {
        _uploadingName = pf.name;
        _uploadProgress = 0.02;
      });

      try {
        final pending = await auth.api.post<Map<String, dynamic>>(
          '/files',
          data: {
            'filename': pf.name,
            'content_type': 'application/octet-stream',
            'size_bytes': size,
            'drive': true,
            if (_currentFolderId != null) 'folder_id': _currentFolderId,
          },
        );
        final fileMeta = pending['file'] as Map<String, dynamic>;
        final uploadUrl = pending['upload_url'].toString();

        await rawDio.put(
          uploadUrl,
          data: file.openRead(),
          options: Options(
            headers: {
              Headers.contentLengthHeader: size,
              Headers.contentTypeHeader: 'application/octet-stream',
            },
          ),
          onSendProgress: (sent, total) {
            if (total > 0 && mounted) {
              setState(() => _uploadProgress = sent / total);
            }
          },
        );

        await auth.api.post<Map<String, dynamic>>(
          '/files/${fileMeta['id']}/confirm',
          data: {'size_bytes': size},
        );
        if (mounted) showLacSnack(context, 'Đã tải lên "${pf.name}"');
      } catch (e) {
        if (mounted) showLacSnack(context, 'Lỗi tải "${pf.name}": $e', isError: true);
      }
    }

    if (mounted) {
      setState(() {
        _uploadingName = null;
        _uploadProgress = null;
      });
      await _load();
    }
  }

  Future<void> _downloadFile(String fileId) async {
    try {
      final res = await context.read<AuthStore>().api.get<Map<String, dynamic>>('/files/$fileId');
      final url = res['download_url']?.toString();
      if (url != null && url.isNotEmpty) {
        await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  Future<void> _deleteItem(String kind, String id, String label) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('Xoá $kind "$label"?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Huỷ')),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Xoá', style: TextStyle(color: LacColors.danger)),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      final path = kind == 'thư mục' ? '/files/folders/$id' : '/files/$id';
      await context.read<AuthStore>().api.delete(path);
      if (mounted) showLacSnack(context, 'Đã xoá $kind');
      await _load();
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        LacCurvedHeader(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'LẠC Drive',
                    style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w400),
                  ),
                  Row(
                    children: [
                      LacScaleButton(
                        onTap: _createFolder,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: const Text('+ Thư mục', style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
                        ),
                      ),
                      const SizedBox(width: 8),
                      LacScaleButton(
                        onTap: _pickAndUpload,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: const Text('Tải lên', style: TextStyle(color: LacColors.black, fontSize: 12, fontWeight: FontWeight.w700)),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                '$_totalFiles tệp · ${_formatBytes(_totalBytes)} · Tối đa 1 GB/tệp',
                style: TextStyle(color: Colors.white.withValues(alpha: 0.65), fontSize: 12),
              ),
            ],
          ),
        ),
        if (_uploadProgress != null)
          Container(
            color: Colors.white,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Đang tải lên: $_uploadingName (${((_uploadProgress ?? 0) * 100).round()}%)',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                LinearProgressIndicator(
                  value: _uploadProgress,
                  backgroundColor: LacColors.border,
                  color: LacColors.black,
                ),
              ],
            ),
          ),
        if (_breadcrumbs.isNotEmpty)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
            child: Row(
              children: [
                ActionChip(
                  label: const Text('Kho Drive', style: TextStyle(fontSize: 12)),
                  onPressed: () {
                    _currentFolderId = null;
                    _load();
                  },
                ),
                ..._breadcrumbs.map((b) => Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: ActionChip(
                        label: Text(b['name'].toString(), style: const TextStyle(fontSize: 12)),
                        onPressed: () {
                          _currentFolderId = b['id'].toString();
                          _load();
                        },
                      ),
                    )),
              ],
            ),
          ),
        Expanded(
          child: _loading
              ? const LacShimmerList(count: 5, height: 64)
              : (_folders.isEmpty && _files.isEmpty)
                  ? const LacEmptyState(
                      icon: LucideIcons.folder,
                      title: 'Thư mục trống',
                      subtitle: 'Bấm "+ Thư mục" hoặc "Tải lên" để lưu trữ tài liệu mới.',
                    )
                  : RefreshIndicator(
                      color: LacColors.black,
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          ..._folders.map((fl) => Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: ListTile(
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: const BorderSide(color: LacColors.border),
                                  ),
                                  tileColor: Colors.white,
                                  leading: const Icon(LucideIcons.folder, color: LacColors.black),
                                  title: Text(fl['name'].toString(), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                                  trailing: IconButton(
                                    icon: const Icon(LucideIcons.trash2, size: 17, color: LacColors.slate400),
                                    onPressed: () => _deleteItem('thư mục', fl['id'].toString(), fl['name'].toString()),
                                  ),
                                  onTap: () {
                                    _currentFolderId = fl['id'].toString();
                                    _load();
                                  },
                                ),
                              )),
                          ..._files.map((f) => Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: ListTile(
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: const BorderSide(color: LacColors.border),
                                  ),
                                  tileColor: Colors.white,
                                  leading: const Icon(LucideIcons.file, color: LacColors.slate700),
                                  title: Text(f['filename'].toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                                  subtitle: Text(_formatBytes((f['size_bytes'] as num?)?.toInt() ?? 0), style: const TextStyle(fontSize: 11.5, color: LacColors.slate500)),
                                  trailing: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      IconButton(
                                        icon: const Icon(LucideIcons.download, size: 17),
                                        onPressed: () => _downloadFile(f['id'].toString()),
                                      ),
                                      IconButton(
                                        icon: const Icon(LucideIcons.trash2, size: 17, color: LacColors.slate400),
                                        onPressed: () => _deleteItem('tệp', f['id'].toString(), f['filename'].toString()),
                                      ),
                                    ],
                                  ),
                                ),
                              )),
                        ],
                      ),
                    ),
        ),
      ],
    );
  }
}
