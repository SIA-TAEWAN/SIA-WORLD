/**
 * 공기 중에 보이는 빛 (volumetric light): 천장 틈으로 비스듬히 드는 빛기둥과 등불 둘레의 빛무리.
 * 화소마다 카메라가 보는 줄을 따라가며 그 사이의 공기가 받은 빛을 더한다. ¼ 크기로 그려 흐린 뒤 Post 가 장면 위에 얹는다.
 * Post 와 같이 View.level < 2 에서만 그린다. games/ebell 도 같이 쓴다.
 */
import * as T from 'three';

/** sun · beam = 빛기둥의 색 · 세기, lamp · glow = 등불의 색 · 세기, top = 빛이 드는 천장 높이, back = 뒷벽의 z (없으면 끝없이) */
export interface AirLook { sun: string; beam: number; lamp: string; glow: number; top?: number; back?: number }
/** 한 화면에서 빛나는 등불의 수 */
export const LAMPS = 8;
/** 빛기둥이 기우는 정도: 1칸 내려올 때 x · z 로 옮겨 가는 거리 */
const SLANT = new T.Vector2(0.85, 0.1);
/** 화면 밖으로 이만큼 나가면 빛무리가 다 꺼진다 (칸) · 고르지 못한 다음 등불과의 거리 차가 이만큼이면 다 켜진다 */
const OUT = 4, GAP = 2;
export interface Lamp { x: number; z: number; /** 불꽃의 높이 */ y?: number }
/**
 * 화면 가운데에서 가까운 등불부터 LAMPS 개: [x, y, z, 세기] 를 차례로 out 에 적고 남는 칸은 0 으로 둔다. reach = 가운데에서 화면 구석까지의 거리.
 * 화면 밖으로 나가면서, 또 고르지 못한 다음 등불과 거리가 같아지면서 서서히 꺼진다: 고르는 등불이 바뀌는 순간에는 둘 다 0 이라 튀지 않는다
 */
export function pickLamps(all: readonly Lamp[], cx: number, cz: number, reach: number, out: T.Vector4[]): void {
  const near = all.map((l) => ({ l, d: Math.hypot(l.x - cx, l.z - cz) })).filter((q) => q.d < reach + OUT).sort((a, b) => a.d - b.d), next = near[LAMPS]?.d ?? Infinity;
  out.forEach((v, i) => { const q = near[i]; if (!q) { v.set(0, 0, 0, 0); return; } const k = Math.min(1, (reach + OUT - q.d) / OUT, (next - q.d) / GAP); v.set(q.l.x, q.l.y ?? 1.35, q.l.z, k * k * (3 - 2 * k)); });
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = `precision highp float;
uniform mat4 uInv; uniform vec3 uDir, uSun, uLampC; uniform vec4 uLamp[${LAMPS}]; uniform vec2 uSlant; uniform float uBeam, uGlow, uTop, uBack, uT; varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
void main() {
  vec3 o = (uInv * vec4(vUv * 2.0 - 1.0, -1.0, 1.0)).xyz, c = vec3(0.0);
  // 이 줄이 천장 높이에서 들어와 바닥이나 뒷벽에 닿을 때까지
  float a = (uTop - o.y) / uDir.y, b = max(a, min(-o.y / uDir.y, (uBack - o.z) / uDir.z));
  if (uBeam > 0.0) {
    float sum = 0.0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < 6; i++) {
      vec3 p = o + uDir * mix(a, b, (float(i) + j) / 6.0);
      vec2 q = p.xz - uSlant * (uTop - p.y); // 이 자리로 빛이 들어온 천장의 틈
      sum += smoothstep(0.62, 0.8, noise(q * vec2(0.85, 0.24) + 7.0)) * (0.65 + 0.35 * noise(p.xz * 0.9 + vec2(uT * 0.12, p.y - uT * 0.07))) * (0.15 + 0.85 * p.y / uTop);
    }
    c += uSun * sum / 6.0 * min(1.0, (b - a) * 0.25) * uBeam;
  }
  // 등불: 한 점에서 퍼지는 빛을 줄 위에서 더한 값 (거리 제곱에 반비례하는 빛의 적분)
  float g = 0.0;
  for (int i = 0; i < ${LAMPS}; i++) {
    if (uLamp[i].w <= 0.0) continue;
    vec3 r = uLamp[i].xyz - o; float m = dot(r, uDir), h2 = max(0.0, dot(r, r) - m * m), h = sqrt(h2 + 0.2);
    g += (atan((b - m) / h) - atan((a - m) / h)) / h * exp(-h2 * 0.16) * uLamp[i].w;
  }
  c += uLampC * g * uGlow;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Air {
  /** 그릴 것이 있는가 */ on = false; private lamps: readonly Lamp[] = [];
  readonly mat = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uInv: { value: new T.Matrix4() }, uDir: { value: new T.Vector3() }, uSun: { value: new T.Color() }, uLampC: { value: new T.Color() }, uLamp: { value: Array.from({ length: LAMPS }, () => new T.Vector4()) }, uSlant: { value: SLANT }, uBeam: { value: 0 }, uGlow: { value: 0 }, uTop: { value: 5 }, uBack: { value: -1000 }, uT: { value: 0 } }, depthTest: false, depthWrite: false, toneMapped: false });
  /** 구역의 공기. null 이면 끈다 */
  set(look: AirLook | null, lamps: readonly Lamp[] = []): void {
    this.lamps = lamps; this.on = !!look; if (!look) return; const u = this.mat.uniforms;
    const sun = (u.uSun.value as T.Color).set(look.sun); sun.multiply(sun); /* 흰빛에 가까우면 뿌연 안개로 보인다: 색을 진하게 */ (u.uLampC.value as T.Color).set(look.lamp); u.uBeam.value = look.beam; u.uGlow.value = look.glow; u.uTop.value = look.top ?? 5; u.uBack.value = look.back ?? -1000;
  }
  /** 그리기 직전에: 카메라와 가까운 등불을 맞춘다. t = 흐른 시간(초), cx · cz = 화면 가운데의 바닥 */
  aim(cam: T.OrthographicCamera, t: number, cx: number, cz: number): void {
    const u = this.mat.uniforms; cam.updateMatrixWorld(); (u.uInv.value as T.Matrix4).multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); const d = cam.getWorldDirection(u.uDir.value as T.Vector3); u.uT.value = t; pickLamps(this.lamps, cx, cz, Math.hypot(cam.right, cam.top / Math.max(0.2, -d.y)) / cam.zoom, u.uLamp.value as T.Vector4[]);
  }
  dispose(): void { this.mat.dispose(); }
}
