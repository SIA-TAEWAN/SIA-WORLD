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
    { "at": 2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96
    },
    { "at": 4.5, "kind": "medium", "path": "rise", "x": 0.2597567998338491, "dx": 170, "count": 2, "y": 0.1998927324381657, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 6.9, "kind": "small", "path": "swoopL", "x": 0.4129284232854843, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 150
    },
    { "at": 8.8, "kind": "medium", "path": "hover", "x": 0.6023617632454261, "fire": "aim3", "fireEvery": 70
    },
    { "at": 11.2, "kind": "medium", "path": "hover", "x": 0.36885730014182627, "fire": "rise8", "fireEvery": 70
    },
    { "at": 13.4, "kind": "small", "path": "swoopR", "x": 0.682257290976122, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 150
    },
    { "at": 16.2, "kind": "medium", "path": "hover", "x": 0.5816002660430968, "fire": "rise8", "fireEvery": 70
    },
    { "at": 18.1, "kind": "small", "path": "swoopR", "x": 0.3930761826224625, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 150
    },
    { "at": 20.2, "kind": "small", "path": "swoopR", "x": 0.5900375304743648, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 150
    },
    { "at": 22, "kind": "medium", "path": "rise", "x": 0.3360614909324795, "dx": 170, "count": 3, "y": 0.33191788534866645, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 24.3, "kind": "small", "path": "swoopR", "x": 0.5056735329795629, "count": 5, "gap": 10, "fire": "aim1", "fireEvery": 150
    },
    { "at": 26.6, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 150
    },
    { "at": 29.3, "kind": "medium", "path": "rise", "x": 0.21905258377082648, "dx": 170, "count": 3, "y": 0.2753751708148047, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 31.6, "kind": "medium", "path": "rise", "x": 0.28117664894089106, "dx": 170, "count": 2, "y": 0.3379074658220634, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 34.4, "kind": "medium", "path": "rise", "x": 0.35110520608723167, "dx": 170, "count": 2, "y": 0.39675135858822613, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 36.6, "kind": "medium", "path": "hover", "x": 0.7224226366961375, "fire": "aim3", "fireEvery": 70
    },
    { "at": 39.4, "kind": "small", "path": "swoopL", "x": 0.2176643103826791, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 150
    },
    { "at": 41.7, "kind": "medium", "path": "hover", "x": 0.44204011419788003, "fire": "rise8", "fireEvery": 70
    },
    { "at": 43.9, "kind": "medium", "path": "rise", "x": 0.26614059023559095, "dx": 170, "count": 2, "y": 0.23035543156554922, "fire": "rise8", "fireEvery": 70, "hp": 0.5
    },
    { "at": 46.4, "kind": "small", "path": "dive", "x": 0.5242006453219801, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 150
    },
    { "at": 56, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 117
    },
    { "at": 58.5, "kind": "medium", "path": "rise", "x": 0.21162505033425988, "dx": 170, "count": 3, "y": 0.18602908513974398, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 61.2, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 117
    },
    { "at": 63.7, "kind": "medium", "path": "rise", "x": 0.30283822850324216, "dx": 170, "count": 3, "y": 0.407921279205475, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 66.2, "kind": "medium", "path": "rise", "x": 0.3461010794620961, "dx": 170, "count": 3, "y": 0.42984929675702005, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 68.1, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 70.6, "kind": "medium", "path": "hover", "x": 0.3320707416860387, "fire": "ring16", "fireEvery": 55
    },
    { "at": 72.7, "kind": "medium", "path": "hover", "x": 0.6727252678247169, "fire": "ring16", "fireEvery": 55
    },
    { "at": 74.9, "kind": "medium", "path": "rise", "x": 0.34021195368841295, "dx": 170, "count": 3, "y": 0.24027277291286736, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 76.8, "kind": "medium", "path": "rise", "x": 0.3733362368308008, "dx": 170, "count": 2, "y": 0.3910062573920004, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 79.2, "kind": "medium", "path": "hover", "x": 0.3483809024328366, "fire": "ring16", "fireEvery": 55
    },
    { "at": 81.4, "kind": "medium", "path": "rise", "x": 0.3345120861195028, "dx": 170, "count": 2, "y": 0.38964928314788266, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 84.1, "kind": "medium", "path": "rise", "x": 0.24090744270943107, "dx": 170, "count": 2, "y": 0.40627271112287416, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 86.4, "kind": "medium", "path": "hover", "x": 0.6219381475821137, "fire": "ring16", "fireEvery": 55
    },
    { "at": 88.4, "kind": "small", "path": "swoopR", "x": 0.2661300165113062, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 117
    },
    { "at": 91.2, "kind": "small", "path": "swoopR", "x": 0.7351495915092527, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 117
    },
    { "at": 93.9, "kind": "small", "path": "swoopR", "x": 0.3920642457902431, "count": 5, "gap": 12, "fire": "aim1", "fireEvery": 117
    },
    { "at": 96.4, "kind": "medium", "path": "rise", "x": 0.33897282974794507, "dx": 170, "count": 3, "y": 0.35419976711971685, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 98.5, "kind": "medium", "path": "hover", "x": 0.2802934085484594, "fire": "ring16", "fireEvery": 55
    },
    { "at": 100.6, "kind": "medium", "path": "hover", "x": 0.32298640883527696, "fire": "ring16", "fireEvery": 55
    },
    { "at": 102.9, "kind": "small", "path": "swoopR", "x": 0.2091142501682043, "count": 7, "gap": 10, "fire": "aim1", "fireEvery": 117
    },
    { "at": 105.5, "kind": "medium", "path": "rise", "x": 0.2546794362831861, "dx": 170, "count": 3, "y": 0.219467244874686, "fire": "rise8", "fireEvery": 55, "hp": 0.5
    },
    { "at": 107.7, "kind": "small", "path": "swoopL", "x": 0.4001373048871756, "count": 8, "gap": 11, "fire": "aim1", "fireEvery": 117
    },
    { "at": 110.3, "kind": "medium", "path": "hover", "x": 0.567580621689558, "fire": "aim3", "fireEvery": 55
    }
  ]
};
export default S;
