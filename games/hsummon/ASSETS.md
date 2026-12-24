# 해피소환사 그림 · 소리

기사 · 보스 · 몬스터 1단계 · 배경 · 이펙트 · 글꼴 · 소리는 빌드 때 다른 패키지에서 가져온다 — 복사하지 않는다 (`src/battle/looks.ts`). 이 게임에만 있는 그림 (몬스터 2 · 3단계, 천공의 성 몬스터 3종, 아이콘, 키 그림) 은 `public/art` 에 있다.

| 무엇 | 어디서 |
| --- | --- |
| 기사 10 · 보스 10 (단계별 그림, 4단계 각성, 뼈대) | `games/hduel/public/art/units`, `games/hduel/src/board/looks.ts`, `games/idle/public/art/rigs` |
| 몬스터 18 의 1단계 (기본 · 치는 모습 · 맞는 모습) | `games/idle/public/art/mobs` |
| 몬스터 18 의 2 · 3단계 36장, 천공의 성 3종 1 · 2 · 3단계 9장 | `public/art/units/<id>_<단계>.webp` (높이 256px, 오른쪽을 보는 전신, 투명 배경) |
| 아이콘 35 · 키 그림 · 장비 뽑기 배너 · 상점 / 더보기 머리 그림 | `public/art/ui/<이름>.webp` (128px · 키 그림은 720×1080 · 배너 `gbanner` 720×480 · 머리 그림 `hd_shop` · `hd_more` 960×320) — `looks.ts` 의 `UI`, `core.ts` 의 `icon()` 이 먼저 찾는다. 키 그림만은 `KEY_PIC` (public 주소 그대로 — 불러오는 화면이 먼저 받는다) |
| 전투 배경 | 지역 1 … 6: `games/idle/public/art/fields/<n>_{far,ground}.webp` · 천공의 성 · 탑: `games/hduel/public/art/fields/tower.webp` · 일일 던전: `games/idle/public/art/fields/dg_{0,1,2}.webp` |
| 이펙트 · 그 밖의 아이콘 · 장비 · 글꼴 (틀은 그림이 아니라 `src/style.css` 의 CSS — 크림 테마) | `games/idle/public/art/{fx,icons,items}`, `games/idle/public/fonts`, 새 원소 아이콘 · 탑 문양은 `games/hduel/public/art/icons` |
| 효과음 | `games/idle/public/sfx` |
| 배경음 | `shared/audio/bgm/hsummon/{main,boss}.mp3` (해피듀얼 곡을 복사해 둔 것 — 새 곡으로 바꿔도 된다. 배경음은 주인이 직접 받아 넣는다: `shared/audio/bgm/README.md`) |
| 로비 카드 | `shared/images/card-hsummon.png` (`scripts/make-card.py` — 낮 배경 키 그림의 가운데 띠 + 이름) |

`looks.ts` 는 `public/art/units/<id>_<단계>.webp` 가 있으면 그 단계에 그것을 쓴다. 제 그림을 쓰는 단계에는 치는 · 맞는 모습이 따로 없다 — 대신 `scene.ts` 가 몸짓으로 보여 준다 (칠 때: 움츠렸다 늘어나며 달려들기, 맞을 때: 밀려나며 젖혀지고 하얗게 번쩍 → 붉게).

## 아직 없는 그림 (대신 쓰는 것)

- 몬스터 2 · 3단계와 천공의 성 3종의 치는 · 맞는 모습 (기본 모습 하나를 `scene.ts` 가 늘이고 · 밀고 · 물들여 움직인다 — 90장을 더 그리지 않기로 했다).
- 스토리 대화의 배경은 그 지역의 전투 배경을 크림빛으로 씻어 쓴다 (`pop()` 의 `scene`). 뽑기 연출 전용 그림은 없다 (창 · 카드 연출로 대신한다).
- 역할 · 능력치 · 전투 버튼 (자동 · 배속 · 소리) 은 아이콘으로 보여 준다 (아래 표의 뒤쪽 16개). 기본 공격 · 스킬 버튼의 그림과 체력 · 공격 능력치는 `games/idle` 의 것 (`skills/basic` · `icons/skill` · `icons/stat_vit` · `icons/stat_str`), 근접 역할은 `items/weapon` 을 쓴다.

