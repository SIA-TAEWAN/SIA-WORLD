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
    { "at": 4.7, "kind": "small", "path": "dive", "x": 0.421359877474606, "count": 7, "gap": 13
    },
    { "at": 7.3, "kind": "small", "path": "swoopL", "x": 0.44949694140814245, "count": 6, "gap": 10, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 9.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 12.1, "kind": "small", "path": "swoopL", "x": 0.6098973830230534, "count": 8, "gap": 12, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 14.7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 99
    },
    { "at": 17.4, "kind": "medium", "path": "hover", "x": 0.6564191681100056, "fire": "petal", "fireEvery": 63
    },
    { "at": 20.1, "kind": "medium", "path": "hover", "x": 0.28433517075609416, "fire": "aim3", "fireEvery": 63
    },
    { "at": 22.9, "kind": "ground", "path": "ground", "x": 0.23753589307889342, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 99
    },
    { "at": 24.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 99
    },
    { "at": 26.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 28.9, "kind": "small", "path": "swoopL", "x": 0.5466842259280383, "count": 8, "gap": 13, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 31.2, "kind": "small", "path": "swoopL", "x": 0.524322738358751, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 135
    },
    { "at": 33.6, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 36.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 99
    },
    { "at": 39.1, "kind": "ground", "path": "ground", "x": 0.7347198516828939, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 99
    },
    { "at": 41.5, "kind": "small", "path": "dive", "x": 0.3818283092230559, "count": 8, "gap": 10, "fire": "petalFan", "fireEvery": 198
    },
    { "at": 43.6, "kind": "small", "path": "swoopR", "x": 0.4021987308748066, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 135
    },
    { "at": 45.8, "kind": "small", "path": "swoopL", "x": 0.22345678326673807, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 135
    },
    { "at": 54.8, "kind": "medium", "path": "hover", "x": 0.6106230163713917, "fire": "petalFan", "fireEvery": 49
    },
    { "at": 57, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 58.9, "kind": "medium", "path": "hover", "x": 0.4196784516097978, "fire": "petal", "fireEvery": 49
    },
    { "at": 61.3, "kind": "ground", "path": "ground", "x": 0.2844685374759137, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 63.3, "kind": "small", "path": "swoopL", "x": 0.2381955174729228, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 105
    },
    { "at": 65.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 68, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 70.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 72.4, "kind": "ground", "path": "ground", "x": 0.5831187960458919, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 74.4, "kind": "medium", "path": "hover", "x": 0.5804865788668394, "fire": "aim3", "fireEvery": 49
    },
    { "at": 76.7, "kind": "medium", "path": "hover", "x": 0.5061141978949308, "fire": "aim3", "fireEvery": 49
    },
    { "at": 79.2, "kind": "small", "path": "dive", "x": 0.4464878863655031, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 81.3, "kind": "medium", "path": "hover", "x": 0.5712444130331278, "fire": "aim3", "fireEvery": 49
    },
    { "at": 83.3, "kind": "small", "path": "swoopR", "x": 0.6545057185925542, "count": 7, "gap": 12, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 85.6, "kind": "small", "path": "swoopL", "x": 0.7380227745044976, "count": 5, "gap": 10, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 87.5, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 90.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 92.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 105
    },
    { "at": 94.5, "kind": "small", "path": "swoopR", "x": 0.7333316255826503, "count": 6, "gap": 13, "fire": "petalFan", "fireEvery": 154
    },
    { "at": 96.4, "kind": "ground", "path": "ground", "x": 0.5421700879698619, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 98.7, "kind": "small", "path": "dive", "x": 0.2418481005355716, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 105
    },
    { "at": 101.1, "kind": "ground", "path": "ground", "x": 0.6322210284881293, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 77
    },
    { "at": 103, "kind": "small", "path": "dive", "x": 0.74914407026954, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 105
    },
    { "at": 105.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 107, "kind": "ground", "path": "ground", "x": 0.6491094317287206, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 77
    },
    { "at": 109.7, "kind": "medium", "path": "hover", "x": 0.2602747830096632, "fire": "petalFan", "fireEvery": 49
    },
    { "at": 112, "kind": "small", "path": "swoopR", "x": 0.3600466680247337, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 105
    },
    { "at": 113.8, "kind": "small", "path": "swoopL", "x": 0.7636840786319226, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 105
    },
    { "at": 115.8, "kind": "medium", "path": "hover", "x": 0.3106890917988494, "fire": "petal", "fireEvery": 49
    }
  ]
};
export default S;
