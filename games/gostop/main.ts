/** 시아고스톱 (3명, 가로 전용). 화면은 lib/hwatu.ts, 규칙은 _shared/gostop.ts */
import { startHwatu } from '../lib/hwatu.ts';
import { GOSTOP_MANUAL } from '../lib/manuals.ts';
import { gostop } from '../../supabase/functions/_shared/gostop.ts';

startHwatu({ game: 'gostop', title: '시아고스톱', manual: GOSTOP_MANUAL, engine: gostop, players: 3 });
