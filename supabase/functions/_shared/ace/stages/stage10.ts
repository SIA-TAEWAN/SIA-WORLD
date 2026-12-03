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
    { "at": 2, "kind": "small", "path": "swoopR", "x": 0.5642387015279382, "count": 8, "gap": 12
    },
    { "at": 3.9, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 6.2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 90
    },
    { "at": 8.1, "kind": "small", "path": "swoopR", "x": 0.776712403493002, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 90
    },
    { "at": 10.3, "kind": "small", "path": "dive", "x": 0.48899542628787457, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 90
    },
    { "at": 12.4, "kind": "small", "path": "swoopR", "x": 0.5896373420953751, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 14.6, "kind": "ground", "path": "popup", "x": 0.24358787529636172, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 16.5, "kind": "small", "path": "swoopL", "x": 0.6505871458910406, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 18.8, "kind": "small", "path": "swoopL", "x": 0.29872960806824267, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 90
    },
    { "at": 21.2, "kind": "small", "path": "swoopL", "x": 0.6208234842400998, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 90
    },
    { "at": 23.2, "kind": "medium", "path": "hover", "x": 0.6956053280737251, "fire": "bigAim", "fireEvery": 42
    },
    { "at": 25.4, "kind": "small", "path": "swoopL", "x": 0.2459366680122912, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 90
    },
    { "at": 27.4, "kind": "ground", "path": "popup", "x": 0.37064635420683767, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 36
    },
    { "at": 29.5, "kind": "small", "path": "swoopR", "x": 0.2886271017603576, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 32.2, "kind": "small", "path": "swoopL", "x": 0.7844202226959169, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 90
    },
    { "at": 34.3, "kind": "ground", "path": "popup", "x": 0.7435607142979279, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 36.6, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 39.1, "kind": "small", "path": "dive", "x": 0.46192652848549187, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 90
    },
    { "at": 41, "kind": "ground", "path": "popup", "x": 0.335677650035359, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 36
    },
    { "at": 43, "kind": "small", "path": "swoopR", "x": 0.3482098143547774, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 90
    },
    { "at": 45.5, "kind": "small", "path": "swoopL", "x": 0.3666064437944442, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 90
    },
    { "at": 47.4, "kind": "small", "path": "swoopL", "x": 0.3350619586650282, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 90
    },
    { "at": 54, "kind": "small", "path": "dive", "x": 0.6807403866667301, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 70
    },
    { "at": 56.1, "kind": "ground", "path": "popup", "x": 0.33533109654672444, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 58.5, "kind": "small", "path": "swoopR", "x": 0.7914293008856474, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 70
    },
    { "at": 60.6, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 62.8, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 65.4, "kind": "small", "path": "dive", "x": 0.7721267932094633, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 70
    },
    { "at": 68, "kind": "small", "path": "swoopR", "x": 0.5414083392359317, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 70.4, "kind": "small", "path": "dive", "x": 0.6529037069529295, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 72.6, "kind": "ground", "path": "popup", "x": 0.6832636532140896, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 75.3, "kind": "ground", "path": "popup", "x": 0.1798507169820368, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 77.1, "kind": "ground", "path": "popup", "x": 0.506923082540743, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 79.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 70
    },
    { "at": 81.9, "kind": "small", "path": "swoopL", "x": 0.5483296076301485, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 70
    },
    { "at": 84.2, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 86.7, "kind": "small", "path": "dive", "x": 0.7978464643005281, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 70
    },
    { "at": 89.3, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 91.4, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 93.3, "kind": "small", "path": "swoopR", "x": 0.45742237227968874, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 95.5, "kind": "small", "path": "swoopR", "x": 0.32416846570558844, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 70
    },
    { "at": 98.2, "kind": "small", "path": "swoopR", "x": 0.23266551564447582, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 70
    },
    { "at": 100.8, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 102.6, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 104.7, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 106.9, "kind": "small", "path": "dive", "x": 0.46397029715590177, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 70
    },
    { "at": 109.2, "kind": "small", "path": "swoopL", "x": 0.2056039764545858, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 70
    },
    { "at": 111.2, "kind": "small", "path": "swoopR", "x": 0.7436445001978427, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 113.9, "kind": "small", "path": "swoopL", "x": 0.4676183646079153, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 70
    },
    { "at": 116.2, "kind": "ground", "path": "popup", "x": 0.5068798520369455, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 118.5, "kind": "small", "path": "swoopR", "x": 0.7796039692591876, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 70
    },
    { "at": 120.6, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 122.4, "kind": "ground", "path": "popup", "x": 0.38213083348236976, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 28
    },
    { "at": 125.1, "kind": "ground", "path": "popup", "x": 0.3926911406219005, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 28
    },
    { "at": 127.7, "kind": "ground", "path": "popup", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 28
    }
  ]
};
export default S;
