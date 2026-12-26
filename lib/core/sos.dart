/// SOS 문자 본문. 위치 링크를 포함한다.
/// 앱은 메시지를 자동으로 보내지 않고, 문자 작성 화면을 연다. 전송은 사용자가 누른다.
String buildSosText({required double lat, required double lng}) {
  final link =
      'https://maps.google.com/?q=${lat.toStringAsFixed(6)},${lng.toStringAsFixed(6)}';
  return '[자전거 SOS] 도움이 필요합니다. 현재 위치: $link';
}

String normalizePhone(String input) => input.replaceAll(RegExp(r'[^0-9+]'), '');

bool isValidPhone(String input) {
  final digits = normalizePhone(input).replaceAll('+', '');
  return digits.length >= 9 && digits.length <= 15;
}

/// 문자 작성 화면을 여는 주소. iOS와 Android에서 동작 차이가 있을 수 있어 실기기 확인이 필요하다.
Uri smsUri(String phone, String body) {
  return Uri.parse('sms:${normalizePhone(phone)}?body=${Uri.encodeComponent(body)}');
}
