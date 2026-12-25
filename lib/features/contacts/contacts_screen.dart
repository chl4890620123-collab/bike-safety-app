import 'package:flutter/material.dart';

import '../../core/emergency_contacts.dart';
import '../../core/sos.dart';

class ContactsScreen extends StatefulWidget {
  const ContactsScreen({super.key, required this.store});

  final EmergencyContactStore store;

  @override
  State<ContactsScreen> createState() => _ContactsScreenState();
}

class _ContactsScreenState extends State<ContactsScreen> {
  List<EmergencyContact> _contacts = <EmergencyContact>[];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final list = await widget.store.load();
    if (mounted) setState(() => _contacts = list);
  }

  Future<void> _add() async {
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    String? error;

    final result = await showDialog<EmergencyContact>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setDialog) => AlertDialog(
          title: const Text('긴급 연락처 추가'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: '이름')),
              TextField(
                controller: phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(labelText: '전화번호', errorText: error),
              ),
              const SizedBox(height: 8),
              const Text(
                '이 사람에게 긴급 연락처로 등록한다고 미리 알려주세요. '
                '연락처는 이 기기 안에만 저장됩니다.',
                style: TextStyle(fontSize: 12),
              ),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('취소')),
            FilledButton(
              onPressed: () {
                if (nameCtrl.text.trim().isEmpty) {
                  setDialog(() => error = '이름을 입력하세요');
                  return;
                }
                if (!isValidPhone(phoneCtrl.text)) {
                  setDialog(() => error = '전화번호 형식을 확인하세요');
                  return;
                }
                Navigator.pop(
                  context,
                  EmergencyContact(
                    name: nameCtrl.text.trim(),
                    phone: normalizePhone(phoneCtrl.text),
                  ),
                );
              },
              child: const Text('추가'),
            ),
          ],
        ),
      ),
    );

    if (result == null) return;
    if (_contacts.length >= EmergencyContactStore.maxContacts) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('긴급 연락처는 최대 ${EmergencyContactStore.maxContacts}명입니다.')),
        );
      }
      return;
    }
    final next = [..._contacts, result];
    await widget.store.save(next);
    if (mounted) setState(() => _contacts = next);
  }

  Future<void> _remove(int index) async {
    final next = [..._contacts]..removeAt(index);
    await widget.store.save(next);
    if (mounted) setState(() => _contacts = next);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('긴급 연락처')),
      floatingActionButton: FloatingActionButton(
        onPressed: _add,
        child: const Icon(Icons.add),
      ),
      body: _contacts.isEmpty
          ? const Center(child: Text('등록된 긴급 연락처가 없습니다.'))
          : ListView.builder(
              itemCount: _contacts.length,
              itemBuilder: (context, i) {
                final c = _contacts[i];
                return ListTile(
                  leading: const Icon(Icons.person),
                  title: Text(c.name),
                  subtitle: Text(c.phone),
                  trailing: IconButton(
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () => _remove(i),
                  ),
                );
              },
            ),
    );
  }
}
