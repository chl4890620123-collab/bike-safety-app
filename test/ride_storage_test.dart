import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:bike_safety_app/core/ride_storage.dart';

void main() {
  late Directory dir;
  late RideStorage storage;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('ride_test_');
    storage = RideStorage(dir);
  });

  tearDown(() async {
    if (await dir.exists()) await dir.delete(recursive: true);
  });

  test('end 이벤트가 없는 주행은 미완료로 남는다', () async {
    await storage.appendEvent('1', {'type': 'start'});
    await storage.appendEvent('1', {'type': 'gps', 'lat': 37.0, 'lng': 127.0, 'acc': 5.0, 't': '2026-01-01T10:00:00.000'});
    expect(await storage.unfinishedIds(), ['1']);
    expect(await storage.finishedIds(), isEmpty);
  });

  test('end 이벤트를 쓰면 완료 목록으로 이동한다', () async {
    await storage.appendEvent('1', {'type': 'start'});
    await storage.appendEvent('1', {'type': 'end'});
    expect(await storage.unfinishedIds(), isEmpty);
    expect(await storage.finishedIds(), ['1']);
  });

  test('강제 종료로 잘린 마지막 줄은 건너뛰고 나머지는 읽는다', () async {
    await storage.appendEvent('2', {'type': 'start'});
    await storage.appendEvent('2', {'type': 'gps', 'lat': 37.0});
    // 마지막 줄이 중간에 잘린 상황을 흉내 낸다
    final f = storage.fileFor('2');
    await f.writeAsString('{"type":"gps","lat":', mode: FileMode.append);
    final events = await storage.readEvents('2');
    expect(events.length, 2);
    expect(events.first['type'], 'start');
  });

  test('deleteAll은 모든 주행 파일을 지운다', () async {
    await storage.appendEvent('3', {'type': 'start'});
    await storage.deleteAll();
    expect(await dir.exists(), isFalse);
    expect(await storage.unfinishedIds(), isEmpty);
  });
}
