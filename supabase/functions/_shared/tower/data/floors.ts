// 시아의탑 데이터 (예전 src/data/floors.json — 서버 tower-finish 도 같은 값을 읽도록 TS 로)
export default {
  "_note": "구역(10층) 하나는 pattern 을 그대로 되풀이한다. 층 n 의 기준 레벨 = n. ready 가 false 인 구역은 구조만 있고 아직 들어갈 수 없다. combat = 큰 길 전투방 수 [최소, 최대], waves = 전투방마다 몰려오는 무리 수 [최소, 최대] (11-30: 3번 → 2번, 무리 크기 ×1.5 로 방 하나의 적 수는 그대로), pack = 한 무리의 적 수 [최소, 최대] (템플릿의 적 자리 중에서 고른다), side = 곁방 (모두 붙인다. 퍼즐 템플릿이 없으면 보물방). 구역 expMul = 경험치 배수(6구역~ 레벨이 층을 너무 앞서지 않게), coinMul = 엽전 배수(구역마다 회복약(대) 10개쯤), combatCap = 큰 길 전투방 수 최대 (한 층 3분 안쪽)",
  "totalFloors": 100,
  "zoneSize": 10,
  "pattern": [
    {"at": 1, "kind": "normal", "combat": [3,3], "waves": [2,2], "pack": [4,5], "side": ["treasure", "puzzle"]},
    {"at": 2, "kind": "normal", "combat": [3,3], "waves": [2,2], "pack": [4,5], "side": ["puzzle", "treasure"]},
    {"at": 3, "kind": "normal", "combat": [3,4], "waves": [2,2], "pack": [5,6], "side": ["puzzle", "treasure"]},
    {"at": 4, "kind": "normal", "combat": [3,4], "waves": [2,2], "pack": [6,6], "side": ["puzzle", "treasure", "puzzle"]},
    {"at": 5, "kind": "rest", "combat": [0,0], "waves": [0,0], "pack": [0,0], "side": ["treasure"]},
    {"at": 6, "kind": "normal", "combat": [3,3], "waves": [2,2], "pack": [6,6], "side": ["puzzle", "treasure", "puzzle"]},
    {"at": 7, "kind": "normal", "combat": [3,3], "waves": [2,2], "pack": [6,7], "side": ["puzzle", "treasure"]},
    {"at": 8, "kind": "normal", "combat": [3,4], "waves": [2,2], "pack": [6,7], "side": ["puzzle", "treasure", "puzzle"]},
    {"at": 9, "kind": "elite", "combat": [3,3], "waves": [2,2], "pack": [5,6], "side": ["treasure", "puzzle"]},
    {"at": 10, "kind": "boss", "combat": [0,0], "waves": [0,0], "pack": [0,0], "side": []}
  ],
  "early": [
    {"at": 1, "kind": "normal", "combat": [2,2], "waves": [2,2], "pack": [3,3], "side": ["treasure"]},
    {"at": 2, "kind": "normal", "combat": [2,2], "waves": [2,2], "pack": [3,4], "side": ["puzzle", "treasure"]}
  ],
  "_early": "12-10: 탑의 첫 두 층만 따로 (at = 실제 층) — 1층 봇 40~50초 · 2층도 짧게. 3층부터는 pattern",
  "zones": [
    {"zone": 1, "name": "탑의 입구", "desc": "돌 복도", "theme": "stone", "ready": true, "enemies": ["slime", "bat", "spitter", "goblin"], "elite": "knight", "boss": "golem"},
    {"zone": 2, "name": "이끼 낀 회랑", "theme": "moss", "ready": true, "enemies": ["sprout", "moth", "lizard", "toad"], "elite": "treant", "boss": "imugi", "desc": "덩굴이 뒤덮은 옛 화로의 회랑"},
    {"zone": 3, "name": "서리 누각", "theme": "frost", "ready": true, "enemies": ["snowimp", "icebat", "frostjar", "wisp"], "elite": "haetae", "boss": "winterGeneral", "desc": "현무가 잠든 얼어붙은 북쪽 누각"},
    {"zone": 4, "name": "새벽 구름 뜰", "theme": "cloud", "ready": true, "enemies": ["ram", "kite", "chick", "scarecrow"], "elite": "geumgye", "boss": "yeongdeung", "desc": "새벽닭이 우는 구름 위 바람의 뜰"},
    {"zone": 5, "name": "잿불 성채", "theme": "ember", "ready": true, "enemies": ["bulgae", "torchimp", "wildcat", "sparrow"], "elite": "hwacha", "boss": "bulgasari", "desc": "쇠를 먹는 불가사리가 달군 붉은 성채"},
    {"zone": 6, "name": "천둥 마루", "theme": "thunder", "ready": true, "enemies": ["drumimp", "thunderbird", "raincloud", "flagspirit"], "elite": "thunderGeneral", "boss": "noegong", "desc": "먹구름 위 기와 마루, 천둥 북을 치는 뇌공의 집", "expMul": 0.74, "coinMul": 0.78, "combatCap": 3},
    {"zone": 7, "name": "은하 나루", "theme": "galaxy", "ready": true, "enemies": ["magpie", "starslime", "weaver", "comet"], "elite": "crowKnight", "boss": "crowKing", "desc": "오작교가 놓이는 별빛 은하수 나루", "expMul": 0.74, "coinMul": 0.78, "combatCap": 3},
    {"zone": 8, "name": "서천 꽃밭", "theme": "flower", "ready": true, "enemies": ["thornhand", "butterfly", "beetle", "fairy"], "elite": "peacock", "boss": "ggotgamgwan", "desc": "되살리는 꽃이 피는 하늘 서쪽 꽃밭", "expMul": 0.74, "coinMul": 0.78, "combatCap": 3},
    {"zone": 9, "name": "칠성 폭풍단", "theme": "storm", "ready": true, "enemies": ["stormimp", "hailjar", "starshard", "hawk"], "elite": "jangseung", "boss": "heukryong", "desc": "북두칠성 제단에 몰아치는 폭풍", "expMul": 0.74, "coinMul": 0.78, "combatCap": 3},
    {"zone": 10, "name": "소원의 정상", "theme": "wish", "ready": true, "enemies": ["skysoldier", "crane", "lantern", "jadelion"], "elite": "skygeneral", "boss": "eodugsini", "desc": "탑 꼭대기 옥빛 궁궐, 소원을 들어주는 구슬", "expMul": 0.74, "coinMul": 0.78, "combatCap": 3}
  ]
};
