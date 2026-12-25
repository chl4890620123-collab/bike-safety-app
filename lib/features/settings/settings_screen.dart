import 'package:flutter/material.dart';

import '../../core/consent.dart';
import '../../core/data_deletion.dart';
import '../../core/services.dart';
import '../policy/policy_texts.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.services, required this.onReset});

  final AppServices services;
  final VoidCallback onReset;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  ConsentRecord? _record;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final r = await widget.services.consent.load();
    if (mounted) setState(() => _record = r);
  }

  Future<void> _toggle(ConsentItem item, bool value) async {
    final next = await widget.services.consent.setItem(item, value);
    if (mounted) setState(() => _record = next);
  }

  Future<void> _deleteAll() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('모든 데이터 삭제'),
        content: const Text('주행 기록, 긴급 연락처, 동의 정보를 기기에서 모두 삭제합니다. 되돌릴 수 없습니다.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('취소')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('삭제')),
        ],
      ),
    );
    if (ok != true) return;
    await deleteAllLocalData(widget.services);
    if (!mounted) return;
    // 처음 화면(동의 화면)으로 돌아간다.
    Navigator.of(context).popUntil((route) => route.isFirst);
    widget.onReset();
  }

  @override
  Widget build(BuildContext context) {
    final record = _record;
    return Scaffold(
      appBar: AppBar(title: const Text('설정')),
      body: record == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              children: [
                const ListTile(title: Text('동의 항목'), subtitle: Text('선택 항목은 언제든 끌 수 있습니다.')),
                for (final item in ConsentItem.values)
                  if (item.isRequired)
                    ListTile(
                      title: Text(item.label),
                      subtitle: const Text('필수 항목 (철회하려면 아래 "모든 데이터 삭제")'),
                      trailing: Icon(
                        record.isGranted(item) ? Icons.check_circle : Icons.cancel,
                        color: record.isGranted(item) ? Colors.green : Colors.red,
                      ),
                    )
                  else
                    SwitchListTile(
                      title: Text(item.label),
                      value: record.isGranted(item),
                      onChanged: (v) => _toggle(item, v),
                    ),
                const Divider(),
                ListTile(
                  title: const Text('정책 문서 버전'),
                  subtitle: Text(record.policyVersion),
                ),
                ListTile(
                  leading: const Icon(Icons.description_outlined),
                  title: const Text('이용약관 보기'),
                  onTap: () => _showText(context, '이용약관', kTermsDraft),
                ),
                ListTile(
                  leading: const Icon(Icons.privacy_tip_outlined),
                  title: const Text('개인정보 처리방침 보기'),
                  onTap: () => _showText(context, '개인정보 처리방침', kPrivacyDraft),
                ),
                const Divider(),
                ListTile(
                  leading: const Icon(Icons.delete_forever, color: Colors.red),
                  title: const Text('모든 데이터 삭제'),
                  subtitle: const Text('주행 기록, 긴급 연락처, 동의 정보를 삭제합니다'),
                  onTap: _deleteAll,
                ),
              ],
            ),
    );
  }

  void _showText(BuildContext context, String title, String body) {
    showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(child: Text(body)),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('닫기'))],
      ),
    );
  }
}
