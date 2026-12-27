import 'package:flutter_test/flutter_test.dart';
import 'package:bike_safety_app/core/ride_stats.dart';

void main() {
  test('위도 0.001도 차이는 약 111m이다', () {
    final d = haversineMeters(37.0, 127.0, 37.001, 127.0);
    expect(d, closeTo(111.2, 1.0));
  });

  test('정확도가 나쁜 점은 거리에 더하지 않는다', () {
    final t0 = DateTime(2026, 1, 1, 10);
    var s = RideStats.empty()
        .addFix(GpsFix(37.0, 127.0, 5, t0))
        .addFix(GpsFix(37.01, 127.0, 80, t0.add(const Duration(seconds: 10))));
    expect(s.distanceM, 0);
    expect(s.trackedSeconds, 0);
  });

  test('정상 점 두 개는 거리와 시간을 누적한다', () {
    final t0 = DateTime(2026, 1, 1, 10);
    final s = RideStats.empty()
        .addFix(GpsFix(37.0, 127.0, 5, t0))
        .addFix(GpsFix(37.001, 127.0, 5, t0.add(const Duration(seconds: 10))));
    expect(s.distanceM, closeTo(111.2, 1.0));
    expect(s.trackedSeconds, 10);
    expect(s.averageKmh, closeTo(40.0, 0.5));
  });

  test('30초를 넘게 끊긴 구간은 거리에 넣지 않는다', () {
    final t0 = DateTime(2026, 1, 1, 10);
    final s = RideStats.empty()
        .addFix(GpsFix(37.0, 127.0, 5, t0))
        .addFix(GpsFix(37.01, 127.0, 5, t0.add(const Duration(minutes: 5))));
    expect(s.distanceM, 0);
  });

  test('저장된 이벤트에서 gps 이벤트만 골라 통계를 계산한다', () {
    final events = <Map<String, dynamic>>[
      {'type': 'start', 't': '2026-01-01T10:00:00.000'},
      {'type': 'gps', 't': '2026-01-01T10:00:00.000', 'lat': 37.0, 'lng': 127.0, 'acc': 5.0},
      {'type': 'gps', 't': '2026-01-01T10:00:10.000', 'lat': 37.001, 'lng': 127.0, 'acc': 5.0},
      {'type': 'end', 't': '2026-01-01T10:00:10.000'},
    ];
    final s = statsFromEvents(events);
    expect(s.distanceM, closeTo(111.2, 1.0));
  });
}
