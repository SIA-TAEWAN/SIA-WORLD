/**
 * 사진 한 장 저장 · 공유 (앨범의 [저장 · 공유]).
 * 기기의 공유 창(navigator.share, 파일을 받을 수 있을 때만)으로 넘기고, 안 되면 파일로 내려받는다.
 * 우리 코드는 그림을 어디에도 올리지 않는다 — 공유 창에 넘기는 것은 파일 하나뿐이고 글 · 주소는 넣지 않는다.
 */
export type ShareOutcome =
  /** 공유 창에서 보냈다 */
  | 'shared'
  /** 파일로 내려받았다 */
  | 'saved'
  /** 공유 창을 그냥 닫았다 (알림 없음) */
  | 'cancelled'
  /** 그림을 만드는 사이에 '누른 순간'이 지나 공유 창을 못 열었다 — 만들어 둔 그림으로 한 번 더 누르면 된다 */
  | 'again'
  | 'failed';

export interface ShareEnv {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[] }) => Promise<void>;
  download: (file: File) => void;
}

const errName = (e: unknown) => (typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '');

/** 이 기기의 공유 창이 이 파일을 받을 수 있나 */
export function canShareFile(file: File, env: ShareEnv): boolean {
  try {
    return typeof env.share === 'function' && typeof env.canShare === 'function' && env.canShare({ files: [file] }) === true;
  } catch {
    return false;
  }
}

/**
 * 공유 창 → 안 되면 내려받기.
 * @param late 누른 뒤 그림을 만드느라 기다렸나 (그러면 공유 창이 '사용자가 누른 것이 아니다'(NotAllowedError)로 막힐 수 있다 → 'again')
 */
export async function shareOrSave(file: File, env: ShareEnv, late = false): Promise<ShareOutcome> {
  if (canShareFile(file, env)) {
    try {
      await env.share!({ files: [file] });
      return 'shared';
    } catch (e) {
      const name = errName(e);
      if (name === 'AbortError') return 'cancelled';
      if (name === 'NotAllowedError' && late) return 'again';
      // 그 밖의 실패 (공유 창이 고장 · 막힘): 내려받기로
    }
  }
  try {
    env.download(file);
    return 'saved';
  } catch {
    return 'failed';
  }
}

/** 파일 이름: 사진 번호만 (고양이 이름 · 닉네임 같은 것은 넣지 않는다) */
export const photoFileName = (id: number) => `happy-jipsa-photo-${Math.max(0, Math.floor(id) || 0)}.png`;

/** 브라우저: <a download> 로 내려받기 (기기 안의 blob: 주소 — 서버로 가는 요청이 없다) */
function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function browserShareEnv(): ShareEnv {
  const nav = navigator as Navigator & { canShare?: (d?: ShareData) => boolean };
  return {
    canShare: typeof nav.canShare === 'function' ? (d) => nav.canShare!(d) : undefined,
    share: typeof nav.share === 'function' ? (d) => nav.share(d) : undefined,
    download: downloadFile,
  };
}

/** 이 기기에서 그림 파일을 공유 창으로 넘길 수 있나 (버튼 글을 고를 때) */
export function deviceSharesImages(): boolean {
  try {
    return canShareFile(new File([new Uint8Array(1)], 'a.png', { type: 'image/png' }), browserShareEnv());
  } catch {
    return false;
  }
}
