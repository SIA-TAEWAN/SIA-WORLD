# HAPPY WORLD 배경음 (BGM)

Pixabay Music(https://pixabay.com/music/)에서 받은 MP3를 게임 폴더에 넣으세요. 곡은 주인이 직접 받아요 (코드로 내려받지 않아요).
폴더 이름은 `games/` 아래 게임 폴더 이름과 같아요 (시아레이스 → `running`).

- `main.mp3`: 메인 플레이
- `boss.mp3`: 보스·긴장 장면 (없어도 됨 — 없으면 `main.mp3` 가 나와요)
- `common/`: 로비 `main.mp3`, 승리 `win.mp3`, 패배 `lose.mp3`

| 폴더 | 게임 | 메인 검색어 | 보스 검색어 |
|---|---|---|---|
| common | 로비·승리·패배 공용 | lofi chill instrumental | victory fanfare instrumental / game over jingle instrumental |
| tank | 시아탱크 | upbeat battle game instrumental | epic war drums instrumental |
| matgo | 시아맞고 (로비에서 숨김 · 별도 페이지 `cards/`) | korean traditional instrumental | asian tension instrumental |
| gostop | 시아고스톱 (맞고 곡을 같이 튼다: `matgo/` 폴더. 여기에 넣은 곡은 쓰지 않는다) | - | - |
| casino | 시아카지노 (로비에서 숨김 · 별도 페이지 `cards/`) | casino jazz instrumental | suspense jazz instrumental |
| running | 시아레이스 | running upbeat instrumental | race intense instrumental |
| volleyball | 시아배구 | sports upbeat instrumental | final match intense instrumental |
| survival | 시아서바이벌 | dark survival ambient instrumental | horror chase instrumental |
| defense | 시아디펜스 | asian fantasy battle instrumental | oriental epic boss instrumental |
| village | 시아마을 | cozy village instrumental | (없음) |
| charge | 시아돌격대 | energetic electronic game instrumental | hype edm instrumental |
| finger | 시아핑거 | quirky fun game instrumental | arcade battle instrumental |
| twelve | 시아열두길 | fantasy adventure orchestral instrumental | epic boss fight instrumental |
| tower | 시아의탑 | pixel adventure instrumental | 8bit dungeon instrumental |
| pang | 시아팡팡 | cute happy game instrumental | fast puzzle instrumental |
| card | 시아카드배틀 | asian fantasy card game instrumental | dark oriental boss battle instrumental |
| ace | 시아에이스 | upbeat arcade shooter instrumental | epic boss battle shooter instrumental |
| block | 시아블록 | relaxing puzzle game instrumental | upbeat puzzle challenge instrumental |
| swipe | 시아스와이프 | cute relaxing puzzle instrumental | upbeat happy puzzle instrumental |
| fruit | 시아과일 | cute puzzle instrumental | kawaii bouncy instrumental |
| nyang | 시아집사 | cozy cute cat lofi instrumental | calm night lullaby piano instrumental |
| box | 시아상자 | cozy thinking puzzle instrumental | tense puzzle mystery instrumental |
| traffic | 시아트래픽 | cheerful cartoon town traffic instrumental | tense ticking puzzle instrumental |
| hive | 시아벌집 | playful asian strategy puzzle instrumental | tense taiko battle strategy instrumental |
| bls | 시아블럭스와이프 | cute bouncy casual puzzle instrumental | playful quirky challenge puzzle instrumental |
| walk | 시아산책 | happy chiptune platformer instrumental | upbeat fast chiptune instrumental |
| bubble | 시아보글 | cute bouncy arcade chiptune instrumental | intense chiptune boss battle instrumental |
| war | 시아대전 | marching drum strategy instrumental | epic battle drums instrumental |
| dungeon | 시아던전 | medieval fantasy adventure instrumental | epic dark fantasy boss battle instrumental |
| yokai | 시아요괴행 | spooky japanese folk night adventure instrumental | intense taiko yokai boss battle instrumental |
| dodge | 시아피구 | korean sports anime rock instrumental | intense final battle rock instrumental |
| openvillage | 오픈빌리지 | cheerful town building city builder instrumental | (없음) |
| wall | 시아벽바둑 | calm thinking board game instrumental | tense strategy countdown instrumental |
| knights | 엘리멘탈 나이츠 | (게임 안에 음악이 들어 있음) | (없음) |
| castle | 캐슬이스케이프 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| photo | 타임 픽쳐 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| overtime | 워크 오버타임 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| nighttrain | 심야 열차 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| dollhouse | 인형의 집 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| dreammart | 꿈속 편의점 (방탈출) | (게임 안에 음악이 들어 있음) | (없음) |
| christmas | 크리스마스의꿈 (미연시) | (게임 안에 음악이 들어 있음) | (없음) |
| valentine | 발렌타인데이 (미연시) | (음악 없음 · 소리는 게임이 만든다) | (없음) |
| idle | 엘리멘탈 나이츠 키우기 | (원작 엘리멘탈 나이츠의 필드 곡) | (원작의 보스 곡) |
| hduel | 엘리멘탈 듀얼 | (원작 엘리멘탈 나이츠의 필드 곡, idle 과 같은 파일) | (원작의 보스 곡, idle 과 같은 파일) |
| hsummon | 엘리멘탈 소환사 | (이 게임 전용 곡 · Scenario 음악 생성으로 만든 밝은 판타지 곡, 70초 반복) | (전용 보스 곡, 64초 반복) |
| ace3d | 해피에이스 3D | 90s fighter jet rock synth instrumental | epic orchestral dogfight boss battle instrumental |
| ebell | 엘리멘탈 나이츠: 멈춘 종 | (이 게임 전용 곡 · Scenario 음악 생성으로 만든 밝은 축제 마을 곡, 67초 반복. 곡이 다섯 더 있다: 하위 폴더 `past/` · `future/` · `still/` · `last/` · `end/` 의 `main.mp3` (100년 전 · 재의 시대 · 멈춘 곳 · 마지막 보스 · 엔딩) — 게임이 `playBgm('ebell/past')` 처럼 부른다) | (전용 보스 곡, 70초 반복) |
| edungeon | 엘리멘탈 나이츠: 원소의 심연 | (이 게임 전용 곡 · Scenario 음악 생성으로 만든 어두운 던전 곡, 69초 반복. 지역 곡은 하위 폴더 `fire/` · `water/` · `wind/` · `earth/` · `dark/` 의 `main.mp3`, 50~63초 반복 — 게임이 `playBgm('edungeon/fire')` 처럼 부른다) | (전용 보스 곡, 58초 반복) |
| siege | 시아공성전 | asian fantasy march battle instrumental | epic taiko war drums instrumental |

새 게임을 추가하면 이 표에 한 줄을 추가하고 폴더를 만들어 주세요 (`| <폴더> |` 로 시작하는 줄 — `scripts/check-games.mjs` 가 폴더와 이 줄을 확인해요). 순서와 안내 문구는 `docs/new-game.md` 5장.
검색어는 모두 `instrumental` 로 끝나요.
