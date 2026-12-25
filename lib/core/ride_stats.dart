import 'dart:math';

class GpsFix {
  const GpsFix(this.lat, this.lng, this.accuracyM, this.time);

  final double lat;
  final double lng;
  final double accuracyM;
  final DateTime time;
}

/// 두 좌표 사이의 거리(미터). 구면 거리 계산 방식이다.
double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
  const earthRadiusM = 6371000.0;
  double rad(double deg) => deg * pi / 180;
  final dLat = rad(lat2 - lat1);
  final dLng = rad(lng2 - lng1);
  final a = sin(dLat / 2) * sin(dLat / 2) +
      cos(rad(lat1)) * cos(rad(lat2)) * sin(dLng / 2) * sin(dLng / 2);
  return 2 * earthRadiusM * asin(sqrt(a));
}

class RideStats {
  RideStats({this.distanceM = 0, this.trackedSeconds = 0, this.lastFix});

  factory RideStats.empty() => RideStats();

  final double distanceM;
  final int trackedSeconds;
  final GpsFix? lastFix;

  static const double _maxAccuracyM = 30;
  static const int _maxGapSeconds = 30;

  /// 정확도가 나쁜 점과 너무 오래 끊긴 구간은 거리 계산에서 뺀다.
  RideStats addFix(GpsFix fix) {
    if (fix.accuracyM > _maxAccuracyM) return this;

    var dist = distanceM;
    var secs = trackedSeconds;
    final prev = lastFix;
    if (prev != null) {
      final gap = fix.time.difference(prev.time).inSeconds;
      if (gap > 0 && gap <= _maxGapSeconds) {
        dist += haversineMeters(prev.lat, prev.lng, fix.lat, fix.lng);
        secs += gap;
      }
    }
    return RideStats(distanceM: dist, trackedSeconds: secs, lastFix: fix);
  }

  double get averageKmh {
    if (trackedSeconds == 0) return 0;
    return (distanceM / 1000) / (trackedSeconds / 3600);
  }
}

/// 저장된 이벤트 목록(gps 이벤트)에서 통계를 다시 계산한다.
RideStats statsFromEvents(List<Map<String, dynamic>> events) {
  var stats = RideStats.empty();
  for (final e in events) {
    if (e['type'] != 'gps') continue;
    stats = stats.addFix(
      GpsFix(
        (e['lat'] as num).toDouble(),
        (e['lng'] as num).toDouble(),
        (e['acc'] as num).toDouble(),
        DateTime.parse(e['t'] as String),
      ),
    );
  }
  return stats;
}
