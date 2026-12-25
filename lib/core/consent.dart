/// 정책 문서 버전. 약관이나 방침이 바뀌면 이 값을 올려서 다시 동의받는다.
/// 현재 값은 법률 검토 전 초안 버전이다.
const String kPolicyVersion = 'draft-2026.1';

/// 앱이 받는 동의 항목. 필수 항목을 모두 동의해야 앱을 쓸 수 있다.
enum ConsentItem {
  terms('이용약관 동의', true),
  privacy('개인정보 처리방침 동의', true),
  location('위치정보 수집·이용 동의 (주행 기록과 SOS에 필요)', true),
  ageOver14('만 14세 이상입니다', true),
  contactsOwner('긴급 연락처를 등록하고, 등록한 사람에게 알린 것을 확인합니다', true),
  sensorData('가속도·자이로 데이터 수집 (안전 기능 개선용, 기기 안에만 저장)', false),
  shareAfterArrival('도착 후 주행 기록 공유 기능 사용', false),
  marketing('마케팅 정보 수신', false);

  const ConsentItem(this.label, this.isRequired);

  final String label;
  final bool isRequired;
}

class ConsentRecord {
  ConsentRecord({
    required this.policyVersion,
    required this.granted,
    required this.decidedAt,
  });

  factory ConsentRecord.blank() => ConsentRecord(
        policyVersion: kPolicyVersion,
        granted: <ConsentItem, bool>{},
        decidedAt: DateTime.now(),
      );

  factory ConsentRecord.fromJson(Map<String, dynamic> json) {
    final raw = json['granted'] as Map<String, dynamic>;
    final granted = <ConsentItem, bool>{};
    for (final item in ConsentItem.values) {
      if (raw.containsKey(item.name)) {
        granted[item] = raw[item.name] == true;
      }
    }
    return ConsentRecord(
      policyVersion: json['policyVersion'] as String,
      granted: granted,
      decidedAt: DateTime.parse(json['decidedAt'] as String),
    );
  }

  final String policyVersion;
  final Map<ConsentItem, bool> granted;
  final DateTime decidedAt;

  bool isGranted(ConsentItem item) => granted[item] ?? false;

  bool get isCurrentPolicy => policyVersion == kPolicyVersion;

  bool get hasAllRequired =>
      ConsentItem.values.where((i) => i.isRequired).every(isGranted);

  /// 앱 사용 가능 조건: 현재 정책 버전에 대해 필수 동의를 모두 받은 상태
  bool get canUseApp => isCurrentPolicy && hasAllRequired;

  ConsentRecord withItem(ConsentItem item, bool value) => ConsentRecord(
        policyVersion: policyVersion,
        granted: {...granted, item: value},
        decidedAt: DateTime.now(),
      );

  Map<String, dynamic> toJson() => {
        'policyVersion': policyVersion,
        'granted': {for (final e in granted.entries) e.key.name: e.value},
        'decidedAt': decidedAt.toIso8601String(),
      };
}
