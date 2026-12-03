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
    { "at": 2, "kind": "small", "path": "swoopL", "x": 0.2619418597314507, "count": 8, "gap": 11
    },
    { "at": 4, "kind": "small", "path": "swoopL", "x": 0.25516343922354284, "count": 7, "gap": 12
    },
    { "at": 6.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 75
    },
    { "at": 8.1, "kind": "medium", "path": "hover", "x": 0.6756851938553154, "fire": "petal", "fireEvery": 5
    },
    { "at": 9.9, "kind": "small", "path": "dive", "x": 0.6765159611124545, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 75
    },
    { "at": 12.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 110
    },
    { "at": 14.5, "kind": "medium", "path": "hover", "x": 0.6589122813893482, "fire": "aim5", "fireEvery": 5
    },
    { "at": 16.9, "kind": "small", "path": "dive", "x": 0.7595324656926095, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 75
    },
    { "at": 19, "kind": "small", "path": "swoopL", "x": 0.7180672053713351, "count": 7, "gap": 12, "fire": "petalFan", "fireEvery": 110
    },
    { "at": 20.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 75
    },
    { "at": 23.3, "kind": "bolt", "path": "dive", "x": 0.4197956949705258, "w": 80
    },
    { "at": 25.8, "kind": "medium", "path": "hover", "x": 0.4635863198200241, "fire": "petal", "fireEvery": 5
    },
    { "at": 28.1, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 30.7, "kind": "medium", "path": "hover", "x": 0.28293798153754324, "fire": "petal", "fireEvery": 5
    },
    { "at": 32.6, "kind": "small", "path": "dive", "x": 0.2876670673489571, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 75
    },
    { "at": 35.2, "kind": "bolt", "path": "dive", "x": 0.3439479801105335, "w": 80
    },
    { "at": 37.2, "kind": "medium", "path": "hover", "x": 0.5748302567517385, "fire": "slowRing", "fireEvery": 5
    },
    { "at": 39, "kind": "medium", "path": "rise", "x": 0.25752987740561367, "dx": 170, "count": 3, "y": 0.18673039513640105, "fire": "rise8", "fireEvery": 35, "hp": 0.5
    },
    { "at": 41.2, "kind": "small", "path": "swoopR", "x": 0.20445369351655246, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 75
    },
    { "at": 43.7, "kind": "bolt", "path": "dive", "x": 0.48131558550521725, "w": 80
    },
    { "at": 46.2, "kind": "small", "path": "swoopR", "x": 0.4012235214468092, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 75
    },
    { "at": 55.2, "kind": "medium", "path": "hover", "x": 0.5618021896807477, "fire": "spiral4", "fireEvery": 4
    },
    { "at": 57.5, "kind": "small", "path": "swoopL", "x": 0.37098700311034916, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 59
    },
    { "at": 59.7, "kind": "small", "path": "swoopR", "x": 0.5015081758145243, "count": 8, "gap": 13, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 61.7, "kind": "small", "path": "swoopR", "x": 0.477864827029407, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 59
    },
    { "at": 64.1, "kind": "small", "path": "swoopR", "x": 0.5328012643381953, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 59
    },
    { "at": 66.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 68.9, "kind": "medium", "path": "rise", "x": 0.31194579042494297, "dx": 170, "count": 3, "y": 0.42528964998899027, "fire": "rise8", "fireEvery": 27, "hp": 0.5
    },
    { "at": 71, "kind": "small", "path": "dive", "x": 0.37123131435364487, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 59
    },
    { "at": 73.1, "kind": "medium", "path": "rise", "x": 0.37799743032082916, "dx": 170, "count": 2, "y": 0.2402025463595055, "fire": "rise8", "fireEvery": 27, "hp": 0.5
    },
    { "at": 75.5, "kind": "small", "path": "dive", "x": 0.7498475917614997, "count": 5, "gap": 10, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 78.2, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 80.7, "kind": "small", "path": "dive", "x": 0.5595011496916413, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 59
    },
    { "at": 83.2, "kind": "small", "path": "swoopL", "x": 0.6507001642603427, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 59
    },
    { "at": 85.1, "kind": "small", "path": "swoopL", "x": 0.4680905244778842, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 59
    },
    { "at": 87.8, "kind": "small", "path": "dive", "x": 0.6688490680884569, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 59
    },
    { "at": 89.6, "kind": "medium", "path": "rise", "x": 0.3688786998856813, "dx": 170, "count": 2, "y": 0.3412814707914367, "fire": "rise8", "fireEvery": 27, "hp": 0.5
    },
    { "at": 92.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 94.5, "kind": "small", "path": "dive", "x": 0.24575271345674993, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 59
    },
    { "at": 96.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 99.5, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 101.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 104.4, "kind": "small", "path": "dive", "x": 0.34087250363081695, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 59
    },
    { "at": 106.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 86
    },
    { "at": 109.1, "kind": "bolt", "path": "dive", "x": 0.47792440617922693, "w": 80
    },
    { "at": 111, "kind": "small", "path": "swoopL", "x": 0.34376921141520145, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 59
    },
    { "at": 113.3, "kind": "medium", "path": "hover", "x": 0.6061103220563382, "fire": "petal", "fireEvery": 4
    },
    { "at": 115.5, "kind": "bolt", "path": "dive", "x": 0.7740647349273786, "w": 80
    },
    { "at": 117.8, "kind": "bolt", "path": "dive", "x": 0.6202272391878068, "w": 80
    },
    { "at": 120.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 122.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 59
    },
    { "at": 125.4, "kind": "small", "path": "swoopR", "x": 0.5849248580168933, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 59
    },
    { "at": 127.7, "kind": "medium", "path": "rise", "x": 0.3547913121059537, "dx": 170, "count": 2, "y": 0.35013081023469567, "fire": "rise8", "fireEvery": 27, "hp": 0.5
    },
    { "at": 130.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "petalFan", "fireEvery": 86
    }
  ]
};
export default S;