## 그림 만들기 (Scenario)

새 그림은 크레딧이 든다 — 주인이 정하면 만든다. 원본 1024px PNG 는 저장소에 없다 (한 장 1~2 MB). 아래 asset id 로 Scenario 에서 다시 받아 한 폴더에 `m_<몬스터>_<단계>.png` · `ic_<이름>.png` · `key.png` 로 두고 `py -3 scripts/make-art.py <폴더>` 를 돌린다 (Python + Pillow). 프롬프트 전문은 Scenario 의 각 asset 에 남아 있다.

### Scenario 설정

- 프로젝트 ‘시아월드’ (팀 `team_NW5UT9Qv7gqJR9W7GnqqRoX2`, 프로젝트 `proj_NTX83ZFtxDSV8TvSrCYhdSjT`), 모델 `model_openai-gpt-image-2-5-sunburst`, 1024×1024, quality `medium`, background `transparent` (키 그림만 1024×1536 · `opaque`).
- 값: 참고 그림이 있는 한 장 4 CU (같은 프롬프트로 두 장을 한 번에 뽑으면 7 CU), 참고 그림 없는 아이콘 한 장 3 CU, 키 그림 5 CU. 한 번에 7장까지 돌릴 수 있다.
- 2026-12-24 에 65장을 만들었고 242 CU 를 썼다 (몬스터 45장 180 · 아이콘 19장 57 · 키 그림 5). 같은 날 화면 손질 때 아이콘 16장 (48 CU) 을 더 만들고, 3단계 그림 2장 (불꽃 임프 · 미라, 8 CU) 을 옆모습으로 다시 뽑았다 (앞을 보고 있어서 — 전투에서 뒤집으면 어색했다). 모두 298 CU. 그 뒤 크림 테마 손질 때 키 그림을 낮 배경으로 다시 그리고 (10 CU), 장비 뽑기 배너 · 상점 머리 그림 · 더보기 머리 그림을 두 장씩 뽑아 하나씩 골랐다 (21 CU) — 모두 329 CU.

### 프롬프트 틀

몬스터의 끝은 모두 `full body fully visible, (strict) side view facing right, (standing) idle pose, transparent background, centered, single creature, no text, no ground shadow` (나는 것은 `flying` / `floating`).

- 2단계: `cute 2D game monster, chibi proportions, exact same art style and same colors as the reference image (smooth clean lineart, soft cel shading, bright saturated colors). The same creature as the reference image, evolved one step: noticeably bigger and sturdier, slightly more detailed, with [더한 것]`
- 3단계: `… The same creature as the reference image in its final evolved form: clearly grown up, large and imposing but still cute, [갑옷 · 왕관 등] and [제 원소의 기운] around it as an aura`
- 천공의 성 1단계 (참고 그림은 원작 몬스터 둘, 그림체만): `cute 2D game monster in the exact same art style as the reference monsters (smooth clean lineart, soft cel shading, bright saturated colors, chibi proportions), [모습], … do not draw the reference monsters`. 2 · 3단계의 참고 그림은 그 몬스터의 1단계.
- 아이콘 (참고 그림 없음): `game UI icon, glossy cartoon fantasy style, smooth clean lineart with a dark navy outline, soft cel shading, bright saturated colors: [물건], bold simple silhouette readable at very small size, single object, centered, filling the frame, transparent background, no text, no letters, no frame, no ground shadow`
- 키 그림: 별이 뜬 남보라 밤하늘의 금빛 소환진에서 불 기사 · 킹 슬라임 · 슬라임 · 서리 드래곤이 튀어나오는 세로 그림, 아래 3분의 1은 구름과 하늘의 성 (글자 없음). 지금 쓰는 것은 그것을 낮 하늘로 다시 그린 판.
- 배너 · 머리 그림 (참고 그림은 낮 배경 키 그림 — 그림체 · 빛깔만, `opaque`, 글자 · 사람 없음): 처음에 `… in the exact same art style, palette and lighting as the reference image (cute anime fantasy game art, smooth clean lineart, soft cel shading, bright saturated colors, warm golden daylight, blue sky with cream clouds)` 를 두고 장면을 적는다. 머리 그림은 1536×512 로 뽑고 `Everything important sits in the central horizontal band … the top and bottom edges … can be cropped away` 를 붙인다 (화면에서는 17:4 로 잘린다). 배너는 1536×1024 에 `The bottom quarter of the picture is calm and simple` (이름 띠가 덮는다).

