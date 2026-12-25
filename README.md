# 라이딩 기록 (MVP 초안)

자전거 주행 기록과 긴급 SOS를 담은 Flutter 앱의 초기 코드입니다.

## 현재 상태 (중요)

- **코드는 작성했지만 아직 빌드하거나 테스트하지 않았습니다.**
  작성 환경에 Flutter SDK가 없었고, Flutter 저장소와 pub.dev에 접근할 수 없었습니다.
- 첫 실행 전에 아래 "실행 방법"의 순서대로 `flutter create`로 플랫폼 폴더를 만들고, 권한 설정을 추가한 뒤 `flutter test`를 돌려야 합니다.
- `pubspec.yaml`의 패키지 버전은 확인하지 않은 값입니다. 빌드 오류가 나면 pub.dev에서 최신 호환 버전을 확인하세요.
- 법률 문구(약관, 방침, 위치정보 안내)는 **모두 자리표시자**입니다. 변호사 검토 전에는 출시하면 안 됩니다.

## 구현된 기능

| 기능 | 위치 | 상태 |
|---|---|---|
| 동의 화면 (필수/선택 구분, 정책 버전 관리) | `lib/features/consent` | 구현 |
| 동의 변경 이력 저장 (증빙용) | `lib/core/consent_store.dart` | 구현 |
| 주행 기록 (GPS, 이벤트마다 파일 저장) | `lib/features/ride`, `lib/core/ride_storage.dart` | 구현, 실기기 검증 필요 |
| 미완료 주행 복구 (강제 종료 대비) | `lib/features/home` | 구현 |
| 거리·시간·평균 속도 계산 | `lib/core/ride_stats.dart` | 구현, 테스트 있음 |
| SOS (3초 길게 누르기, 문자 작성 화면 열기) | `lib/features/ride/ride_screen.dart`, `lib/core/sos.dart` | 구현, 실기기 검증 필요 |
| SOS 실패 시 119/112 안내 | `ride_screen.dart` | 구현 |
| 긴급 연락처 (기기 안에만 저장, 최대 5명) | `lib/core/emergency_contacts.dart` | 구현 |
| 센서(가속도·자이로) 수집 | `lib/features/ride/ride_recorder.dart` | 동의 기반으로만 동작, 1초 간격 저장 |
| 설정: 선택 동의 변경, 전체 데이터 삭제 | `lib/features/settings` | 구현 |

## 구현하지 않은 것 (의도적으로 뺌)

- 길찾기, 턴바이턴 안내, 추측 화살표 (외부 지도 앱 또는 2단계 이후)
- 사고다발 구간 알림 (공공데이터 전처리 후 2단계)
- 도착 후 기록 공유 (동의 항목만 있고 실제 공유 기능은 미구현)
- 커뮤니티, 보험, 대여, AI 기능
- 센서 기반 사고 감지 (데이터만 수집, 판단 로직 없음)

## 실행 방법

1. Flutter SDK를 설치합니다 (stable 채널).
2. 이 폴더에서 플랫폼 폴더를 만듭니다. 기존 `lib`와 `pubspec.yaml`은 유지됩니다. 혹시 덮어써졌다면 git에서 되돌리세요.
   ```
   flutter create --project-name bike_safety_app --platforms=android,ios .
   ```
3. 패키지를 받습니다.
   ```
   flutter pub get
   ```
4. 테스트를 실행합니다. 이 단계에서 컴파일 오류가 나면 API 버전 차이일 가능성이 큽니다 (아래 "확인 필요한 API").
   ```
   flutter test
   ```
5. 실기기에서 실행합니다. 에뮬레이터는 GPS와 센서가 실제와 달라서 주행 테스트에 부적합합니다.
   ```
   flutter run
   ```

## 권한 설정 (flutter create 후 직접 추가)

### Android (`android/app/src/main/AndroidManifest.xml`, `<manifest>` 안)
```xml
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_LOCATION" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.WAKE_LOCK" />
```
Google Play는 `ACCESS_BACKGROUND_LOCATION`에 대해 권한 선언 양식과 시연 영상을 요구합니다. 출시 전에 준비해야 합니다.

### iOS (`ios/Runner/Info.plist`)
```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>주행 중 경로를 기록하고 SOS 때 현재 위치를 전달하기 위해 위치를 사용합니다.</string>
<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>화면을 꺼도 주행 기록이 끊기지 않도록 백그라운드에서 위치를 사용합니다.</string>
<key>UIBackgroundModes</key>
<array>
  <string>location</string>
</array>
```
iOS 심사는 백그라운드 위치의 필요성을 명확히 요구합니다. 설명 문구는 실제 기능과 맞아야 합니다.

## 확인 필요한 API (작성 시 추정한 부분)

이 코드는 아래 패키지의 API를 기억에 의존해서 작성했습니다. 컴파일 오류가 나면 해당 패키지 문서를 먼저 보세요.

- `geolocator`: `AndroidSettings`, `AppleSettings`, `ForegroundNotificationConfig`의 인자 이름과 버전별 차이
- `sensors_plus`: `accelerometerEventStream()`, `gyroscopeEventStream()`의 인자 (`samplingPeriod` 등)
- `url_launcher`: `launchUrl`, `LaunchMode.externalApplication`
- `shared_preferences`, `path_provider`: 일반적 사용이라 위험은 낮음

## 법률·정책상 결정이 필요한 것 (출시 전 필수)

| 항목 | 현재 코드의 임시 동작 | 결정 필요 |
|---|---|---|
| 위치기반서비스 신고 여부 | 신고 확인 없이 동작 | 신고 대상인지 변호사 확인 |
| 가입 연령 | 14세 이상 체크박스 | 생년월일 입력 방식으로 바꿀지 |
| 위치 데이터 보관 기간 | 기기에 무기한 보관 | 기간과 자동 삭제 여부 |
| 데이터 삭제 시 동의 이력 | 함께 삭제 | 증빙용 이력을 남길지 |
| 면책 문구 | 자리표시자 | 법률 검토 후 확정 |
| 정책 문서 버전 | `draft-2026.1` | 정식 문서 확정 시 버전 갱신 |
| 긴급 연락처 본인 확인 | 체크박스 | 본인 동의를 어떻게 입증할지 |

## 개발 메모

- 주행 기록은 **주행 중 계속 파일에 저장**합니다. 도착 완료 전에 앱이 꺼져도 기록은 남고, 다음 실행 때 "완료로 저장"할 수 있습니다.
- SOS 문자는 **자동으로 보내지지 않습니다.** 문자 작성 화면을 열고 사용자가 직접 보내는 방식입니다. iOS와 Android의 실제 동작 차이를 실기기에서 확인해야 합니다.
- 센서 데이터는 동의한 경우에만 수집하며, 기기 안에만 저장합니다.
- `lib/core`의 순수 로직(동의, 저장, 통계, SOS 문구)은 테스트가 있습니다. 화면과 플랫폼 연동은 테스트가 없습니다.
