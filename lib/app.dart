import 'package:flutter/material.dart';

import 'core/consent.dart';
import 'core/services.dart';
import 'features/consent/consent_screen.dart';
import 'features/home/home_screen.dart';

class BikeSafetyApp extends StatelessWidget {
  const BikeSafetyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '라이딩 기록',
      theme: ThemeData(colorSchemeSeed: Colors.teal, useMaterial3: true),
      home: const RootGate(),
    );
  }
}

/// 앱 시작 시 동의 상태를 확인해서 동의 화면 또는 홈 화면을 보여준다.
class RootGate extends StatefulWidget {
  const RootGate({super.key});

  @override
  State<RootGate> createState() => _RootGateState();
}

class _RootGateState extends State<RootGate> {
  late Future<_Boot> _boot;

  @override
  void initState() {
    super.initState();
    _boot = _load();
  }

  Future<_Boot> _load() async {
    final services = await AppServices.create();
    final consent = await services.consent.load();
    return _Boot(services, consent);
  }

  void _reload() {
    setState(() {
      _boot = _load();
    });
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<_Boot>(
      future: _boot,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Scaffold(body: Center(child: Text('초기화 오류: ${snapshot.error}')));
        }
        if (!snapshot.hasData) {
          return const Scaffold(body: Center(child: CircularProgressIndicator()));
        }
        final boot = snapshot.data!;
        final consent = boot.consent;
        if (consent == null || !consent.canUseApp) {
          return ConsentScreen(
            store: boot.services.consent,
            isUpdate: consent != null,
            onDone: _reload,
          );
        }
        return HomeScreen(services: boot.services, onReset: _reload);
      },
    );
  }
}

class _Boot {
  _Boot(this.services, this.consent);
  final AppServices services;
  final ConsentRecord? consent;
}
