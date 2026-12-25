import { describe, expect, it, vi } from 'vitest';
import { canShareFile, photoFileName, shareOrSave, type ShareEnv } from '../src/ui/share';

/** 시험용 파일 (Node 에는 File 이 없을 수도 있어 모양만) */
const file = { name: 'happy-jipsa-photo-7.png', type: 'image/png', size: 10 } as unknown as File;
const named = (name: string) => Object.assign(new Error(name), { name });

function env(over: Partial<ShareEnv> = {}) {
  const e = {
    canShare: vi.fn(() => true),
    share: vi.fn(async () => undefined),
    download: vi.fn(),
    ...over,
  };
  return e as typeof e & ShareEnv;
}

describe('사진 저장 · 공유 (shareOrSave)', () => {
  it('공유 창이 파일을 받으면 파일 하나만 넘긴다 (글 · 주소 없음), 내려받지 않는다', async () => {
    const share = vi.fn(async (_d: { files: File[] }) => undefined);
    const e = env({ share });
    expect(await shareOrSave(file, e)).toBe('shared');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(Object.keys(share.mock.calls[0][0])).toEqual(['files']);
    expect(e.download).not.toHaveBeenCalled();
  });

  it('공유 창을 그냥 닫으면(AbortError) 아무 일도 없다 — 내려받지도 않는다', async () => {
    const e = env({ share: vi.fn(async () => Promise.reject(named('AbortError'))) });
    expect(await shareOrSave(file, e)).toBe('cancelled');
    expect(e.download).not.toHaveBeenCalled();
  });

  it('공유 기능이 없거나 파일을 못 받는 기기는 내려받는다', async () => {
    const none = env({ canShare: undefined, share: undefined });
    expect(await shareOrSave(file, none)).toBe('saved');
    expect(none.download).toHaveBeenCalledWith(file);

    const noFiles = env({ canShare: vi.fn(() => false) });
    expect(await shareOrSave(file, noFiles)).toBe('saved');
    expect(noFiles.share).not.toHaveBeenCalled();

    const onlyShare = env({ canShare: undefined });
    expect(await shareOrSave(file, onlyShare)).toBe('saved');
    expect(onlyShare.share).not.toHaveBeenCalled();

    const throws = env({ canShare: vi.fn(() => { throw new Error('x'); }) });
    expect(canShareFile(file, throws)).toBe(false);
    expect(await shareOrSave(file, throws)).toBe('saved');
  });

  it('그림을 만드느라 늦어서 막히면(NotAllowedError) 한 번 더 누르게 하고, 바로 눌렀는데도 막히면 내려받는다', async () => {
    const blocked = () => env({ share: vi.fn(async () => Promise.reject(named('NotAllowedError'))) });
    const late = blocked();
    expect(await shareOrSave(file, late, true)).toBe('again');
    expect(late.download).not.toHaveBeenCalled();
    const now = blocked();
    expect(await shareOrSave(file, now, false)).toBe('saved');
    expect(now.download).toHaveBeenCalledTimes(1);
  });

  it('공유 창이 다른 까닭으로 실패하면 내려받고, 내려받기도 안 되면 failed', async () => {
    const broken = env({ share: vi.fn(async () => Promise.reject(named('DataError'))) });
    expect(await shareOrSave(file, broken, true)).toBe('saved');
    const dead = env({ canShare: undefined, share: undefined, download: vi.fn(() => { throw new Error('blocked'); }) });
    expect(await shareOrSave(file, dead)).toBe('failed');
  });

  it('파일 이름에는 사진 번호만 들어간다', () => {
    expect(photoFileName(12)).toBe('happy-jipsa-photo-12.png');
    expect(photoFileName(Number.NaN)).toBe('happy-jipsa-photo-0.png');
    expect(photoFileName(-3.7)).toBe('happy-jipsa-photo-0.png');
  });
});
