/**
 * 시아배구 효과음: HAPPY WORLD 공용 효과음(shared/sound.js, ZzFX)을 쓴다.
 * 효과음 켜기/끄기는 공용 설정('sia:sound'), 배경음은 따로('sia:bgm').
 */
import { loadSound, type SoundModule } from '../net/world';

let shared: SoundModule | null = null;
const ready: (() => void)[] = [];
void loadSound().then(
  (m) => {
    shared = m;
    ready.splice(0).forEach((f) => f());
  },
  () => undefined,
);

/** 공용 소리 모듈을 불러온 뒤에 실행 */
export function whenSound(fn: () => void) {
  if (shared) fn();
  else ready.push(fn);
}

export type SfxName =
  | 'click' | 'toggle' | 'jump' | 'land' | 'win' | 'lose'
  | 'volleyHit' | 'volleyWall' | 'volleyNet' | 'volleySpeed' | 'volleyPoint' | 'volleyMiss' | 'volleyServe' | 'volleyCount' | 'volleyGo';

export function sfx(name: SfxName | string, opts?: { delay?: number; volume?: number; rate?: number }) {
  shared?.play(name, opts);
}

export const sound = {
  get sfxOn() {
    return shared ? !shared.isMuted() : true;
  },
  setSfx(on: boolean) {
    shared?.setMuted(!on);
  },
  get bgmOn() {
    return shared ? shared.isBgmOn() : true;
  },
  setBgm(on: boolean) {
    shared?.setBgmOn(on);
  },
  /** 공용 배경음 (shared/sound.js playBgm). 공용 모듈이 없으면 아무것도 하지 않는다 */
  playBgm(scene: string) {
    shared?.playBgm('volleyball', scene);
  },
  stopBgm() {
    shared?.stopBgm();
  },
};