원소의 기운: 물 = 물 고리, 바람 = 초록(눈) 바람, 자연 = 잎 · 꽃잎, 독 = 보라 포자 · 독, 땅 = 떠 있는 돌 · 모래, 어둠 = 보라 그림자, 번개 = 노란 번개, 빛 = 금빛 후광, 중력 = 보라 고리와 떠 있는 조각, 불 = 불길.

## Scenario asset id

### 몬스터 2 · 3단계

참고 그림은 원작(`elemental-knights/docs/art_prompts/monsters.md`)의 그 몬스터 그림이다.

| 몬스터 | 참고 그림 | 2단계 | 3단계 | 2단계에 더한 것 | 3단계에 더한 것 |
| --- | --- | --- | --- | --- | --- |
| 슬라임 `m_slime` | `asset_zqFQN6fbeeT55s7Fb6CJNQYZ` | `asset_yeP6w7d3Z9z486jgKTrjuusE` | `asset_WNUPqgwwtGM9tYp4fG4DHMto` | 젤리 새싹 둘 · 물방울 | 산호 왕관 · 물 고리 |
| 뿔토끼 `m_rabbit` | `asset_f9hsYHcVooyfUniSQf7BpXCG` | `asset_gpTd3RJsDKnoXQDbzBQh83jc` | `asset_7ChCnBDEeDkwh1X5QEW27bbv` | 긴 뿔 · 초록 목도리 | 나선 뿔 · 은 가슴 갑옷 · 바람 |
| 꽃벌 `m_bee` | `asset_8AXXUhzdrKzTi2jDUhy2buie` | `asset_gtd3BtMhyBs2rdgw7ruy6P5R` | `asset_cePnPz2A5HAqDmWtsjMwefNP` | 큰 날개 · 화관 | 금 왕관 · 꽃잎 깃 · 잎과 꽃잎 |
| 버섯 요정 `m_mushroom` | `asset_8fGekiJam65ZBfTceZtCY35k` | `asset_NHdC22JFQL2vnjBBM4WSWLxv` | `asset_tiZxQGSdxppkxy4Jjgawv9BJ` | 갓 위의 작은 버섯 · 잎 망토 | 층진 갓 · 버섯 왕관 · 보라 포자 |
| 나무 정령 `m_treant` | `asset_S3Phq3Z9LW7kNaSBKe929U3V` | `asset_hQJFew2TGpnacHt8EZFj4fCD` | `asset_zz3BhHSLQeHTp2URbKVFkpZa` | 굵은 줄기 · 분홍 꽃 | 나무껍질 갑옷 · 뿔 가지 · 빛나는 잎 |
| 멧돼지 `m_boar` | `asset_Nt6f3ysUwNqR3bgxUp15MX9M` | `asset_5DH8qVa5AzdvsvGUSvU91ogK` | `asset_mim7ipCHiTSYiEsTGxj93UoW` | 긴 엄니 · 돌 팔찌 | 바위 갑옷 · 떠 있는 돌 |
| 박쥐 `m_bat` | `asset_4a7239LMpZC4jkZ2PEijED7j` | `asset_f57Dqy3Nh3VyCWP2XD8ZMqEd` | `asset_7apBqTqZRz5fZiYf4U9vWYYH` | 큰 날개 · 보석 목걸이 | 작은 왕관 · 초승달 · 그림자 |
| 동굴 거미 `m_spider` | `asset_SfyFF3GZNP2rxJRjMFGmHbaB` | `asset_13jsbuC5UXGwX5XPutQHPtLN` | `asset_Z267S1hovvj7M3XtDaFtigze` | 굵은 다리 · 보라 무늬 | 갑각 · 가시 왕관 · 독 |
| 물방울 정령 `m_droplet` | `asset_m8iikBMSAKERDt3gjYT8J74Q` | `asset_HuY3CEpjUQYN4xLih6Xjs1wP` | `asset_1mvP4NzJ6NPp6DoGw5QVAw2E` | 물결 볏 · 도는 물방울 | 물결 왕관 · 물 고리 |
| 전갈 `m_scorpion` | `asset_YbbrZrjnaokSq7szF2J4LRnw` | `asset_MxcDeV4TawF6tREoy55d4pYw` | `asset_Lf5Cy86yQjSagtjdjDd61pWN` | 큰 집게 · 빛나는 침 | 금 갑옷 · 볏 · 번개 |
| 모래 도마뱀 `m_sand_lizard` | `asset_uUVP68y3GR1R1odtda8fyqJj` | `asset_TN8qjT6CPPpdp318Drvu3Exq` | `asset_ZNmUo5WBo4V7hNLvyyeCbiAU` | 긴 뿔 · 등 가시 | 뿔 둘 · 사암 갑옷 · 모래 바람 |
| 미라 `m_mummy` | `asset_FRgADzWLfFn4n41Mu485uDUe` | `asset_RVxi2ccV7Rsy3n9QYhi9JLUT` | `asset_wbj8EQ9P4j2p3cRgYgY569Td` | 금 목걸이 · 부적 | 파라오 관 · 금 팔찌 · 빛 |
| 눈 늑대 `m_snow_wolf` | `asset_vavxy6iReNDhmKWnC212t7os` | `asset_Sn9uY7jKWkXfHSVTCBacafMy` | `asset_aoKLVuyLHqyfkTZP9bbJAjyj` | 긴 갈기 · 큰 꼬리 | 은청 갑옷 · 눈바람 |
| 얼음 골렘 `m_ice_golem` | `asset_sqqsnXvGN7c6TBv4bt2eLwuA` | `asset_Ly3decJH4xEZ2ry8Hc9Ka5CW` | `asset_Z4ismHFt3sPjynBxf22bZKew` | 큰 어깨 결정 · 밝은 핵 | 결정 왕관 · 도는 얼음 · 보라 중력 고리 |
| 설인 `m_yeti` | `asset_pLYNB8SDf7wDf2rUiqiwZW8A` | `asset_ASB66m9Zrp1GwPytxRpmMRRC` | `asset_wpvbpm6HUZsXwL6UqfphjL9o` | 긴 뿔 · 얼음 목걸이 | 금빛 뿔 · 금 왕관 · 빛 |
| 용암 슬라임 `m_lava_slime` | `asset_GJUfBZhdXpbh75n7BhinTdkN` | `asset_2EsKcFBZXnWFM4GWJUE6vQAX` | `asset_LJ5kw8e48bwdJFLykE3SY3xE` | 큰 불꽃 · 돌 조각 | 흑요석 왕관 · 불 고리 |
| 화염 도마뱀 `m_fire_lizard` | `asset_8enBxiJr1Qufmsc4r754EykX` | `asset_qareeu3DjyhfbGJFJwbCDBAJ` | `asset_KA9AqChJERux8EiJjQdwXAMV` | 높은 볏 · 큰 꼬리 불 | 불 날개 · 뿔 볏 · 불길 |
| 불꽃 임프 `m_imp` | `asset_XYjnuCBAFvosYo55PFgYUTB2` | `asset_REN43wDdcnYHb9o8KN47umE1` | `asset_KKJd17fYtc7hMbiaasDuNXBn` | 큰 날개와 뿔 · 손의 불덩이 | 불 왕관 · 양손 불덩이 · 불길 |

