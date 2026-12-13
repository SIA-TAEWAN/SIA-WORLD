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
    { "at": 2, "kind": "small", "path": "swoopR", "x": 0.3721523068379611, "count": 8, "gap": 12
    },
    { "at": 4, "kind": "small", "path": "dive", "x": 0.49580499213188883, "count": 5, "dx": 70, "gap": 10, "v": true
    },
    { "at": 6.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aimLine", "fireEvery": 168
    },
    { "at": 8.6, "kind": "small", "path": "swoopR", "x": 0.48017109734937546, "count": 7, "gap": 11, "fire": "aimLine", "fireEvery": 168
    },
    { "at": 11.3, "kind": "ground", "path": "ground", "x": 0.7564816023921593, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 13.5, "kind": "medium", "path": "hover", "x": 0.4115868079243228, "fire": "aim5", "fireEvery": 49
    },
    { "at": 16.3, "kind": "medium", "path": "hover", "x": 0.26266331679653376, "fire": "ring16", "fireEvery": 49
    },
    { "at": 18.6, "kind": "medium", "path": "hover", "x": 0.6032949915388599, "fire": "aim5", "fireEvery": 49
    },
    { "at": 20.7, "kind": "ground", "path": "ground", "x": 0.6282166914315894, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 23.2, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 25.7, "kind": "small", "path": "swoopL", "x": 0.7635608636774123, "count": 6, "gap": 10, "fire": "down2", "fireEvery": 168
    },
    { "at": 27.8, "kind": "small", "path": "swoopR", "x": 0.4008426235988736, "count": 8, "gap": 12, "fire": "down2", "fireEvery": 168
    },
    { "at": 29.9, "kind": "small", "path": "sine", "x": 0.6686661017592996, "count": 7, "gap": 12, "fire": "down2", "fireEvery": 168
    },
    { "at": 32.1, "kind": "small", "path": "pause", "x": 0.702053591515869, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 105
    },
    { "at": 34, "kind": "small", "path": "pause", "x": 0.6029946806840598, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 105
    },
    { "at": 36.2, "kind": "small", "path": "sine", "x": 0.29341695469338447, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 38.6, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 41.3, "kind": "small", "path": "sine", "x": 0.5027604102855547, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 168
    },
    { "at": 43.9, "kind": "small", "path": "swoopL", "x": 0.6627323559485376, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 168
    },
    { "at": 46.1, "kind": "small", "path": "swoopR", "x": 0.5542046059388668, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 54.8, "kind": "small", "path": "dive", "x": 0.628222452593036, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 82
    },
    { "at": 56.8, "kind": "medium", "path": "hover", "x": 0.4536125857848674, "fire": "spin3", "fireEvery": 7
    },
    { "at": 59.2, "kind": "small", "path": "sine", "x": 0.6031849585706368, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 82
    },
    { "at": 61.8, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 63.9, "kind": "small", "path": "swoopL", "x": 0.7076201853808015, "count": 8, "gap": 12, "fire": "aimLine", "fireEvery": 131
    },
    { "at": 66.3, "kind": "ground", "path": "ground", "x": 0.5807027192553506, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 68.5, "kind": "medium", "path": "hover", "x": 0.5657378118485212, "fire": "spin3", "fireEvery": 7
    },
    { "at": 70.6, "kind": "medium", "path": "hover", "x": 0.610859926440753, "fire": "aim5", "fireEvery": 38
    },
    { "at": 72.9, "kind": "small", "path": "swoopL", "x": 0.632548023480922, "count": 7, "gap": 12, "fire": "down2", "fireEvery": 131
    },
    { "at": 75.5, "kind": "small", "path": "swoopR", "x": 0.45418973653577266, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 82
    },
    { "at": 78, "kind": "medium", "path": "hover", "x": 0.6215050126193091, "fire": "spin3", "fireEvery": 7
    },
    { "at": 80.3, "kind": "ground", "path": "ground", "x": 0.37293762371409683, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 82.9, "kind": "small", "path": "dive", "x": 0.20335704456083478, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 82
    },
    { "at": 85.4, "kind": "small", "path": "arc", "x": 0.1, "y": 0.19, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 82
    },
    { "at": 87.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 90.3, "kind": "medium", "path": "hover", "x": 0.7298538547474891, "fire": "ring16", "fireEvery": 38
    },
    { "at": 92.3, "kind": "small", "path": "dive", "x": 0.45323463096283373, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 131
    },
    { "at": 94.6, "kind": "small", "path": "pause", "x": 0.3174001988954842, "count": 7, "gap": 11, "fire": "down2", "fireEvery": 131
    },
    { "at": 97.3, "kind": "small", "path": "pause", "x": 0.753474765503779, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 131
    },
    { "at": 99.8, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 102.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 104.3, "kind": "small", "path": "sine", "x": 0.4633423244813457, "count": 7, "gap": 13, "fire": "aimLine", "fireEvery": 131
    },
    { "at": 106.6, "kind": "small", "path": "dive", "x": 0.4029187356587499, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 131
    },
    { "at": 108.9, "kind": "small", "path": "sine", "x": 0.30420157697517425, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 82
    },
    { "at": 111.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 113.4, "kind": "small", "path": "arc", "x": 0.1, "y": 0.25, "count": 4, "gap": 12, "fire": "down2", "fireEvery": 131
    },
    { "at": 115.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 60
    },
    { "at": 117.6, "kind": "small", "path": "sine", "x": 0.36725499585736543, "count": 5, "gap": 11, "fire": "down2", "fireEvery": 131
    },
    { "at": 120, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 60
    },
    { "at": 121.9, "kind": "medium", "path": "hover", "x": 0.31172652170062065, "fire": "spin3", "fireEvery": 7
    }
  ]
};
export default S;
