// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 11,
  "name": "불타는 화산",
  "animal": "dog",
  "floor": "floor-lava",
  "ground": "lava",
  "lava": true,
  "bulletSpeed": 1.18,
  "length": 134,
  "midboss": {
    "at": 52,
    "id": "lavaship"
  },
  "boss": "volcano",
  "waves": [
    { "at": 2, "kind": "medium", "path": "hover", "x": 0.3331903968937695, "fire": "aim5", "fireEvery": 39
    },
    { "at": 3.9, "kind": "medium", "path": "hover", "x": 0.6364213199121878, "fire": "ring16", "fireEvery": 39
    },
    { "at": 6, "kind": "pillar", "path": "dive", "x": 0.6233483064221218, "w": 80
    },
    { "at": 8.3, "kind": "medium", "path": "hover", "x": 0.40746560459956527, "fire": "ring16", "fireEvery": 39
    },
    { "at": 11, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 61
    },
    { "at": 12.9, "kind": "medium", "path": "hover", "x": 0.5872601381270215, "fire": "ring16", "fireEvery": 39
    },
    { "at": 15.4, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 83
    },
    { "at": 17.5, "kind": "small", "path": "dive", "x": 0.5831108408048749, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 83
    },
    { "at": 19.5, "kind": "medium", "path": "hover", "x": 0.4770349165191874, "fire": "aim5", "fireEvery": 39
    },
    { "at": 21.4, "kind": "small", "path": "swoopL", "x": 0.7142136177048086, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 83
    },
    { "at": 23.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 61
    },
    { "at": 25.9, "kind": "pillar", "path": "dive", "x": 0.505339982593432, "w": 80
    },
    { "at": 28.2, "kind": "ground", "path": "ground", "x": 0.3817252585431561, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 61
    },
    { "at": 30.3, "kind": "small", "path": "swoopL", "x": 0.5243773196358233, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 83
    },
    { "at": 33, "kind": "small", "path": "swoopR", "x": 0.3227989362087101, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 83
    },
    { "at": 35.5, "kind": "medium", "path": "hover", "x": 0.28545890760142356, "fire": "fan9", "fireEvery": 39
    },
    { "at": 38.1, "kind": "small", "path": "swoopR", "x": 0.4255010460037738, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 83
    },
    { "at": 40.3, "kind": "small", "path": "swoopL", "x": 0.32881359560415147, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 83
    },
    { "at": 42.1, "kind": "pillar", "path": "dive", "x": 0.7064725928241387, "w": 80
    },
    { "at": 44.5, "kind": "small", "path": "dive", "x": 0.44223383665084837, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 83
    },
    { "at": 47.1, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 61
    },
    { "at": 56.2, "kind": "small", "path": "swoopL", "x": 0.6002176044508815, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 64
    },
    { "at": 58.5, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 60.5, "kind": "small", "path": "dive", "x": 0.7719670806545764, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 62.6, "kind": "small", "path": "dive", "x": 0.22424359028227628, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 65.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 64
    },
    { "at": 67.6, "kind": "small", "path": "dive", "x": 0.24554642140865326, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 70.1, "kind": "medium", "path": "hover", "x": 0.5404739446239546, "fire": "ring16", "fireEvery": 30
    },
    { "at": 72.8, "kind": "small", "path": "swoopL", "x": 0.4793208306655288, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 75.4, "kind": "pillar", "path": "dive", "x": 0.20728770410642028, "w": 80
    },
    { "at": 78, "kind": "small", "path": "swoopL", "x": 0.28056699186563494, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 64
    },
    { "at": 80.7, "kind": "small", "path": "dive", "x": 0.7096389371436089, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 64
    },
    { "at": 83, "kind": "small", "path": "dive", "x": 0.6932679908815771, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 64
    },
    { "at": 85.3, "kind": "medium", "path": "hover", "x": 0.6249570098007098, "fire": "ring16", "fireEvery": 30
    },
    { "at": 87.9, "kind": "medium", "path": "hover", "x": 0.35882506985217333, "fire": "fan9", "fireEvery": 30
    },
    { "at": 90.6, "kind": "small", "path": "swoopR", "x": 0.6488926752936095, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 92.9, "kind": "pillar", "path": "dive", "x": 0.15596377616748214, "w": 80
    },
    { "at": 95.7, "kind": "pillar", "path": "dive", "x": 0.414299122733064, "w": 80
    },
    { "at": 98.5, "kind": "medium", "path": "hover", "x": 0.44798788405023515, "fire": "aim5", "fireEvery": 30
    },
    { "at": 101.1, "kind": "medium", "path": "hover", "x": 0.640723263961263, "fire": "fan9", "fireEvery": 30
    },
    { "at": 103.5, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 47
    },
    { "at": 105.3, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 107.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 64
    },
    { "at": 110.3, "kind": "small", "path": "dive", "x": 0.2844698267057538, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 64
    },
    { "at": 112.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 64
    },
    { "at": 114, "kind": "medium", "path": "hover", "x": 0.543040229473263, "fire": "aim5", "fireEvery": 30
    },
    { "at": 116.1, "kind": "pillar", "path": "dive", "x": 0.4364176742266863, "w": 80
    },
    { "at": 118.6, "kind": "small", "path": "dive", "x": 0.7696824923623353, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 64
    },
    { "at": 121.3, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 47
    },
    { "at": 124, "kind": "pillar", "path": "dive", "x": 0.8241724266670644, "w": 80
    },
    { "at": 126.4, "kind": "ground", "path": "ground", "x": 0.752803359599784, "count": 1, "dx": 430, "fire": "aim3", "fireEvery": 47
    },
    { "at": 128.7, "kind": "pillar", "path": "dive", "x": 0.3033115312922746, "w": 80
    }
  ]
};
export default S;
