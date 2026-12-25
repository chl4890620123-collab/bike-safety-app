import 'dart:async';
import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:sensors_plus/sensors_plus.dart';

import '../../core/consent.dart';
import '../../core/ride_stats.dart';
import '../../core/ride_storage.dart';

class RidePermissionException implements Exception {
  const RidePermissionException(this.message);
  final String message;

  @override
  String toString() => message;
}

LocationSettings _platformLocationSettings() {
  if (Platform.isAndroid) {
    return AndroidSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 5,
      foregroundNotificationConfig: const ForegroundNotificationConfig(
        notificationTitle: '주행 기록 중',
        notificationText: '주행 기록이 진행 중입니다',
        enableWakeLock: true,
      ),
    );
  }
  if (Platform.isIOS) {
    return AppleSettings(
      accuracy: LocationAccuracy.high,
      distanceFilter: 5,
      allowBackgroundLocationUpdates: true,
      showBackgroundLocationIndicator: true,
    );
  }
  return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 5);
}

/// 주행 기록을 시작하고, 이벤트를 파일에 바로 저장한다.
/// 위치 동의가 없으면 시작하지 않는다. 센서 동의가 없으면 센서를 읽지 않는다.
class RideRecorder {
  RideRecorder({required this.storage, required this.consent});

  final RideStorage storage;
  final ConsentRecord consent;

  final ValueNotifier<RideStats> stats = ValueNotifier(RideStats.empty());
  final ValueNotifier<bool> backgroundAllowed = ValueNotifier(true);

  String? _id;
  StreamSubscription<Position>? _gpsSub;
  StreamSubscription<AccelerometerEvent>? _accSub;
  StreamSubscription<GyroscopeEvent>? _gyroSub;
  GyroscopeEvent? _latestGyro;
  DateTime _lastSensorWrite = DateTime.fromMillisecondsSinceEpoch(0);

  String? get rideId => _id;
  bool get isRecording => _id != null;

  Future<void> start() async {
    if (_id != null) return;
    if (!consent.isGranted(ConsentItem.location)) {
      throw const RidePermissionException('위치정보 동의가 없어 기록을 시작할 수 없습니다.');
    }

    final permission = await _ensureLocationPermission();
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever ||
        permission == LocationPermission.unableToDetermine) {
      throw const RidePermissionException('위치 권한이 필요합니다. 설정에서 허용해 주세요.');
    }
    // 앱을 나가도 기록하려면 '항상 허용'이 필요하다.
    backgroundAllowed.value = permission == LocationPermission.always;

    await storage.ensureDir();
    final id = storage.newRideId();
    _id = id;
    await storage.appendEvent(id, {
      'type': 'start',
      't': DateTime.now().toIso8601String(),
      'sensor': consent.isGranted(ConsentItem.sensorData),
    });

    _gpsSub = Geolocator.getPositionStream(locationSettings: _platformLocationSettings())
        .listen(_onPosition, onError: (_) {});

    if (consent.isGranted(ConsentItem.sensorData)) {
      _startSensors();
    }
  }

  Future<LocationPermission> _ensureLocationPermission() async {
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) {
      p = await Geolocator.requestPermission();
    }
    return p;
  }

  void _onPosition(Position p) {
    final id = _id;
    if (id == null) return;
    stats.value = stats.value.addFix(
      GpsFix(p.latitude, p.longitude, p.accuracy, p.timestamp),
    );
    unawaited(storage.appendEvent(id, {
      'type': 'gps',
      't': p.timestamp.toIso8601String(),
      'lat': p.latitude,
      'lng': p.longitude,
      'acc': p.accuracy,
      'spd': p.speed,
    }));
  }

  void _startSensors() {
    _gyroSub = gyroscopeEventStream().listen((e) => _latestGyro = e);
    _accSub = accelerometerEventStream().listen((a) {
      final id = _id;
      if (id == null) return;
      final now = DateTime.now();
      // 센서는 1초에 한 번만 저장한다. 모든 샘플을 저장하면 용량과 배터리 소모가 커진다.
      if (now.difference(_lastSensorWrite) < const Duration(seconds: 1)) return;
      _lastSensorWrite = now;
      final g = _latestGyro;
      unawaited(storage.appendEvent(id, {
        'type': 'sensor',
        't': now.toIso8601String(),
        'ax': a.x,
        'ay': a.y,
        'az': a.z,
        'gx': g?.x,
        'gy': g?.y,
        'gz': g?.z,
      }));
    });
  }

  /// 도착 완료: 구독을 끊고 'end' 이벤트를 남긴다. 이후 이 주행은 완료 목록에 나온다.
  Future<void> finish() async {
    final id = _id;
    if (id == null) return;
    await _cancelSubscriptions();
    await storage.appendEvent(id, {'type': 'end', 't': DateTime.now().toIso8601String()});
    _id = null;
  }

  /// 화면을 떠날 때 호출한다. 'end'는 쓰지 않으므로 주행은 미완료로 남고 다음 실행 때 복구할 수 있다.
  Future<void> detach() async {
    await _cancelSubscriptions();
    _id = null;
  }

  Future<void> _cancelSubscriptions() async {
    await _gpsSub?.cancel();
    await _accSub?.cancel();
    await _gyroSub?.cancel();
    _gpsSub = null;
    _accSub = null;
    _gyroSub = null;
  }
}
