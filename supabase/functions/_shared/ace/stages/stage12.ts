// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 12,
  "name": "요괴 하늘성",
  "animal": "pig",
  "floor": "floor-castle",
  "ground": "castle",
  "bulletSpeed": 1.21,
  "length": 136,
  "midboss": {
    "at": 52,
    "id": "generals"
  },
  "boss": "king",
  "waves": [
    { "at": 2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96
    },
    { "at": 4, "kind": "small", "path": "swoopL", "x": 0.25516343922354284, "count": 7, "gap": 12
    },
    { "at": 6.1, "kind": "small", "path": "dive", "x": 0.4562451308360323, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 75
    },
    { "at": 8.1, "kind": "bolt", "path": "dive", "x": 0.7006754867034033, "w": 80
    },
    { "at": 10, "kind": "small", "path": "swoopR", "x": 0.45332555659115314, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 75
    },
    { "at": 11.9, "kind": "medium", "path": "rise", "x": 0.26289540231227876, "dx": 170, "count": 2, "y": 0.2588396269781515, "fire": "rise8", "fireEvery": 35, "hp": 0.5
    },
    { "at": 14.5, "kind": "small", "path": "sine", "x": 0.5848223638022318, "count": 8, "gap": 13, "fire": "petalFan", "fireEvery": 110
    },
    { "at": 17.3, "kind": "small", "path": "swoopR", "x": 0.3199845043476671, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 75
    },
    { "at": 19.8, "kind": "bolt", "path": "dive", "x": 0.8208650605520234, "w": 80
    },
    { "at": 21.7, "kind": "bolt", "path": "dive", "x": 0.6521748634520919, "w": 80
    },
    { "at": 24.1, "kind": "bolt", "path": "dive", "x": 0.4197956949705258, "w": 80
    },
    { "at": 26.5, "kind": "medium", "path": "hover", "x": 0.2603014553897083, "fire": "aim5", "fireEvery": 35
    },
    { "at": 28.9, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 31.5, "kind": "medium", "path": "hover", "x": 0.31361153325997293, "fire": "petal", "fireEvery": 35
    },
    { "at": 33.4, "kind": "small", "path": "arc", "x": 0.1, "y": 0.2, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 75
    },
    { "at": 36, "kind": "bolt", "path": "dive", "x": 0.3439479801105335, "w": 80
    },
    { "at": 38, "kind": "medium", "path": "hover", "x": 0.6242791714612395, "fire": "spiral4", "fireEvery": 5
    },
    { "at": 39.8, "kind": "medium", "path": "rise", "x": 0.25752987740561367, "dx": 170, "count": 3, "y": 0.18673039513640105, "fire": "rise8", "fireEvery": 35, "hp": 0.5
    },
    { "at": 41.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 110
    },
    { "at": 43.8, "kind": "small", "path": "dive", "x": 0.5655394586268813, "count": 6, "gap": 11, "fire": "aimLine", "fireEvery": 120
    },
    { "at": 46.6, "kind": "medium", "path": "hover", "x": 0.5082051573554054, "fire": "medMix", "fireEvery": 35
    },
    { "at": 56.4, "kind": "small", "path": "pause", "x": 0.4915884497575462, "count": 6, "gap": 10, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 58.9, "kind": "medium", "path": "hover", "x": 0.5441332530463114, "fire": "spin3", "fireEvery": 5
    },
    { "at": 60.9, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 62.9, "kind": "small", "path": "sine", "x": 0.34937622398138046, "count": 7, "gap": 12, "fire": "aimLine", "fireEvery": 94
    },
    { "at": 65.2, "kind": "medium", "path": "hover", "x": 0.644642366678454, "fire": "slowRing", "fireEvery": 27
    },
    { "at": 67.4, "kind": "small", "path": "dive", "x": 0.49133860722649836, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 69.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 72.2, "kind": "small", "path": "swoopL", "x": 0.40697520645335317, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 59
    },
    { "at": 74.9, "kind": "medium", "path": "rise", "x": 0.3494650167413056, "dx": 170, "count": 3, "y": 0.19099962362786754, "fire": "rise8", "fireEvery": 27, "hp": 0.5
    },
    { "at": 77.1, "kind": "medium", "path": "hover", "x": 0.2773864845512435, "fire": "twist", "fireEvery": 39
    },
    { "at": 79, "kind": "small", "path": "dive", "x": 0.6207968990085646, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 94
    },
    { "at": 81.7, "kind": "small", "path": "sine", "x": 0.6119594648480415, "count": 8, "gap": 11, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 84.1, "kind": "small", "path": "swoopL", "x": 0.5755038850940764, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 59
    },
    { "at": 86.4, "kind": "small", "path": "pause", "x": 0.2945343303028494, "count": 6, "gap": 11, "fire": "down2", "fireEvery": 94
    },
    { "at": 89, "kind": "carrier", "path": "cross", "x": 1, "drop": "B"
    },
    { "at": 91, "kind": "bolt", "path": "dive", "x": 0.7410754495998845, "w": 80
    },
    { "at": 93.4, "kind": "small", "path": "sine", "x": 0.4467369494959712, "count": 6, "gap": 13, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 96.1, "kind": "small", "path": "dive", "x": 0.5076255521504208, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 98.6, "kind": "small", "path": "swoopR", "x": 0.5628965343348682, "count": 8, "gap": 11, "fire": "down2", "fireEvery": 94
    },
    { "at": 101.3, "kind": "small", "path": "sine", "x": 0.5359732539393007, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 103.8, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 105.6, "kind": "medium", "path": "hover", "x": 0.7056098722387105, "fire": "twist", "fireEvery": 39
    },
    { "at": 107.7, "kind": "medium", "path": "hover", "x": 0.2570892134681344, "fire": "spiral4", "fireEvery": 4
    },
    { "at": 109.9, "kind": "bolt", "path": "dive", "x": 0.746966593246907, "w": 80
    },
    { "at": 112, "kind": "small", "path": "swoopL", "x": 0.6852910884190351, "count": 7, "gap": 11, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 114.5, "kind": "bolt", "path": "dive", "x": 0.42210146069992327, "w": 80
    },
    { "at": 116.4, "kind": "small", "path": "dive", "x": 0.6188301874091848, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 94
    },
    { "at": 118.3, "kind": "small", "path": "pause", "x": 0.38675266560167076, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 59
    },
    { "at": 120.7, "kind": "small", "path": "arc", "x": 0.1, "y": 0.17, "count": 4, "gap": 12, "fire": "down2", "fireEvery": 94
    },
    { "at": 122.9, "kind": "small", "path": "sine", "x": 0.2976255308603868, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 59
    },
    { "at": 125, "kind": "medium", "path": "hover", "x": 0.6049717799760401, "fire": "petal", "fireEvery": 27
    },
    { "at": 127.4, "kind": "medium", "path": "hover", "x": 0.698327501071617, "fire": "spiral4", "fireEvery": 4
    },
    { "at": 129.6, "kind": "bolt", "path": "dive", "x": 0.6934746079845354, "w": 80
    }
  ]
};
export default S;
