import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../../core/auth_store.dart';
import '../../core/config.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class MessengerScreen extends StatefulWidget {
  const MessengerScreen({super.key});

  @override
  State<MessengerScreen> createState() => _MessengerScreenState();
}

class _MessengerScreenState extends State<MessengerScreen> {
  List<Map<String, dynamic>> _conversations = [];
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
      final list = await auth.api.get<List<dynamic>>('/conversations');
      if (mounted) {
        setState(() {
          _conversations = list.whereType<Map<String, dynamic>>().toList();
        });
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const LacShimmerList(count: 6, height: 68);
    if (_conversations.isEmpty) {
      return LacEmptyState(
        icon: LucideIcons.messageSquare,
        title: 'Chưa có cuộc hội thoại nào',
        subtitle: 'Các nhóm chat và kênh thảo luận trong không gian làm việc sẽ hiển thị tại đây.',
        action: LacScaleButton(
          onTap: _load,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: BoxDecoration(
              color: LacColors.black,
              borderRadius: BorderRadius.circular(12),
            ),
            child: const Text('Tải lại', style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w600)),
          ),
        ),
      );
    }

    return RefreshIndicator(
      color: LacColors.black,
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.all(14),
        itemCount: _conversations.length,
        separatorBuilder: (_, __) => const SizedBox(height: 8),
        itemBuilder: (_, i) {
          final c = _conversations[i];
          final title = c['title']?.toString().isNotEmpty == true
              ? c['title'].toString()
              : 'Trò chuyện trực tiếp';
          final unread = (c['unread_count'] as num?)?.toInt() ?? 0;
          final type = c['type']?.toString() ?? 'GROUP';

          return LacFadeSlideIn(
            delayMs: (i % 8) * 35,
            child: LacScaleButton(
              onTap: () {
                Navigator.of(context).push(
                  lacPageRoute(
                    ChatRoomScreen(
                      conversationId: c['id'].toString(),
                      title: title,
                    ),
                  ),
                );
              },
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: LacColors.border),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: LacColors.black,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        type == 'DIRECT' ? LucideIcons.user : LucideIcons.hash,
                        color: Colors.white,
                        size: 18,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            type == 'DIRECT' ? 'Tin nhắn riêng' : 'Kênh thảo luận',
                            style: const TextStyle(fontSize: 11.5, color: LacColors.slate500),
                          ),
                        ],
                      ),
                    ),
                    if (unread > 0)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(
                          color: LacColors.black,
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Text(
                          '$unread',
                          style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700),
                        ),
                      )
                    else
                      const Icon(LucideIcons.chevronRight, size: 16, color: LacColors.slate400),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class ChatRoomScreen extends StatefulWidget {
  final String conversationId;
  final String title;

  const ChatRoomScreen({
    super.key,
    required this.conversationId,
    required this.title,
  });

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  final _ctrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  List<Map<String, dynamic>> _messages = [];
  bool _loading = true;
  bool _sending = false;
  WebSocketChannel? _ws;

  @override
  void initState() {
    super.initState();
    _loadMessages();
    _connectWs();
  }

  @override
  void dispose() {
    _ws?.sink.close();
    _ctrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _connectWs() {
    final auth = context.read<AuthStore>();
    final token = auth.accessToken;
    final wsId = auth.activeWorkspaceId;
    if (token == null || wsId == null) return;
    try {
      final uri = Uri.parse(
        '${LacConfig.wsBaseUrl}/api/v1/ws?token=${Uri.encodeComponent(token)}&workspace_id=${Uri.encodeComponent(wsId)}',
      );
      _ws = WebSocketChannel.connect(uri);
      _ws!.stream.listen((raw) {
        try {
          final decoded = jsonDecode(raw.toString());
          if (decoded is Map<String, dynamic>) {
            final payload = decoded['data'] ?? decoded['payload'] ?? decoded;
            if (payload is Map<String, dynamic> &&
                payload['conversation_id']?.toString() == widget.conversationId) {
              if (!_messages.any((m) => m['id'] == payload['id']) && mounted) {
                setState(() => _messages = [..._messages, payload]);
                _scrollToBottom();
              }
            }
          }
        } catch (_) {}
      }, onError: (_) {});
    } catch (_) {}
  }

  Future<void> _loadMessages() async {
    final auth = context.read<AuthStore>();
    setState(() => _loading = true);
    try {
      final list = await auth.api.get<List<dynamic>>(
        '/conversations/${widget.conversationId}/messages',
      );
      if (mounted) {
        setState(() {
          _messages = list.whereType<Map<String, dynamic>>().toList();
        });
        _scrollToBottom();
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent,
          duration: LacMotion.normal,
          curve: LacMotion.easeOut,
        );
      }
    });
  }

  Future<void> _send() async {
    final text = _ctrl.text.trim();
    if (text.isEmpty || _sending) return;
    _ctrl.clear();
    setState(() => _sending = true);
    try {
      final auth = context.read<AuthStore>();
      final created = await auth.api.post<Map<String, dynamic>>(
        '/conversations/${widget.conversationId}/messages',
        data: {'content': text, 'type': 'TEXT'},
      );
      if (mounted && !_messages.any((m) => m['id'] == created['id'])) {
        setState(() => _messages = [..._messages, created]);
        _scrollToBottom();
      }
    } catch (e) {
      if (mounted) showLacSnack(context, e.toString(), isError: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final myId = context.read<AuthStore>().me?.id;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
      ),
      body: Column(
        children: [
          const Divider(height: 1),
          Expanded(
            child: _loading
                ? const LacShimmerList(count: 5, height: 54)
                : ListView.builder(
                    controller: _scrollCtrl,
                    padding: const EdgeInsets.all(16),
                    itemCount: _messages.length,
                    itemBuilder: (_, i) {
                      final m = _messages[i];
                      final mine = m['sender_id']?.toString() == myId;
                      return Align(
                        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.only(bottom: 8),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          constraints: BoxConstraints(
                            maxWidth: MediaQuery.of(context).size.width * 0.76,
                          ),
                          decoration: BoxDecoration(
                            color: mine ? LacColors.black : Colors.white,
                            border: mine ? null : Border.all(color: LacColors.border),
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Text(
                            m['content']?.toString() ?? '',
                            style: TextStyle(
                              fontSize: 13.5,
                              color: mine ? Colors.white : LacColors.ink,
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
              decoration: const BoxDecoration(
                color: Colors.white,
                border: Border(top: BorderSide(color: LacColors.border)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _ctrl,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: InputDecoration(
                        hintText: 'Nhập tin nhắn...',
                        filled: true,
                        fillColor: LacColors.background,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(999),
                          borderSide: BorderSide.none,
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(999),
                          borderSide: BorderSide.none,
                        ),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  LacScaleButton(
                    onTap: _send,
                    child: Container(
                      width: 42,
                      height: 42,
                      decoration: const BoxDecoration(
                        color: LacColors.black,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(LucideIcons.send, color: Colors.white, size: 17),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