### 천공의 성 몬스터 3종

1단계의 참고 그림: 수호 갑옷 = 얼음 골렘 · 미라, 마법 인형 = 불꽃 임프 · 버섯 요정, 그림자 까마귀 = 박쥐 · 뿔토끼.

| 몬스터 | 모습 | 1단계 | 2단계 | 3단계 |
| --- | --- | --- | --- | --- |
| 수호 갑옷 `m_armor` | 속이 빈 은 · 보라 판금 갑옷, 투구 안의 보라 빛, 방패 (3단계: 왕관 볏 · 망토 · 떠 있는 돌 · 중력 고리) | `asset_8Syyc8rv1mgSAmPs2QsrMJsw` | `asset_cYfxcPyDePZXtQqd2jGiK468` | `asset_K3G26iZqoqNgoSSvEc5njsmJ` |
| 마법 인형 `m_doll` | 단추 눈의 헝겊 인형, 노란 털실 머리, 별 달린 남색 마녀 모자, 지팡이 (3단계: 왕관 · 드레스 · 번개) | `asset_D7Zwhk9q2gx5nFgmciHPo9an` | `asset_zrUymPEEQt74XrSifyopxKyr` | `asset_58b9E97eiAqywH8heYbSonLw` |
| 그림자 까마귀 `m_crow` | 남보라 깃털, 보라 눈, 날개 끝의 그림자 연기 (3단계: 왕관 · 은 발톱 · 초승달 · 그림자 불꽃) | `asset_hymLLz2W87FzDEzLbEG3uNUu` | `asset_4bGTzuTvvMQzo8APgnHeFmCQ` | `asset_jcr74FYxXGD62VjSrh3CLoma` |

