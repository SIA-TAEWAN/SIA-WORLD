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
    { "at": 2, "kind": "small", "path": "pause", "x": 0.2992749887518585, "count": 8, "gap": 10
    },
    { "at": 4.7, "kind": "small", "path": "swoopR", "x": 0.5052309904247523, "count": 7, "gap": 11
    },
    { "at": 7.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 156
    },
    { "at": 9.8, "kind": "small", "path": "sine", "x": 0.46765373181551695, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 97
    },
    { "at": 11.8, "kind": "small", "path": "dive", "x": 0.3154945697169751, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 97
    },
    { "at": 14, "kind": "small", "path": "swoopL", "x": 0.2961346975527704, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 97
    },
    { "at": 16.7, "kind": "small", "path": "dive", "x": 0.6065046337898821, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 97
    },
    { "at": 18.8, "kind": "medium", "path": "hover", "x": 0.3043092177249491, "fire": "aim5", "fireEvery": 45
    },
    { "at": 21.5, "kind": "ground", "path": "ground", "x": 0.45836146478541195, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 23.5, "kind": "ground", "path": "ground", "x": 0.5391757169738411, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 71
    },
    { "at": 25.5, "kind": "small", "path": "dive", "x": 0.2575340340845287, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 97
    },
    { "at": 27.8, "kind": "small", "path": "arc", "x": 0.1, "y": 0.22, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 156
    },
    { "at": 29.7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 31.9, "kind": "medium", "path": "hover", "x": 0.34259301889687777, "fire": "aim5", "fireEvery": 45
    },
    { "at": 34.5, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 37.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 39, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 71
    },
    { "at": 41.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 71
    },
    { "at": 42.9, "kind": "small", "path": "sine", "x": 0.42339009302668273, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 97
    },
    { "at": 45.6, "kind": "medium", "path": "hover", "x": 0.70379705412779, "fire": "slowRing", "fireEvery": 45
    },
    { "at": 54.9, "kind": "medium", "path": "hover", "x": 0.7069691778160632, "fire": "ring16", "fireEvery": 35
    },
    { "at": 57.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 122
    },
    { "at": 60.2, "kind": "small", "path": "swoopR", "x": 0.20537306871265174, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 76
    },
    { "at": 62.5, "kind": "small", "path": "sine", "x": 0.3788281142711639, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 76
    },
    { "at": 65, "kind": "small", "path": "swoopR", "x": 0.7428911253809929, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 76
    },
    { "at": 67.4, "kind": "small", "path": "dive", "x": 0.5407280201092363, "count": 5, "gap": 10, "fire": "down2", "fireEvery": 122
    },
    { "at": 69.7, "kind": "small", "path": "swoopL", "x": 0.7196573968511075, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 71.5, "kind": "medium", "path": "hover", "x": 0.47052160603925586, "fire": "aimRing", "fireEvery": 46
    },
    { "at": 73.5, "kind": "small", "path": "swoopR", "x": 0.6637025418225675, "count": 7, "gap": 13, "fire": "aimLine", "fireEvery": 122
    },
    { "at": 75.9, "kind": "medium", "path": "hover", "x": 0.36006277485284954, "fire": "aimRing", "fireEvery": 46
    },
    { "at": 78.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 81, "kind": "ground", "path": "ground", "x": 0.786495691491291, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 83, "kind": "medium", "path": "hover", "x": 0.3672318016178906, "fire": "aim5", "fireEvery": 35
    },
    { "at": 84.9, "kind": "small", "path": "dive", "x": 0.7084780397824944, "count": 6, "gap": 10, "fire": "down2", "fireEvery": 122
    },
    { "at": 87.2, "kind": "small", "path": "swoopL", "x": 0.252818412380293, "count": 6, "gap": 11, "fire": "down2", "fireEvery": 122
    },
    { "at": 89.7, "kind": "small", "path": "swoopR", "x": 0.428696722863242, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 91.8, "kind": "small", "path": "sine", "x": 0.5682890063617378, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 76
    },
    { "at": 93.9, "kind": "small", "path": "pause", "x": 0.5767028650734574, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 76
    },
    { "at": 96.1, "kind": "ground", "path": "ground", "x": 0.6336630671750754, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 56
    },
    { "at": 98.4, "kind": "small", "path": "dive", "x": 0.361818115785718, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 76
    },
    { "at": 100.6, "kind": "small", "path": "swoopR", "x": 0.3487404169049114, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 76
    },
    { "at": 102.8, "kind": "medium", "path": "hover", "x": 0.6233939946396276, "fire": "ring16", "fireEvery": 35
    },
    { "at": 104.6, "kind": "small", "path": "sine", "x": 0.5259596959222108, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 76
    },
    { "at": 107.4, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 109.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 76
    },
    { "at": 111.6, "kind": "small", "path": "sine", "x": 0.7399568745167926, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 122
    },
    { "at": 113.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 56
    },
    { "at": 116.2, "kind": "small", "path": "swoopR", "x": 0.5171656247228384, "count": 6, "gap": 11, "fire": "aimLine", "fireEvery": 122
    },
    { "at": 118.8, "kind": "medium", "path": "hover", "x": 0.38859981449786574, "fire": "ring16", "fireEvery": 35
    },
    { "at": 120.9, "kind": "small", "path": "swoopR", "x": 0.26375148692168293, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 76
    },
    { "at": 123.6, "kind": "small", "path": "sine", "x": 0.4175919798901304, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 76
    }
  ]
};
export default S;
