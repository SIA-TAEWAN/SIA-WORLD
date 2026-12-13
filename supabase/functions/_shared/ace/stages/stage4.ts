// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 4,
  "name": "벚꽃 계곡",
  "animal": "rabbit",
  "floor": "floor-r08",
  "ground": "castle",
  "bulletSpeed": 0.97,
  "length": 120,
  "midboss": {
    "at": 52,
    "id": "petals"
  },
  "boss": "gumiho",
  "waves": [
    { "at": 2, "kind": "ground", "path": "ground", "x": 0.8211451841052622, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 4.7, "kind": "small", "path": "arc", "x": 0.1, "y": 0.19, "count": 6, "gap": 12
    },
    { "at": 7.3, "kind": "small", "path": "dive", "x": 0.3504562871996313, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 135
    },
    { "at": 9.9, "kind": "small", "path": "dive", "x": 0.4829626356484368, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 216
    },
    { "at": 12.4, "kind": "small", "path": "sine", "x": 0.33151497854851186, "count": 5, "gap": 13, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 14.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 17, "kind": "small", "path": "swoopL", "x": 0.23765716096386313, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 135
    },
    { "at": 19.3, "kind": "medium", "path": "hover", "x": 0.332172742462717, "fire": "petal", "fireEvery": 63
    },
    { "at": 21.2, "kind": "small", "path": "swoopL", "x": 0.4346961670089513, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 135
    },
    { "at": 23.9, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 26.7, "kind": "small", "path": "sine", "x": 0.30523705820087343, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 135
    },
    { "at": 28.6, "kind": "ground", "path": "ground", "x": 0.8262031903723255, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 99
    },
    { "at": 31.3, "kind": "small", "path": "dive", "x": 0.46885596923530104, "count": 6, "gap": 11, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 33.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 36.2, "kind": "small", "path": "swoopR", "x": 0.2888198422268033, "count": 6, "gap": 12, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 38.3, "kind": "medium", "path": "hover", "x": 0.7064841332612559, "fire": "petal", "fireEvery": 63
    },
    { "at": 40.9, "kind": "small", "path": "dive", "x": 0.566373809822835, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 135
    },
    { "at": 43.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 45, "kind": "medium", "path": "hover", "x": 0.3321643538074568, "fire": "petalFan", "fireEvery": 63
    },
    { "at": 47.4, "kind": "ground", "path": "ground", "x": 0.2844685374759137, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 54.3, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 56.2, "kind": "small", "path": "pause", "x": 0.2542689775582403, "count": 8, "gap": 12, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 58.1, "kind": "medium", "path": "hover", "x": 0.5918372632004321, "fire": "twist", "fireEvery": 70
    },
    { "at": 60.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 62.7, "kind": "ground", "path": "ground", "x": 0.5831187960458919, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 64.7, "kind": "medium", "path": "hover", "x": 0.6349061452783644, "fire": "aim3", "fireEvery": 49
    },
    { "at": 67, "kind": "medium", "path": "hover", "x": 0.6770466254092753, "fire": "aim3", "fireEvery": 49
    },
    { "at": 69.5, "kind": "small", "path": "swoopL", "x": 0.4464878863655031, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 168
    },
    { "at": 71.6, "kind": "medium", "path": "hover", "x": 0.7191472472622991, "fire": "aim3", "fireEvery": 49
    },
    { "at": 73.6, "kind": "small", "path": "sine", "x": 0.5589561474043876, "count": 6, "gap": 12, "fire": "aimLine", "fireEvery": 168
    },
    { "at": 75.8, "kind": "medium", "path": "hover", "x": 0.299792118021287, "fire": "twist", "fireEvery": 70
    },
    { "at": 77.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 80.3, "kind": "small", "path": "sine", "x": 0.5139690398238599, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 82.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 84.9, "kind": "small", "path": "sine", "x": 0.6164631083374843, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 105
    },
    { "at": 86.9, "kind": "small", "path": "dive", "x": 0.46839895923621955, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 168
    },
    { "at": 89.7, "kind": "small", "path": "dive", "x": 0.47221666425466535, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 168
    },
    { "at": 92.2, "kind": "ground", "path": "ground", "x": 0.5881674639647826, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 94.8, "kind": "small", "path": "swoopR", "x": 0.31268445230089126, "count": 7, "gap": 10, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 96.8, "kind": "small", "path": "sine", "x": 0.2602747830096632, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 105
    },
    { "at": 99.5, "kind": "small", "path": "pause", "x": 0.4383720766287297, "count": 8, "gap": 10, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 102.2, "kind": "medium", "path": "hover", "x": 0.7197367321932688, "fire": "twist", "fireEvery": 70
    },
    { "at": 104.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 106, "kind": "ground", "path": "ground", "x": 0.2575974558480084, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 108.2, "kind": "small", "path": "dive", "x": 0.4732250472996384, "count": 7, "gap": 10, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 110.9, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 113.2, "kind": "medium", "path": "hover", "x": 0.5125221713678911, "fire": "aim3", "fireEvery": 49
    },
    { "at": 115.2, "kind": "small", "path": "sine", "x": 0.5300632760627195, "count": 6, "gap": 11, "fire": "petalFan", "fireEvery": 154
    }
  ]
};
export default S;
