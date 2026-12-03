// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 3,
  "name": "대나무 숲",
  "animal": "tiger",
  "floor": "floor-r05",
  "ground": "bamboo",
  "bulletSpeed": 0.94,
  "length": 118,
  "midboss": {
    "at": 52,
    "id": "kites"
  },
  "boss": "tanuki",
  "waves": [
    { "at": 2, "kind": "small", "path": "dive", "x": 0.5378914227243513, "count": 8, "gap": 13
    },
    { "at": 4.7, "kind": "ground", "path": "ground", "x": 0.6529382457491011, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 6.9, "kind": "small", "path": "swoopL", "x": 0.4523978363722563, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 143
    },
    { "at": 9.3, "kind": "small", "path": "swoopL", "x": 0.4192347019445151, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 143
    },
    { "at": 12, "kind": "small", "path": "swoopR", "x": 0.6677342204842716, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 143
    },
    { "at": 14.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 143
    },
    { "at": 16.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 19.3, "kind": "small", "path": "dive", "x": 0.3006911804433912, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 143
    },
    { "at": 21.4, "kind": "small", "path": "swoopR", "x": 0.6650620912667364, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 143
    },
    { "at": 23.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 26.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 28.5, "kind": "ground", "path": "ground", "x": 0.1706139716086909, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 30.5, "kind": "small", "path": "swoopL", "x": 0.6496759279631078, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 143
    },
    { "at": 32.6, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 143
    },
    { "at": 35, "kind": "medium", "path": "hover", "x": 0.5624904405558482, "fire": "aim3", "fireEvery": 67
    },
    { "at": 37.3, "kind": "small", "path": "swoopR", "x": 0.489749395661056, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 143
    },
    { "at": 39.1, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 41, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 143
    },
    { "at": 43.5, "kind": "small", "path": "dive", "x": 0.6555431162938475, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 143
    },
    { "at": 46.2, "kind": "ground", "path": "ground", "x": 0.4531086360337212, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 55.1, "kind": "small", "path": "swoopR", "x": 0.4866515595000237, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 111
    },
    { "at": 57.3, "kind": "small", "path": "swoopR", "x": 0.6785206969361752, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 111
    },
    { "at": 59.7, "kind": "small", "path": "swoopL", "x": 0.25203878656029705, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 111
    },
    { "at": 62.4, "kind": "small", "path": "dive", "x": 0.5626550075598061, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 111
    },
    { "at": 64.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 67.3, "kind": "ground", "path": "ground", "x": 0.21798783482518047, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 69.7, "kind": "small", "path": "dive", "x": 0.6940378668718039, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 111
    },
    { "at": 71.9, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 74.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 76.5, "kind": "ground", "path": "ground", "x": 0.35589132648892696, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 79.1, "kind": "small", "path": "swoopR", "x": 0.31434117527678607, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 111
    },
    { "at": 81.3, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 84, "kind": "small", "path": "swoopR", "x": 0.34620624599047006, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 111
    },
    { "at": 86.1, "kind": "ground", "path": "ground", "x": 0.37799605356995014, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 88.4, "kind": "ground", "path": "ground", "x": 0.6282435457222163, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 90.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 92.4, "kind": "ground", "path": "ground", "x": 0.7899160798639059, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 94.2, "kind": "ground", "path": "ground", "x": 0.47014020641800014, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 96.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 99.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 101.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 104, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 111
    },
    { "at": 106, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 108.6, "kind": "ground", "path": "ground", "x": 0.5336658480577171, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 111.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 111
    },
    { "at": 113.8, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 111
    }
  ]
};
export default S;
