# 멈춘 종 — 그림 · 모델 · 동작

원본(큰 그림 · 줄이기 전 모델)은 저장소 밖 `C:\Claude\ebell-art\` 에 있다. 여기에는 게임이 쓰는 줄인 파일만 둔다.
만든 곳은 모두 Scenario (팀 `team_NW5UT9Qv7gqJR9W7GnqqRoX2`). 그림은 GPT Image 2.5 Sunburst, 모델은 Meshy T3, 동작은 Meshy Animation.

## 지금 쓰는 것

| 무엇 | 어디 | 몇 개 | 게임에서 |
| --- | --- | --- | --- |
| 대화 인물 그림 | `src/art/face/*.webp` | 88 | 대화 화면의 서 있는 그림 (`src/ui/art.ts` 의 `stand`). 기사 여섯 · 잿빛 기사 · 갈래별 조연 11 · 제 그림이 있는 조연 14 (`NAMED`: 이름 → `npc-<이름>-calm·smile·sad`) · 심판관 |
| 장면 · 엔딩 · 첫 화면 그림 | `src/art/scene/*.webp` | 33 | 대화 뒤에 까는 그림(`CG`) · 엔딩 화면 · 도감 · 첫 화면 |
| 로비 카드 | `shared/images/card-ebell.png` · `.webp` | 1 | 첫 화면 그림에 제목을 얹었다 |
| 보스 모델 | `src/art/boss/*.glb` · `.webp` | 7 | golem · hydra · griffon · giant · judge · mu · echo. 뼈는 게임이 심는다 (`src/gfx/boss.ts` 의 `RIGS`) |
| 잿빛 기사 | `src/art/knight/ashen.glb` · `.webp` | 1 | 뼈대 붙은 몸. 동작 · 무기 · 망토는 던전 기사의 것 (`boss.ts` 의 `loadKnight`) |
| 리나 | `src/art/knight/rina.glb` · `.webp`, `src/art/pic/rina.webp` | 1 | 긴 머리의 제 몸 (던전의 물 여기사는 짧은 머리라 대화 그림과 달랐다). `src/art/knight/<기사 id>.glb` 가 있으면 그 기사는 조작할 때도, 이름이 같은 사람으로 설 때도 이 몸으로 선다. 얼굴 그림(`pic/<기사 id>.webp`, 256px 투명)은 모델을 찍은 것 |
| 새 적 모델 | `src/art/foe/*.glb` · `.webp` | 8 | 번개 넷(vwolf · sentinel · vlizard · spark) · 무의 조각 넷(nrush · nshield · nshoot · nfly). `src/data/foes.ts` 의 `own`, `src/gfx/own.ts` 의 `FOES` |
| 마을 사람 모델 | `src/art/folk/*.glb` · `.webp` | 11 | woman · granny · elder · child · smith · guard · merchant · bard · pilot · aerin · cat. 이름으로 고른다 (`art.ts` 의 `folkOf`, `own.ts` 의 `FOLK`) |
| 건물 · 소품 모델 | `src/art/build/*.glb` · `.webp` | 24 | 뒷벽 너머와 벽 앞에 줄지어 선다 (`src/gfx/stage.ts` 의 `ROWS`, `own.ts` 의 `BUILD`) |
| 먼 풍경 그림 | `src/art/back/*.webp` | 14 | 뒷벽 위로 보이는 띠 (`stage.ts` 의 `BACK`) · 지도 카드 (`art.ts` 의 `backPic`) |
| 도감 얼굴 | `src/art/mug/*.webp` | 16 | 도감 "만난 것들" 카드 (`art.ts` 의 `mug`) |
| 움직이는 마을 사람 | `src/art/live/*.glb` · `.webp` | 11 | 뼈대와 동작이 든 파일. 모두 `idle` 서 있기, 사람 열은 `talk` 말하기와 `walk` 걷기도 있다 (고양이는 서 있기뿐). 있으면 `folk` 의 멈춘 모델 대신 선다 (`own.ts` 의 `still` · `tickFolk` · `folkAct`). 다가오면 기사 쪽을 보고, 말하는 동안 `talk` 를 하고, 걷기가 있고 곁이 비어 있으면 제자리 둘레를 좌우로 거닌다 (폭은 `view.ts` 의 `setThings`). 멈춘 시간 속의 사람(`still`)은 굳어 있다 |
| 바닥 · 뒷벽 그림 | `src/art/tex/<배경>-floor·wall.webp` | 24 | 배경 12곳. 거울처럼 뒤집어 이어 붙인다 (`stage.ts` 의 `picTex`, 밝기 `GAIN` · 색 `HUE`) |
| 장신구 그림 | `src/art/acc/<id>.webp` | 14 | 장비 탭의 장신구 카드 (`art.ts` 의 `accPic`) |
| 조작 버튼 그림 | `src/art/btn/atk·jump.webp` | 2 | 공격 · 점프 버튼 (`art.ts` 의 `btnPic`) |
| 기사의 새 동작 | `src/art/move/knight.glb` | 8 | jump · airslash · slam · slide · land · talk · pick · shock (`src/gfx/moves.ts`, `view.ts` 의 `heroAct`) |

그 밖의 기사 · 적 · 보스 · 소품 모델, 효과, 효과음, 스킬 아이콘은 엘리멘탈 나이츠: 원소의 심연과 키우기 것을 빌드 때 가져온다 (`games/edungeon/ASSETS.md`).
새 모델이 없는 적과 보스(기사단장 그림자 · 화산 보스 등)는 던전 모델에 색을 바꿔 쓴다 (`foes.ts` 의 `look` · `hue` · `tint`).

## 만드는 법

- 모델 줄이기: 던전 작업 폴더에서 `node scripts/knight-glb.mjs mob|still <원본.glb> <만들 파일.glb>`. `mob` 은 삼각형 4,400 · 그림 512px (적 · 사람 · 건물), `still` 은 그림 1024px (보스). 잿빛 기사는 `body`.
- 새 동작 합치기: `node scripts/moves-glb.mjs moves <폴더> src/art/move/knight.glb`. 폴더에는 던전 불 기사의 `idle.glb`(뼈대의 기준)와 동작 8개를 둔다. 동작은 던전 불 기사 모델(뼈대 붙은 것)을 Meshy Animation 에 올려 만들었으므로 던전 기사의 뼈대와 같다.
- 새 동작은 던전 기사(`Hero3D`)가 자세를 잡은 뒤 그 위에 덮어쓴다. 던전 쪽 코드는 건드리지 않는다.
- 움직이는 마을 사람: 마을 사람 모델을 Meshy Rigging 으로 뼈대를 붙이고 Meshy Animation 으로 동작을 하나씩 입힌 GLB 들을 `node scripts/folk-glb.mjs src/art/live/<이름>.glb idle=<서 있기.glb> talk=<말하기.glb> walk=<걷기.glb>` 로 한 파일에 담는다 (몸은 첫 파일의 것, 그림 512px 을 따로 빼고, 동작은 1초 15장 · 뼈 회전과 엉덩이 높이만). 끝 자세가 처음과 다른 서 있기는 `own.ts` 의 `BACK_FORTH` 에 적어 되감으며 잇는다. 고양이는 네 발 뼈대(rigType quadruped)만 붙이고 `… cat.glb rig=<뼈대.glb> sway` 로 꼬리 · 고개 · 숨의 서 있기를 스크립트가 만든다.
- 조연에게 제 그림을 주려면 `face/npc-<이름>-calm.webp` (있으면 `-smile` · `-sad`) 를 넣고 `art.ts` 의 `NAMED` 에 이름을 적는다. 같은 이름이 시대마다 다른 사람이면 시대를 함께 적는다 (거리 악사).
- 서브 이야기 끝 장면의 그림은 `scene/side-<이야기 id>.webp` 와 `art.ts` 의 `CG` 한 줄 (장면 열쇠 · 그림이 뜰 대사).
- 새 모델을 넣으면 `own.ts` 의 `FOES` · `FOLK` · `BUILD` 에 키(h)를 적는다. 모델은 +z 가 앞이다.
- 뒷벽 너머는 카메라가 내려다보는 각도 때문에 낮은 띠만 보인다. 건물 키는 3~3.8 을 넘기지 않는다 (넘으면 위가 잘린다).

## 든 크레딧

1차 (인물 그림 · 보스 여섯 · 잿빛 기사 · 장면과 엔딩 · 첫 화면) 약 1,535. 2차 (그림 58장 194 · 적과 사람 모델 20개 1,600 · 건물 모델 24개 1,920 · 동작 8개 256) 3,970. 3차 (조연 그림 43장 559 · 서브 이야기 장면 13장 170 · 장신구 · 버튼 · 바닥과 벽 그림 46장 138 · 마을 사람 뼈대 10 과 동작 11 552) 1,419. 4차 (말하는 동작 10개 320 · 걷는 동작 10개 320 · 고양이 뼈대 20) 660. 5차 (리나의 몸: 정면 그림 4 · 모델 20 · 뼈대 20) 44. 모두 약 7,628.

## 자산 id — 1차

참고 그림: 기사 여섯 한 장 asset_8RoPXqTGufe41wynsVuyN659 · 던전 보스 그림체 asset_BUQXnhMj31tD6pnKmYuEVdU1
인물 그림 (나머지 표정은 원본 폴더 `face/` 와 Scenario 프로젝트에 있다): kai-calm asset_6cxMnq1mGSwCCig95n4VcsGY · rina-smile asset_E1Cbr7YZRNKWbN1c4ddERhK7 · rina-sad asset_x2w3poM9cjZyg4TtkfZ84cdx · rina-angry asset_QJ8NzDhFFP6EjY35ppfXF2y1 · rina-shock asset_DBCQDQnA8VDyzj6YJkkN62i6 · silphy-smile asset_B2JVSgncC87aA8e3WHnif9eJ · silphy-sad asset_mn5RX2TH8gkzhwm1sR8y2Z7f · silphy-angry asset_E15ePgYo6vuzMcV14Jd662Sr · silphy-shock asset_b5q8XXGAHKPAVwPcFBPKjUgZ · gron-smile asset_QdSpgmScEjL2UgLFNpX4CiUV · gron-sad asset_BGxTXSexP8qCYGdYZqd8c8Ku · gron-angry asset_z9wiiXNPNDJyFhy9db7oZUbh · gron-shock asset_nDz2DzS6CANcbzCbVcCvpqCV · belion-smile asset_xoK5xShyGBbfY6wMar2YydhZ · belion-sad asset_ATqzYF1WqDVPyHw4ory3kXtd · belion-angry asset_XpMue9ccBHjq8FzYkJpVy28M · belion-shock asset_m3xBZdCgMpxy6aAVm6YZG1k8 · serael-smile asset_ybV3mMVudU9xs4zFb4Buu7fo · serael-sad asset_tpKkLX2YSXRTnQJGVjf9GyPd · serael-angry asset_pmVM3eiBPFHU5QeUBS18XaFM · serael-shock asset_acQpdm1qeyYk671iZQ83jRDd · ashen-helm asset_Qfmez8egaht12REWRqL4oRrj · ashen-calm asset_bxwotxebbwNoK63Ppknhbcid · ashen-sad asset_Ndp35wDiJnPAMneNNCDFHeoR · ashen-smile asset_waL36AzuHvATWG8JHeMsPkz7 · npc-woman asset_6xWZFiuWmkxe62qfXWwCydbE · npc-granny asset_WoG4JS2pVDF79HpVAx4G7HiB · npc-elder asset_4x3tFHqU7K4YfH93WTKUshNk · npc-child asset_QoPEF1X5ZRm3nP3D5EmTjumc · npc-smith asset_xZfJfiQhw2RnFXiKCXybYo1d · npc-guard asset_X2LuwGc82NFzuK6oUzcQdDB9 · npc-merchant asset_j5hYuwxkkKM3dcqfsi4KhAxo · npc-bard asset_ZayToX7LC3hDy6EaRT3SZd14 · npc-pilot asset_VkhJM1bZkZDv6QZeJRfwGnE8 · npc-aerin asset_fHf25S3mQywU8UaY5DRbTiV2 · npc-cat asset_U7qaZakbVRUxbBCfbgHCMEiA
보스 (그림과 모델): golem asset_q4k1PHqq7QHdX2shEJ7ogQBF asset_JMqhYCkCANPXDZUU5Mey9MRx · hydra asset_q7UWm34mQAKgmx2qBcNH6tJH asset_KcSXgfW9v79nDrDTMGn1GG84 · griffon asset_bBZkvcEwdWGdoWxQvMho2sft asset_2ra33QyeUBh527zZhokEYRbk · giant asset_KV8i5Spgiw7zmT2p9zcC2MsF asset_4fdqZvh3qyUM5ZFpbDTnUo3Z · judge asset_YbFyw3QNCNCkNbBK98tPMYNi · mu asset_yazz8UWd4Sy1oLxJkE8WkQyW asset_y67Aa4nLHPbLVtCzfFSjeGqx
잿빛 기사: 정면 그림 asset_wwkTer5za5ZhTJVMKYomz3Df · 모델 asset_j4JWV1mYw1FkXJvHLNVSjx3P · 뼈대 붙인 것 asset_g1YW5CzH6QKRZvSoVdZMnTqb
장면: s1 asset_nutBtPZhtAfCv6XG4FR7gvwU · s2 asset_e778Nx8rx5X1pZRzM3QdQDBg · s3 asset_Pqw6PLC63Wn3ECB37nsdeTUG · s4 asset_gBp9XiY7nqpo1RNNEyw1pSmp · s5 asset_C3awqcc8oSP4Ep5GA1cD3kXW · s6 asset_cgHdV6oiQVbteUrWXNiJyjrY · s7 asset_SN2DtHMmb3J3eMEjdqpzyGaw · s8 asset_EyDEdvXrbGiVCbt4hmEQip38
엔딩과 첫 화면: end-noon asset_EyKS7XNEpr1tm2VWue4eEiND · end-one asset_SYB3o3jm9WzjPXShBteyxYy4 · end-ashen asset_SJv683SxKTghtpbMf7wRX2Kb · end-six asset_YhMfvq6QCPP4cyU63DAjZBpV · title asset_gUuFMN2643FLHQgxxWNVQEGr

## 자산 id — 2차

### 적 그림 (4씩)
vwolf asset_UJtJSqQ68PQfjyUFTrHsrRzT · sentinel asset_Pw9n9iiwgpwKqG1mBm3Pcvk9 · vlizard asset_i1J6HFPZabXkidZRDQSqBb6f · spark asset_5CswXg6y3BHd8Tp9ywh9XfPP · nrush asset_pgfGJZJdYYrkeJ7Y8gxZVoVH · nshield asset_PjEqmtshVn6qDNHVUQ7yHGoQ · nshoot asset_FyYDDiL3tKGhBKMHqTGuwsM8 · nfly asset_Xp7NSZhntwKQjk4Hq4iyVREo · echo asset_6WXsMEVAUN2231QCrNtwp83b
### 마을 사람 그림 (4씩)
woman asset_xPtEGT7voENAtV5caqEPrYDn · granny asset_iYhE4mNaKWo1yGp2V6ivmYZ7 · elder asset_MYsLiobPJXSjTv2szA1hHqfd · child asset_S7k4TFcsqjTS7QY5pgci8Lnu · smith asset_cXE2W5rK6DXNC2rKD2Ua1d2h · guard asset_sHeAphFiZNLX4KqN4W4Y1ouP · merchant asset_rgtz8qZzvoYp53HpEUVdqC4c · bard asset_vZTL9kmWoGbERZB3xeUDeDNr · pilot asset_KbnsMe9z21NWc6ucr25R2hPg · aerin asset_3vTqXEDYruJH4YVDWt7sCJKt · cat asset_R4PbeUx58x5w8MmWy46H88Fd
### 건물 그림 (3씩)
house1 asset_uB1hRrBYgeyd5jLodX5ydyJD · house2 asset_JCHuFtf9rMWE7XBm6LccnacB · belltower asset_bXvHpw9DuJEtZR6bTttGECwF · fountain asset_j4r2MpE6oQ6KR6mx9t83N2ca · oldhouse asset_nHq2mf3J4UJSYAoR9sdjWJSs · oldtower asset_9ovk2qGcMHMdDy3NyfnLkrXa · windmill asset_po9vNgEGr3QWcmpGJi9WyrcA · ruin1 asset_7SGS9SPFYeDHA3Wf29AkQehk · ruin2 asset_GDq58mRi8DDHpLatZyPZLv7y · ruintower asset_kgxBjyXrrRLo4rykwDjeKMjt · deadtree asset_1fJQqeqf64ctoVQxcnL5HCrL · watch asset_dJWaUPavvfsQPYYaoYgNSurx · barricade asset_YAFXdonvcytPkqwF8tat7B3Y · statue asset_7ibebNUtpf1SJjDxskDLiknL · pipe asset_tsta43TjN2U2r8Zo9Vgu74BV · mast asset_kadyH3n15rugB2BBdjFec9H9 · engine asset_HTBYgZESL8C9qFWYa49mEyvF · turret asset_awk4jnxYzjvHg6sn4a8vPLeM · spire asset_cxCWbAvbsjnAwwK727fzd1Tu · basalt asset_rfqyHXeeHSPR7nYc7n1vpu72 · cage asset_pxdQPY1VZRinegRmcNosgf4g · clock asset_S6ThgFyh2xs3pBBB5dxJXWgi · hourglass asset_svdv98oYqWXKoYCfvutDVF7M · timecrystal asset_XrHaZwwXbhpUHpLHPvrE8obh
### 먼 풍경 그림 (3씩)
lumen-now asset_cSF1FoeQWzhXJ6VGfyu3mSMZ · lumen-past asset_5jmcsqBfUamV4k8y6vdTi2XG · ruin asset_fA4J3k75pzxoE8bYmjxkXDgk · wall asset_tAyBXEGeAbuuDNWWZbSgZH98 · tower asset_JcNYZ88YZ6cNAG8hCKpMLCSW · sewer asset_FP2pYrieV4Um46vYqhDDa4fF · airship asset_u69yYMTHGXrmBdbduh9VxmqM · skyfort asset_i8hHAFgMx6uGptVNUbqF7VK8 · volcano asset_nxHUts56m434aAJ546TS3sC9 · crater asset_xWCm4xXvGw5DTk2v81CDq7Ui · prison asset_Kb3JwJR2GuCUTnfwKBhn1r3y · temple-past asset_eDgxYjTtf1fnvdS9pAmVWQmD · temple-future asset_uyPAQHcpggz5tbnkH6kBYdYV · bell asset_NQFLsYiRNCMsk56nks6g9SXf
### 크레딧: 적 · 사람 그림 80 + 건물 · 배경 그림 114 = 194
### 적 · 사람 모델 (Meshy T3, 80씩 = 1,600)
vwolf asset_egoT6Ae7Rtwgco1xPX6J2ggV · sentinel asset_2hfSkhMWvtoBxk6C3txMkW5i · vlizard asset_fSqcsdxZBKhJUR3Xt4b47Zbs · spark asset_zjMgGQ7u8fC9AmQvcKh5aYFv · nrush asset_6p6fMV21RnQjEA6e44r1iCMN · nshield asset_7qN3axdNh1j1P2Uh6iSTvPHB · nshoot asset_7tMgiPdXa18LcyshwGPg8zj9 · nfly asset_e5D56VtoVrX22scEr9YRkxV4 · echo asset_Drfm84Jr19a1Kssu6QfpBLSD
woman asset_GmTuJD5Pti71mSV71it8nuwT · granny asset_qYfG4aTx5sPiZAUQ898CgTDC · elder asset_MG5ckBZzFAkCJGfsdYz6TH1Y · child asset_A3Mst7GkdPxrr7v3nJ4goVMF · smith asset_bUva2L39CQo9CGES1p9BAwLF · guard asset_6bDmckMDEQMqDViXJBYKDwtW · merchant asset_jasTYiMqhGuW5PqznZAuhmqK · bard asset_D24ExNGa6ywva9iFyHrYo8g4 · pilot asset_B9NrRLMZMnFW8oMwkGwtpcrG · aerin asset_d2VQbdTenUNgSPAXzyMinF8i · cat asset_GTAbQ8GgTsQD8x9H8oEoN2rt
### 새 동작 (Meshy Animation, 32씩 = 256). 올린 기사 모델 asset_nnBFFMpwqaN57EmeEwaXHxjt (C:/Claude/edungeon-art/fire/knight.glb)
jump 466 Regular_Jump asset_UYRcFnh8SWmGgUmBUoK1Nddq · airslash 219 Right_Hand_Sword_Slash asset_ZAEtUZNU273ybNZDqaoX8Tuh · slam 127 Charged_Ground_Slam asset_NoavUJzhG6LrzfRVxYkHHtJr · slide 516 slide_light asset_UQYu7x3Xq4PHvf6VPZ3CGUjs · land 470 Jumping_Down asset_h7XoWJYHt5T1dxUGKyyg7MiG · talk 56 Stand_and_Chat asset_HDr1EnrAXcTDZGkRcA21pTNh · pick 276 Male_Bend_Over_Pick_Up asset_vxxjFEsB3zwenFGbYREncRXS · shock 605 Back_Jump_inplace asset_XbGpeEccU2KnbrLmpRVWNcwf
### 건물 · 소품 모델 (Meshy T3, 80씩 = 1,920)
house1 asset_YtUkLz4wDc4fLKAD5wEwMTxm · house2 asset_m5Q4WDNzJf3qwsbkVGa7PxeR · belltower asset_vaHodATLnFUu1Rcr7Sig9fBi · fountain asset_EaFUf2NyziNBskNVcYE3njnq · oldhouse asset_tFJE1CVK9rRgaYouGHRBBais · oldtower asset_pnyNfZdqLssoajBkgUcPBqpA · windmill asset_PaP6NDWZkZVvnxmrt5C6A14C · ruin1 asset_9ig16tnAw6u68SP5XNe2EhMe · ruin2 asset_1i3M7TC7Zz2PefsChKJcHowb · ruintower asset_Cogy3Q3N7kLX8Z2iqtNc4cQ2 · deadtree asset_3CEFqPDUJD3fjbEp5Yr1AxSA · watch asset_FteY2eRbisHqFhJY5D81Epeu · barricade asset_5uL8GxSoigtWHY63vDQBa43r · statue asset_4qTbAgaaE966JsWWn7bRjVHE · pipe asset_vbjMqgFRN8CergFwkj1ZQyHL · mast asset_wDcRC8st9d9Bzx9WQtXeZ3vM · engine asset_tqSXRttiQaysfTwHpmf2wwFZ · turret asset_NrRfJojk3gaimcquwnJn41iL · spire asset_q8VyhahLnAoPFVR9TTnxZXzr · basalt asset_Xa26Dek37UzLzRvzuLGpCKQM · cage asset_JMTNWLphA7YLwJUqJmD9XG9H · clock asset_vWdeMysUva1jefJUmvNbEeWq · hourglass asset_iFPdfAazk9tJcm9aMggSKkFt · timecrystal asset_KoHHcPgCU936FPSsVhyVcnLb

## 자산 id — 3차

조연 그림 (13씩, 차례는 calm · smile · sad): maren asset_HKvJfvLZZ5hbama6deQaSPat · asset_GcEvBydkbUFuTHUPUQW2X5mj · asset_JwiwUygHGtBGRPVcQDvuocjx / mira asset_ckF25eTELqoKKqPmU8eahc8a · asset_uSGQcBw4F8NVVzZmSHidPoUk · asset_ukAC95BovQKgX4Y6JVz8VRmS / toben asset_3zpWQ1grig6mcKu8vzWTDMJi · asset_8dQN2DCHbX9bKdKaPHa344N5 · asset_ZZwz5A65G4dsvLVzvKmrvZbG / dana asset_TieyPQdr4wktUu8JFCBmJrJt · asset_PQcVZCqjtvq3xtVmj2igFPVp · asset_j7v3ptFucj25aUFD9w6zceLM / oren asset_geVm1PecQGTPerRs1aUhSizy · asset_2k7qyRveUhZLvhTZ3LAXnKyM · asset_Q6RpXh8qPwujyDkdCjmT2KbS / heron asset_Cj5HpvhuESixY5Z9qScUGtgN · asset_N7pv3FP1Yq6GdCVu6e6Dg6N9 · asset_oUKaDdgDCrYzKvHQ2XkTKEUj / miro asset_TGpPMzwBPpBQqM1uTA8tRosC · asset_qjEiu5Y2TZh8zqTykkJUKis7 · asset_i4vQWkagKtoFxtA87cQK8oAy / baker asset_u9LzbnmNSnX3U4xbRBYWetd7 · asset_oF1GMWEaVkhmaGTezRs4pXHn · asset_nJRJx7nexXgshRWR4qzgvv4M / digger asset_RzT3KbH5NFz7fkzDJVug7LRb · asset_uZNoE9uLNXPuSSHuaKybx2XD · asset_MhB73mVnNGfwc59eu3cocYff / chief asset_EGS8gvDfsbHtzgv1cDJbdwbb · asset_hCrBZwokeTps2ui1JYSvRwe5 · asset_1EZBDQLEaXMjmNopwQ7W767k / coach asset_BNj6uNYKfTbA9ki1nGHg1zYQ · asset_T4Am9siaYWJruM54z5E7pec7 · asset_dqpMGYXEGu2qLpJbBq8Bg8Kg / orwin asset_3wuCb2mCT6Xt78jGogZZugqs · asset_S78m2BLcuYhstxAWFRNK4sYb · asset_R2KPKnyzU9wdDQ8brJJnydJ4 / hart asset_3U7sErZmuiADN5Yf8yaCFgpr · asset_hoyETBtnYkkkcHacSof36HjJ · asset_EwNHarri5HUo35f54h5CB8uc / fiddler asset_jakBLK8FcvVLKT7okFLWrKCK · asset_bYNfinysGWF3pDAGJpo1mwcx · asset_FPbuigNw2qMC3B8SrdniwS7P / judge asset_uDKQDsUMcaKWZfN48szKHPGx

서브 이야기 장면 (13씩): k_kai asset_NeH9YWT6RQB9QKU7Qg3Ez9Kk · k_rina asset_pHTNR6FCd3C8xsJX7g8SNQqc · k_silphy asset_HrsZKW9jvUMDHSLfPjFag12y · k_gron asset_kk1hQj7S5AdmnxH7ua1xd7Qd · k_belion asset_CNJLTGb4hBWDdGPVRvtaGVm3 · k_serael asset_TdDhtag1VaJxwhNiF9hENt9G · e_pilot asset_wKFt1ZjV6c4RV1opEYY5Ujyc · e_well asset_qqrRqtdJQFhjhGBnZnALPfCG · e_bread asset_WadfHyKndDpEErMFtFcYornE · e_song asset_57Fh1CepKrNSJp6fCHoA1v4q · e_bridge asset_ZtsHqqk9mWj2KUuCM73sPKiE (처음 것 asset_qcqprutFUNEeojTLccXxZbdZ 은 마렌이 남자로 나와 다시 그렸다) · e_prison asset_aEwKVooHysM8phmgYiWqNNJJ

장신구 (3씩): slide asset_G8tFgiW9crkYx2wgjNLzD96t · gauge asset_o5u2wTNiNkChnmov6Z1tUFhT · rest asset_pFEg83HGWSiZCAe7Qwf5aRKS · cross asset_Mj4GA9Xtu2r2pdDpDjpyrwVu · air asset_u8ykPMkU4iPgvJ6CgWxmdFMK · dive asset_NPg9h6nqKKvubfFgrDYziQSX · potion asset_ZTCELwWdA8frvegRj9JTQoin · guard asset_YwELWQBmBTeAkeR1fCiCoj55 · cool asset_xnZKhDhFRPsXACY4ptLzRsiM · chain asset_DiyKwgSbWZPyrwF6APhn4MKb · veil asset_oB8tKuDNybCy2JxgUZtRheoy · lucky asset_qwbWGhLj15NECrV5M43DZ1hh · full asset_dxgXSXkujsn7ZDttxEpZYkj3 · brink asset_SjmhDmC7996AEXafkPdj8Xie

버튼 (3씩): atk asset_LFqWTTrurC1PRudr7gxrG1r4 · jump asset_KwgY1upLUpZgtYKKBj2sG1i9 (swap asset_RT7VnGxzvFAiGNXSkDNZ3MCL · use asset_KdNbDN4ZTXrg3HM3BGY4F1dK 는 그렸지만 쓰지 않는다: 교대 버튼은 다음 기사의 얼굴, 쓰기 버튼은 글자다)

바닥 · 벽 (3씩, 차례는 floor · wall): lumen asset_dRnE6KMtSShPQrSazRQ96yPL · asset_mXcb8tdhgvPSYP37T15nhVeD / tower asset_yXbeXSDybytujcS54sTFQj9c · asset_aKMBWvzMfKqnBFwzn4fV72rg / sewer asset_me9Diy4LBd4uaiYXL4Jjfn9i · asset_SjETjpbZ5o2FUjU8ZpnLxCWX / airship asset_KoFbxvj1V723DGeHtwevyGPR · asset_MXRmHL7j5Tn63RqxCi5CDAVP / skyfort asset_RxkCQCrAG6yu8cWbifzaiRN2 · asset_MMP7S8pqHAV5yrWhDo4hdBni / ruin asset_cohZREBRk8mYAN8FFz32bn6t · asset_j5cMpbGUiCyCPoY4SLQSeV3d / wall asset_wc2cgBUkVZD1K7YffDcufQpg · asset_CVYUBxaxCVL8y7r1XTkPpRew / volcano asset_mVY399DZWJXr6ndqbiHhG8me · asset_gW1qiyzhXD1CmGYw4FMwWokU / crater asset_6YJHFe8KepKU2yuUnPuYAHMX · asset_1NGE8kBeN6NAQYEzPGXdisy8 / prison asset_wfFGrNPqwqXXs2hgfyvi41MV · asset_FCYEd7oLiVrVzKcGQ14a187u / temple asset_yN79FAxim4yVz6rqReW2uECQ · asset_AnPfsh7q7Rx9tANwAqtykGmK / bell asset_ubQvM8x8xu548foWkrSSNXiC · asset_ngUrghfgdNJTuWscoEHtEdqs (tower 와 bell 은 색이 안 맞아 한 번 다시 그렸다)

마을 사람 뼈대 (Meshy Rigging, 20씩) → 동작 (Meshy Animation, 32씩, 번호는 동작 id): woman asset_uEaMFKX2bj11Mpjoiq6jrmj1 → 0 Idle asset_3edT2ixZkCk878iS8PRj9J1Y / granny asset_eTK62gR3JrKAhJK6ZLu3U3DR → 0 Idle asset_ESf8ZzUYS1buLfi25MWn3NN1 (38 Dozing_Elderly asset_TGormGQtRsmU8h9QmqxyDy6x 는 앉은 자세라 안 쓴다) / elder asset_Jo86eK7pc2TopTBdcvAUFkrU → 36 Confused_Scratch asset_1VgEfSLhUKYXXK8ZqNjiF2Yq / child asset_CCN3hVDR2JJYopx62BP3duFA → 303 Cheer_with_Both_Hands asset_CMmycpyB2RcFNUV86kNmTgzs / smith asset_dDmTjBrPiRbG64JMrJD2BwSp → 315 Hand_on_Hip_Gesture asset_68N2QUKHALdfqdidjsed3uMw / guard asset_DU63PechrH9mC42H8rbTVp3U → 2 Alert asset_bVK5KaYVJk7o1jjhoUQkC1Qz / merchant asset_s8kWt3NN6d5rJjmqr64wvzzN → 11 Idle_02 asset_Qx36WJn1YyabonvYPaxfgTTa / bard asset_RJ8BdyLaRPZC6DwEmcdyuutH → 415 Happy_Sway_Standing asset_tk6vYUNB5kNDVnS6GuJXGxrR / pilot asset_6CfqcJjdcwLwdLZY2FYnNZdS → 333 Look_Around_Dumbfounded asset_9aibsPT6pBb5tFTSsJVPtbD2 / aerin asset_SwwiwViUD4Y2wf2AYnayerUN → 290 Wave_One_Hand asset_AqU3vp9q12Q6P6SxwVdKFkpT

## 자산 id — 4차

말하는 동작 (Meshy Animation, 32씩, 3차의 뼈대에 입혔다): woman 314 Talk_with_Right_Hand_Open asset_YttpzTfztDM9KDWQyBsELWaY / granny 56 Stand_and_Chat asset_td8UAGAhkJsoF87gndAEvBvk / elder 56 Stand_and_Chat asset_7o1ZEmFvVNJoJz1e3vKwYP1Q / child 308 Talk_Passionately asset_tULm7Ea4ju2zfREPJHKxsj1H / merchant 313 Talk_with_Hands_Open asset_4Ct4i3Fi4hNxR27udQSpMhau / bard 308 Talk_Passionately asset_8x5f3CJPBzcdxsufBXpsX4Yv / pilot 309 Talk_with_Left_Hand_on_Hip asset_g439BrQqdTP1ossaC9QX1FMM / smith 309 Talk_with_Left_Hand_on_Hip asset_U7S1286niyfUwQBMWmz8yb8e / guard 310 asset_YErhvEjDsBVu9a8smwVuoXmm / aerin 314 Talk_with_Right_Hand_Open asset_LWxzb2zbecmhgGFRrBYEqNou

걷는 동작 (Meshy Animation, 32씩. 앞으로 가는 움직임은 스크립트가 떼고 제자리 걸음만 남긴다): child 30 Casual_Walk asset_8mjKYoE44Va8sYEow81rHk73 / pilot 30 asset_Va8s8bVMFaMN28nHBgaUrF1B / aerin 30 asset_bSykBYpFmKqQnwzZww5d1Gam / woman 1 Walking_Woman asset_zcrUU9o4gRSXYD4qkPuM2tiG / guard 106 Confident_Walk asset_9k1vQ2hufM9pTQ4iMEt1DvCG / granny 1 Walking_Woman asset_ACpHvwCfE5vfaw9TZhLXZVRj / elder 30 asset_XE1Yg41boi14gKUuZWKfrEUz / smith 106 asset_QqQHXowDcy9CJUhccT49NxwH / merchant 30 asset_4mG6mqaSCCsMtjzfz7F2QXVM / bard 30 asset_rrWnaWubpfJ9VpVNQR4m9ojA

고양이 뼈대 (Meshy Rigging quadruped, 20): asset_o3gT1QKmxVJtaJa3ZA5dNxR6 (같이 나온 걷기 asset_JA6NFyxoLHhQqH319Ex1Kiqx · 달리기 asset_EXyhRPM7foUqtiGLQBHxFhC5 는 쓰지 않는다)

## 아직 안 한 것

- 거니는 것은 제자리 둘레 좌우뿐이고 길을 따라 다니지는 않는다 (말을 거는 자리는 데이터의 제자리 그대로라, 멀리 가면 어긋난다). 고양이의 서 있기는 Meshy 동작이 아니라 스크립트가 만든 것이다
- 조연 가운데 제 그림이 없는 사람은 갈래별 그림을 같이 쓴다 (경비병 · 상인 · 아이들)
- 새 동작은 불 기사의 뼈대로 만들었다. 여섯 기사가 같이 쓰지만, 기사마다 다른 동작은 없다

## 자산 id — 5차 (리나의 몸, 44)

- 정면 전신 그림 (GPT Image 2.5 Sunburst medium 1024px, 4. 본보기: 던전 물 기사 정면 asset_SijA429H1NYvhkVckEkHtTQp + rina-smile): asset_PgA5ZZBKvMvVy6wHgx4an3n5
- 모델 (Sperid Labs Idol Max Turbo, 20 — Meshy T3 의 80 보다 싸고 머리카락이 잘 나왔다. 삼각형 29,996): asset_obVpXPQfi8X6DLnyS579jQeT
- 뼈대 (Meshy Rigging biped · meshyrig · 1.7m, 20): asset_AFuHsuW7eg4dYJkd1WYtSxJn
- 만드는 차례: 뼈대 붙은 GLB 의 삼각형을 9,000 으로 줄이고 (점을 옮기지 않는 meshoptimizer simplify — 뼈 무게가 그대로 남는다) → 던전 작업 폴더에서 `node scripts/knight-glb.mjs body <줄인 것.glb> src/art/knight/rina.glb`. 얼굴 그림은 뼈대 붙이기 전 모델을 비스듬히 찍어 256px 로.
