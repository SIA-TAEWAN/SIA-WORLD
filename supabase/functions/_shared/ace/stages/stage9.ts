// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 9,
  "name": "얼음 산맥",
  "animal": "monkey",
  "floor": "floor-r11",
  "ground": "ice",
  "snow": true,
  "bulletSpeed": 1.12,
  "length": 130,
  "midboss": {
    "at": 52,
    "id": "snowfog"
  },
  "boss": "yeti",
  "waves": [
    { "at": 2, "kind": "small", "path": "dive", "x": 0.2992749887518585, "count": 8, "gap": 10
    },
    { "at": 4.7, "kind": "small", "path": "swoopL", "x": 0.6243592151906341, "count": 7, "gap": 12
    },
    { "at": 6.8, "kind": "small", "path": "dive", "x": 0.4129795772023499, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 97
    },
    { "at": 9.3, "kind": "small", "path": "swoopR", "x": 0.6581006755121053, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 97
    },
    { "at": 11.8, "kind": "small", "path": "swoopL", "x": 0.6501014070585369, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 97
    },
    { "at": 14.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 71
    },
    { "at": 16.9, "kind": "medium", "path": "hover", "x": 0.6669828487792984, "fire": "slowRing", "fireEvery": 45
    },
    { "at": 19.1, "kind": "ground", "path": "ground", "x": 0.40263014617376025, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 71
    },
    { "at": 21.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 97
    },
    { "at": 24.4, "kind": "medium", "path": "hover", "x": 0.42193650489207357, "fire": "aim5", "fireEvery": 45
    },
    { "at": 26.6, "kind": "ground", "path": "ground", "x": 0.21750962589867412, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 71
    },
    { "at": 28.8, "kind": "medium", "path": "hover", "x": 0.3263437212444842, "fire": "slowRing", "fireEvery": 45
    },
    { "at": 31.2, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 33.9, "kind": "ground", "path": "ground", "x": 0.6232123334426433, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 35.8, "kind": "medium", "path": "hover", "x": 0.5871500183129683, "fire": "aim5", "fireEvery": 45
    },
    { "at": 38.5, "kind": "small", "path": "swoopR", "x": 0.25825267666950824, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 97
    },
    { "at": 40.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 42.6, "kind": "medium", "path": "hover", "x": 0.393231964437291, "fire": "slowRing", "fireEvery": 45
    },
    { "at": 45.2, "kind": "small", "path": "dive", "x": 0.7497393101453782, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 97
    },
    { "at": 47, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 55.3, "kind": "small", "path": "dive", "x": 0.5934212549123913, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 57.4, "kind": "small", "path": "dive", "x": 0.42323032249696557, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 76
    },
    { "at": 60, "kind": "small", "path": "swoopL", "x": 0.2864234005101025, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 76
    },
    { "at": 62.8, "kind": "small", "path": "swoopR", "x": 0.48848396353423595, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 65.5, "kind": "small", "path": "swoopR", "x": 0.39166571591049437, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 67.5, "kind": "small", "path": "swoopR", "x": 0.7789467481430621, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 69.8, "kind": "ground", "path": "ground", "x": 0.6639686495764181, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 72, "kind": "ground", "path": "ground", "x": 0.7969587735133246, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 74.4, "kind": "small", "path": "swoopL", "x": 0.44181557060219345, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 76
    },
    { "at": 76.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 56
    },
    { "at": 79.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 81.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 56
    },
    { "at": 84.2, "kind": "medium", "path": "hover", "x": 0.33699355623684824, "fire": "ring16", "fireEvery": 35
    },
    { "at": 86.3, "kind": "small", "path": "dive", "x": 0.7860827367287129, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 88.9, "kind": "ground", "path": "ground", "x": 0.34068379299715157, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 56
    },
    { "at": 91.3, "kind": "small", "path": "dive", "x": 0.7455677355639636, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 93.5, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 96.1, "kind": "ground", "path": "ground", "x": 0.4748187193414196, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 98.8, "kind": "medium", "path": "hover", "x": 0.31687548698391765, "fire": "aim5", "fireEvery": 35
    },
    { "at": 101.2, "kind": "ground", "path": "ground", "x": 0.21162148111034185, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 56
    },
    { "at": 103.4, "kind": "small", "path": "swoopR", "x": 0.4433140735607594, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 106.2, "kind": "medium", "path": "hover", "x": 0.38952824636362493, "fire": "ring16", "fireEvery": 35
    },
    { "at": 108.6, "kind": "small", "path": "dive", "x": 0.5292551848106086, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 111.3, "kind": "small", "path": "dive", "x": 0.2875109076034278, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 113.4, "kind": "small", "path": "swoopR", "x": 0.5549159202259034, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 76
    },
    { "at": 115.7, "kind": "medium", "path": "hover", "x": 0.5556657526176423, "fire": "slowRing", "fireEvery": 35
    },
    { "at": 117.8, "kind": "small", "path": "swoopR", "x": 0.41937164352275436, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 119.6, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 121.8, "kind": "medium", "path": "hover", "x": 0.6191678664181381, "fire": "ring16", "fireEvery": 35
    },
    { "at": 123.7, "kind": "small", "path": "swoopR", "x": 0.42367692328989504, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 76
    }
  ]
};
export default S;
