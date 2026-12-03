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
    { "at": 4, "kind": "small", "path": "dive", "x": 0.48577326303347945, "count": 7, "gap": 11
    },
    { "at": 6, "kind": "medium", "path": "hover", "x": 0.48518519569188356, "fire": "medMix", "fireEvery": 56
    },
    { "at": 8.7, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 120
    },
    { "at": 11, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 120
    },
    { "at": 13.2, "kind": "medium", "path": "rise", "x": 0.2173936849460006, "dx": 170, "count": 3, "y": 0.3820318586146459, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 15.4, "kind": "medium", "path": "hover", "x": 0.7376287517836317, "fire": "slowRing", "fireEvery": 56
    },
    { "at": 18.1, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 120
    },
    { "at": 20.4, "kind": "medium", "path": "rise", "x": 0.3627525884658098, "dx": 170, "count": 2, "y": 0.30960587529232725, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 23.1, "kind": "carrier", "path": "cross", "x": 0, "drop": "P"
    },
    { "at": 25.6, "kind": "medium", "path": "rise", "x": 0.2558964103460312, "dx": 170, "count": 2, "y": 0.3917076519643888, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 27.7, "kind": "small", "path": "swoopR", "x": 0.3887441131751984, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 120
    },
    { "at": 29.6, "kind": "medium", "path": "rise", "x": 0.2528308025095612, "dx": 170, "count": 3, "y": 0.23701415060320868, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 31.7, "kind": "small", "path": "dive", "x": 0.7930800880771129, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 120
    },
    { "at": 34.2, "kind": "small", "path": "swoopL", "x": 0.20259730075486004, "count": 8, "gap": 10, "fire": "aim1", "fireEvery": 120
    },
    { "at": 36.7, "kind": "small", "path": "swoopL", "x": 0.47778636696748433, "count": 5, "gap": 13, "fire": "aim1", "fireEvery": 120
    },
    { "at": 39.1, "kind": "small", "path": "swoopL", "x": 0.37221029256470506, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 120
    },
    { "at": 41.6, "kind": "medium", "path": "rise", "x": 0.28867382290773097, "dx": 170, "count": 2, "y": 0.19494849123992025, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 43.4, "kind": "small", "path": "swoopL", "x": 0.2879451923072338, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 120
    },
    { "at": 45.7, "kind": "small", "path": "swoopR", "x": 0.4602094444911927, "count": 8, "gap": 13, "fire": "aim1", "fireEvery": 120
    },
    { "at": 47.9, "kind": "medium", "path": "rise", "x": 0.3884118395857513, "dx": 170, "count": 3, "y": 0.34444259154377505, "fire": "slowRing", "fireEvery": 56, "hp": 0.5
    },
    { "at": 54.8, "kind": "medium", "path": "hover", "x": 0.6235716380178928, "fire": "slowRing", "fireEvery": 44
    },
    { "at": 56.6, "kind": "small", "path": "swoopL", "x": 0.7107185532338918, "count": 6, "gap": 10, "fire": "aim1", "fireEvery": 94
    },
    { "at": 58.8, "kind": "medium", "path": "rise", "x": 0.2050474847201258, "dx": 170, "count": 3, "y": 0.4251261283131316, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 60.8, "kind": "medium", "path": "rise", "x": 0.24579064794816077, "dx": 170, "count": 2, "y": 0.19277442753780633, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 63.3, "kind": "medium", "path": "hover", "x": 0.6941181529546157, "fire": "aim5", "fireEvery": 44
    },
    { "at": 65.9, "kind": "medium", "path": "hover", "x": 0.6614962624153122, "fire": "aim5", "fireEvery": 44
    },
    { "at": 68, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 94
    },
    { "at": 70.8, "kind": "medium", "path": "rise", "x": 0.3055668716784567, "dx": 170, "count": 2, "y": 0.4189191092806868, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 72.7, "kind": "medium", "path": "rise", "x": 0.323772175423801, "dx": 170, "count": 3, "y": 0.21272086416836827, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 74.7, "kind": "medium", "path": "rise", "x": 0.27493299869820476, "dx": 170, "count": 3, "y": 0.35626504914369433, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 76.8, "kind": "small", "path": "dive", "x": 0.7584677735809238, "count": 6, "gap": 12, "fire": "aim1", "fireEvery": 94
    },
    { "at": 79.3, "kind": "small", "path": "dive", "x": 0.5026183707639575, "count": 7, "gap": 11, "fire": "aim1", "fireEvery": 94
    },
    { "at": 82, "kind": "medium", "path": "hover", "x": 0.3201526617631316, "fire": "slowRing", "fireEvery": 44
    },
    { "at": 84.1, "kind": "carrier", "path": "cross", "x": 1, "drop": "P"
    },
    { "at": 86, "kind": "medium", "path": "hover", "x": 0.5249848446110263, "fire": "slowRing", "fireEvery": 44
    },
    { "at": 88.1, "kind": "small", "path": "swoopL", "x": 0.6346986143384129, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 94
    },
    { "at": 90.1, "kind": "medium", "path": "hover", "x": 0.5535463207634166, "fire": "aim5", "fireEvery": 44
    },
    { "at": 92.6, "kind": "small", "path": "swoopR", "x": 0.28188010849989953, "count": 6, "gap": 11, "fire": "aim1", "fireEvery": 94
    },
    { "at": 95.3, "kind": "medium", "path": "rise", "x": 0.24962119790725412, "dx": 170, "count": 2, "y": 0.264884429583326, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 97.8, "kind": "medium", "path": "hover", "x": 0.7059189700521529, "fire": "aim5", "fireEvery": 44
    },
    { "at": 100.5, "kind": "medium", "path": "rise", "x": 0.214736164547503, "dx": 170, "count": 2, "y": 0.3991171495360322, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 102.4, "kind": "medium", "path": "rise", "x": 0.34685230297036473, "dx": 170, "count": 3, "y": 0.28793331172317266, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 104.6, "kind": "medium", "path": "rise", "x": 0.2068666078615934, "dx": 170, "count": 3, "y": 0.22538775532273575, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 106.9, "kind": "medium", "path": "hover", "x": 0.7299617344979197, "fire": "slowRing", "fireEvery": 44
    },
    { "at": 109.3, "kind": "small", "path": "dive", "x": 0.7429795463569462, "count": 7, "gap": 12, "fire": "aim1", "fireEvery": 94
    },
    { "at": 111.3, "kind": "small", "path": "dive", "x": 0.12, "count": 6, "dx": 96, "fire": "aim1", "fireEvery": 94
    },
    { "at": 113.6, "kind": "small", "path": "swoopR", "x": 0.5203074215911329, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 94
    },
    { "at": 116.1, "kind": "medium", "path": "rise", "x": 0.2751327443867922, "dx": 170, "count": 2, "y": 0.31211833720561116, "fire": "slowRing", "fireEvery": 44, "hp": 0.5
    },
    { "at": 118.8, "kind": "small", "path": "swoopL", "x": 0.28279044018127025, "count": 5, "gap": 11, "fire": "aim1", "fireEvery": 94
    }
  ]
};
export default S;
