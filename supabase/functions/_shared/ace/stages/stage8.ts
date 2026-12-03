// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 8,
  "name": "바람 고원",
  "animal": "sheep",
  "floor": "floor-r02",
  "ground": "castle",
  "wind": 3,
  "bulletSpeed": 1.09,
  "length": 128,
  "midboss": {
    "at": 52,
    "id": "windmill"
  },
  "boss": "tornado",
  "waves": [
    { "at": 2, "kind": "small", "path": "swoopL", "x": 0.34476253399625423, "count": 6, "gap": 13
    },
    { "at": 4.5, "kind": "ground", "path": "ground", "x": 0.5076280588051304, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 6.6, "kind": "small", "path": "swoopL", "x": 0.5633694832213223, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 9.4, "kind": "medium", "path": "hover", "x": 0.525178988231346, "fire": "aim5", "fireEvery": 7
    },
    { "at": 11.7, "kind": "medium", "path": "hover", "x": 0.5541262506740168, "fire": "aim5", "fireEvery": 7
    },
    { "at": 14.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 16.9, "kind": "small", "path": "swoopL", "x": 0.4716421503107995, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 105
    },
    { "at": 19, "kind": "small", "path": "swoopL", "x": 0.26780151329003277, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 21.2, "kind": "medium", "path": "hover", "x": 0.6032949915388599, "fire": "aim5", "fireEvery": 7
    },
    { "at": 23, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 25.6, "kind": "small", "path": "swoopR", "x": 0.7011644770856946, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 27.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 29.7, "kind": "ground", "path": "ground", "x": 0.40217709359712894, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 31.8, "kind": "small", "path": "swoopR", "x": 0.40592840551398696, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 34, "kind": "small", "path": "dive", "x": 0.5437841134145855, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 105
    },
    { "at": 36.7, "kind": "medium", "path": "hover", "x": 0.6683779929298908, "fire": "spiral4", "fireEvery": 7
    },
    { "at": 38.8, "kind": "ground", "path": "ground", "x": 0.7589197595836594, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 41.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 44, "kind": "small", "path": "swoopR", "x": 0.35093557140789927, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 46.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 56.2, "kind": "ground", "path": "ground", "x": 0.5064409573329612, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 58.7, "kind": "small", "path": "dive", "x": 0.6627323559485376, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 60.9, "kind": "small", "path": "swoopL", "x": 0.25997301856987176, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 82
    },
    { "at": 63.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 82
    },
    { "at": 65.7, "kind": "small", "path": "swoopR", "x": 0.21659808605909348, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 82
    },
    { "at": 67.6, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 69.8, "kind": "small", "path": "dive", "x": 0.6901104579679668, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 72.5, "kind": "ground", "path": "ground", "x": 0.48677278989925976, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 74.9, "kind": "ground", "path": "ground", "x": 0.3103602500399575, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 77.6, "kind": "small", "path": "swoopR", "x": 0.5491712025366724, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 80, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 82.5, "kind": "small", "path": "swoopL", "x": 0.4687675150111318, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 84.9, "kind": "small", "path": "dive", "x": 0.632548023480922, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 87.5, "kind": "small", "path": "swoopL", "x": 0.4831295291893184, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 82
    },
    { "at": 89.6, "kind": "small", "path": "swoopL", "x": 0.7824397119693458, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 91.6, "kind": "small", "path": "swoopL", "x": 0.3325158445164561, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 93.5, "kind": "small", "path": "swoopR", "x": 0.47911659232340753, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 96.2, "kind": "small", "path": "dive", "x": 0.2770597919356078, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 98.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 82
    },
    { "at": 100.7, "kind": "small", "path": "swoopL", "x": 0.3499229216948152, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 82
    },
    { "at": 103.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 105.2, "kind": "small", "path": "swoopL", "x": 0.5482000257819891, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 82
    },
    { "at": 107.2, "kind": "small", "path": "swoopL", "x": 0.7006051987875253, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 82
    },
    { "at": 109.8, "kind": "small", "path": "swoopR", "x": 0.2729732446372509, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 111.9, "kind": "small", "path": "swoopR", "x": 0.36742660449817777, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 114, "kind": "small", "path": "swoopR", "x": 0.6757206808310001, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 82
    },
    { "at": 116.5, "kind": "small", "path": "swoopL", "x": 0.6349238255992532, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 82
    },
    { "at": 119, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 121.4, "kind": "small", "path": "dive", "x": 0.4508856161497533, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 82
    },
    { "at": 123.9, "kind": "ground", "path": "ground", "x": 0.270267477678135, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 60
    }
  ]
};
export default S;
