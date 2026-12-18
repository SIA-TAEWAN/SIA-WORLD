import { describe, expect, it } from 'vitest';
import { freshCache, freshSyncCache, markHidden } from '../src/art/fresh';

/** 시험용 캔버스: wiped 가 true 면 휴대폰이 비운 것 */
type Fake = HTMLCanvasElement & { wiped?: boolean; n: number };
let made = 0;
const fake = () => ({ n: ++made }) as unknown as Fake;
const blank = (cv: HTMLCanvasElement) => !!(cv as Fake).wiped;

describe('그림 캐시: 휴대폰이 비운 캔버스는 다시 만든다 (fresh.ts)', () => {
  it('비동기 캐시 — 가려지기 전에는 그대로, 가려졌다 돌아와 비었으면 새로 만든다', async () => {
    const once = freshCache<HTMLCanvasElement>(blank);
    let calls = 0;
    const make = async () => (calls++, fake());
    const a = await once('tiles:stone', make);
    expect(await once('tiles:stone', make)).toBe(a);
    // 가려지지 않았으면 비어 보여도 읽지 않는다 (매번 읽지 않게)
    (a as Fake).wiped = true;
    expect(await once('tiles:stone', make)).toBe(a);
    markHidden();
    const b = await once('tiles:stone', make);
    expect(b).not.toBe(a);
    expect(calls).toBe(2);
    // 멀쩡하면 다시 가려졌다 돌아와도 그대로
    markHidden();
    expect(await once('tiles:stone', make)).toBe(b);
    expect(calls).toBe(2);
  });

  it('같은 열쇠를 동시에 꺼내도 한 번만 다시 만들고 둘 다 새 캔버스를 받는다', async () => {
    const once = freshCache<HTMLCanvasElement>(blank);
    let calls = 0;
    const make = async () => (calls++, fake());
    const a = await once('enemy/rat', make);
    (a as Fake).wiped = true;
    markHidden();
    const [x, y] = await Promise.all([once('enemy/rat', make), once('enemy/rat', make)]);
    expect(x).not.toBe(a);
    expect(y).toBe(x);
    expect(calls).toBe(2);
  });

  it("값이 null('파일 없음')이면 그대로 둔다", async () => {
    const once = freshCache<HTMLCanvasElement | null>(blank);
    let calls = 0;
    const make = async () => (calls++, null);
    expect(await once('char/x', make)).toBeNull();
    markHidden();
    expect(await once('char/x', make)).toBeNull();
    expect(calls).toBe(1);
  });

  it('바로 만드는 캐시(2등신 결과)도 비었으면 새로 만든다', () => {
    const get = freshSyncCache(blank);
    let calls = 0;
    const make = () => (calls++, fake());
    const a = get('f:body|face', make);
    expect(get('f:body|face', make)).toBe(a);
    (a as Fake).wiped = true;
    markHidden();
    const b = get('f:body|face', make);
    expect(b).not.toBe(a);
    expect(get('f:body|face', make)).toBe(b);
    expect(calls).toBe(2);
  });
});
