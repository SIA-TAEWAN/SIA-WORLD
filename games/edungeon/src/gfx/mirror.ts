/**
 * 물에 비친 모습: 물낯을 거울 삼아 뒤집은 자리에서 장면을 한 번 더 (절반 크기로) 그리고, 물의 재질이 그 그림을 읽는다.
 * 바닥도 젖은 돌처럼 그 그림을 희미하게 읽는다. 가장 좋은 화질(View.level 0)에서만 그린다.
 */
import * as T from 'three';

/** 물의 재질들이 같이 보는 값 */
export const MIRROR = { tex: { value: null as T.Texture | null }, mat: { value: new T.Matrix4() }, on: { value: 0 } };
/** 물기가 고인 자리: 0 마름 ~ 1 고임. 거칠기가 자리마다 다른 것처럼 보이게 한다 */
const PUDDLE = `float mirH(vec2 p) { p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float mirN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mirH(i), mirH(i + vec2(1.0, 0.0)), f.x), mix(mirH(i + vec2(0.0, 1.0)), mirH(i + 1.0), f.x), f.y); }
float puddle(vec2 p) { return smoothstep(0.5, 0.68, mirN(p * 0.3) * 0.72 + mirN(p * 0.95 + 5.0) * 0.28); }`;
const PATCH = (s: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, mix: string): void => {
  s.uniforms.tMir = MIRROR.tex; s.uniforms.uMirM = MIRROR.mat; s.uniforms.uMirOn = MIRROR.on;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uMirM; varying vec4 vMir; varying vec2 vFlat;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 mirP = modelMatrix * vec4(transformed, 1.0); vMir = uMirM * mirP; vFlat = mirP.xz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMir; uniform float uMirOn; varying vec4 vMir; varying vec2 vFlat;\n' + PUDDLE)
    .replace('#include <opaque_fragment>', `if (uMirOn > 0.0) { vec2 mu = vMir.xy / vMir.w + (diffuseColor.rg - 0.35) * 0.03; vec3 mr = min(texture2D(tMir, clamp(mu, 0.002, 0.998)).rgb, vec3(1.0)); ${mix} }\n#include <opaque_fragment>`);
};
/** 물의 재질: 물결 그림 위에 비친 모습을 얹는다 (물결만큼 일렁인다) */
export function wetMat(map: T.Texture): T.MeshBasicMaterial {
  const m = new T.MeshBasicMaterial({ map }); m.onBeforeCompile = (s) => PATCH(s, 'outgoingLight = outgoingLight * 0.62 + mr * 0.72;'); m.customProgramCacheKey = () => 'wet'; return m;
}
/** 젖은 바닥: 그 위에 선 것이 희미하게 비친다 (어두운 돌일수록 또렷하다) */
/** k = 비치는 정도, pool = 물기가 고인 자리가 더 또렷하고 어두운 정도 (0 이면 어디나 같다) */
export function wetFloor<M extends T.Material>(m: M, k = 0.24, pool = 0): M {
  m.onBeforeCompile = (s) => PATCH(s, `float pd = puddle(vFlat) * ${pool.toFixed(2)}; outgoingLight *= 1.0 - 0.3 * pd; outgoingLight += mr * ${k.toFixed(2)} * (1.0 + 1.6 * pd) * uMirOn * (1.0 - 0.6 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));`); m.customProgramCacheKey = () => 'wetfloor' + k + '_' + pool; return m;
}

const UP = new T.Vector3(), BACK = new T.Vector3(), RIGHT = new T.Vector3(), M = new T.Matrix4(), V = new T.Vector2();
const BIAS = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
export class Mirror {
  private rt: T.WebGLRenderTarget | null = null; private cam = new T.OrthographicCamera();
  constructor(private gl: T.WebGLRenderer) {}
  /** 높이 y 의 물낯에 비친 장면을 그린다. hide = 비친 모습을 읽는 것들 (제 그림을 읽으면서 그릴 수는 없다) */
  render(scene: T.Scene, cam: T.OrthographicCamera, y: number, hide: T.Object3D[]): void {
    const gl = this.gl, size = gl.getDrawingBufferSize(V), w = Math.max(2, size.x >> 1), h = Math.max(2, size.y >> 1);
    if (!this.rt || this.rt.width !== w || this.rt.height !== h) { this.rt?.dispose(); this.rt = new T.WebGLRenderTarget(w, h, { type: gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float') ? T.HalfFloatType : T.UnsignedByteType, depthBuffer: true }); }
    // 물낯 아래로 뒤집은 카메라
    const c = this.cam, e = cam.matrixWorld.elements; cam.updateMatrixWorld();
    UP.set(e[4], -e[5], e[6]); BACK.set(e[8], -e[9], e[10]); RIGHT.crossVectors(UP, BACK);
    c.quaternion.setFromRotationMatrix(M.makeBasis(RIGHT, UP, BACK)); c.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
    c.left = cam.left; c.right = cam.right; c.top = cam.top; c.bottom = cam.bottom; c.near = cam.near; c.far = cam.far; c.zoom = cam.zoom; c.updateProjectionMatrix(); c.updateMatrixWorld();
    MIRROR.mat.value.copy(BIAS).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const shadow = gl.shadowMap.autoUpdate, seen = hide.map((o) => o.visible); gl.shadowMap.autoUpdate = false; for (const o of hide) o.visible = false; MIRROR.on.value = 0; MIRROR.tex.value = null;
    try { gl.setRenderTarget(this.rt); gl.render(scene, c); MIRROR.tex.value = this.rt.texture; MIRROR.on.value = 1; }
    finally { gl.setRenderTarget(null); gl.shadowMap.autoUpdate = shadow; hide.forEach((o, k) => { o.visible = seen[k]; }); }
  }
  off(): void { MIRROR.on.value = 0; }
  dispose(): void { this.rt?.dispose(); this.rt = null; MIRROR.tex.value = null; MIRROR.on.value = 0; }
}