### 아이콘 (`public/art/ui`)

| 파일 | 쓰는 곳 | 그린 것 | asset |
| --- | --- | --- | --- |
| `dia.webp` | 다이아 (재화 줄 · 보상 · 값) | brilliant-cut cyan-blue diamond | `asset_uAzwh4MUcEBLG48Gt3QTab1f` |
| `stone.webp` | 강화석 | rough orange-red ore crystal with a gold hammer mark | `asset_GwVb1DRJ3dTPkLwVHqBHc38n` |
| `tc.webp` | 캐릭터 뽑기권 | blue ticket with a gold knight helmet | `asset_ZweeYqPMaUmMF4FAc9Ame35i` |
| `tg.webp` | 장비 뽑기권 | purple ticket with a gold sword and shield | `asset_E46oQeT9ehBspsgFKGJKXTpN` |
| `hsel.webp` | 영웅 선택권 | gold ticket with a crown and star | `asset_EF73V67f5JFeNE1z5zEszUBF` |
| `gacha.webp` | 뽑기 탭 | gold ring portal with swirling purple light and a star | `asset_dTkTtHnWPUJo19ELTQNqW8yZ` |
| `shop.webp` | 상점 탭 | shop stall with a striped awning and a diamond | `asset_CwQh7NkZQCstZ72sMqGkW1e1` |
| `more.webp` | 더보기 탭 | four gold-framed jewel tiles, two by two | `asset_Np9XQVrRYqegz4QsC327jUZz` |
| `mail.webp` | 우편함 버튼 | cream envelope with a red wax seal | `asset_JzVDdHUa3akJJcdNWYnSzMVR` |
| `pass.webp` | 시즌 패스 (더보기 · 상점 일반 패스) | blue shield medal with a silver star and ribbons | `asset_FzP7xC2fJyye8CvqhjczxcKP` |
| `pass_p.webp` | 상점 프리미엄 패스 | purple and gold shield medal with a crown and star | `asset_wmMswKmpC7LqcoLt5YePNEvD` |
| `dex.webp` | 도감 | teal book with a gold paw print | `asset_9EiUM9tjXDuUgbUc2iRTw5BG` |
| `story.webp` | 지난 이야기 | open storybook with a pop-up castle | `asset_8i35LYM766eojqx7cXkws8Ub` |
| `sub_n.webp` | 일반 월정액 | blue calendar card with one diamond | `asset_7hid9hjGFhzwcAYVEK3yRPgo` |
| `sub_p.webp` | 프리미엄 월정액 | purple and gold calendar card with a crown and diamonds | `asset_u6uobsEmC8uRztmQKvoHcVgX` |
| `dia_1.webp` | 다이아 30 | three diamonds | `asset_z8YbGNSMGbzU9UE926inGJhc` |
| `dia_2.webp` | 다이아 110 | leather pouch of diamonds | `asset_dx8A76miaAtyX7fsBjY9X9qB` |
| `dia_3.webp` | 다이아 345 | treasure chest of diamonds | `asset_Mk4NFZUXBtif8JJvbB4K5NKt` |
| `dia_4.webp` | 다이아 600 | heap of diamonds on a cushion with a crown | `asset_psYFq1Z87xmzd5ACGLE2qD9L` |
| `def.webp` | 방어 능력치 · 탱커 역할 | steel-blue kite shield with a silver boss | `asset_9xKLA2mqGdjDLrBERUU3Ri8h` |
| `spd.webp` | 속도 능력치 · 빠른 딜러 역할 | green boot with a white wing | `asset_DiZvtmZSSTTScQzxchR4TRh3` |
| `crit.webp` | 치명 능력치 | red bullseye target hit by a gold arrow | `asset_rxcpfuMn2PY7bK3dGhnWCb9s` |
| `power.webp` | 전투력 (기사단 · 전투 준비 · 캐릭터 창) | two crossed swords over a flame | `asset_PkQKZG2rYQMSFMckTzst5K74` |
| `ult.webp` | 필살기 (전투 버튼 · 스킬 줄 · 설정) | gold four-point star burst | `asset_8Uc7T6M5yv1iybVGQatbn8yK` |
| `auto.webp` | 자동 전투 버튼 · 움직임 줄이기 | two blue loop arrows around a play triangle | `asset_GDxAsHw5vg11bEAsNJDhZgcF` |
| `speed.webp` | 배속 버튼 | two gold fast-forward triangles with speed lines | `asset_C1bdSm5XNfHa2vS7PoK6jdno` |
| `sound.webp` | 소리 버튼 · 설정 | lilac loudspeaker with blue sound waves | `asset_U4xsmT2DyPGEJnc4uZscpTBC` |
| `ranged.webp` | 원거리 딜러 역할 | wooden bow with a nocked arrow | `asset_cbHuwGiNqzZavg4juYsiWQ5p` |
| `support.webp` | 지원 역할 | gold staff with a green heart and a plus | `asset_bD7yVbzdFGLkrD8Zw5iAuqaN` |
| `control.webp` | 제어 역할 | purple orb wrapped in silver chains | `asset_qbxs4tE5rSnafYCLs3sYNCZn` |
| `pxp.webp` | 패스 경험치 | blue star token with a green up arrow | `asset_ZCr7LL7ZRYRWmUoGdBKKBG7Z` |
| `sweep.webp` | 소탕 | sparkling broom | `asset_zz9bcZfTRJMfrP2o5wCvU8q9` |
| `reco.webp` | 추천 편성 · 자동 장착 | gold star wand | `asset_NDLT4xc7pd2KZq4jr45M45Cr` |
| `release.webp` | 내보내기 | open wooden door with a red arrow going out | `asset_dbuNsjWEcHqxof2c4fao5rg2` |
| `promote.webp` | 진급 (카드의 표시 · 버튼 · 한번에 진급) | two gold chevrons with a star on top | `asset_pMbyRDvU8gbyekFENfQdqD6M` |

