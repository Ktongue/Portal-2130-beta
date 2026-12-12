# Club 1130 · 베타 웹

사내 롤 동호회 내전 매칭·랭킹 보드입니다. 기존 `portal-1130-beta` 미니앱을 웹에 그대로 올린 버전으로, 구글 시트 `Portal 1130`과
실시간으로 연결하면 참가 신청·용병·일정·MVP 표가 모든 참여자 화면에 함께 저장됩니다.

- 웹 주소: https://ktongue.github.io/Portal-2130-beta/
- `index.html`은 이미 배포된 Apps Script 웹앱 주소를 기본값으로 가지고 있어, 주소만 열면 바로 `LIVE`(시트 실시간 연동)로 뜨고 30초마다 시트와 맞춥니다.
- 시트 연동 없이도 내장 데이터 + 브라우저 저장소로 바로 동작합니다(`?api=off` 로 접속하면 데모 모드, 상단 `DEMO` 배지).
- **카카오 로그인**: 헤더의 `카카오로 1초 로그인` 을 누르면 카카오 계정으로 로그인하고, 처음 한 번만 시트 `명단` 의 본인 이름과 연결하면 이후에는 `오늘 참가 신청`·`MVP 투표` 가 원클릭이 됩니다. (아래 「카카오 로그인」)

## 시트 실시간 연동 (3단계)

1. 구글 시트 `Portal 1130` → **확장 프로그램 → Apps Script** 를 엽니다.
2. 이 저장소의 [`Code.gs`](Code.gs) 내용을 전부 붙여넣고 저장(Ctrl+S)합니다.
   - 시트 편집기에서 `setupBetaSheets` 를 한 번 실행하면 `베타_설정`, `베타_신청`, `베타_MVP`, `베타_계정` 탭이 자동으로 만들어집니다(첫 접속 때도 자동 생성).
   - 이미 배포한 웹앱이 있다면 **배포 → 배포 관리 → 연필(수정) → 버전 `새 버전` → 배포** 로 올립니다(새 배포를 만들면 `…/exec` 주소가 바뀌어 페이지 연결이 깨집니다).
3. **배포 → 새 배포 → 웹 앱**, 실행 계정 `나`, 액세스 `모든 사용자` 로 배포하고 나온 `…/exec` 주소를
   페이지 주소 뒤에 붙입니다.

```
https://ktongue.github.io/Portal-2130-beta/?api=https://script.google.com/macros/s/XXXX/exec
```

한 번 붙이면 그 브라우저에 저장되어 다음부터는 주소만 열면 자동 연동됩니다.
연동을 끄려면 `?api=off` 로 한 번 접속하면 됩니다.

## 시트 탭

| 탭 | 읽기/쓰기 | 내용 |
| --- | --- | --- |
| `명단` | 읽기 | 이름·라이엇ID·Tier·MBTI·주 챔피언·주 포지션 |
| `행복롤랭크` | 읽기 | 총 경기수·승·패·point·내전 KDA·죽돌이 지수 |
| `포지션별승률` | 읽기 | 포지션별 승률(팀 밸런스 계산에 사용) |
| `일정확인` | 읽기 | 참고용으로 함께 내려줌 |
| `베타_설정` | 쓰기 | 다음 내전 날짜·시간 |
| `베타_신청` | 쓰기 | 참가·대기·용병 명단 |
| `베타_MVP` | 쓰기 | 날짜별 MVP 투표와 한 줄 코멘트 |
| `베타_계정` | 쓰기 | 카카오ID · 카카오닉네임 · 회원이름 · 소속 · 연결시각 (카카오 로그인 ↔ 명단 이름) |

## 카카오 로그인

카카오 JavaScript 키(`index.html` 의 `KAKAO_JS_KEY`)만으로 동작합니다. 서버·REST 키·client_secret 이 필요 없습니다.

1. `카카오로 1초 로그인` → `https://kauth.kakao.com/oauth/authorize?client_id=<JS키>&redirect_uri=<등록 주소>&response_type=code&scope=profile_nickname`
   - `redirect_uri` 는 **`KAKAO_REDIRECT_FIXED` = `https://ktongue.github.io/Portal-2130-beta/` 고정값**입니다. 카톡방 공유 링크가 대소문자(`portal-2130-beta`)·`/index.html`·끝 슬래시 없음 등으로 조금 달라도 항상 이 주소로 왕복해 `KOE006`(등록되지 않은 redirect_uri)을 막습니다. 로컬(localhost 등)에서 열 때만 열린 주소를 그대로 씁니다.
2. 카카오가 `?code=…` 를 붙여 이 페이지로 돌려보내면, 브라우저가 `https://kauth.kakao.com/oauth/token` 에 `grant_type=authorization_code` + `client_id` + `redirect_uri` + `code` 로 토큰을 받습니다(kauth 가 CORS 를 열어 두고, client_secret 은 앱 기본값이 '사용 안 함'이라 없이 동작).
3. `https://kapi.kakao.com/v2/user/me` 로 카카오ID·닉네임을 받아 `localStorage` 에 보관 → 재방문 시 자동 로그인 유지(헤더에서 로그아웃).
4. 처음 한 번, 카카오 닉네임이 `명단` 의 이름과 같으면 그 이름을 추천하고, 아니면 명단에서 본인 이름을 고르거나 「신규 참가자로 등록」할 수 있습니다. 연결은 `베타_계정` 에 저장되어 **다른 기기에서 같은 카카오 계정으로 로그인해도 자동 복원**됩니다.

카카오 디벨로퍼스 앱 설정(한 번만): **플랫폼 → Web** 에 `https://ktongue.github.io`, **카카오 로그인 → Redirect URI** 에 `https://ktongue.github.io/Portal-2130-beta/`, **동의항목** 에 닉네임.

> 비로그인 방문자도 랭킹·일정·참가 현황은 그대로 볼 수 있고, 명단에서 이름을 눌러 참가를 남길 수도 있습니다(로그인은 「내 이름으로 원클릭」을 위한 것).
