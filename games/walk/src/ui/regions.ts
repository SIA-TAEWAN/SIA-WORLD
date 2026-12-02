/** 지역 12곳의 모습 (이름 · 띠 · 배경 그림 · 땅 모양 · 요괴 그림). 규칙과는 상관없는 꾸미기 */
import type { YokaiArt } from '../assets.ts';

export type GroundStyle = 'grass' | 'stone' | 'roof' | 'cloud' | 'plaza';
export type FenceStyle = 'wood' | 'bamboo' | 'stone';
export interface RegionLook {
  name: string;
  zodiac: string;
  /** 배경 그림 번호 (shared/images/regions/rNN.webp) · 그림의 땅 띠가 시작하는 높이 (그림 높이에 대한 비율 — 그 아래는 잘라 내고 코드 땅을 그린다) */
  bg: number;
  horizon: number;
  /** 배경 위 흐림 세기 (1 = 보통, 복잡한 그림은 더 — 장애물이 잘 보이게) · 세계 위에 얹을 밤 그늘 (0~1, 배경 그림이 이미 밤이라 옅게) */
  haze: number;
  night: number;
  /**
   * 배경 그림에서 지울 곳 (그림 px): 놀이의 물건과 헷갈리는 큰 그림(축제 광장의 큰 북 ↔ 튕기는 빨간 북)을 옆 그림(from 부터 w/2 폭)과
   * 그 좌우 뒤집기로 덮는다. 가장자리는 흐리게 섞는다. 그리기만.
   */
  cover?: { x: number; w: number; y0: number; y1: number; from: number };
  ground: GroundStyle;
  grass: string;
  grassDark: string;
  dirt: string;
  dirtDark: string;
  water: string;
  fence: FenceStyle;
  yokai: YokaiArt;
  /**
   * 땅 위 작은 장식 (그리기만, 판정 없음): 열두길 장식 시트 번호 + 쓸 칸(앞 8칸 중 풀 · 꽃 · 버섯처럼 작고 장애물로 안 보이는 것만 —
   * 개구리 · 웅덩이 · 그루터기는 요괴 · 연못 · 울타리와 헷갈려서 뺀다). 구름 · 지붕 땅은 없음
   */
  deco?: { sheet: number; cells: number[] };
  /** 지도 카드 띠 색 */
  band: string;
}

const G = { grass: '#7CC08A', grassDark: '#5FA772', dirt: '#C98F58', dirtDark: '#A9733F', water: '#8FD3F5' };

