import 'package:flutter/material.dart';

import '../../core/consent.dart';
import '../../core/ride_stats.dart';
import '../../core/services.dart';
import '../contacts/contacts_screen.dart';
import '../ride/ride_recorder.dart';
import '../ride/ride_screen.dart';
import '../settings/settings_screen.dart';

class _HomeData {
  _HomeData({required this.unfinished, required this.finished, required this.consent});
  final List<String> unfinished;
  final List<_RideSummary> finished;
  final ConsentRecord? consent;
}

class _RideSummary {
  _RideSummary(this.id, this.stats);
  final String id;
  final RideStats stats;
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.services, required this.onReset});

  final AppServices services;

  /// 데이터 삭제나 동의 철회 후 앱 처음 화면으로 돌아가기 위한 콜백
  final VoidCallback onReset;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late Future<_HomeData> _data;

  @override
  void initState() {
    super.initState();
    _data = _load();
  }

  Future<_HomeData> _load() async {
    final rides = widget.services.rides;
    final unfinished = await rides.unfinishedIds();
    final finishedIds = await rides.finishedIds();
    final summaries = <_RideSummary>[];
    for (final id in finishedIds.reversed) {
      final events = await rides.readEvents(id);
      summaries.add(_RideSummary(id, statsFromEvents(events)));
    }
    final consent = await widget.services.consent.load();
    return _HomeData(unfinished: unfinished, finished: summaries, consent: consent);
  }

  void _reload() {
    setState(() {
      _data = _load();
    });
  }

  Future<void> _startRide() async {
    final consent = await widget.services.consent.load();
    if (!mounted) return;
    if (consent == null || !consent.canUseApp) {
      _snack('동의 정보가 없습니다. 설정에서 동의를 확인해 주세요.');
      return;
    }
    final recorder = RideRecorder(storage: widget.services.rides, consent: consent);
    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => RideScreen(recorder: recorder, contacts: widget.services.contacts),
      ),
    );
    _reload();
  }

  Future<void> _completeUnfinished(String id) async {
    await widget.services.rides.appendEvent(id, {
      'type': 'end',
      't': DateTime.now().toIso8601String(),
      'recovered': true,
    });
    _reload();
  }

  void _snack(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  String _dateLabel(String id) {
    final dt = DateTime.fromMillisecondsSinceEpoch(int.tryParse(id) ?? 0);
    return '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')} '
        '${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('라이딩 기록'),
        actions: [
          IconButton(
            tooltip: '긴급 연락처',
            icon: const Icon(Icons.contacts),
            onPressed: () async {
              await Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => ContactsScreen(store: widget.services.contacts)),
              );
            },
          ),
          IconButton(
            tooltip: '설정',
            icon: const Icon(Icons.settings),
            onPressed: () async {
              await Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => SettingsScreen(services: widget.services, onReset: widget.onReset),
                ),
              );
              _reload();
            },
          ),
        ],
      ),
      body: FutureBuilder<_HomeData>(
        future: _data,
        builder: (context, snapshot) {
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final data = snapshot.data!;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              for (final id in data.unfinished)
                Card(
                  color: Colors.amber.shade100,
                  child: ListTile(
                    title: const Text('끝나지 않은 주행 기록이 있습니다'),
                    subtitle: Text(_dateLabel(id)),
                    trailing: TextButton(
                      onPressed: () => _completeUnfinished(id),
                      child: const Text('완료로 저장'),
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              FilledButton.icon(
                onPressed: _startRide,
                icon: const Icon(Icons.directions_bike),
                label: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 12),
                  child: Text('주행 시작'),
                ),
              ),
              const SizedBox(height: 24),
              Text('완료된 주행', style: Theme.of(context).textTheme.titleMedium),
              if (data.finished.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 16),
                  child: Text('아직 완료된 주행이 없습니다.'),
                ),
              for (final r in data.finished)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.route),
                  title: Text(_dateLabel(r.id)),
                  subtitle: Text(
                    '${(r.stats.distanceM / 1000).toStringAsFixed(2)} km · '
                    '평균 ${r.stats.averageKmh.toStringAsFixed(1)} km/h',
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