### 키 그림

`public/art/ui/key.webp` — 불러오는 화면 (`#boot`) 과 뽑기 배너의 배경. 낮 배경판 `asset_aYHNtV2ShYTpqRR3cexNC2W8` (크림 테마에 맞춰 밤 배경판 `asset_U6z1b5jtSFJkuU6kvpvTz3pt` 을 참고 그림으로 다시 그림, 5 CU · 두 장 뽑아 10 CU) (참고 그림: 불 기사 `asset_kson47xM6hVrRzixcETWm7vZ`, 킹 슬라임 `asset_LMmYpa4YPwXVfG7iEsSYpbCt`, 서리 드래곤 `asset_t45fa5HJkRkdjQwsf3f82w2S`, 슬라임 `asset_zqFQN6fbeeT55s7Fb6CJNQYZ`). 로비 카드에는 쓰지 않았다.

### 배너 · 머리 그림 (`public/art/ui`)

원본 이름은 `gbanner.png` · `hd_shop.png` · `hd_more.png` (`make-art.py` 가 가로 720 / 960px WebP 로 줄인다).

| 파일 | 쓰는 곳 | 그린 것 | asset (고른 것 · 안 쓴 것) |
| --- | --- | --- | --- |
| `gbanner.webp` | 뽑기 → 장비 배너 (`.gbanner.gear`, 캐릭터 배너와 같은 크기 · 아래 이름 띠) | 하늘 성의 밝은 대장간 · 보물 방, 금빛 소환진 위에 뜬 결정의 대검 · 수호 갑옷 · 날개 달린 반지 | `asset_i9szdCgJXJTVuKA9hnjBRk2o` · `asset_UX68EH2x5Lin9XyrY5gdhPtY` |
| `tbanner.webp` | 모험 → 탑 배너 (`.hero.tower`) | 하늘 섬에서 구름 위로 솟은 끝없는 탑, 금빛 마법진 고리, 밝은 낮 하늘 (참고 그림: 낮 배경 키 그림) | `asset_garDCAf36gC3m7AcSDEXZTyH` · `asset_Z7Gk5gzYMzuzjrRsf8G2eQy9` (7 CU) |
| `towerbg.webp` | 탑 · 천공의 성 전투 배경 (`looks.ts` 의 `bgOf`; 없으면 hduel 의 `tower.webp`) | 하늘 성 꼭대기의 열린 전당, 크림색 돌기둥과 청록 깃발, 밝은 낮 하늘, 아래 절반은 빈 크림색 돌바닥 (참고 그림: 탑 배너) | `asset_rQ46RTzUikJVSpLpryAQeuQa` · `asset_RkdZk97w8E8YSdkmogjujR9C` (7 CU) |
| `hd_shop.webp` | 상점 머리 그림 (`.vhead`, 아래 띠에 해피코인 안내) | 하늘 섬의 줄무늬 차양 가게, 다이아가 가득한 보물 상자 둘 | `asset_SVuAa3wDYZ95ykS2BtneEtLb` · `asset_zmG8zm5pGJukLmXSbiJ3yUTE` |
| `hd_more.webp` | 더보기 머리 그림 (`.vhead`) | 창가의 모험가 책상: 발자국 책 · 두루마리 · 금 트로피 · 봉인 편지 · 깃펜 · 메달 | `asset_QjMigvgCWTzKCPJ5DmEHE4vd` · `asset_bAU8GH3fhY8Q7GKgfFbwQLm3` |
