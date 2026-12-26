import 'dart:convert';
import 'dart:io';

/// 주행 기록을 파일 한 개(JSON Lines)로 저장한다.
///
/// - 주행 중에는 이벤트를 한 줄씩 바로 추가 저장한다. 앱이 강제 종료되어도 저장된 줄은 남는다.
/// - 'end' 이벤트가 있어야 완료된 주행이다. 'end'가 없으면 미완료 주행으로 보고 복구 화면에 띄운다.
class RideStorage {
  RideStorage(this.dir);

  final Directory dir;

  Future<void> ensureDir() async {
    if (!await dir.exists()) {
      await dir.create(recursive: true);
    }
  }

  String newRideId() => DateTime.now().millisecondsSinceEpoch.toString();

  File fileFor(String id) => File('${dir.path}/ride_$id.jsonl');

  Future<void> appendEvent(String id, Map<String, dynamic> event) async {
    await ensureDir();
    await fileFor(id).writeAsString(
      '${jsonEncode(event)}\n',
      mode: FileMode.append,
      flush: true,
    );
  }

  Future<List<Map<String, dynamic>>> readEvents(String id) async {
    final f = fileFor(id);
    if (!await f.exists()) return <Map<String, dynamic>>[];
    final out = <Map<String, dynamic>>[];
    for (final line in await f.readAsLines()) {
      if (line.trim().isEmpty) continue;
      try {
        out.add(jsonDecode(line) as Map<String, dynamic>);
      } catch (_) {
        // 강제 종료로 마지막 줄이 잘렸을 수 있다. 깨진 줄만 건너뛴다.
      }
    }
    return out;
  }

  Future<bool> isFinished(String id) async {
    final events = await readEvents(id);
    return events.any((e) => e['type'] == 'end');
  }

  Future<List<String>> _allIds() async {
    if (!await dir.exists()) return <String>[];
    final ids = <String>[];
    await for (final entity in dir.list()) {
      final name = entity.uri.pathSegments.where((s) => s.isNotEmpty).last;
      if (name.startsWith('ride_') && name.endsWith('.jsonl')) {
        ids.add(name.substring(5, name.length - 6));
      }
    }
    ids.sort();
    return ids;
  }

  Future<List<String>> unfinishedIds() async {
    final out = <String>[];
    for (final id in await _allIds()) {
      if (!await isFinished(id)) out.add(id);
    }
    return out;
  }

  Future<List<String>> finishedIds() async {
    final out = <String>[];
    for (final id in await _allIds()) {
      if (await isFinished(id)) out.add(id);
    }
    return out;
  }

  Future<void> deleteAll() async {
    if (await dir.exists()) {
      await dir.delete(recursive: true);
    }
  }
}
