/**
 * 화면 마무리: 밝은 곳이 번지는 빛(bloom) · 영화 같은 색 보정 · 가장자리 어둡게.
 * 장면은 전과 똑같이 화면에 그린다 (재질 · 섞임이 그대로다). 그 화면을 그림으로 떠서 밝은 곳만 뽑아
 * 세 번 줄여 가며 흐린 뒤, 색을 보정해 다시 화면에 그린다.
 * 느린 기기(View.level ≥ 2)에서는 쓰지 않는다 (그때는 장면만 그린다).
 */
import * as T from 'three';
import { Air } from './air';

/** 장면의 색감. tint = 어두운 곳에 섞는 색, warm = 밝은 곳에 섞는 색 */
export interface Grade { bloom: number; /** 이 밝기부터 번진다 */ cut: number; tint: string; warm: string; /** 대비 · 색의 진하기 · 가장자리 어둡기 */ contrast: number; sat: number; edge: number }
export const GRADE: Grade = { bloom: 0.6, cut: 0.74, tint: '#1c2a4a', warm: '#ffe6c4', contrast: 1.04, sat: 1.08, edge: 0.24 };

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** 밝은 곳만 남긴다 (경계는 부드럽게). 화면의 색(sRGB)을 빛의 양으로 바꿔서 본다 */
const BRIGHT = `uniform sampler2D tMap; uniform float uCut; varying vec2 vUv;
void main() { vec3 c = pow(texture2D(tMap, vUv).rgb, vec3(2.2)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.7 + max(c.r, max(c.g, c.b)) * 0.3, k = smoothstep(uCut, uCut + 0.3, l); gl_FragColor = vec4(c * k, 1.0); }`;
/** 한 방향으로 흐리기 (9번 읽는 것을 5번으로) */
const BLUR = `uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
void main() { vec3 c = texture2D(tMap, vUv).rgb * 0.227027; c += (texture2D(tMap, vUv + uDir * 1.384615).rgb + texture2D(tMap, vUv - uDir * 1.384615).rgb) * 0.316216; c += (texture2D(tMap, vUv + uDir * 3.230769).rgb + texture2D(tMap, vUv - uDir * 3.230769).rgb) * 0.070270; gl_FragColor = vec4(c, 1.0); }`;
/** 합치기 → 색 보정 → 화면 색 */
const MIX = `uniform sampler2D tMap, tA, tB, tC, tAir; uniform float uAir, uBloom, uContrast, uSat, uEdge; uniform vec3 uTint, uWarm; varying vec2 vUv;
void main() {
  vec3 c = pow(texture2D(tMap, vUv).rgb, vec3(2.2)), b = (texture2D(tA, vUv).rgb * 0.5 + texture2D(tB, vUv).rgb * 0.8 + texture2D(tC, vUv).rgb) * uBloom;
  c = 1.0 - (1.0 - c) * (1.0 - min(b, vec3(0.5)));
  if (uAir > 0.0) c = 1.0 - (1.0 - min(c, 1.0)) * (1.0 - min(texture2D(tAir, vUv).rgb, vec3(0.3)) * (0.12 + 0.88 * smoothstep(0.004, 0.09, max(c.r, max(c.g, c.b))))); // 공기 중의 빛 (맵 바깥의 빈 곳과 어두운 윤곽에는 옅게: 뿌옇게 뜨지 않는다)
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, c * (0.94 + uTint * 0.8) + uTint * 0.012, 1.0 - smoothstep(0.0, 0.2, l));
  c = mix(c, c * uWarm, smoothstep(0.2, 0.9, l) * 0.6);
  c = mix(vec3(l), c, uSat);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2)); c = (c - 0.5) * uContrast + 0.5;
  vec2 q = vUv - 0.5; c *= 1.0 - uEdge * smoothstep(0.25, 0.95, dot(q, q) * 2.2);
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  private shot: T.FramebufferTexture | null = null; private half: T.WebGLRenderTarget[] = []; private quad: T.Mesh; private cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); private type: T.TextureDataType;
  private bright = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: BRIGHT, uniforms: { tMap: { value: null }, uCut: { value: 0.7 } }, depthTest: false, depthWrite: false, toneMapped: false });
  private blur = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: BLUR, uniforms: { tMap: { value: null }, uDir: { value: new T.Vector2() } }, depthTest: false, depthWrite: false, toneMapped: false });
  private mix = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: MIX, uniforms: { tMap: { value: null }, tA: { value: null }, tB: { value: null }, tC: { value: null }, tAir: { value: null }, uAir: { value: 0 }, uBloom: { value: 1 }, uContrast: { value: 1 }, uSat: { value: 1 }, uEdge: { value: 0.3 }, uTint: { value: new T.Color() }, uWarm: { value: new T.Color() } }, depthTest: false, depthWrite: false, toneMapped: false });
  private w = 0; private h = 0; /** 공기 중에 보이는 빛 */ readonly air = new Air(); private mist: T.WebGLRenderTarget[] = [];

  constructor(private gl: T.WebGLRenderer) {
    // 흐린 그림은 어두운 쪽이 층지지 않게 넓은 값으로 (못 쓰는 기기는 보통 그림으로)
    this.type = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float') ? T.HalfFloatType : T.UnsignedByteType;
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.mix); this.quad.frustumCulled = false;
  }
  /** 장면에 색감을 입힌다 */
  grade(g: Grade): void {
    const u = this.mix.uniforms, raw = (c: T.Color, s: string) => { const q = parseInt(s.slice(1), 16); c.setRGB(((q >> 16) & 255) / 255, ((q >> 8) & 255) / 255, (q & 255) / 255, T.LinearSRGBColorSpace); };
    u.uBloom.value = g.bloom; u.uContrast.value = g.contrast; u.uSat.value = g.sat; u.uEdge.value = g.edge; raw(u.uTint.value as T.Color, g.tint); raw(u.uWarm.value as T.Color, g.warm); this.bright.uniforms.uCut.value = g.cut;
  }
  private fit(w: number, h: number): void {
    if (this.shot && w === this.w && h === this.h) return; this.free(); this.w = w; this.h = h;
    this.shot = new T.FramebufferTexture(w, h); this.shot.minFilter = this.shot.magFilter = T.LinearFilter;
    // 흐린 그림: ½ · ¼ · ⅛ 크기, 크기마다 두 장 (가로로 흐린 것 · 세로까지 흐린 것)
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) this.half.push(new T.WebGLRenderTarget(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), { type: this.type, depthBuffer: false }));
    for (let k = 0; k < 2; k++) this.mist.push(new T.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), { type: this.type, depthBuffer: false }));
  }
  private pass(m: T.ShaderMaterial, to: T.WebGLRenderTarget | null): void { this.quad.material = m; this.gl.setRenderTarget(to); this.gl.render(this.quad, this.cam); }
  /** 장면을 그린다 */
  render(scene: T.Scene, cam: T.Camera): void {
    const gl = this.gl, size = gl.getDrawingBufferSize(V); this.fit(size.x, size.y);
    gl.setRenderTarget(null); gl.render(scene, cam); gl.copyFramebufferToTexture(this.shot!);
    const shadow = gl.shadowMap.autoUpdate; gl.shadowMap.autoUpdate = false;
    let src: T.Texture = this.shot!;
    for (let i = 0; i < 3; i++) {
      const a = this.half[i * 2], b = this.half[i * 2 + 1];
      if (i === 0) { this.bright.uniforms.tMap.value = src; this.pass(this.bright, b); src = b.texture; }
      this.blur.uniforms.tMap.value = src; (this.blur.uniforms.uDir.value as T.Vector2).set(1 / a.width, 0); this.pass(this.blur, a);
      this.blur.uniforms.tMap.value = a.texture; (this.blur.uniforms.uDir.value as T.Vector2).set(0, 1 / b.height); this.pass(this.blur, b); src = b.texture;
    }
    const u = this.mix.uniforms; u.uAir.value = this.air.on ? 1 : 0;
    if (this.air.on) { // 공기 중의 빛: ¼ 크기로 그리고 한 번 흐린다
      const [a, b] = this.mist, d = this.blur.uniforms.uDir.value as T.Vector2; this.pass(this.air.mat, a);
      this.blur.uniforms.tMap.value = a.texture; d.set(1 / a.width, 0); this.pass(this.blur, b); this.blur.uniforms.tMap.value = b.texture; d.set(0, 1 / a.height); this.pass(this.blur, a); u.tAir.value = a.texture;
    }
    u.tMap.value = this.shot; u.tA.value = this.half[1].texture; u.tB.value = this.half[3].texture; u.tC.value = this.half[5].texture;
    this.pass(this.mix, null); gl.shadowMap.autoUpdate = shadow;
  }
  /** 미리 준비한다 (싸우다가 처음 켜질 때 멈칫하지 않게) */
  warm(): void { const to = new T.WebGLRenderTarget(2, 2, { type: this.type, depthBuffer: false }); this.gl.setRenderTarget(to); for (const m of [this.bright, this.blur, this.air.mat]) { this.quad.material = m; this.gl.compile(this.quad, this.cam); } this.gl.setRenderTarget(null); this.quad.material = this.mix; this.gl.compile(this.quad, this.cam); to.dispose(); }
  private free(): void { this.shot?.dispose(); this.shot = null; for (const t of [...this.half, ...this.mist]) t.dispose(); this.half = []; this.mist = []; }
  dispose(): void { this.free(); this.air.dispose(); for (const m of [this.bright, this.blur, this.mix]) m.dispose(); this.quad.geometry.dispose(); }
}
const V = new T.Vector2();
