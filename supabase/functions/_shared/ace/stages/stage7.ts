// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 7,
  "name": "사막 협곡",
  "animal": "horse",
  "floor": "floor-r03",
  "ground": "sandtank",
  "bulletSpeed": 1.06,
  "length": 126,
  "midboss": {
    "at": 52,
    "id": "tanks"
  },
  "boss": "sandworm",
  "waves": [
    { "at": 2, "kind": "small", "path": "swoopR", "x": 0.40221725306473677, "count": 8, "gap": 10
    },
    { "at": 4.4, "kind": "small", "path": "swoopR", "x": 0.3571139744948596, "count": 6, "gap": 10
    },
    { "at": 7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 8.8, "kind": "small", "path": "swoopR", "x": 0.5683003446552902, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 180
    },
    { "at": 11.5, "kind": "small", "path": "swoopL", "x": 0.71280737798661, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 14.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 16, "kind": "ground", "path": "ground", "x": 0.7142994932364672, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 18.2, "kind": "small", "path": "sine", "x": 0.7469705102266744, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 20.6, "kind": "small", "path": "pause", "x": 0.5284127719700337, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 113
    },
    { "at": 22.6, "kind": "small", "path": "swoopL", "x": 0.7226699798367917, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 113
    },
    { "at": 25.1, "kind": "small", "path": "swoopR", "x": 0.3164199910592288, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 113
    },
    { "at": 27.2, "kind": "ground", "path": "ground", "x": 0.3365415239240974, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 29.9, "kind": "small", "path": "swoopR", "x": 0.2419338344130665, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 113
    },
    { "at": 32.4, "kind": "ground", "path": "ground", "x": 0.6301817846950143, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 34.9, "kind": "small", "path": "arc", "x": 0.9, "y": 0.12, "count": 5, "gap": 12, "fire": "down2", "fireEvery": 180
    },
    { "at": 37.4, "kind": "small", "path": "dive", "x": 0.4945933254435658, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 113
    },
    { "at": 39.7, "kind": "small", "path": "swoopL", "x": 0.5454346747137606, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 113
    },
    { "at": 42, "kind": "small", "path": "pause", "x": 0.36295096995308995, "count": 7, "gap": 11, "fire": "down2", "fireEvery": 180
    },
    { "at": 44.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 83
    },
    { "at": 46.6, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 83
    },
    { "at": 56.4, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 58.4, "kind": "small", "path": "dive", "x": 0.5164351396262645, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 88
    },
    { "at": 60.3, "kind": "small", "path": "sine", "x": 0.39569043878000226, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 62.3, "kind": "small", "path": "swoopL", "x": 0.6272346103098243, "count": 7, "gap": 13, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 64.4, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 66.3, "kind": "small", "path": "pause", "x": 0.5856804653536528, "count": 8, "gap": 13, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 68.2, "kind": "small", "path": "arc", "x": 0.1, "y": 0.2, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 70.4, "kind": "small", "path": "swoopR", "x": 0.23687724764458837, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 72.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 75.4, "kind": "small", "path": "sine", "x": 0.567116464022547, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 88
    },
    { "at": 77.2, "kind": "small", "path": "arc", "x": 0.1, "y": 0.2, "count": 5, "gap": 12, "fire": "down2", "fireEvery": 140
    },
    { "at": 79.9, "kind": "small", "path": "dive", "x": 0.4066136515932157, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 140
    },
    { "at": 81.9, "kind": "ground", "path": "ground", "x": 0.7858499061781913, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 84.1, "kind": "small", "path": "swoopR", "x": 0.4130469362717122, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 88
    },
    { "at": 86.5, "kind": "small", "path": "pause", "x": 0.5837720804847777, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 88.6, "kind": "small", "path": "arc", "x": 0.1, "y": 0.17, "count": 6, "gap": 12, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 91.3, "kind": "small", "path": "dive", "x": 0.3161497002467513, "count": 8, "gap": 11, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 93.3, "kind": "ground", "path": "ground", "x": 0.8243115067249164, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 95.7, "kind": "small", "path": "swoopR", "x": 0.7971368717961014, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 98.2, "kind": "ground", "path": "ground", "x": 0.8294590504374355, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 100.5, "kind": "small", "path": "sine", "x": 0.6474052420817316, "count": 8, "gap": 10, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 102.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 105.3, "kind": "small", "path": "dive", "x": 0.4272479629376903, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 140
    },
    { "at": 107.7, "kind": "ground", "path": "ground", "x": 0.7760185236344114, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 110.4, "kind": "ground", "path": "ground", "x": 0.3682383559178561, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 112.6, "kind": "small", "path": "pause", "x": 0.6093963695690036, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 88
    },
    { "at": 114.6, "kind": "ground", "path": "ground", "x": 0.7260576208122075, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 116.7, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 64
    },
    { "at": 118.8, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 64
    },
    { "at": 121.1, "kind": "small", "path": "swoopR", "x": 0.7612188709434122, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 88
    }
  ]
};
export default S;
