import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import 'consent.dart';

/// 동의 상태와 동의 변경 이력을 기기 안에 저장한다.
/// 이력은 "언제, 어떤 정책 버전에서, 무엇에 동의/철회했는지" 증빙용이다.
class ConsentStore {
  static const _recordKey = 'consent_record_v1';
  static const _historyKey = 'consent_history_v1';

  Future<ConsentRecord?> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_recordKey);
    if (raw == null) return null;
    return ConsentRecord.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  Future<void> save(ConsentRecord record, {required String reason}) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_recordKey, jsonEncode(record.toJson()));

    final history = _readHistory(prefs);
    final at = DateTime.now().toIso8601String();
    for (final e in record.granted.entries) {
      history.add({
        'item': e.key.name,
        'granted': e.value,
        'policy': record.policyVersion,
        'at': at,
        'reason': reason,
      });
    }
    await prefs.setString(_historyKey, jsonEncode(history));
  }

  /// 선택 동의 항목 하나를 바꾼다. 필수 항목은 설정 화면에서 끌 수 없다.
  Future<ConsentRecord> setItem(ConsentItem item, bool value) async {
    final current = await load() ?? ConsentRecord.blank();
    final next = current.withItem(item, value);
    await save(next, reason: 'user_setting');
    return next;
  }

  Future<List<Map<String, dynamic>>> history() async {
    final prefs = await SharedPreferences.getInstance();
    return _readHistory(prefs);
  }

  Future<void> clear() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_recordKey);
    await prefs.remove(_historyKey);
  }

  List<Map<String, dynamic>> _readHistory(SharedPreferences prefs) {
    final raw = prefs.getString(_historyKey);
    if (raw == null) return <Map<String, dynamic>>[];
    return (jsonDecode(raw) as List).cast<Map<String, dynamic>>().toList();
  }
}
