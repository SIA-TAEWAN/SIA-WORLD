// npm run stages -- gen 이 만든 파일 (games/ace/scripts/stages.ts 의 테마를 고치고 다시 만든다)
import type { StageDef } from '../waves.ts';

const S: StageDef = {
  "id": 6,
  "name": "독안개 늪",
  "animal": "snake",
  "floor": "floor-r06",
  "ground": "swamp",
  "fog": true,
  "bulletSpeed": 1.03,
  "length": 124,
  "midboss": {
    "at": 52,
    "id": "fogfort"
  },
  "boss": "imugi",
  "waves": [
    { "at": 2, "kind": "medium", "path": "rise", "x": 0.3699389378540218, "dx": 170, "count": 2, "y": 0.3937554563814774, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 4, "kind": "small", "path": "dive", "x": 0.49194988678209484, "count": 5, "gap": 11
    },
    { "at": 6.2, "kind": "small", "path": "pause", "x": 0.7410256089176983, "count": 5, "gap": 11, "fire": "aimLine", "fireEvery": 192
    },
    { "at": 8.9, "kind": "medium", "path": "rise", "x": 0.28129412243142726, "dx": 170, "count": 2, "y": 0.2283659757883288, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 11.6, "kind": "medium", "path": "rise", "x": 0.2715813736896962, "dx": 170, "count": 3, "y": 0.265005275614094, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 14.4, "kind": "medium", "path": "rise", "x": 0.3915202212985605, "dx": 170, "count": 3, "y": 0.2276361887413077, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 16.4, "kind": "medium", "path": "hover", "x": 0.35193360736593604, "fire": "slowRing", "fireEvery": 56
    },
    { "at": 19, "kind": "small", "path": "pause", "x": 0.2698727120179683, "count": 7, "gap": 13, "fire": "aimLine", "fireEvery": 192
    },
    { "at": 21.1, "kind": "medium", "path": "hover", "x": 0.6734153039287776, "fire": "aim5", "fireEvery": 56
    },
    { "at": 23.2, "kind": "small", "path": "dive", "x": 0.38363131596706807, "count": 5, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 120
    },
    { "at": 25, "kind": "small", "path": "swoopL", "x": 0.3635984708555043, "count": 6, "gap": 13, "fire": "aim1", "fireEvery": 120
    },
    { "at": 27.7, "kind": "small", "path": "dive", "x": 0.4521105645224452, "count": 5, "gap": 13, "fire": "aimLine", "fireEvery": 192
    },
    { "at": 29.6, "kind": "small", "path": "pause", "x": 0.47778636696748433, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 120
    },
    { "at": 32, "kind": "small", "path": "swoopR", "x": 0.3730322272982448, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 120
    },
    { "at": 34, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 35.8, "kind": "small", "path": "swoopR", "x": 0.6233221607282757, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 120
    },
    { "at": 38.4, "kind": "small", "path": "dive", "x": 0.23280381760559976, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 120
    },
    { "at": 40.8, "kind": "medium", "path": "rise", "x": 0.3621795260347426, "dx": 170, "count": 2, "y": 0.29454652837710454, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 43.4, "kind": "medium", "path": "rise", "x": 0.3520688322838396, "dx": 170, "count": 2, "y": 0.28267547745024785, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 46, "kind": "medium", "path": "hover", "x": 0.4476009006612003, "fire": "slowRing", "fireEvery": 56
    },
    { "at": 47.9, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 120
    },
    { "at": 56.4, "kind": "medium", "path": "hover", "x": 0.5527758651878685, "fire": "twist", "fireEvery": 62
    },
    { "at": 58.9, "kind": "medium", "path": "hover", "x": 0.5055646906839684, "fire": "twist", "fireEvery": 62
    },
    { "at": 61, "kind": "small", "path": "swoopL", "x": 0.7885896821040661, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 94
    },
    { "at": 63.4, "kind": "small", "path": "swoopL", "x": 0.5264754664618522, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 94
    },
    { "at": 65.3, "kind": "medium", "path": "rise", "x": 0.27493299869820476, "dx": 170, "count": 3, "y": 0.35626504914369433, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 67.4, "kind": "small", "path": "dive", "x": 0.5412972396239638, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 94
    },
    { "at": 70.2, "kind": "small", "path": "dive", "x": 0.40115303886123, "count": 5, "gap": 10, "fire": "down2", "fireEvery": 150
    },
    { "at": 72.2, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 74.2, "kind": "medium", "path": "hover", "x": 0.26550803310237825, "fire": "medMix", "fireEvery": 44
    },
    { "at": 76.2, "kind": "small", "path": "swoopR", "x": 0.610501172579825, "count": 7, "gap": 10, "fire": "aimLine", "fireEvery": 150
    },
    { "at": 78.4, "kind": "small", "path": "swoopR", "x": 0.6959310078527778, "count": 7, "gap": 10, "fire": "down2", "fireEvery": 150
    },
    { "at": 80.5, "kind": "medium", "path": "hover", "x": 0.2538276743143797, "fire": "twist", "fireEvery": 62
    },
    { "at": 82.7, "kind": "medium", "path": "rise", "x": 0.35168640040792526, "dx": 170, "count": 2, "y": 0.2973928225180134, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 85.4, "kind": "medium", "path": "hover", "x": 0.34459326323121786, "fire": "twist", "fireEvery": 62
    },
    { "at": 87.5, "kind": "medium", "path": "rise", "x": 0.2094178114552051, "dx": 170, "count": 3, "y": 0.2344499866082333, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 90, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "down2", "fireEvery": 150
    },
    { "at": 91.8, "kind": "medium", "path": "rise", "x": 0.2645074786618352, "dx": 170, "count": 3, "y": 0.41998086724895983, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 93.9, "kind": "small", "path": "pause", "x": 0.7956501613371074, "count": 8, "gap": 12, "fire": "aim1", "fireEvery": 94
    },
    { "at": 96.2, "kind": "medium", "path": "rise", "x": 0.38190325419418514, "dx": 170, "count": 3, "y": 0.19333780749700963, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 98.4, "kind": "small", "path": "sine", "x": 0.37526919099036604, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 94
    },
    { "at": 100.7, "kind": "medium", "path": "hover", "x": 0.6842877579620108, "fire": "medMix", "fireEvery": 44
    },
    { "at": 103, "kind": "medium", "path": "rise", "x": 0.23140951418317857, "dx": 170, "count": 2, "y": 0.25175165892113, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 105.8, "kind": "small", "path": "sine", "x": 0.42370472208131105, "count": 7, "dx": 70, "gap": 10, "v": true, "fire": "aim1", "fireEvery": 94
    },
    { "at": 107.8, "kind": "carrier", "path": "cross", "x": 0, "drop": "B"
    },
    { "at": 110.6, "kind": "medium", "path": "hover", "x": 0.27889968175441027, "fire": "twist", "fireEvery": 62
    },
    { "at": 112.5, "kind": "medium", "path": "hover", "x": 0.33307188539765775, "fire": "twist", "fireEvery": 62
    },
    { "at": 115.3, "kind": "small", "path": "arc", "x": 0.1, "y": 0.24, "count": 6, "gap": 12, "fire": "aimLine", "fireEvery": 150
    },
    { "at": 117.6, "kind": "small", "path": "swoopR", "x": 0.5949426414445043, "count": 5, "gap": 12, "fire": "aimLine", "fireEvery": 150
    },
    { "at": 119.9, "kind": "small", "path": "sine", "x": 0.3863512579118833, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 94
    }
  ]
};
export default S;
