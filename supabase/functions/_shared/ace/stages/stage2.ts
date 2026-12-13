// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 2,
  "name": "넓은 바다",
  "animal": "ox",
  "floor": "floor-sea",
  "ground": "gunboat",
  "sea": "full",
  "bulletSpeed": 0.91,
  "length": 116,
  "midboss": {
    "at": 52,
    "id": "diver"
  },
  "boss": "carrier",
  "waves": [
    { "at": 2, "kind": "small", "path": "pause", "x": 0.6162701641209424, "count": 5, "gap": 10
    },
    { "at": 4.1, "kind": "medium", "path": "rise", "x": 0.312892490811646, "dx": 170, "count": 3, "y": 0.26506601786939427, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 6.3, "kind": "small", "path": "swoopL", "x": 0.4499318843707442, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 150
    },
    { "at": 8.7, "kind": "medium", "path": "hover", "x": 0.42891370493452996, "fire": "aim3", "fireEvery": 70
    },
    { "at": 10.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 150
    },
    { "at": 13.6, "kind": "medium", "path": "hover", "x": 0.4625531811034307, "fire": "ring16", "fireEvery": 70
    },
    { "at": 15.6, "kind": "small", "path": "sine", "x": 0.5881939873099327, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 150
    },
    { "at": 18, "kind": "small", "path": "sine", "x": 0.25029412179719657, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 150
    },
    { "at": 20.5, "kind": "small", "path": "dive", "x": 0.31076905471272764, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 240
    },
    { "at": 23.2, "kind": "medium", "path": "rise", "x": 0.3666581807192415, "dx": 170, "count": 2, "y": 0.25034832146018743, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 25.9, "kind": "medium", "path": "rise", "x": 0.301809506630525, "dx": 170, "count": 2, "y": 0.24472430523717775, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 28.1, "kind": "medium", "path": "hover", "x": 0.7324261541943997, "fire": "ring16", "fireEvery": 70
    },
    { "at": 29.9, "kind": "medium", "path": "rise", "x": 0.37340108687058093, "dx": 170, "count": 3, "y": 0.29868969682836904, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 32.1, "kind": "small", "path": "swoopL", "x": 0.6478791875299066, "count": 6, "gap": 10, "fire": "down2", "fireEvery": 240
    },
    { "at": 34.5, "kind": "medium", "path": "hover", "x": 0.4802520468365401, "fire": "ring16", "fireEvery": 70
    },
    { "at": 36.7, "kind": "medium", "path": "hover", "x": 0.396466554957442, "fire": "rise8", "fireEvery": 70
    },
    { "at": 38.7, "kind": "medium", "path": "hover", "x": 0.5835674029076472, "fire": "aim3", "fireEvery": 70
    },
    { "at": 41.4, "kind": "medium", "path": "rise", "x": 0.3080668817739934, "dx": 170, "count": 3, "y": 0.4164600031869486, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 43.5, "kind": "medium", "path": "rise", "x": 0.37044134354218844, "dx": 170, "count": 3, "y": 0.38524205110268667, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 45.9, "kind": "medium", "path": "rise", "x": 0.3310335131827742, "dx": 170, "count": 2, "y": 0.2347699219896458, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 54.9, "kind": "small", "path": "dive", "x": 0.3892538195708766, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 187
    },
    { "at": 57.2, "kind": "small", "path": "sine", "x": 0.569151619193144, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 187
    },
    { "at": 59.2, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 61.6, "kind": "medium", "path": "hover", "x": 0.6209450165042654, "fire": "aim3", "fireEvery": 55
    },
    { "at": 63.7, "kind": "medium", "path": "hover", "x": 0.6137315607629716, "fire": "aimRing", "fireEvery": 70
    },
    { "at": 65.9, "kind": "medium", "path": "rise", "x": 0.34021195368841295, "dx": 170, "count": 3, "y": 0.24027277291286736, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 67.8, "kind": "medium", "path": "rise", "x": 0.3733362368308008, "dx": 170, "count": 2, "y": 0.3910062573920004, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 70.2, "kind": "medium", "path": "hover", "x": 0.6095304389018565, "fire": "aim3", "fireEvery": 55
    },
    { "at": 72.5, "kind": "medium", "path": "rise", "x": 0.3345120861195028, "dx": 170, "count": 2, "y": 0.38964928314788266, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 75.1, "kind": "medium", "path": "rise", "x": 0.24090744270943107, "dx": 170, "count": 2, "y": 0.40627271112287416, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 77.5, "kind": "medium", "path": "hover", "x": 0.6959869004786015, "fire": "ring16", "fireEvery": 55
    },
    { "at": 79.5, "kind": "small", "path": "sine", "x": 0.37743122715037314, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 187
    },
    { "at": 81.9, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 84.3, "kind": "small", "path": "sine", "x": 0.35986652004066855, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 117
    },
    { "at": 86.4, "kind": "small", "path": "sine", "x": 0.4837995220441371, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 117
    },
    { "at": 88.6, "kind": "medium", "path": "hover", "x": 0.665247866185382, "fire": "aim3", "fireEvery": 55
    },
    { "at": 90.8, "kind": "small", "path": "dive", "x": 0.3894778568064794, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aimLine", "fireEvery": 187
    },
    { "at": 92.9, "kind": "small", "path": "swoopL", "x": 0.4469582765363157, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 117
    },
    { "at": 95.1, "kind": "small", "path": "swoopR", "x": 0.45956985373049974, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 187
    },
    { "at": 96.9, "kind": "medium", "path": "hover", "x": 0.3965905967634171, "fire": "aimRing", "fireEvery": 70
    },
    { "at": 99, "kind": "small", "path": "swoopL", "x": 0.7229718543589114, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 117
    },
    { "at": 101.2, "kind": "small", "path": "dive", "x": 0.37401543906889856, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 187
    },
    { "at": 104, "kind": "medium", "path": "rise", "x": 0.2578663393389434, "dx": 170, "count": 3, "y": 0.34283867601305246, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 106.2, "kind": "medium", "path": "rise", "x": 0.3838582579512149, "dx": 170, "count": 3, "y": 0.18350169447483494, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 108.3, "kind": "medium", "path": "rise", "x": 0.26382786282338205, "dx": 170, "count": 2, "y": 0.20535550500033423, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 110.8, "kind": "small", "path": "dive", "x": 0.5656479574041441, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 117
    }
  ]
};
export default S;
