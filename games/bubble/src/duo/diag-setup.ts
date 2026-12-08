/**
 * 시아보글 둘이 하기 진단 기록 켜기 (기록기 자체는 ../net/diag.ts — 게임을 모른다).
 *  - 운영: Supabase RPC bubble_diag_put 으로 올린다 (supabase/migrations/*_bubble_diag_logs.sql). 서버 설정 app_settings 'bubble_diag' = false 면
 *    'off' 가 와서 그 세션은 멈춘다.
 *  - 테스트 모드(?local=1): 올리지 않고 window.__bubbleDiag.sent 에 쌓는다 (두 탭 확인 · E2E 용).
 *  - 끄기: 아래 DIAG_ON = false (코드) · 주소 ?diag=0 (이 기기만) · app_settings 'bubble_diag' = false (서버, 모든 기기).
 * 1인 플레이는 방(DuoRoom)에 들어가지 않으므로 세션이 생기지 않고 아무것도 올리지 않는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { diag, supabaseDiagUpload, type DiagBatch } from '../net/diag.ts';
import { BUILD } from '../ui/debug.ts';

export const DIAG_ON = true;

export function setupDiag(o: { local: true } | { local: false; sb: SupabaseClient; url: string; key: string }) {
  if (!DIAG_ON || diag.enabled) return;
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('diag') === '0') return;
  if (o.local) {
    const sent: DiagBatch[] = [];
    (window as unknown as { __bubbleDiag?: unknown }).__bubbleDiag = { rec: diag, sent };
    diag.configure({ version: BUILD, upload: async (b) => { sent.push(structuredClone(b)); return 'ok'; } });
    return;
  }
  diag.configure({
    version: BUILD,
    upload: supabaseDiagUpload({
      url: o.url, key: o.key, rpc: 'bubble_diag_put',
      token: async () => (await o.sb.auth.getSession()).data.session?.access_token ?? null,
    }),
  });
  // Realtime 연결 자체의 왕복 (heartbeat, 기본 25초마다) — 서버(서울, 12-08 전엔 시드니)까지 걸리는 시간 · 끊김
  try {
    const rt = (o.sb as unknown as { realtime?: { onHeartbeat?: (cb: (s: string, ms?: number) => void) => void } }).realtime;
    rt?.onHeartbeat?.((s, ms) => {
      if (s === 'ok') { diag.ev('hb', { ms }); if (typeof ms === 'number') diag.peak('hb', ms); }
      else if (s !== 'sent') diag.ev('hb', { s });
    });
  } catch { /* 없으면 말고 */ }
}
