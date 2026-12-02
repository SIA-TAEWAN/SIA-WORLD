/** 지역 12곳의 모습 (이름 · 띠 · 배경 그림 + 색 필터 · 땅 모양 · 요괴 그림). 규칙과는 상관없는 꾸미기 */
import type { BgArt, YokaiArt } from '../assets.ts';

export type GroundStyle = 'grass' | 'stone' | 'roof' | 'cloud' | 'plaza';
export type FenceStyle = 'wood' | 'bamboo' | 'stone';
export interface RegionLook {
  name: string;
  zodiac: string;
  bg: BgArt;
  /** 배경에 곱할 색 (없으면 그대로) · 세계 위에 얹을 밤 그늘 (0~1) */
  tint: string | null;
  night: number;
  ground: GroundStyle;
  grass: string;
  grassDark: string;
  dirt: string;
  dirtDark: string;
  water: string;
  fence: FenceStyle;
  yokai: YokaiArt;
  /** 지도 카드 띠 색 */
  band: string;
}

const G = { grass: '#7CC08A', grassDark: '#5FA772', dirt: '#C98F58', dirtDark: '#A9733F', water: '#8FD3F5' };

export const LOOKS: RegionLook[] = [
  { name: '들판 마을', zodiac: 'rat', bg: 'vb0', tint: null, night: 0, ground: 'grass', ...G, fence: 'wood', yokai: 'wisp', band: '#7CC08A' },
  { name: '논밭', zodiac: 'ox', bg: 'target', tint: null, night: 0, ground: 'grass', ...G, grass: '#9CCB6A', grassDark: '#78A84E', fence: 'wood', yokai: 'acorn', band: '#9CCB6A' },
  { name: '대나무숲', zodiac: 'tiger', bg: 'bamboo', tint: null, night: 0, ground: 'grass', ...G, grass: '#6CC6B5', grassDark: '#4BA394', dirt: '#B07A4A', fence: 'bamboo', yokai: 'bamboo', band: '#6CC6B5' },
  { name: '달빛 언덕', zodiac: 'rabbit', bg: 'valley', tint: '#7C86C8', night: 0.22, ground: 'grass', ...G, grass: '#8FB8C8', grassDark: '#6A94A8', dirt: '#9A7A6A', dirtDark: '#7A5E52', fence: 'wood', yokai: 'spirit', band: '#7FB8E8' },
  { name: '연못 정원', zodiac: 'dragon', bg: 'garden', tint: null, night: 0, ground: 'grass', ...G, grass: '#8FCC9B', fence: 'bamboo', yokai: 'water', band: '#A9DDC6' },
  { name: '바위 계곡', zodiac: 'snake', bg: 'ledge', tint: null, night: 0.08, ground: 'stone', ...G, grass: '#C9D1DD', grassDark: '#9AA3B2', dirt: '#8A8F9C', dirtDark: '#6C7180', fence: 'stone', yokai: 'toad', band: '#C9D1DD' },
  { name: '넓은 초원', zodiac: 'horse', bg: 'valley', tint: null, night: 0, ground: 'grass', ...G, fence: 'wood', yokai: 'fox', band: '#8FCC9B' },
  { name: '구름 목장', zodiac: 'sheep', bg: 'sky', tint: null, night: 0, ground: 'cloud', ...G, grass: '#FFFFFF', grassDark: '#D6E6F5', dirt: '#EAF4FF', dirtDark: '#C9DDF2', water: '#9FD6FF', fence: 'wood', yokai: 'spirit', band: '#9FD6FF' },
  { name: '산속 사원', zodiac: 'monkey', bg: 'tower', tint: '#F4E2C2', night: 0, ground: 'stone', ...G, grass: '#E2D3B5', grassDark: '#C9B48E', dirt: '#9A8C7E', dirtDark: '#7E7266', fence: 'stone', yokai: 'club', band: '#F7C1A8' },
  { name: '장터 지붕', zodiac: 'rooster', bg: 'vb1', tint: null, night: 0, ground: 'roof', ...G, grass: '#6A7A96', grassDark: '#4E5C78', dirt: '#E8DCC8', dirtDark: '#C9B9A0', fence: 'wood', yokai: 'bomber', band: '#F9A873' },
  { name: '밤의 공원', zodiac: 'dog', bg: 'vb0', tint: '#5A6AB8', night: 0.3, ground: 'grass', ...G, grass: '#6FA88A', grassDark: '#4E8068', dirt: '#8C6A50', dirtDark: '#6C503C', fence: 'wood', yokai: 'shade', band: '#3D5A9A' },
  { name: '축제 광장', zodiac: 'pig', bg: 'vb2', tint: null, night: 0.12, ground: 'plaza', ...G, grass: '#E2B07A', grassDark: '#C98F58', dirt: '#D9A05B', dirtDark: '#B07A4A', fence: 'stone', yokai: 'imp', band: '#FF8FA8' },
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
