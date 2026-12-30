# 강동구 자전거 교차로 안내 프로토타입 (서버)

PRD: 자전거 주행 중 교차로 방향 안내 (공공데이터 + OSM, 서버 계산)

## 구성
- `engine.py`: OSM 그래프로 경로 계산, 교차로 방향 판정, 음성/화살표 안내 생성
- `server.py`: FastAPI 서버 (경로, 예상 속도, 주행 기록 저장, 구간 평가, 기록 삭제)
- `db.py`: SQLite 저장소 (나중에 PostgreSQL + PostGIS로 옮길 수 있는 구조)
- `test_api.py`: 기본 동작 점검

## 실행
```
cd /home/claude/work/bike_nav
python3 test_api.py                       # 점검
python3 -m uvicorn server:app --port 8000 # 서버
```
환경 변수: `BIKE_PBF` (강동구 OSM 추출본), `BIKE_DB` (SQLite 파일)

## API
| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | /health | 상태 확인 |
| POST | /route | 시작·끝 좌표 → 경로, 안내 목록 (음성 150m/50m, 화살표 50m 전) |
| GET | /users/me/expected-speed | 최근 5회 평균 속도 (기록 없으면 15km/h) |
| POST | /rides | 주행 기록 저장 (헤더 `X-Consent: yes` 필요, 동의 없으면 403) |
| POST | /ratings | 구간 평가 저장 (좋음/보통/불편, 다음 경로 반영은 2차) |
| DELETE | /rides/{id} | 본인 주행 기록 삭제 |

헤더 `X-User-Id`는 모든 사용자 요청에 필요합니다.

## 안내 규칙 (PRD 반영)
- 음성: 150m 전 "{거리}m 앞 {방향}", 50m 전 "곧 {방향}", 도착 "목적지에 도착했어요"
- 화살표: 교차로 50m 전부터 표시
- 30m 이내 회전은 하나로 묶고 첫 방향만 사용
- 출발 직후 150m 안의 회전은 첫 번째만 음성, 나머지는 화살표만
- 거리는 10m 단위로 반올림

## 아직 검증하지 않은 것
- 실제 GPS 기록으로 30m / 5초 재탐색 기준과 안내 타이밍 확인 (실주행 GPX 필요)
- 15km/h 기본 속도의 적정성
- 공공데이터 자전거도로 속성 결합 (현재 서버는 OSM 그래프만 사용)
