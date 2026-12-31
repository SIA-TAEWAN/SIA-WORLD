/**
 * 아직 서버에 닿지 않은 판 끝 기록을 기기에 보관한다 (페이지를 닫거나 휴대폰이 탭을 내려도 다음에 들어올 때 다시 보낸다).
 * 보내기 전에 넣고, 서버가 받았거나 까닭을 알려 주며 거절하면 뺀다. 서버는 판을 3시간까지 받는다 (그 뒤는 'bad run' → 버린다).
 */
export interface PendingRun {
  run: string;
  stage: number;
  rules: number;
  log: number[][];
  won: boolean;
  score: number;
}
interface Box {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const MAX = 3;

export function pendingBox(store: Box, uid: string) {
  const key = `siapang:pending:${uid}`;
  const read = (): PendingRun[] => {
    try {
      const v = JSON.parse(store.getItem(key) ?? '[]');
      return Array.isArray(v) ? v.filter((p) => p && typeof p.run === 'string' && Array.isArray(p.log)) : [];
    } catch {
      return [];
    }
  };
  const write = (list: PendingRun[]) => {
    try {
      store.setItem(key, JSON.stringify(list.slice(-MAX)));
    } catch {
      /* 보관하지 못해도 게임은 계속 */
    }
  };
  return {
    read,
    keep: (p: PendingRun) => write([...read().filter((x) => x.run !== p.run), p]),
    drop: (run: string) => { const all = read(); if (all.some((x) => x.run === run)) write(all.filter((x) => x.run !== run)); },
  };
}
