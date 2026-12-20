import 'package:flutter/material.dart';
import 'package:lucide_icons/lucide_icons.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';

class _CopilotMsg {
  final String role;
  final String text;
  final bool pending;
  _CopilotMsg({required this.role, required this.text, this.pending = false});
}

class CopilotScreen extends StatefulWidget {
  const CopilotScreen({super.key});

  @override
  State<CopilotScreen> createState() => _CopilotScreenState();
}

class _CopilotScreenState extends State<CopilotScreen> {
  final _ctrl = TextEditingController();
  final List<_CopilotMsg> _messages = [];
  bool _sending = false;

  static const _suggestions = [
    '@Lạc tóm tắt tài liệu roadmap mới nhất',
    '/ai lên lịch cuộc họp đứng chiều nay',
    '@Lạc tìm bản ghi khách hàng trong Smart Base',
  ];

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _send(String text) async {
    final clean = text.trim();
    if (clean.isEmpty || _sending) return;
    _ctrl.clear();
    setState(() {
      _sending = true;
      _messages.add(_CopilotMsg(role: 'user', text: clean));
      _messages.add(_CopilotMsg(role: 'assistant', text: '', pending: true));
    });

    await Future.delayed(const Duration(milliseconds: 650));
    if (!mounted) return;
    final triggered = RegExp(r'(@Lạc|/ai)', caseSensitive: false).hasMatch(clean);
    final reply = triggered
        ? '(MCP Ready) Đã nhận diện yêu cầu "$clean". 9 công cụ LẠC MCP (Docs, Chat, Base, Meetings) đã sẵn sàng kết nối LLM orchestrator.'
        : 'Hãy bắt đầu câu lệnh bằng @Lạc hoặc /ai để kích hoạt trợ lý công việc.';
    setState(() {
      _messages.removeLast();
      _messages.add(_CopilotMsg(role: 'assistant', text: reply));
      _sending = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Expanded(
          child: _messages.isEmpty
              ? ListView(
                  padding: const EdgeInsets.all(24),
                  children: [
                    const SizedBox(height: 16),
                    Center(
                      child: Container(
                        width: 56,
                        height: 56,
                        decoration: BoxDecoration(
                          color: LacColors.black,
                          borderRadius: BorderRadius.circular(18),
                        ),
                        child: const Icon(LucideIcons.sparkles, color: Colors.white, size: 26),
                      ),
                    ),
                    const SizedBox(height: 14),
                    const Text(
                      'Trợ lý AI LẠC',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Gõ @Lạc hoặc /ai để tra cứu tài liệu, lên lịch họp và thao tác dữ liệu.',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12.5, color: LacColors.slate500),
                    ),
                    const SizedBox(height: 24),
                    ..._suggestions.map((s) => Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: LacScaleButton(
                            onTap: () => _send(s),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: LacColors.border),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(child: Text(s, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500))),
                                  const Icon(LucideIcons.cornerDownLeft, size: 14, color: LacColors.slate400),
                                ],
                              ),
                            ),
                          ),
                        )),
                  ],
                )
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _messages.length,
                  itemBuilder: (_, i) {
                    final m = _messages[i];
                    final mine = m.role == 'user';
                    return Align(
                      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
                        decoration: BoxDecoration(
                          color: mine ? LacColors.black : Colors.white,
                          border: mine ? null : Border.all(color: LacColors.border),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: Text(
                          m.pending ? 'Đang xử lý yêu cầu...' : m.text,
                          style: TextStyle(
                            fontSize: 13,
                            fontStyle: m.pending ? FontStyle.italic : FontStyle.normal,
                            color: mine ? Colors.white : (m.pending ? LacColors.slate400 : LacColors.ink),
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
                    onSubmitted: _send,
                    decoration: InputDecoration(
                      hintText: 'Hỏi @Lạc hoặc /ai...',
                      filled: true,
                      fillColor: LacColors.background,
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
                      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(999), borderSide: BorderSide.none),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                LacScaleButton(
                  onTap: () => _send(_ctrl.text),
                  child: Container(
                    width: 42,
                    height: 42,
                    decoration: const BoxDecoration(color: LacColors.black, shape: BoxShape.circle),
                    child: const Icon(LucideIcons.send, color: Colors.white, size: 17),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
