/** 시아맞고 (2명). 화면은 lib/hwatu.ts, 규칙은 _shared/matgo.ts */
import { startHwatu } from '../lib/hwatu.ts';
import { MATGO_MANUAL } from '../lib/manuals.ts';
import { matgo } from '../../supabase/functions/_shared/matgo.ts';

startHwatu({ game: 'matgo', title: '시아맞고', manual: MATGO_MANUAL, engine: matgo, players: 2 });
