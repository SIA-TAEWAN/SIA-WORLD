// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 7,
  "name": "사막 협곡",
  "animal": "horse",
  "floor": "floor-r03",
  "ground": "sandtank",
  "bulletSpeed": 1.06,
  "length": 126,
  "midboss": {
    "at": 52,
    "id": "tanks"
  },
  "boss": "sandworm",
  "waves": [
    { "at": 2, "kind": "small", "path": "swoopL", "x": 0.7242373771499842, "count": 6, "gap": 13
    },
    { "at": 4, "kind": "small", "path": "swoopR", "x": 0.4107923216652125, "count": 8, "gap": 11
    },
    { "at": 6, "kind": "ground", "path": "ground", "x": 0.23341342608910054, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 8.5, "kind": "ground", "path": "ground", "x": 0.3602393195498734, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 10.9, "kind": "small", "path": "dive", "x": 0.5042597512248903, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 13.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 15.7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 17.5, "kind": "small", "path": "dive", "x": 0.42419127193279565, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 113
    },
    { "at": 19.9, "kind": "ground", "path": "ground", "x": 0.733528942312114, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 22.3, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 24.7, "kind": "ground", "path": "ground", "x": 0.30997648087795826, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 26.7, "kind": "ground", "path": "ground", "x": 0.4741624834947288, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 29.2, "kind": "small", "path": "swoopL", "x": 0.25982608324848117, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 31.9, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 34, "kind": "ground", "path": "ground", "x": 0.7324616201454773, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 35.9, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 38.5, "kind": "ground", "path": "ground", "x": 0.6301817846950143, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 41, "kind": "small", "path": "dive", "x": 0.5611176307313144, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 113
    },
    { "at": 43.4, "kind": "small", "path": "swoopL", "x": 0.7211679168045522, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 113
    },
    { "at": 45.7, "kind": "small", "path": "dive", "x": 0.6204923181794584, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 54.6, "kind": "small", "path": "dive", "x": 0.36295096995308995, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 57, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 59.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 61.3, "kind": "small", "path": "swoopR", "x": 0.786903657251969, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 63.3, "kind": "ground", "path": "ground", "x": 0.4720731747336685, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 65.3, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 67.8, "kind": "small", "path": "dive", "x": 0.2913808775600046, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 88
    },
    { "at": 70.6, "kind": "ground", "path": "ground", "x": 0.648440378694795, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 73.3, "kind": "ground", "path": "ground", "x": 0.5794928020099178, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 75.2, "kind": "small", "path": "dive", "x": 0.5856804653536528, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 88
    },
    { "at": 77.2, "kind": "small", "path": "dive", "x": 0.38515001400373877, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 79.4, "kind": "small", "path": "swoopL", "x": 0.24946536011993886, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 81.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 88
    },
    { "at": 84.2, "kind": "small", "path": "dive", "x": 0.6041748874355107, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 86.9, "kind": "medium", "path": "hover", "x": 0.2677790015004575, "fire": "bigAim", "fireEvery": 41
    },
    { "at": 89.6, "kind": "small", "path": "dive", "x": 0.580818800162524, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 91.9, "kind": "ground", "path": "ground", "x": 0.2820985203841701, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 93.8, "kind": "ground", "path": "ground", "x": 0.7858499061781913, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 96, "kind": "small", "path": "swoopL", "x": 0.284569570235908, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 88
    },
    { "at": 97.9, "kind": "small", "path": "dive", "x": 0.22119962642900648, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 88
    },
    { "at": 100.4, "kind": "ground", "path": "ground", "x": 0.7363644365454093, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 102.2, "kind": "medium", "path": "hover", "x": 0.7199520752765238, "fire": "bigAim", "fireEvery": 41
    },
    { "at": 105, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 107.4, "kind": "ground", "path": "ground", "x": 0.32792007296811787, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 109.2, "kind": "small", "path": "dive", "x": 0.5587033127900213, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 111.2, "kind": "small", "path": "swoopR", "x": 0.5331338191404938, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 113.8, "kind": "small", "path": "dive", "x": 0.795667540235445, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 116.2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 88
    },
    { "at": 118.3, "kind": "small", "path": "dive", "x": 0.2562039311043918, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 88
    },
    { "at": 121, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 64
    }
  ]
};
export default S;
