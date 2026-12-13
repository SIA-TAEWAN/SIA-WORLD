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
    { "at": 2, "kind": "small", "path": "swoopL", "x": 0.5378914227243513, "count": 8, "gap": 13
    },
    { "at": 4.7, "kind": "ground", "path": "ground", "x": 0.6529382457491011, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 6.9, "kind": "small", "path": "swoopR", "x": 0.5928860413376242, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 143
    },
    { "at": 9.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 11.3, "kind": "small", "path": "arc", "x": 0.9, "y": 0.21, "count": 4, "gap": 12, "fire": "aimLine", "fireEvery": 228
    },
    { "at": 14, "kind": "small", "path": "pause", "x": 0.24481982565484942, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 143
    },
    { "at": 16.6, "kind": "small", "path": "pause", "x": 0.5864774098619818, "count": 5, "gap": 13, "fire": "down2", "fireEvery": 228
    },
    { "at": 18.6, "kind": "ground", "path": "ground", "x": 0.6189778039930388, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 21.3, "kind": "medium", "path": "hover", "x": 0.4552296584006399, "fire": "fan9", "fireEvery": 67
    },
    { "at": 23.3, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 25.5, "kind": "small", "path": "dive", "x": 0.3588345592608675, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 228
    },
    { "at": 27.6, "kind": "small", "path": "swoopR", "x": 0.5918553217779845, "count": 6, "gap": 11, "fire": "aimLine", "fireEvery": 228
    },
    { "at": 30.1, "kind": "small", "path": "swoopR", "x": 0.47436549896374347, "count": 7, "gap": 11, "fire": "aimLine", "fireEvery": 228
    },
    { "at": 32.4, "kind": "small", "path": "dive", "x": 0.24359803013503553, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 143
    },
    { "at": 34.5, "kind": "ground", "path": "ground", "x": 0.748954011220485, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 105
    },
    { "at": 37, "kind": "small", "path": "dive", "x": 0.3428729040548205, "count": 8, "gap": 11, "fire": "down2", "fireEvery": 228
    },
    { "at": 39.8, "kind": "medium", "path": "hover", "x": 0.4667218158720061, "fire": "swingFan", "fireEvery": 57
    },
    { "at": 41.6, "kind": "small", "path": "sine", "x": 0.4888762995833531, "count": 8, "gap": 12, "fire": "aimLine", "fireEvery": 228
    },
    { "at": 43.9, "kind": "small", "path": "sine", "x": 0.713863538345322, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 143
    },
    { "at": 45.9, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 105
    },
    { "at": 56.1, "kind": "small", "path": "dive", "x": 0.3951569981174543, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 178
    },
    { "at": 58.3, "kind": "small", "path": "swoopR", "x": 0.25827528699301183, "count": 7, "gap": 12, "fire": "aimLine", "fireEvery": 178
    },
    { "at": 60.8, "kind": "small", "path": "pause", "x": 0.7054969409015031, "count": 6, "gap": 11, "fire": "down2", "fireEvery": 178
    },
    { "at": 62.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 64.7, "kind": "ground", "path": "ground", "x": 0.46793179798405615, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 67.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 69.6, "kind": "small", "path": "swoopL", "x": 0.7643111994955689, "count": 6, "gap": 11, "fire": "down2", "fireEvery": 178
    },
    { "at": 71.9, "kind": "ground", "path": "ground", "x": 0.5252926075831056, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 73.9, "kind": "small", "path": "pause", "x": 0.4338025556877255, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 111
    },
    { "at": 76.6, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 79.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 81.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 82
    },
    { "at": 84, "kind": "small", "path": "pause", "x": 0.43284098487347367, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 111
    },
    { "at": 86.4, "kind": "medium", "path": "hover", "x": 0.27513520955108106, "fire": "aim3", "fireEvery": 52
    },
    { "at": 88.9, "kind": "small", "path": "dive", "x": 0.4086417368147522, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 178
    },
    { "at": 90.8, "kind": "small", "path": "pause", "x": 0.7513385301921516, "count": 6, "gap": 10, "fire": "aimLine", "fireEvery": 178
    },
    { "at": 93.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 95.1, "kind": "small", "path": "dive", "x": 0.5241331142140552, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 178
    },
    { "at": 97.1, "kind": "small", "path": "pause", "x": 0.20723536806181075, "count": 7, "gap": 13, "fire": "down2", "fireEvery": 178
    },
    { "at": 99.3, "kind": "small", "path": "arc", "x": 0.1, "y": 0.28, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 178
    },
    { "at": 102, "kind": "small", "path": "swoopL", "x": 0.4204131556209177, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 111
    },
    { "at": 104.3, "kind": "small", "path": "dive", "x": 0.21365934512577953, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 111
    },
    { "at": 106.5, "kind": "small", "path": "swoopL", "x": 0.6070805370341986, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 111
    },
    { "at": 109, "kind": "small", "path": "sine", "x": 0.5511382872937247, "count": 8, "gap": 11, "fire": "aimLine", "fireEvery": 178
    },
    { "at": 111.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 82
    },
    { "at": 113.3, "kind": "ground", "path": "ground", "x": 0.6611526818247512, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 82
    }
  ]
};
export default S;
