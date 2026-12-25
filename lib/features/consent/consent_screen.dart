import 'package:flutter/material.dart';

import '../../core/consent.dart';
import '../../core/consent_store.dart';
import '../policy/policy_texts.dart';

class ConsentScreen extends StatefulWidget {
  const ConsentScreen({
    super.key,
    required this.store,
    required this.isUpdate,
    required this.onDone,
  });

  final ConsentStore store;

  /// 이전 정책에 동의한 적이 있으면 true (정책 변경에 따른 재동의)
  final bool isUpdate;
  final VoidCallback onDone;

  @override
  State<ConsentScreen> createState() => _ConsentScreenState();
}

class _ConsentScreenState extends State<ConsentScreen> {
  final Map<ConsentItem, bool> _checked = {
    for (final item in ConsentItem.values) item: false,
  };

  bool get _canContinue =>
      ConsentItem.values.where((i) => i.isRequired).every((i) => _checked[i] == true);

  Future<void> _submit() async {
    final record = ConsentRecord(
      policyVersion: kPolicyVersion,
      granted: Map<ConsentItem, bool>.of(_checked),
      decidedAt: DateTime.now(),
    );
    await widget.store.save(record, reason: widget.isUpdate ? 'policy_update' : 'initial');
    if (!mounted) return;
    widget.onDone();
  }

  void _showPolicy(String title, String body) {
    showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: SingleChildScrollView(child: Text(body)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('닫기')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.isUpdate ? '약관이 바뀌었어요' : '시작하기 전에')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            '주행 기록과 긴급 SOS를 쓰려면 아래 동의가 필요합니다. '
            '선택 항목은 동의하지 않아도 앱을 쓸 수 있습니다.',
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              TextButton(
                onPressed: () => _showPolicy('이용약관', kTermsDraft),
                child: const Text('이용약관 보기'),
              ),
              TextButton(
                onPressed: () => _showPolicy('개인정보 처리방침', kPrivacyDraft),
                child: const Text('개인정보 처리방침 보기'),
              ),
              TextButton(
                onPressed: () => _showPolicy('위치정보 이용 안내', kLocationDraft),
                child: const Text('위치정보 안내 보기'),
              ),
              TextButton(
                onPressed: () => _showPolicy('안전 안내', kSafetyDisclaimerDraft),
                child: const Text('안전 안내 보기'),
              ),
            ],
          ),
          const Divider(),
          for (final item in ConsentItem.values)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              title: Text('${item.label}  ${item.isRequired ? '(필수)' : '(선택)'}'),
              value: _checked[item],
              onChanged: (v) => setState(() => _checked[item] = v ?? false),
            ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: FilledButton(
            onPressed: _canContinue ? _submit : null,
            child: const Text('동의하고 시작'),
          ),
        ),
      ),
    );
  }
}
