// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 11,
  "name": "불타는 화산",
  "animal": "dog",
  "floor": "floor-lava",
  "ground": "lava",
  "lava": true,
  "bulletSpeed": 1.18,
  "length": 134,
  "midboss": {
    "at": 52,
    "id": "lavaship"
  },
  "boss": "volcano",
  "waves": [
    { "at": 2, "kind": "medium", "path": "hover", "x": 0.4548262667376548, "fire": "fan9", "fireEvery": 39
    },
    { "at": 3.9, "kind": "medium", "path": "hover", "x": 0.6495562670752406, "fire": "swingFan", "fireEvery": 33
    },
    { "at": 6, "kind": "pillar", "path": "dive", "x": 0.6233483064221218, "w": 80
    },
    { "at": 8.3, "kind": "medium", "path": "hover", "x": 0.632011336623691, "fire": "aim5", "fireEvery": 39
    },
    { "at": 11, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 61
    },
    { "at": 12.9, "kind": "medium", "path": "hover", "x": 0.6751101287081838, "fire": "ring16", "fireEvery": 39
    },
    { "at": 15.4, "kind": "small", "path": "swoopL", "x": 0.4042649365030229, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 83
    },
    { "at": 18, "kind": "small", "path": "swoopR", "x": 0.320270744105801, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 83
    },
    { "at": 20.3, "kind": "pillar", "path": "dive", "x": 0.7284513267688453, "w": 80
    },
    { "at": 22.4, "kind": "small", "path": "arc", "x": 0.1, "y": 0.13, "count": 4, "gap": 12, "fire": "aim1", "fireEvery": 83
    },
    { "at": 24.3, "kind": "small", "path": "dive", "x": 0.6689288777764886, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 83
    },
    { "at": 26.3, "kind": "small", "path": "swoopR", "x": 0.5575558000709862, "count": 8, "gap": 13, "fire": "aimLine", "fireEvery": 132
    },
    { "at": 28.9, "kind": "small", "path": "swoopL", "x": 0.6611012610606849, "count": 7, "gap": 11, "fire": "down2", "fireEvery": 132
    },
    { "at": 30.7, "kind": "pillar", "path": "dive", "x": 0.6846641216892749, "w": 80
    },
    { "at": 33.1, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 35.5, "kind": "medium", "path": "hover", "x": 0.48860569356475025, "fire": "ring16", "fireEvery": 39
    },
    { "at": 37.5, "kind": "small", "path": "pause", "x": 0.2980922341812402, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 83
    },
    { "at": 40, "kind": "pillar", "path": "dive", "x": 0.5556784050539135, "w": 80
    },
    { "at": 42.2, "kind": "medium", "path": "hover", "x": 0.6307053022319451, "fire": "swingFan", "fireEvery": 33
    },
    { "at": 44.3, "kind": "pillar", "path": "dive", "x": 0.5895947045879438, "w": 80
    },
    { "at": 46.1, "kind": "small", "path": "swoopR", "x": 0.5503190864343196, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 132
    },
    { "at": 55, "kind": "pillar", "path": "dive", "x": 0.78736404965166, "w": 80
    },
    { "at": 57, "kind": "small", "path": "swoopL", "x": 0.7719670806545764, "count": 6, "gap": 10, "fire": "down2", "fireEvery": 103
    },
    { "at": 59.1, "kind": "small", "path": "arc", "x": 0.1, "y": 0.22, "count": 5, "gap": 12, "fire": "down2", "fireEvery": 103
    },
    { "at": 61.6, "kind": "small", "path": "pause", "x": 0.6231179255992174, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 64
    },
    { "at": 63.9, "kind": "pillar", "path": "dive", "x": 0.4922855435870588, "w": 80
    },
    { "at": 65.9, "kind": "small", "path": "dive", "x": 0.7711128631606698, "count": 6, "gap": 11, "fire": "down2", "fireEvery": 103
    },
    { "at": 68.6, "kind": "small", "path": "arc", "x": 0.1, "y": 0.23, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 70.9, "kind": "pillar", "path": "dive", "x": 0.35833564160857345, "w": 80
    },
    { "at": 73.2, "kind": "small", "path": "arc", "x": 0.1, "y": 0.25, "count": 4, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 75.4, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 78.1, "kind": "small", "path": "swoopL", "x": 0.5097257594577969, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 80.9, "kind": "small", "path": "swoopR", "x": 0.31029082788154483, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 64
    },
    { "at": 83.3, "kind": "small", "path": "pause", "x": 0.5417805544100702, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 86.1, "kind": "pillar", "path": "dive", "x": 0.414299122733064, "w": 80
    },
    { "at": 88.8, "kind": "medium", "path": "hover", "x": 0.516639594337903, "fire": "aim5", "fireEvery": 30
    },
    { "at": 91.4, "kind": "medium", "path": "hover", "x": 0.3847745049279183, "fire": "swingFan", "fireEvery": 26
    },
    { "at": 93.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 47
    },
    { "at": 95.7, "kind": "small", "path": "dive", "x": 0.25964284618385136, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 103
    },
    { "at": 98, "kind": "small", "path": "pause", "x": 0.723069918854162, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 100.5, "kind": "small", "path": "swoopR", "x": 0.38947568722069265, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 64
    },
    { "at": 102.6, "kind": "pillar", "path": "dive", "x": 0.4364176742266863, "w": 80
    },
    { "at": 105.1, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 107.8, "kind": "medium", "path": "hover", "x": 0.7344648499274626, "fire": "aim5", "fireEvery": 30
    },
    { "at": 109.9, "kind": "medium", "path": "hover", "x": 0.6750279804691672, "fire": "aim5", "fireEvery": 30
    },
    { "at": 111.7, "kind": "small", "path": "sine", "x": 0.608344296971336, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 103
    },
    { "at": 113.9, "kind": "pillar", "path": "dive", "x": 0.3033115312922746, "w": 80
    },
    { "at": 116.6, "kind": "ground", "path": "ground", "x": 0.8132656190078705, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 47
    },
    { "at": 118.5, "kind": "ground", "path": "ground", "x": 0.2634025977691635, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 47
    },
    { "at": 121, "kind": "medium", "path": "hover", "x": 0.49143600079696625, "fire": "aim5", "fireEvery": 30
    },
    { "at": 123.2, "kind": "medium", "path": "hover", "x": 0.5994748922530562, "fire": "fan9", "fireEvery": 30
    },
    { "at": 125.7, "kind": "small", "path": "dive", "x": 0.7202266155276447, "count": 8, "gap": 11, "fire": "down2", "fireEvery": 103
    },
    { "at": 127.8, "kind": "small", "path": "sine", "x": 0.6080023367656395, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 103
    }
  ]
};
export default S;
