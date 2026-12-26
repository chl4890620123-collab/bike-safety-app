import 'services.dart';

/// 사용자가 요청하면 기기 안의 모든 데이터를 지운다.
/// 동의 이력도 함께 지운다. 이 범위가 법적으로 맞는지는 변호사 검토가 필요하다.
Future<void> deleteAllLocalData(AppServices services) async {
  await services.rides.deleteAll();
  await services.contacts.clear();
  await services.consent.clear();
}