export const LOOKS: RegionLook[] = [
  { name: '들판 마을', zodiac: 'rat', bg: 1, horizon: 0.779, haze: 1, night: 0, ground: 'grass', ...G, fence: 'wood', yokai: 'wisp', deco: { sheet: 1, cells: [0, 1, 2, 3, 6] }, band: '#7CC08A' },
  { name: '논밭', zodiac: 'ox', bg: 2, horizon: 0.786, haze: 1, night: 0, ground: 'grass', ...G, grass: '#9CCB6A', grassDark: '#78A84E', fence: 'wood', yokai: 'acorn', deco: { sheet: 2, cells: [0, 1, 2, 6] }, band: '#9CCB6A' },
  { name: '대나무숲', zodiac: 'tiger', bg: 3, horizon: 0.797, haze: 1.2, night: 0, ground: 'grass', ...G, grass: '#6CC6B5', grassDark: '#4BA394', dirt: '#B07A4A', fence: 'bamboo', yokai: 'bamboo', deco: { sheet: 4, cells: [0, 1, 2, 3] }, band: '#6CC6B5' },
  { name: '달빛 언덕', zodiac: 'rabbit', bg: 4, horizon: 0.821, haze: 1, night: 0.1, ground: 'grass', ...G, grass: '#8FB8C8', grassDark: '#6A94A8', dirt: '#9A7A6A', dirtDark: '#7A5E52', fence: 'wood', yokai: 'spirit', deco: { sheet: 3, cells: [0, 1, 5, 6] }, band: '#7FB8E8' },
  { name: '연못 정원', zodiac: 'dragon', bg: 5, horizon: 0.798, haze: 1, night: 0, ground: 'grass', ...G, grass: '#8FCC9B', fence: 'bamboo', yokai: 'water', deco: { sheet: 5, cells: [0, 2, 3] }, band: '#A9DDC6' },
  { name: '바위 계곡', zodiac: 'snake', bg: 6, horizon: 0.812, haze: 1, night: 0, ground: 'stone', ...G, grass: '#C9D1DD', grassDark: '#9AA3B2', dirt: '#8A8F9C', dirtDark: '#6C7180', fence: 'stone', yokai: 'toad', deco: { sheet: 3, cells: [0, 2] }, band: '#C9D1DD' },
  { name: '넓은 초원', zodiac: 'horse', bg: 7, horizon: 0.794, haze: 1, night: 0, ground: 'grass', ...G, fence: 'wood', yokai: 'fox', deco: { sheet: 8, cells: [0, 1, 2, 3, 6] }, band: '#8FCC9B' },
  { name: '구름 목장', zodiac: 'sheep', bg: 8, horizon: 0.832, haze: 1, night: 0, ground: 'cloud', ...G, grass: '#FFFFFF', grassDark: '#D6E6F5', dirt: '#EAF4FF', dirtDark: '#C9DDF2', water: '#9FD6FF', fence: 'wood', yokai: 'spirit', band: '#9FD6FF' },
  { name: '산속 사원', zodiac: 'monkey', bg: 9, horizon: 0.828, haze: 1, night: 0, ground: 'stone', ...G, grass: '#E2D3B5', grassDark: '#C9B48E', dirt: '#9A8C7E', dirtDark: '#7E7266', fence: 'stone', yokai: 'club', deco: { sheet: 4, cells: [0, 1, 7] }, band: '#F7C1A8' },
  { name: '장터 지붕', zodiac: 'rooster', bg: 10, horizon: 0.85, haze: 1.9, night: 0, ground: 'roof', ...G, grass: '#6A7A96', grassDark: '#4E5C78', dirt: '#E8DCC8', dirtDark: '#C9B9A0', fence: 'wood', yokai: 'bomber', band: '#F9A873' },
  { name: '밤의 공원', zodiac: 'dog', bg: 11, horizon: 0.845, haze: 1, night: 0.12, ground: 'grass', ...G, grass: '#6FA88A', grassDark: '#4E8068', dirt: '#8C6A50', dirtDark: '#6C503C', fence: 'wood', yokai: 'shade', deco: { sheet: 4, cells: [0, 4, 6] }, band: '#3D5A9A' },
  { name: '축제 광장', zodiac: 'pig', bg: 12, horizon: 0.803, haze: 1.3, night: 0, cover: { x: 1335, w: 200, y0: 500, y1: 771, from: 1245 }, ground: 'plaza', ...G, grass: '#E2B07A', grassDark: '#C98F58', dirt: '#D9A05B', dirtDark: '#B07A4A', fence: 'stone', yokai: 'imp', deco: { sheet: 8, cells: [0, 1, 5] }, band: '#FF8FA8' },
];

export const lookOf = (region: number): RegionLook => LOOKS[Math.max(0, Math.min(11, region - 1))];

/** 캐릭터 이름 (DESIGN.md 6장) */
export const NICK: Record<string, string> = {
  rat: '찍찍이', ox: '우직이', tiger: '어흥이', rabbit: '깡총이', dragon: '여의룡', snake: '스르르', horse: '따각이', sheep: '몽실이',
  monkey: '재롱이', rooster: '꼬꼬댁', dog: '멍뭉이', pig: '꿀꿀이', cat: '야옹이',
};
export const ANIMAL: Record<string, string> = {
  rat: '쥐', ox: '소', tiger: '호랑이', rabbit: '토끼', dragon: '용', snake: '뱀', horse: '말', sheep: '양', monkey: '원숭이', rooster: '닭', dog: '개', pig: '돼지', cat: '고양이',
};
