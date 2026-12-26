import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/emergency_contacts.dart';
import '../../core/ride_stats.dart';
import '../../core/sos.dart';
import 'ride_recorder.dart';

class RideScreen extends StatefulWidget {
  const RideScreen({super.key, required this.recorder, required this.contacts});

  final RideRecorder recorder;
  final EmergencyContactStore contacts;

  @override
  State<RideScreen> createState() => _RideScreenState();
}

class _RideScreenState extends State<RideScreen> with SingleTickerProviderStateMixin {
  late final AnimationController _sos;
  Timer? _ticker;
  DateTime? _startedAt;
  Duration _elapsed = Duration.zero;
  String? _error;
  bool _started = false;

  @override
  void initState() {
    super.initState();
    _sos = AnimationController(vsync: this, duration: const Duration(seconds: 3))
      ..addStatusListener((status) {
        if (status == AnimationStatus.completed) {
          _sos.reset();
          _triggerSos();
        }
      });
    _start();
  }

  Future<void> _start() async {
    try {
      await widget.recorder.start();
      _startedAt = DateTime.now();
      _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
        final started = _startedAt;
        if (!mounted || started == null) return;
        setState(() => _elapsed = DateTime.now().difference(started));
      });
      if (mounted) setState(() => _started = true);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _finish() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('도착 완료'),
        content: const Text('주행 기록을 완료로 저장합니다. 이후에는 이 기록에 추가 기록이 들어가지 않습니다.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('취소')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('완료')),
        ],
      ),
    );
    if (ok != true) return;
    _ticker?.cancel();
    await widget.recorder.finish();
    if (mounted) Navigator.pop(context);
  }

  Future<void> _triggerSos() async {
    Position? pos;
    try {
      pos = await Geolocator.getLastKnownPosition() ?? await Geolocator.getCurrentPosition();
    } catch (_) {
      pos = null;
    }
    if (!mounted) return;

    if (pos == null) {
      _showEmergencyNumbers('위치를 가져오지 못했습니다.');
      return;
    }

    final body = buildSosText(lat: pos.latitude, lng: pos.longitude);
    final contacts = await widget.contacts.load();
    if (!mounted) return;

    if (contacts.isEmpty) {
      _showEmergencyNumbers('긴급 연락처가 없습니다.');
      return;
    }

    showModalBottomSheet<void>(
      context: context,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(
              title: Text('문자 작성 화면 열기'),
              subtitle: Text('문자는 자동으로 보내지지 않습니다. 문자 앱에서 직접 보내 주세요.'),
            ),
            for (final c in contacts)
              ListTile(
                leading: const Icon(Icons.sms),
                title: Text(c.name),
                subtitle: Text(c.phone),
                onTap: () async {
                  Navigator.pop(context);
                  try {
                    await launchUrl(smsUri(c.phone, body), mode: LaunchMode.externalApplication);
                  } catch (_) {
                    if (mounted) _showEmergencyNumbers('문자 앱을 열 수 없습니다.');
                  }
                },
              ),
          ],
        ),
      ),
    );
  }

  void _showEmergencyNumbers(String reason) {
    showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('직접 전화하세요'),
        content: Text('$reason\n\n긴급한 상황이면 119 또는 112에 바로 전화하세요.'),
        actions: [
          TextButton(
            onPressed: () => launchUrl(Uri.parse('tel:119')),
            child: const Text('119'),
          ),
          TextButton(
            onPressed: () => launchUrl(Uri.parse('tel:112')),
            child: const Text('112'),
          ),
          TextButton(onPressed: () => Navigator.pop(context), child: const Text('닫기')),
        ],
      ),
    );
  }

  String _fmt(Duration d) {
    final h = d.inHours;
    final m = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final s = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return h > 0 ? '$h:$m:$s' : '$m:$s';
  }

  @override
  void dispose() {
    _ticker?.cancel();
    _sos.dispose();
    // 'end'를 쓰지 않고 분리한다. 기록은 미완료로 남아 다음 실행 때 복구할 수 있다.
    if (widget.recorder.isRecording) {
      unawaited(widget.recorder.detach());
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(
        appBar: AppBar(title: const Text('주행 기록')),
        body: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(_error!),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: const Text('주행 기록 중')),
      body: !_started
          ? const Center(child: CircularProgressIndicator())
          : Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  ValueListenableBuilder<bool>(
                    valueListenable: widget.recorder.backgroundAllowed,
                    builder: (context, allowed, _) => allowed
                        ? const SizedBox.shrink()
                        : const Card(
                            child: Padding(
                              padding: EdgeInsets.all(12),
                              child: Text(
                                '위치 권한이 "사용 중"으로만 허용되어 있습니다. '
                                '화면을 끄면 기록이 끊길 수 있습니다. 설정에서 "항상 허용"을 선택해 주세요.',
                              ),
                            ),
                          ),
                  ),
                  const SizedBox(height: 16),
                  ValueListenableBuilder<RideStats>(
                    valueListenable: widget.recorder.stats,
                    builder: (context, stats, _) => Column(
                      children: [
                        Text(
                          '${(stats.distanceM / 1000).toStringAsFixed(2)} km',
                          style: Theme.of(context).textTheme.displayLarge,
                        ),
                        Text('시간 ${_fmt(_elapsed)}', style: Theme.of(context).textTheme.headlineSmall),
                        Text(
                          '평균 ${stats.averageKmh.toStringAsFixed(1)} km/h',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                      ],
                    ),
                  ),
                  const Spacer(),
                  GestureDetector(
                    onLongPressStart: (_) => _sos.forward(from: 0),
                    onLongPressEnd: (_) {
                      if (_sos.status != AnimationStatus.completed) _sos.reset();
                    },
                    child: AnimatedBuilder(
                      animation: _sos,
                      builder: (context, _) => Column(
                        children: [
                          LinearProgressIndicator(value: _sos.value, color: Colors.red),
                          const SizedBox(height: 8),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(20),
                            decoration: BoxDecoration(
                              color: Colors.red.shade700,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: const Text(
                              'SOS (3초 길게 누르기)',
                              textAlign: TextAlign.center,
                              style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.bold),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: _finish,
                      child: const Text('도착 완료'),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
