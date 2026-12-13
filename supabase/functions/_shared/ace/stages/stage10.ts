// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 10,
  "name": "폐허 성곽",
  "animal": "rooster",
  "floor": "floor-r07",
  "ground": "ruin",
  "bulletSpeed": 1.15,
  "length": 132,
  "midboss": {
    "at": 52,
    "id": "riders"
  },
  "boss": "skeleton",
  "waves": [
    { "at": 2, "kind": "small", "path": "dive", "x": 0.2591048051137477, "count": 5, "gap": 10
    },
    { "at": 4.7, "kind": "small", "path": "sine", "x": 0.28253492806106806, "count": 8, "gap": 12
    },
    { "at": 7.5, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 9.8, "kind": "small", "path": "sine", "x": 0.5729425695026293, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 12.2, "kind": "small", "path": "swoopL", "x": 0.4901295762974769, "count": 5, "gap": 13, "fire": "down2", "fireEvery": 144
    },
    { "at": 14.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 144
    },
    { "at": 16, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 90
    },
    { "at": 18, "kind": "small", "path": "dive", "x": 0.34319281615316866, "count": 5, "gap": 10, "fire": "aimLine", "fireEvery": 144
    },
    { "at": 20.2, "kind": "small", "path": "pause", "x": 0.7761676331516356, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 90
    },
    { "at": 22.1, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 24.7, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 27.4, "kind": "small", "path": "swoopL", "x": 0.7832273052074015, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 29.7, "kind": "small", "path": "dive", "x": 0.3786672015674412, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 90
    },
    { "at": 32.4, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 34.3, "kind": "ground", "path": "popup", "x": 0.71147631094791, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 36.9, "kind": "medium", "path": "hover", "x": 0.5378799884347245, "fire": "aim5", "fireEvery": 42
    },
    { "at": 38.8, "kind": "ground", "path": "popup", "x": 0.335677650035359, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 40.7, "kind": "small", "path": "sine", "x": 0.4947088645305484, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 90
    },
    { "at": 43.5, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 45.7, "kind": "ground", "path": "popup", "x": 0.4284420856740325, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 47.7, "kind": "small", "path": "dive", "x": 0.5675211168359965, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 144
    },
    { "at": 54.9, "kind": "small", "path": "swoopR", "x": 0.7509100988507271, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 57.3, "kind": "small", "path": "dive", "x": 0.3708733724430203, "count": 5, "gap": 10, "fire": "aimLine", "fireEvery": 112
    },
    { "at": 60.1, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 61.9, "kind": "small", "path": "arc", "x": 0.9, "y": 0.27, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 112
    },
    { "at": 64.1, "kind": "small", "path": "arc", "x": 0.9, "y": 0.21, "count": 4, "gap": 12, "fire": "aimLine", "fireEvery": 112
    },
    { "at": 66.5, "kind": "small", "path": "pause", "x": 0.6529037069529295, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 112
    },
    { "at": 68.7, "kind": "ground", "path": "popup", "x": 0.6832636532140896, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 71.4, "kind": "ground", "path": "popup", "x": 0.1798507169820368, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 73.2, "kind": "ground", "path": "popup", "x": 0.506923082540743, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 75.6, "kind": "small", "path": "pause", "x": 0.579956876905635, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 70
    },
    { "at": 78, "kind": "small", "path": "swoopR", "x": 0.42899752240628003, "count": 5, "gap": 10, "fire": "aimLine", "fireEvery": 112
    },
    { "at": 80.4, "kind": "small", "path": "arc", "x": 0.9, "y": 0.25, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 112
    },
    { "at": 83.1, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 85.1, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 87.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 70
    },
    { "at": 89.3, "kind": "small", "path": "sine", "x": 0.5847081495681777, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 70
    },
    { "at": 92, "kind": "small", "path": "dive", "x": 0.440672391327098, "count": 5, "gap": 11, "fire": "down2", "fireEvery": 112
    },
    { "at": 93.8, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 95.9, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 98.1, "kind": "small", "path": "dive", "x": 0.546084602875635, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 70
    },
    { "at": 100.2, "kind": "ground", "path": "popup", "x": 0.8269068577326834, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 103, "kind": "small", "path": "pause", "x": 0.2143542123027146, "count": 8, "gap": 13, "fire": "down2", "fireEvery": 112
    },
    { "at": 105.2, "kind": "medium", "path": "hover", "x": 0.6419181982055306, "fire": "cross4", "fireEvery": 28
    },
    { "at": 107.5, "kind": "ground", "path": "popup", "x": 0.5068798520369455, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 109.8, "kind": "small", "path": "sine", "x": 0.26975698850583285, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 70
    },
    { "at": 111.7, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 114.1, "kind": "ground", "path": "popup", "x": 0.7584415782010182, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 116.6, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 118.5, "kind": "ground", "path": "popup", "x": 0.22022151532582937, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 120.5, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 123, "kind": "small", "path": "swoopL", "x": 0.4132042907178402, "count": 8, "gap": 13, "fire": "down2", "fireEvery": 112
    },
    { "at": 124.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 112
    },
    { "at": 127.5, "kind": "ground", "path": "popup", "x": 0.2818629846442491, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    }
  ]
};
export default S;
