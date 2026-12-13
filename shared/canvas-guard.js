/**
 * Canvas 2D 게임의 main.ts 맨 첫 줄에서 import 한다 (부작용만): 다른 모듈이 그림 캐시 캔버스를 만들기 전에
 * guardCanvases() 를 켜서, 휴대폰이 백그라운드에서 비운 2D 캔버스를 돌아올 때 되살린다. 자세한 것은 gl-guard.js.
 */
import { guardCanvases } from './gl-guard.js';

guardCanvases();
