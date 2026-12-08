/** 12맵 (번호 순서). 맵 파일 형식은 config.ts 맨 위 설명 */
import type { MapDef } from '../map.ts';
import { M01 } from './m01.ts';
import { M02 } from './m02.ts';
import { M03 } from './m03.ts';
import { M04 } from './m04.ts';
import { M05 } from './m05.ts';
import { M06 } from './m06.ts';
import { M07 } from './m07.ts';
import { M08 } from './m08.ts';
import { M09 } from './m09.ts';
import { M10 } from './m10.ts';
import { M11 } from './m11.ts';
import { M12 } from './m12.ts';

export const MAPS: readonly MapDef[] = [M01, M02, M03, M04, M05, M06, M07, M08, M09, M10, M11, M12];
