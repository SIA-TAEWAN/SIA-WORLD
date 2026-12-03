// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 5,
  "name": "구름 위",
  "animal": "dragon",
  "floor": "floor-cloud",
  "ground": "castle",
  "sky": true,
  "bulletSpeed": 1,
  "length": 122,
  "midboss": {
    "at": 52,
    "id": "cloudship"
  },
  "boss": "raijin",
  "waves": [
    { "at": 2, "kind": "medium", "path": "hover", "x": 0.6949077548924834, "fire": "aim3", "fireEvery": 60
    },
    { "at": 4, "kind": "medium", "path": "hover", "x": 0.3422844106098637, "fire": "ring16", "fireEvery": 60
    },
    { "at": 5.9, "kind": "small", "path": "swoopR", "x": 0.20749160647392273, "count": 5, "gap": 11
    },
    { "at": 7.8, "kind": "small", "path": "swoopL", "x": 0.4763557368889451, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 128
    },
    { "at": 9.6, "kind": "bolt", "path": "dive", "x": 0.491068110615015, "w": 80
    },
    { "at": 12, "kind": "bolt", "path": "dive", "x": 0.2804670486832037, "w": 80
    },
    { "at": 13.9, "kind": "small", "path": "swoopR", "x": 0.4594039106275886, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 128
    },
    { "at": 16, "kind": "medium", "path": "hover", "x": 0.26304738223552704, "fire": "aim5", "fireEvery": 60
    },
    { "at": 17.9, "kind": "small", "path": "dive", "x": 0.4710563884116709, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 128
    },
    { "at": 20.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 128
    },
    { "at": 22.1, "kind": "small", "path": "dive", "x": 0.7576147626619787, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 128
    },
    { "at": 24.7, "kind": "ground", "path": "ground", "x": 0.4819195554824546, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 94
    },
    { "at": 27.4, "kind": "small", "path": "dive", "x": 0.22019026898778976, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 128
    },
    { "at": 29.2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 128
    },
    { "at": 31.4, "kind": "bolt", "path": "dive", "x": 0.4912543447921053, "w": 80
    },
    { "at": 33.5, "kind": "small", "path": "swoopR", "x": 0.658758192230016, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 128
    },
    { "at": 35.3, "kind": "small", "path": "swoopL", "x": 0.4842550243251026, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 128
    },
    { "at": 37.4, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 39.6, "kind": "small", "path": "swoopL", "x": 0.6139062563423068, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 128
    },
    { "at": 42, "kind": "bolt", "path": "dive", "x": 0.25244294027797876, "w": 80
    },
    { "at": 44.7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 94
    },
    { "at": 47.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 128
    },
    { "at": 55.7, "kind": "small", "path": "swoopR", "x": 0.667653479008004, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 99
    },
    { "at": 58.1, "kind": "medium", "path": "hover", "x": 0.6618590862490237, "fire": "aim3", "fireEvery": 46
    },
    { "at": 60.2, "kind": "bolt", "path": "dive", "x": 0.6366986421635374, "w": 80
    },
    { "at": 62.3, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 65.1, "kind": "medium", "path": "hover", "x": 0.5471006623702124, "fire": "ring16", "fireEvery": 46
    },
    { "at": 67.3, "kind": "bolt", "path": "dive", "x": 0.6147735221078618, "w": 80
    },
    { "at": 70, "kind": "medium", "path": "hover", "x": 0.498108972562477, "fire": "ring16", "fireEvery": 46
    },
    { "at": 72.6, "kind": "small", "path": "dive", "x": 0.39615932335145776, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 99
    },
    { "at": 75.3, "kind": "small", "path": "dive", "x": 0.22106535951606932, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 99
    },
    { "at": 77.8, "kind": "small", "path": "dive", "x": 0.6231004341039806, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 80.2, "kind": "small", "path": "dive", "x": 0.4556867116130888, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 99
    },
    { "at": 82, "kind": "ground", "path": "ground", "x": 0.642749303416349, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 73
    },
    { "at": 84.4, "kind": "small", "path": "swoopR", "x": 0.2852999125607312, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 86.8, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 89.1, "kind": "small", "path": "swoopL", "x": 0.3431722602341324, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 99
    },
    { "at": 90.9, "kind": "small", "path": "swoopL", "x": 0.6997132990509272, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 99
    },
    { "at": 93.3, "kind": "medium", "path": "hover", "x": 0.7416675713611767, "fire": "aim5", "fireEvery": 46
    },
    { "at": 95.7, "kind": "small", "path": "swoopL", "x": 0.49911740417592226, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 97.6, "kind": "small", "path": "dive", "x": 0.23133039916865528, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 100.1, "kind": "small", "path": "dive", "x": 0.7874049829319119, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 102.7, "kind": "bolt", "path": "dive", "x": 0.42666764974128457, "w": 80
    },
    { "at": 104.8, "kind": "small", "path": "dive", "x": 0.6959620524663478, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 99
    },
    { "at": 107.1, "kind": "bolt", "path": "dive", "x": 0.6743340025423095, "w": 80
    },
    { "at": 108.9, "kind": "small", "path": "swoopL", "x": 0.7494092602748423, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 99
    },
    { "at": 110.8, "kind": "bolt", "path": "dive", "x": 0.31598583643790334, "w": 80
    },
    { "at": 112.9, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 115.5, "kind": "bolt", "path": "dive", "x": 0.3839013449847698, "w": 80
    },
    { "at": 117.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 99
    }
  ]
};
export default S;
