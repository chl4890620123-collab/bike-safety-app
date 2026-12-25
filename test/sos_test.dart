import 'package:flutter_test/flutter_test.dart';
import 'package:bike_safety_app/core/sos.dart';

void main() {
  test('SOS 문자 본문에 위도와 경도가 들어간다', () {
    final body = buildSosText(lat: 37.5665, lng: 126.978);
    expect(body, contains('q=37.566500,126.978000'));
    expect(body, contains('[자전거 SOS]'));
  });

  test('전화번호 형식 검사', () {
    expect(isValidPhone('010-1234-5678'), isTrue);
    expect(isValidPhone('+82 10 1234 5678'), isTrue);
    expect(isValidPhone('123'), isFalse);
    expect(isValidPhone('abc'), isFalse);
  });

  test('sms 주소는 번호를 정리하고 본문을 인코딩한다', () {
    final uri = smsUri('010-1234-5678', '도움 필요');
    expect(uri.scheme, 'sms');
    expect(uri.path, '01012345678');
    expect(uri.query, startsWith('body='));
    expect(uri.query.contains(' '), isFalse);
  });
}
