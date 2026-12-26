import 'dart:io';

import 'package:path_provider/path_provider.dart';

import 'consent_store.dart';
import 'emergency_contacts.dart';
import 'ride_storage.dart';

/// 앱 전체에서 쓰는 저장소 묶음.
class AppServices {
  AppServices({
    required this.consent,
    required this.contacts,
    required this.rides,
  });

  final ConsentStore consent;
  final EmergencyContactStore contacts;
  final RideStorage rides;

  static Future<AppServices> create() async {
    final docs = await getApplicationDocumentsDirectory();
    return AppServices(
      consent: ConsentStore(),
      contacts: EmergencyContactStore(),
      rides: RideStorage(Directory('${docs.path}/rides')),
    );
  }
}
