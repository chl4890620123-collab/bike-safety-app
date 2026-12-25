import 'package:flutter_test/flutter_test.dart';
import 'package:bike_safety_app/core/consent.dart';

void main() {
  test('아무 동의도 없으면 앱을 쓸 수 없다', () {
    expect(ConsentRecord.blank().canUseApp, isFalse);
  });

  test('필수 항목을 모두 동의하면 앱을 쓸 수 있다', () {
    var r = ConsentRecord.blank();
    for (final item in ConsentItem.values.where((i) => i.isRequired)) {
      r = r.withItem(item, true);
    }
    expect(r.hasAllRequired, isTrue);
    expect(r.canUseApp, isTrue);
  });

  test('선택 항목은 동의하지 않아도 앱을 쓸 수 있다', () {
    var r = ConsentRecord.blank();
    for (final item in ConsentItem.values.where((i) => i.isRequired)) {
      r = r.withItem(item, true);
    }
    expect(r.isGranted(ConsentItem.sensorData), isFalse);
    expect(r.canUseApp, isTrue);
  });

  test('필수 항목 하나라도 빠지면 앱을 쓸 수 없다', () {
    var r = ConsentRecord.blank();
    for (final item in ConsentItem.values.where((i) => i.isRequired && i != ConsentItem.location)) {
      r = r.withItem(item, true);
    }
    expect(r.canUseApp, isFalse);
  });

  test('정책 버전이 다르면 다시 동의를 받아야 한다', () {
    final old = ConsentRecord(
      policyVersion: 'old-version',
      granted: {for (final i in ConsentItem.values) i: true},
      decidedAt: DateTime.now(),
    );
    expect(old.isCurrentPolicy, isFalse);
    expect(old.canUseApp, isFalse);
  });

  test('JSON으로 저장했다가 다시 읽어도 동의 상태가 같다', () {
    final r = ConsentRecord.blank().withItem(ConsentItem.location, true);
    final back = ConsentRecord.fromJson(r.toJson());
    expect(back.isGranted(ConsentItem.location), isTrue);
    expect(back.isGranted(ConsentItem.terms), isFalse);
    expect(back.policyVersion, kPolicyVersion);
  });
}
