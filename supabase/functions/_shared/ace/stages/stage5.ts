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
    { "at": 2, "kind": "medium", "path": "hover", "x": 0.3870836530113593, "fire": "cross4", "fireEvery": 51
    },
    { "at": 4, "kind": "medium", "path": "hover", "x": 0.4794527675257996, "fire": "aim3", "fireEvery": 60
    },
    { "at": 5.9, "kind": "small", "path": "sine", "x": 0.47967535129282624, "count": 5, "dx": 70, "gap": 10, "v": true
    },
    { "at": 8.3, "kind": "medium", "path": "hover", "x": 0.29426954803057015, "fire": "ring16", "fireEvery": 60
    },
    { "at": 10.2, "kind": "bolt", "path": "dive", "x": 0.252577729197219, "w": 80
    },
    { "at": 12.5, "kind": "small", "path": "dive", "x": 0.6294265837408601, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 128
    },
    { "at": 14.7, "kind": "small", "path": "swoopR", "x": 0.4045806037262082, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 128
    },
    { "at": 16.7, "kind": "small", "path": "pause", "x": 0.4710563884116709, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 128
    },
    { "at": 19.1, "kind": "small", "path": "swoopL", "x": 0.20799159188754857, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 128
    },
    { "at": 21.4, "kind": "small", "path": "dive", "x": 0.6852099838666618, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 128
    },
    { "at": 24, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 128
    },
    { "at": 26.8, "kind": "bolt", "path": "dive", "x": 0.833411724655889, "w": 80
    },
    { "at": 29.5, "kind": "bolt", "path": "dive", "x": 0.44239371882285916, "w": 80
    },
    { "at": 31.5, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 33.9, "kind": "small", "path": "swoopL", "x": 0.22995339022018016, "count": 7, "gap": 11, "fire": "down2", "fireEvery": 204
    },
    { "at": 36.2, "kind": "small", "path": "pause", "x": 0.5196560126263648, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 128
    },
    { "at": 38.4, "kind": "small", "path": "swoopR", "x": 0.31479813358746467, "count": 7, "gap": 12, "fire": "aimLine", "fireEvery": 204
    },
    { "at": 40.4, "kind": "bolt", "path": "dive", "x": 0.7719917991198599, "w": 80
    },
    { "at": 42.4, "kind": "bolt", "path": "dive", "x": 0.7953530809143557, "w": 80
    },
    { "at": 45.1, "kind": "small", "path": "arc", "x": 0.1, "y": 0.25, "count": 4, "gap": 12, "fire": "aim1", "fireEvery": 128
    },
    { "at": 47.1, "kind": "small", "path": "dive", "x": 0.5397604679688811, "count": 6, "gap": 13, "fire": "down2", "fireEvery": 204
    },
    { "at": 55.7, "kind": "medium", "path": "hover", "x": 0.717781980521977, "fire": "ring16", "fireEvery": 46
    },
    { "at": 58.1, "kind": "small", "path": "swoopR", "x": 0.42138148350641136, "count": 6, "gap": 10, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 60.6, "kind": "small", "path": "swoopR", "x": 0.5385551532264798, "count": 7, "gap": 13, "fire": "aim1", "fireEvery": 99
    },
    { "at": 63.3, "kind": "small", "path": "swoopR", "x": 0.5566744731273502, "count": 8, "gap": 13, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 65.3, "kind": "medium", "path": "hover", "x": 0.5738551081158221, "fire": "aim3", "fireEvery": 46
    },
    { "at": 67.9, "kind": "small", "path": "arc", "x": 0.9, "y": 0.22, "count": 6, "gap": 12, "fire": "down2", "fireEvery": 159
    },
    { "at": 70, "kind": "small", "path": "dive", "x": 0.47784335580654436, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "down2", "fireEvery": 159
    },
    { "at": 72.8, "kind": "bolt", "path": "dive", "x": 0.3092540325131267, "w": 80
    },
    { "at": 75.5, "kind": "small", "path": "sine", "x": 0.575572595698759, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 77.6, "kind": "small", "path": "dive", "x": 0.6740660766605288, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 99
    },
    { "at": 80.1, "kind": "small", "path": "dive", "x": 0.7907844844274223, "count": 5, "gap": 12, "fire": "down2", "fireEvery": 159
    },
    { "at": 82.3, "kind": "small", "path": "pause", "x": 0.6116391408257187, "count": 6, "gap": 11, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 84.7, "kind": "medium", "path": "hover", "x": 0.6579725419869646, "fire": "aim3", "fireEvery": 46
    },
    { "at": 87.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 159
    },
    { "at": 90, "kind": "small", "path": "sine", "x": 0.45325576653704047, "count": 8, "gap": 10, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 92.2, "kind": "ground", "path": "ground", "x": 0.7513649333966895, "count": 1, "dx": 430, "fire": "aim1", "fireEvery": 73
    },
    { "at": 94.8, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 96.6, "kind": "small", "path": "swoopL", "x": 0.474781735194847, "count": 8, "gap": 10, "fire": "down2", "fireEvery": 159
    },
    { "at": 98.6, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim3", "fireEvery": 73
    },
    { "at": 100.6, "kind": "bolt", "path": "dive", "x": 0.7005042572505772, "w": 80
    },
    { "at": 102.4, "kind": "medium", "path": "hover", "x": 0.5665785659803078, "fire": "aim3", "fireEvery": 46
    },
    { "at": 105.2, "kind": "ground", "path": "ground", "x": 0.2, "count": 2, "dx": 430, "fire": "aim1", "fireEvery": 73
    },
    { "at": 107.1, "kind": "bolt", "path": "dive", "x": 0.22816580736543982, "w": 80
    },
    { "at": 109.8, "kind": "small", "path": "pause", "x": 0.4927287923172116, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 112, "kind": "small", "path": "swoopL", "x": 0.37682881411165003, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 99
    },
    { "at": 114, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aimLine", "fireEvery": 159
    },
    { "at": 116.4, "kind": "small", "path": "swoopR", "x": 0.5934144145809114, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 99
    }
  ]
};
export default S;
