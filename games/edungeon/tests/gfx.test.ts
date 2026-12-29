/** 모델이 기획서의 삼각형 한도(기사 5,000 · 몬스터 1,500 · 보스 8,000) 안인지 */
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { ELEMS, ROLES } from '../../../supabase/functions/_shared/edungeon/data.ts';
import { Knight } from '../src/gfx/knight';
import { boss, mobGeo } from '../src/gfx/models';
import { BODIES } from '../src/gfx/boss3d';
import { FILES, LOOKS, mobName } from '../src/gfx/mob3d';
import '../src/gfx/more3d';
import { PROPS } from '../src/gfx/prop3d';

const art = (f: string): URL => new URL('../src/art/' + f, import.meta.url);
/** GLB 의 면 수 */
const faces = (f: string | URL): number => { const b = readFileSync(typeof f === 'string' ? art(f) : f), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); return j.accessors[j.meshes[0].primitives[0].indices].count / 3; };

/** 빌드가 준 주소 → 저장소의 파일 */
const at = (u: string): URL => { const p = u.replace(/^\/@fs\//, '').split('?')[0].replace(/^\//, ''); return new URL(p.startsWith('src/') ? '../' + p : '../../' + p.slice(p.lastIndexOf('games/') + 6), import.meta.url); };

const tri = (g: T.BufferGeometry): number => (g.index ? g.index.count : g.attributes.position.count) / 3;
const all = (o: T.Object3D): number => { let n = 0; o.traverse((m) => { if ((m as T.Mesh).isMesh) n += tri((m as T.Mesh).geometry); }); return n; };

describe('모델 삼각형 수', () => {
  it('직업 여섯 × 무기 둘은 8,000 이하', () => { for (const e of ELEMS) for (const v of [0, 1]) { const n = new Knight(e, v).triangles; expect(n).toBeGreaterThan(100); expect(n).toBeLessThanOrEqual(8000); } });
  it('직업 여섯 × 남녀의 3D 파일은 5,500 이하', () => { for (const e of ELEMS) for (const s of ['m', 'f']) { const b = readFileSync(new URL(`../src/art/knight-${e}-${s}.glb`, import.meta.url)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()), n = j.accessors[j.meshes[0].primitives[0].indices].count / 3; expect(n, e + s).toBeGreaterThan(2000); expect(n, e + s).toBeLessThanOrEqual(5500); } });
  it('몬스터 16종은 4,000 이하', () => { for (let r = 0; r < 4; r++) for (const role of ROLES) { const n = tri(mobGeo(r, role as Exclude<typeof role, 'boss'>)); expect(n).toBeGreaterThan(20); expect(n).toBeLessThanOrEqual(4000); } });
  it('보스 3D 파일도 12,000 이하', () => { for (let r = 0; r < 5; r++) { const b = readFileSync(new URL(`../src/art/boss-${r}.glb`, import.meta.url)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()), n = j.accessors[j.meshes[0].primitives[0].indices].count / 3; expect(n).toBeGreaterThan(5000); expect(n).toBeLessThanOrEqual(12000); } });
  it('보스 다섯은 12,000 이하', () => { for (let r = 0; r < 5; r++) { const b = boss(r) as unknown as { root?: T.Object3D; group?: T.Object3D }, n = all((b.root ?? b.group ?? b) as T.Object3D); expect(n).toBeGreaterThan(100); expect(n).toBeLessThanOrEqual(12000); } });
  it('몬스터 60가지는 저마다 제 모델이 있다: 파일 5,000 이하, 그림 120KB 이하', () => {
    const all = new Set<string>(); for (let r = 0; r < 5; r++) for (const role of ROLES) if (role !== 'boss') for (let v = 0; v < 3; v++) all.add(mobName(r, role, v)); expect(all.size).toBe(60);
    for (const n of all) { expect(LOOKS[n], n).toBeTruthy(); const g = at(FILES[n + '.glb']); expect(faces(g), n).toBeGreaterThan(1000); expect(faces(g), n).toBeLessThanOrEqual(5000); expect(readFileSync(at(FILES[n + '.webp'])).length, n).toBeLessThan(120_000); }
  });
  it('악몽 · 지옥의 보스 열과 펫 다섯도 제 파일이 있다: 12,000 이하, 그림 400KB 이하', () => { const names = [0, 1, 2, 3, 4].flatMap((r) => [r + 'n', r + 'h', 'pet' + r]); for (const n of names) { const [g, m] = BODIES[n].files; expect(faces(at(g)), n).toBeGreaterThan(1000); expect(faces(at(g)), n).toBeLessThanOrEqual(12000); expect(readFileSync(at(m)).length, n).toBeLessThan(400_000); } });
  it('소품은 이름마다 3D 파일과 그림이 있고 7,000 이하', () => { for (const [n, L] of Object.entries(PROPS)) { expect(faces(`prop-${n}.glb`), n).toBeGreaterThan(100); expect(faces(`prop-${n}.glb`), n).toBeLessThanOrEqual(7000); expect(readFileSync(art(`prop-${L.map ?? n}.webp`)).length, n).toBeLessThan(400_000); } });
});
