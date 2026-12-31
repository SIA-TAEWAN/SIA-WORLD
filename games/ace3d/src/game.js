/**
 * 해피에이스 3D 본체: 장면(하늘 · 섬 · 바다 · 구름 · 기체는 모두 코드로 만든다) · 비행 · 적 AI · 미사일 · HUD · 메뉴.
 * 규칙 숫자 가운데 기록에 쓰는 것(제한 시간 · 점수)만 rules.ts 에 있다. ctx 는 main.ts 가 만든다 (서버 · 소리 · 가로 화면).
 */
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { MISSION, MUL, rankOf, scoreOf } from './rules.ts';

export function startGame(ctx) {
  const $ = (i) => document.getElementById(i),
    { sin, cos, PI, abs, min, max, hypot, random, sqrt, atan2, asin, floor, exp } = Math;
  const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
    clamp = (v, a, b) => max(a, min(b, v)),
    lerp = T.MathUtils.lerp,
    rnd = (a, b) => a + random() * (b - a);
  const wrap = (a) => atan2(sin(a), cos(a)),
    damp = (k, dt) => 1 - exp(-k * dt);
  const touch = matchMedia('(pointer:coarse)').matches;
  /** 움직임 줄이기: 흔들림 · 색종이 · 숫자 오르기를 뺀다 */
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 설정 저장 (이 기기) ---------- */
  let opt = { easy: true, inv: false, diff: 1, plane: 0, sp: 0, trained: false };
  try {
    opt = { ...opt, ...JSON.parse(localStorage.getItem('sia:ace3d:opt') || '{}') };
  } catch {
    /* 기본값 */
  }
  if (![0, 1, 2].includes(opt.diff)) opt.diff = 1;
  const save = () => {
    try {
      localStorage.setItem('sia:ace3d:opt', JSON.stringify(opt));
    } catch {
      /* 저장 못 함 */
    }
  };
  const show = (id, on) => $(id).classList.toggle('hidden', !on);
  const DIFF = [
    { n: '쉬움', dmg: 0.55, turn: 0.75, cd: 1.6 },
    { n: '보통', dmg: 1, turn: 1, cd: 1 },
    { n: '어려움', dmg: 1.5, turn: 1.25, cd: 0.65 },
  ];

  /* ---------- 렌더러와 하늘 ---------- */
  const R = new T.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
  R.toneMapping = T.ACESFilmicToneMapping;
  // GPU 없이 CPU 로 그리는 기기(가상 머신 · 스모크 테스트의 SwiftShader)는 처음부터 절반 크기로 그린다
  const dbg = R.getContext().getExtension('WEBGL_debug_renderer_info');
  const soft = /swiftshader|llvmpipe|software/i.test(dbg ? R.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '');
  let ratio = soft ? 0.5 : min(devicePixelRatio || 1, touch ? 1.5 : 1.75);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(62, 1, 1.5, 48000);
  scene.fog = new T.FogExp2(0xffffff, 0.000085);
  const SKIES = {
    dusk: { top: 0x2b4a86, hor: 0xf0a27a, sun: 0xffc48a, dir: [-0.55, 0.2, -0.8], sea: 0x1d5560, light: 3.2, amb: 0.75, exp: 0.95, cloud: 0xffe9d6 },
    noon: { top: 0x1c62b8, hor: 0xb9d8ea, sun: 0xfff4dc, dir: [0.5, 0.75, -0.4], sea: 0x0f5f7c, light: 3.4, amb: 0.9, exp: 0.85, cloud: 0xffffff },
    dawn: { top: 0x4a78c0, hor: 0xf6c6b0, sun: 0xffe2c0, dir: [0.75, 0.16, 0.5], sea: 0x2a6a80, light: 3, amb: 0.85, exp: 0.9, cloud: 0xfff0e6 },
    ember: { top: 0x3a2a4a, hor: 0xd8603a, sun: 0xff9a5a, dir: [-0.3, 0.1, -0.9], sea: 0x3a2f3a, light: 2.8, amb: 0.8, exp: 0.95, cloud: 0xf0b090 },
    storm: { top: 0x33424f, hor: 0xa9b3ad, sun: 0xf4e6c4, dir: [0.6, 0.35, -0.7], sea: 0x2a4a4d, light: 2, amb: 1, exp: 0.85, cloud: 0xc9ced0 },
  };
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: { top: { value: new T.Color() }, hor: { value: new T.Color() }, sun: { value: new T.Color() }, dir: { value: V(0, 1, 0) } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 top,hor,sun,dir;void main(){vec3 n=normalize(d);float h=max(n.y,0.);
 vec3 c=mix(hor,top,pow(smoothstep(0.,.75,h),.55));float s=max(dot(n,dir),0.);
 c+=sun*(pow(s,8.)*.1+pow(s,60.)*.35+smoothstep(.9994,.9998,s)*9.);gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(100, 32, 20), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  const sunL = new T.DirectionalLight(0xffffff, 3);
  scene.add(sunL, sunL.target);
  const hemi = new T.HemisphereLight(0xffffff, 0x406070, 0.8);
  scene.add(hemi);
  let pm = new T.PMREMGenerator(R),
    envRT = null,
    skyId = 'dusk';
  // 휴대폰이 백그라운드에서 WebGL 을 거둬 갔다 돌려주면: 텍스처는 three 가 다시 올리고, 반사용 하늘(렌더 타깃)만 다시 굽는다
  /* ---------- 후처리 (그래픽 높음): 빛 번짐 → 톤 매핑 → 색 보정 · 가장자리 어둡게 ---------- */
  // 밝은 값(1 넘는 빛: 해 · 애프터버너 · 폭발 · 물비늘)을 잃지 않게 반정밀 실수 그림판에 그린다. 그 그림판을 못 쓰는 기기는 낮음뿐
  const canPost = R.capabilities.isWebGL2 && (R.extensions.has('EXT_color_buffer_half_float') || R.extensions.has('EXT_color_buffer_float'));
  const GRADE = {
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 v;uniform sampler2D tDiffuse;void main(){vec3 c=texture2D(tDiffuse,v).rgb;float l=dot(c,vec3(.299,.587,.114));
 c=mix(vec3(l),c,1.14);c=(c-.5)*1.1+.5;c+=vec3(-.014,.002,.022)*(1.-l)+vec3(.02,.008,-.016)*l;
 vec2 d=(v-.5)*vec2(1.,.82);c*=1.-.26*smoothstep(.4,.85,length(d));gl_FragColor=vec4(clamp(c,0.,1.),1.);}`,
  };
  let post = null,
    autoLow = false;
  /** 지금 후처리를 쓰는가: 고른 값이 있으면 그 값, 없으면 GPU 가 있는 기기는 높음 (느리면 이번에만 낮춘다) */
  const postOn = () => canPost && (opt.gfx ?? (!soft && !autoLow));
  function buildPost() {
    post?.dispose();
    post = null;
    if (!postOn()) return;
    // 계단 현상 줄이기(MSAA)는 PC 에서만 — 휴대폰은 화소가 촘촘해 덜 보이고 값이 비싸다
    const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: touch ? 0 : 4 });
    post = new EffectComposer(R, rt);
    post.addPass(new RenderPass(scene, cam));
    post.addPass(new UnrealBloomPass(new T.Vector2(4, 4), 0.14, 0.3, 2.2));
    post.addPass(new OutputPass());
    post.addPass(new ShaderPass(GRADE));
  }
  $('gl').addEventListener('webglcontextrestored', () => {
    pm = new T.PMREMGenerator(R);
    envRT = null;
    setSky(skyId);
  });

  /* ---------- 지형 ---------- */
  const hash = (x, y) => {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const vn = (x, y) => {
    const i = floor(x),
      j = floor(y),
      u = x - i,
      v = y - j,
      a = u * u * (3 - 2 * u),
      b = v * v * (3 - 2 * v);
    return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b);
  };
  const fbm = (x, y) => {
    let s = 0,
      a = 0.5;
    for (let k = 0; k < 5; k++) {
      s += a * vn(x, y);
      x = x * 2.03 + 17;
      y = y * 2.03 + 9;
      a *= 0.5;
    }
    return s;
  };
  const ISL = [
      [0, -600, 5200, 900],
      [-9500, -6000, 3600, 1100],
      [8500, -7500, 3300, 800],
      [7000, 7500, 3000, 600],
      [-7500, 7500, 2900, 750],
    ],
    CITY = V(0, 24, 2400);
  function rawH(x, z) {
    let m = 0,
      pk = 0;
    for (const [a, b, r, p] of ISL) {
      const k = max(0, 1 - hypot(x - a, z - b) / r);
      m = max(m, k);
      pk += k * p;
    }
    const n = fbm(x / 1500 + 40, z / 1500 + 40),
      rg = 1 - abs(2 * fbm(x / 2300 + 5, z / 2300 + 71) - 1);
    let h = -90 + m * 260 * (n * 1.6) + pk * rg * rg * rg * n * 1.5;
    h = m <= 0 ? -90 : h;
    const c = T.MathUtils.smoothstep(hypot(x - CITY.x, z - CITY.z), 1100, 2100);
    return lerp(24, h, c);
  }
  const N = 280,
    SZ = 30000,
    HM = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) HM[j * (N + 1) + i] = rawH((i / N - 0.5) * SZ, (j / N - 0.5) * SZ);
  function ground(x, z) {
    const u = (x / SZ + 0.5) * N,
      v = (z / SZ + 0.5) * N,
      i = floor(u),
      j = floor(v);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    const o = j * (N + 1) + i;
    return max(0, lerp(lerp(HM[o], HM[o + 1], u - i), lerp(HM[o + N + 1], HM[o + N + 2], u - i), v - j));
  }
  {
    const g = new T.PlaneGeometry(SZ, SZ, N, N).rotateX(-PI / 2),
      p = g.attributes.position,
      col = new Float32Array(p.count * 3),
      c = new T.Color();
    for (let i = 0; i < p.count; i++) p.setY(i, HM[i]);
    g.computeVertexNormals();
    const nm = g.attributes.normal;
    const C = ['#d9c08a', '#5d7d3f', '#3f6137', '#76695a', '#a59a8c'].map((s) => new T.Color(s));
    for (let i = 0; i < p.count; i++) {
      const h = p.getY(i) + (fbm(p.getX(i) / 300, p.getZ(i) / 300) - 0.5) * 90,
        s = nm.getY(i);
      if (p.getY(i) < 9) c.copy(C[0]);
      else
        c.copy(C[1])
          .lerp(C[2], clamp(h / 220, 0, 1))
          .lerp(C[3], clamp((h - 380) / 200, 0, 1))
          .lerp(C[4], clamp((h - 700) / 250, 0, 1))
          .lerp(C[3], clamp((0.86 - s) * 5, 0, 0.9));
      c.multiplyScalar(0.85 + 0.3 * hash(i, 7));
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    scene.add(new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.4 })));
  }

  /* 도시와 활주로 */
  {
    const n = 520,
      b = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new T.MeshStandardMaterial({ roughness: 0.65 }), n),
      m = new T.Matrix4(),
      q = new T.Quaternion(),
      c = new T.Color();
    for (let i = 0; i < n; i++) {
      let x, z;
      do {
        x = floor(rnd(-11, 12)) * 85;
        z = floor(rnd(-11, 12)) * 85;
      } while (hypot(x, z) > 980 || (x > 170 && x < 420));
      const k = 1 - hypot(x, z) / 1100;
      m.compose(V(CITY.x + x + rnd(-8, 8), 22, CITY.z + z + rnd(-8, 8)), q, V(rnd(26, 58), rnd(14, 40) + k * k * rnd(20, 190), rnd(26, 58)));
      b.setMatrixAt(i, m);
      b.setColorAt(i, c.set(['#d8d2c6', '#b9b4ad', '#c7a58c', '#8f9aa0', '#e6e0d4'][i % 5]));
    }
    b.computeBoundingSphere();
    scene.add(b);
    const rw = new T.Mesh(new T.BoxGeometry(60, 2, 1900), new T.MeshStandardMaterial({ color: 0x4b4a4c, roughness: 0.9 }));
    rw.position.set(CITY.x + 295, 24.5, CITY.z);
    scene.add(rw);
    const st = new T.InstancedMesh(new T.BoxGeometry(3, 0.6, 40), new T.MeshBasicMaterial({ color: 0xf5efe2 }), 22);
    for (let i = 0; i < 22; i++) st.setMatrixAt(i, m.makeTranslation(CITY.x + 295, 25.8, CITY.z - 900 + i * 84));
    st.computeBoundingSphere();
    scene.add(st);
  }

  /* 바다 */
  const seaTex = (() => {
    const S = 256,
      h = new Float32Array(S * S),
      w = [];
    for (let k = 0; k < 34; k++) {
      const a = rnd(0, 2 * PI),
        f = rnd(2, 22);
      w.push([Math.round(cos(a) * f), Math.round(sin(a) * f), rnd(0, 7), 1 / (f + 3)]);
    }
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let s = 0;
        for (const [a, b, p, m] of w) s += m * sin(((a * x + b * y) / S) * 2 * PI + p);
        h[y * S + x] = s;
      }
    const d = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const o = y * S + x,
          dx = h[y * S + ((x + 1) % S)] - h[o],
          dy = h[((y + 1) % S) * S + x] - h[o],
          v = V(-dx * 5, -dy * 5, 1).normalize();
        d.set([v.x * 127 + 128, v.y * 127 + 128, v.z * 127 + 128, 255], o * 4);
      }
    const t = new T.DataTexture(d, S, S);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.magFilter = T.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.repeat.set(220, 220);
    t.needsUpdate = true;
    return t;
  })();
  const SEA = 90000,
    seaM = new T.MeshStandardMaterial({ roughness: 0.22, metalness: 0.1, normalMap: seaTex, normalScale: new T.Vector2(0.55, 0.55) });
  const sea = new T.Mesh(new T.PlaneGeometry(SEA, SEA).rotateX(-PI / 2), seaM);
  scene.add(sea);

  /* 구름 */
  const cloudTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    for (let i = 0; i < 46; i++) {
      const a = rnd(0, 2 * PI),
        r = rnd(0, 62),
        r2 = rnd(22, 58),
        px = 128 + cos(a) * r * 1.1,
        py = 140 + sin(a) * r * 0.6,
        g = x.createRadialGradient(px, py - r2 * 0.25, 0, px, py, r2);
      const l = py < 140 ? 255 : 226;
      g.addColorStop(0, `rgba(${l},${l},${l},.3)`);
      g.addColorStop(1, `rgba(${l},${l},${l},0)`);
      x.fillStyle = g;
      x.fillRect(0, 0, 256, 256);
    }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  })();
  const clouds = [];
  for (let k = 0; k < 44; k++) {
    const cx = rnd(-15000, 15000),
      cz = rnd(-15000, 15000),
      cy = rnd(1300, 2700),
      tower = k % 6 == 0;
    for (let i = 0; i < (tower ? 7 : 4); i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 })),
        z = rnd(700, 1500);
      s.scale.set(z, z * 0.7, 1);
      s.position.set(cx + rnd(-700, 700), cy + (tower ? i * 330 : rnd(-90, 90)), cz + rnd(-700, 700));
      s.material.rotation = rnd(-0.3, 0.3);
      clouds.push(s);
      scene.add(s);
    }
  }
  function setSky(k) {
    skyId = k;
    const s = SKIES[k],
      u = skyMat.uniforms;
    u.top.value.set(s.top);
    u.hor.value.set(s.hor);
    u.sun.value.set(s.sun);
    u.dir.value.set(...s.dir).normalize();
    scene.fog.color.set(s.hor);
    sunL.color.set(s.sun);
    sunL.intensity = s.light;
    hemi.color.set(s.hor);
    hemi.intensity = s.amb;
    seaM.color.set(s.sea);
    R.toneMappingExposure = s.exp;
    for (const c of clouds) c.material.color.set(s.cloud);
    const sc = new T.Scene(),
      m = new T.Mesh(sky.geometry, skyMat.clone());
    m.material.toneMapped = false;
    sc.add(m);
    const old = envRT;
    envRT = pm.fromScene(sc, 0, 0.1, 1000);
    scene.environment = envRT.texture;
    old?.dispose();
    m.material.dispose();
  }

  /* ---------- 기체 모델 ---------- */
  const mat = (c, m = 0.45, r = 0.42) => new T.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
  const slab = (pts, t) => {
    const g = new T.ExtrudeGeometry(new T.Shape(pts.map((p) => new T.Vector2(...p))), {
      depth: t,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.1,
      bevelSegments: 1,
    });
    return g.rotateX(-PI / 2);
  };
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'),
      g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.3, 'rgba(255,255,255,.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  })();
  const glow = (c, s) => {
    const p = new T.Sprite(new T.SpriteMaterial({ map: glowTex, color: c, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    p.scale.setScalar(s);
    return p;
  };
  function body(pts, m, sy = 0.8) {
    const g = new T.LatheGeometry(pts.map((p) => new T.Vector2(...p)).reverse(), 18).rotateX(-PI / 2);
    const o = new T.Mesh(g, m);
    o.scale.y = sy;
    return o;
  }
  function jet({ main, trim, dark = 0x33363b, ace }) {
    const g = new T.Group(),
      M = mat(main),
      A = mat(trim),
      D = mat(dark, 0.6, 0.4),
      add = (geo, m, x = 0, y = 0, z = 0, f) => {
        const o = new T.Mesh(geo, m);
        o.position.set(x, y, z);
        f && f(o);
        g.add(o);
        return o;
      };
    g.add(
      body(
        [
          [0, 10.5],
          [0.25, 9.6],
          [0.62, 8],
          [1, 5.6],
          [1.2, 3],
          [1.35, -1],
          [1.3, -5],
          [1.05, -8],
        ],
        M,
      ),
    );
    add(new T.ConeGeometry(0.28, 1.9, 12).rotateX(-PI / 2), D, 0, 0, -9.9);
    add(new T.SphereGeometry(1, 18, 12), new T.MeshStandardMaterial({ color: 0x5a3a16, metalness: 0.9, roughness: 0.08 }), 0, 0.78, -4.9, (o) =>
      o.scale.set(0.62, 0.72, 2.1),
    );
    for (const s of [-1, 1]) {
      const f = (p) => (s > 0 ? p : p.map(([x, y]) => [-x, y]).reverse());
      add(new T.BoxGeometry(1.25, 1.35, 8.6), M, s * 1.45, -0.25, 1.4);
      add(new T.BoxGeometry(1.05, 1.1, 0.2), mat(0x0c0d0f, 0.1, 0.9), s * 1.45, -0.25, -2.95);
      add(new T.CylinderGeometry(0.68, 0.82, 2.4, 16, 1, true).rotateX(PI / 2), D, s * 1.1, -0.1, 7.4, (o) => (o.material.side = T.DoubleSide));
      const W = ace
        ? [
            [1.2, 1.5],
            [8, 3.6],
            [8.2, 2.2],
            [2.2, -5.4],
            [1.2, -5.4],
          ]
        : [
            [1.2, 3],
            [7.1, -3.2],
            [7.1, -4.6],
            [1.2, -5.4],
          ];
      add(slab(f(W), 0.13), M, 0, -0.12, 0);
      add(
        slab(
          f(
            ace
              ? [
                  [6.8, 3.2],
                  [8, 3.6],
                  [8.2, 2.2],
                  [7, 0.9],
                ]
              : [
                  [5.9, -1.9],
                  [7.1, -3.2],
                  [7.1, -4.6],
                  [5.9, -4.8],
                ],
          ),
          0.17,
        ),
        A,
        0,
        -0.14,
        0,
      );
      add(
        slab(
          f([
            [1, 5.6],
            [3.4, 3.9],
            [3.4, 3.2],
            [1, 3.4],
          ]),
          0.09,
        ),
        A,
        0,
        0.2,
        0,
      );
      add(
        slab(
          f([
            [1.1, -5.6],
            [4, -7.8],
            [4, -9],
            [1.1, -8.6],
          ]),
          0.1,
        ),
        M,
        0,
        -0.1,
        0,
      );
      const fin = new T.Group();
      fin.add(
        new T.Mesh(
          slab(
            [
              [0, -3.6],
              [3.1, -7],
              [3.1, -8.2],
              [0, -7.6],
            ],
            0.12,
          ),
          M,
        ),
        new T.Mesh(
          slab(
            [
              [2.4, -6.2],
              [3.1, -7],
              [3.1, -8.2],
              [2.4, -8.1],
            ],
            0.18,
          ),
          A,
        ),
      );
      fin.position.set(s * 1.5, 0.4, 0);
      fin.rotation.z = PI / 2 - s * 0.32;
      g.add(fin);
      add(new T.CylinderGeometry(0.13, 0.13, 3.1, 8).rotateX(PI / 2), mat(0xf1ede4, 0.1, 0.5), s * 4.2, -0.5, 1.8);
      const e = glow(0xff9a50, 3.4);
      e.position.set(s * 1.1, -0.1, 8.9);
      g.add(e);
      (g.userData.fl ??= []).push(e);
    }
    return g;
  }
  function bomber() {
    const g = new T.Group(),
      M = mat(0x6d6a66),
      D = mat(0x393a3d);
    g.userData.fl = [];
    g.add(
      body(
        [
          [0, 22],
          [1.4, 20],
          [2.2, 15],
          [2.4, 0],
          [2.2, -12],
          [0.8, -21],
          [0, -22],
        ],
        M,
        1,
      ),
    );
    for (const s of [-1, 1]) {
      const f = (p) => (s > 0 ? p : p.map(([x, y]) => [-x, y]).reverse());
      g.add(
        new T.Mesh(
          slab(
            f([
              [1.5, 8],
              [24, -7],
              [24, -10],
              [1.5, -3],
            ]),
            0.5,
          ),
          M,
        ),
        new T.Mesh(
          slab(
            f([
              [1, -15],
              [8, -19.5],
              [8, -21.5],
              [1, -20],
            ]),
            0.3,
          ),
          M,
        ),
      );
      for (const x of [8, 14]) {
        const e = new T.Mesh(new T.CylinderGeometry(1, 0.8, 6, 14).rotateX(PI / 2), D);
        e.position.set(s * x, -1.2, -1 + (x - 8) * 0.7);
        g.add(e);
        const k = glow(0xffa060, 3);
        k.position.set(s * x, -1.2, 2.6 + (x - 8) * 0.7);
        g.add(k);
        g.userData.fl.push(k);
      }
    }
    const t = new T.Mesh(
      slab(
        [
          [1, -13],
          [9, -19],
          [9, -21.5],
          [1, -20],
        ],
        0.35,
      ),
      mat(0xb5322a),
    );
    t.rotation.z = PI / 2;
    g.add(t);
    return g;
  }
  function ship() {
    const g = new T.Group(),
      M = mat(0x7b8388, 0.3, 0.6),
      D = mat(0x4b5358, 0.3, 0.6),
      b = (x, y, z, w, h, d, m = M) => {
        const o = new T.Mesh(new T.BoxGeometry(w, h, d), m);
        o.position.set(x, y, z);
        g.add(o);
      };
    g.add(
      new T.Mesh(
        slab(
          [
            [0, 78],
            [9, 48],
            [9.5, -66],
            [-9.5, -66],
            [-9, 48],
          ],
          10,
        ),
        D,
      ),
    );
    b(0, 16, -8, 13, 13, 26);
    b(0, 26, -10, 8, 9, 12);
    b(0, 36, -6, 1.5, 16, 1.5, D);
    b(0, 14, 28, 11, 8, 24);
    b(0, 13, -42, 7, 6, 8);
    b(0, 14, -54, 1.2, 1.2, 14, D);
    b(0, 13, 46, 9, 5, 12, D);
    g.userData.fl = [];
    return g;
  }

  /* ---------- 입자 ---------- */
  class Parts {
    constructor(n, blend) {
      this.n = n;
      this.i = 0;
      this.p = Array.from({ length: n }, () => ({ l: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, m: 1, s0: 1, s1: 1, a: 1, r: 1, g: 1, b: 1 }));
      const g = (this.g = new T.BufferGeometry());
      this.P = new Float32Array(n * 3);
      this.C = new Float32Array(n * 4);
      this.S = new Float32Array(n);
      g.setAttribute('position', new T.BufferAttribute(this.P, 3));
      g.setAttribute('col', new T.BufferAttribute(this.C, 4));
      g.setAttribute('sz', new T.BufferAttribute(this.S, 1));
      this.u = { h: { value: 800 } };
      const o = new T.Points(
        g,
        new T.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: blend,
          uniforms: this.u,
          vertexShader:
            'attribute vec4 col;attribute float sz;varying vec4 c;uniform float h;void main(){c=col;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(sz*h/max(-m.z,1.),320.);}',
          fragmentShader:
            'varying vec4 c;void main(){float d=length(gl_PointCoord-.5)*2.;float a=c.a*smoothstep(1.,.15,d);if(a<.004)discard;gl_FragColor=vec4(c.rgb,a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
        }),
      );
      o.frustumCulled = false;
      o.renderOrder = 5;
      scene.add(o);
    }
    add(p, v, l, s0, s1, c, a) {
      const q = this.p[(this.i = (this.i + 1) % this.n)];
      q.l = q.m = l;
      q.x = p.x;
      q.y = p.y;
      q.z = p.z;
      q.vx = v.x;
      q.vy = v.y;
      q.vz = v.z;
      q.s0 = s0;
      q.s1 = s1;
      q.a = a;
      q.r = c[0];
      q.g = c[1];
      q.b = c[2];
    }
    step(dt) {
      let k = 0;
      for (const q of this.p) {
        if (q.l <= 0) continue;
        q.l -= dt;
        const t = 1 - max(q.l, 0) / q.m,
          d = exp(-1.4 * dt);
        q.vx *= d;
        q.vy *= d;
        q.vz *= d;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
        this.P[k * 3] = q.x;
        this.P[k * 3 + 1] = q.y;
        this.P[k * 3 + 2] = q.z;
        this.C.set([q.r, q.g, q.b, q.a * (1 - t) * (1 - t * 0.3)], k * 4);
        this.S[k] = lerp(q.s0, q.s1, sqrt(t));
        k++;
      }
      this.g.setDrawRange(0, k);
      for (const a of Object.values(this.g.attributes)) a.needsUpdate = true;
    }
    clear() {
      for (const q of this.p) q.l = 0;
    }
  }
  const smoke = new Parts(3200, T.NormalBlending),
    fire = new Parts(1000, T.AdditiveBlending),
    Z = V();
  function boom(p, s = 1, vel = Z) {
    const v = V();
    for (let i = 0; i < 26 * min(s, 2); i++) {
      v.randomDirection()
        .multiplyScalar(rnd(10, 70) * s)
        .addScaledVector(vel, 0.4);
      fire.add(p, v, rnd(0.4, 1.1), 12 * s, rnd(24, 46) * s, [2.6, rnd(0.7, 1.5), 0.3], 0.9);
    }
    for (let i = 0; i < 20 * min(s, 2); i++) {
      v.randomDirection()
        .multiplyScalar(rnd(8, 45) * s)
        .addScaledVector(vel, 0.3);
      smoke.add(p, v, rnd(1.5, 4), 14 * s, rnd(45, 80) * s, [0.1, 0.09, 0.09], 0.7);
    }
    fire.add(p, Z, 0.25, 150 * s, 60 * s, [4, 3.2, 2.2], 1);
    const far = cam.position.distanceTo(p);
    // 가까운 폭발은 화면이 흔들린다 (화면만)
    if (!calm && far < 520 * s) shake = max(shake, min(0.8, 0.55 * s * (1 - far / (520 * s))));
    snd.boom(far, s);
  }

  /* ---------- 예광탄 ---------- */
  const NB = 160,
    bul = [],
    bulM = new T.InstancedMesh(new T.BoxGeometry(0.5, 0.5, 26), new T.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }), NB);
  bulM.frustumCulled = false;
  scene.add(bulM);
  const zero = new T.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < NB; i++) {
    bul.push({ l: 0, p: V(), v: V(), q: new T.Quaternion() });
    bulM.setMatrixAt(i, zero);
  }
  let bi = 0;
  const F0 = V(0, 0, -1);
  function shoot(p, dir, sp, foe, dmg) {
    const b = bul[(bi = (bi + 1) % NB)];
    b.l = 1.5;
    b.p.copy(p);
    b.v.copy(dir).multiplyScalar(sp);
    b.q.setFromUnitVectors(F0, dir);
    b.foe = foe;
    b.d = dmg;
  }

  /* ---------- 소리 ---------- */
  const snd = {
    on: false,
    init() {
      if (this.c) {
        this.c.resume();
        return;
      }
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      const c = (this.c = new C()),
        m = (this.m = c.createGain());
      m.gain.value = ctx.sound?.isMuted() ? 0 : 0.5;
      m.connect(c.destination);
      ctx.sound?.onMuteChange((x) => {
        m.gain.value = x ? 0 : 0.5;
      });
      const mu = (this.mu = c.createGain());
      mu.gain.value = 0.5;
      mu.connect(c.destination);
      const nb = (this.nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)),
        d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1;
      const n = c.createBufferSource();
      n.buffer = nb;
      n.loop = true;
      this.ef = c.createBiquadFilter();
      this.ef.type = 'bandpass';
      this.ef.Q.value = 0.6;
      this.eg = c.createGain();
      this.eg.gain.value = 0;
      n.connect(this.ef).connect(this.eg).connect(m);
      n.start();
      this.o = c.createOscillator();
      this.o.type = 'sawtooth';
      this.og = c.createGain();
      this.og.gain.value = 0;
      this.o.connect(this.og).connect(m);
      this.o.start();
      this.nt = c.currentTime;
      this.bt = 0;
    },
    engine(s, on) {
      if (!this.c) return;
      const t = this.c.currentTime;
      this.eg.gain.setTargetAtTime(on ? 0.16 + s * 0.2 : 0, t, 0.1);
      this.ef.frequency.setTargetAtTime(180 + s * 900, t, 0.1);
      this.o.frequency.setTargetAtTime(60 + s * 70, t, 0.1);
      this.og.gain.setTargetAtTime(on ? 0.025 : 0, t, 0.1);
    },
    tone(f, l, g = 0.12, ty = 'square', at = 0, f2, out = this.m) {
      if (!this.c) return;
      const c = this.c,
        t = max(c.currentTime, at),
        o = c.createOscillator(),
        v = c.createGain();
      o.type = ty;
      o.frequency.setValueAtTime(f, t);
      f2 && o.frequency.exponentialRampToValueAtTime(f2, t + l);
      v.gain.setValueAtTime(g, t);
      v.gain.exponentialRampToValueAtTime(0.0008, t + l);
      o.connect(v).connect(out);
      o.start(t);
      o.stop(t + l);
    },
    noise(l, g, f, f2, at = 0, ty = 'lowpass', out = this.m) {
      if (!this.c) return;
      const c = this.c,
        t = max(c.currentTime, at),
        n = c.createBufferSource(),
        b = c.createBiquadFilter(),
        v = c.createGain();
      n.buffer = this.nb;
      b.type = ty;
      b.frequency.setValueAtTime(f, t);
      b.frequency.exponentialRampToValueAtTime(f2, t + l);
      v.gain.setValueAtTime(g, t);
      v.gain.exponentialRampToValueAtTime(0.0008, t + l);
      n.connect(b).connect(v).connect(out);
      n.start(t, random());
      n.stop(t + l);
    },
    boom(d, s) {
      const g = clamp(1.1 - d / 5000, 0.08, 1);
      this.noise(1.6, g * min(s, 1.4) * 0.8, 1100, 50);
    },
    music(on) {
      if (!this.c || !on) {
        if (this.c) this.nt = this.c.currentTime;
        return;
      }
      const r = [41.2, 41.2, 49, 55, 41.2, 41.2, 61.7, 55],
        st = 60 / 138 / 4;
      if (this.nt < this.c.currentTime - 0.3) this.nt = this.c.currentTime;
      while (this.nt < this.c.currentTime + 0.15) {
        const b = this.bt++,
          bar = (b >> 4) % 8,
          k = b % 16,
          f = r[bar],
          t = this.nt;
        if (k % 2 == 0 || k % 8 == 3) this.tone(f * (k % 8 == 6 ? 2 : 1), 0.13, 0.1, 'sawtooth', t, 0, this.mu);
        if (k % 8 == 0 || k == 10) this.tone(120, 0.14, 0.28, 'sine', t, 42, this.mu);
        if (k % 8 == 4) this.noise(0.13, 0.13, 3500, 900, t, 'bandpass', this.mu);
        if (k % 2 == 0) this.noise(0.03, 0.035, 9000, 7000, t, 'highpass', this.mu);
        if (bar > 3 && [0, 3, 6, 10, 12].includes(k)) this.tone(f * 4 * [1, 1.2, 1.5, 1.8, 2][(k + bar) % 5], 0.28, 0.035, 'square', t, 0, this.mu);
        this.nt += st;
      }
    },
  };

  /* ---------- 게임 상태 ---------- */
  const P = {
    pos: V(),
    q: new T.Quaternion(),
    h: 0,
    p: 0,
    b: 0,
    sp: 200,
    thr: 0.5,
    hp: 100,
    fwd: V(0, 0, -1),
    vel: V(),
    r: 9,
    ix: 0,
    iy: 0,
    iz: 0,
    r: 0,
    hd: 0,
  };
  P.mesh = jet({ main: 0xd9dde0, trim: 0xff5a3c });
  scene.add(P.mesh);
  /* ---------- 기체 모델 파일 (public/models/*.glb, ASSETS.md) ---------- */
  // 받는 동안 · 못 받으면 코드로 만든 기체가 그대로 보인다. 받으면 그 자리에 끼운다 (엔진 불빛만 남기고).
  // MODELS: 길이를 len 으로 맞추고, turn 만큼 돌려 기수를 -Z 로. glow = 엔진 불빛 자리 [x, y, z]
  const MODELS = {
    player: { file: 'player.glb', len: 20, turn: -PI / 2, glow: [1.0, 0.1, 9.6] },
    fighter: { file: 'enemy.glb', len: 20, turn: -PI / 2, glow: [0, 0, 9.6] },
    ace: { file: 'ace.glb', len: 21, turn: -PI / 2, glow: [0.9, 0.1, 10] },
    // 청풍: 같은 기체에 푸른 도색
    player2: { file: 'player.glb', len: 20, turn: -PI / 2, glow: [1.0, 0.1, 9.6], tint: 0x8fc2ff },
  };
  /** 모델 파일은 한 번만 받는다: id → 기수를 -Z 로 돌리고 길이를 맞춘 묶음 (기체마다 clone — 모양 · 재질은 같이 쓴다) */
  const modelCache = {};
  function loadModel(id) {
    const m = MODELS[id];
    return (modelCache[id] ??= new GLTFLoader().loadAsync(new URL(`models/${m.file}`, document.baseURI).href).then((g) => {
      const o = g.scene,
        box = new T.Box3().setFromObject(o),
        k = m.len / max(box.max.x - box.min.x, box.max.z - box.min.z);
      o.position.copy(box.getCenter(V())).multiplyScalar(-k);
      o.scale.setScalar(k);
      o.traverse((x) => {
        if (!x.isMesh) return;
        x.material.envMapIntensity = 0.9;
        if (m.tint) x.material.color.set(m.tint);
      });
      const hold = new T.Group();
      hold.rotation.y = m.turn;
      hold.add(o);
      return hold;
    }));
  }
  function useModel(group, id) {
    group.userData.want = id;
    loadModel(id).then(
      (hold) => {
        if (group.userData.want !== id) return; // 그사이 다른 기체로 바꿨다
        const fl = group.userData.fl,
          m = MODELS[id];
        for (const c of [...group.children]) if (!fl.includes(c)) group.remove(c);
        fl.forEach((f, i) => f.position.set((i ? 1 : -1) * m.glow[0], m.glow[1], m.glow[2]));
        group.add(hold.clone());
        if (ctx.test) (window.__t.model ??= {})[id] = true;
      },
      () => {},
    );
  }
  /* ---------- 고르는 기체 · 특수 무기 (브리핑에서) ---------- */
  // turn 선회 · top 최고 속도 · dmg 받는 피해 배수. need = 그 임무(번호)를 끝내야 열린다
  const PLANES = [
    { n: '적란운', d: '균형형 · 미사일 48발', model: 'player', turn: 1, top: 1, dmg: 1, ammo: 48 },
    { n: '청풍', d: '기동형 · 선회 +20% · 장갑이 약함 · 미사일 36발', model: 'player2', turn: 1.2, top: 1.06, dmg: 1.3, ammo: 36 },
    {
      n: '흑풍',
      d: '고속형 · 속도 +15% · 선회 +10% · 미사일 40발 (마지막 임무를 끝내면 열려요)',
      model: 'ace',
      turn: 1.1,
      top: 1.15,
      dmg: 1.15,
      ammo: 40,
      need: 5,
    },
  ];
  // s = HUD 에 쓰는 짧은 이름, cd = 다시 쏘기까지 (초)
  const SPECIALS = [
    { n: '다중 미사일', s: '다중', d: '앞쪽의 적 최대 4대를 한꺼번에 조준 · 8회', ammo: 8, cd: 6 },
    { n: '대함 미사일', s: '대함', d: '함선 · 폭격기에 큰 피해, 락온해야 발사 · 8발', ammo: 8, cd: 4 },
    { n: '로켓', s: '로켓', d: '유도 없이 6발을 한꺼번에 · 12회', ammo: 12, cd: 2.5 },
  ];
  const planeOpen = (i) => PLANES[i].need == null || ctx.info.all || ctx.info.best[PLANES[i].need] > 0;
  let PLN = PLANES[0];
  function setPlane() {
    if (!PLANES[opt.plane] || !planeOpen(opt.plane)) opt.plane = 0;
    if (!SPECIALS[opt.sp]) opt.sp = 0;
    PLN = PLANES[opt.plane];
    useModel(P.mesh, PLN.model);
  }
  setPlane();
  /* ---------- 2번기: 세 번째 임무부터 옆에서 같이 난다. 맞지 않고, 가끔 가까운 적에게 미사일을 쏜다 ---------- */
  const WM = { mesh: new T.Group(), pos: V(), q: new T.Quaternion(), fwd: V(), on: false, cd: 0 };
  WM.mesh.userData.fl = [glow(0xff9a50, 3), glow(0xff9a50, 3)];
  WM.mesh.add(...WM.mesh.userData.fl);
  WM.mesh.visible = false;
  scene.add(WM.mesh);
  useModel(WM.mesh, 'player');
  function stepWing(dt) {
    WM.mesh.visible = WM.on && P.mesh.visible;
    if (!WM.on) return;
    WM.pos.lerp(tv.set(34, 3, 46).applyQuaternion(P.q).add(P.pos), damp(2.4, dt));
    WM.q.slerp(P.q, damp(3, dt));
    WM.mesh.position.copy(WM.pos);
    WM.mesh.quaternion.copy(WM.q);
    WM.fwd.copy(F0).applyQuaternion(WM.q);
    WM.cd -= dt;
    if (WM.cd > 0 || G.mode != 'play' || G.end) return;
    WM.cd = 1;
    let best = null,
      bd = 2800;
    for (const e of foes) {
      const d = e.pos.distanceTo(WM.pos) + (e === tgt ? 600 : 0);
      if (d < bd && angTo(WM.pos, WM.fwd, e.pos) < 1) {
        best = e;
        bd = d;
      }
    }
    if (!best) return;
    WM.cd = 9;
    fireM(true, tv.copy(WM.pos).addScaledVector(WM.fwd, 12), WM.fwd, best).dmg = 40;
    if (random() < 0.4) say('2번기', ['미사일 발사!', '제가 맡겠습니다.', '엄호합니다.'][floor(random() * 3)]);
  }
  let foes = [],
    mis = [],
    flares = [],
    G = { mode: 'menu' },
    tgt = null,
    lock = 0,
    camMode = 0,
    shake = 0,
    time = 0,
    eMisCd = 0,
    msgs = [],
    msgT = 0;
  const eul = new T.Euler(0, 0, 0, 'YXZ'),
    tv = V(),
    tv2 = V(),
    tv3 = V(),
    tq = new T.Quaternion();
  const dirOf = (h, p, o = V()) => o.set(-sin(h) * cos(p), sin(p), -cos(h) * cos(p));
  const TYPES = {
    fighter: { n: 'MK-7', hp: 60, r: 13, sp: 205, turn: 0.62, score: 500, make: () => jet({ main: 0x5c6470, trim: 0xb5322a }) },
    ace: { n: '흑풍', hp: 480, r: 13, sp: 255, turn: 0.9, score: 3000, make: () => jet({ main: 0x24242a, trim: 0xf2b632, ace: 1 }) },
    bomber: { n: 'B-31', hp: 120, r: 27, sp: 78, turn: 0.15, score: 1200, make: bomber },
    ship: { n: '호위함', hp: 120, r: 38, sp: 6, turn: 0, score: 1000, make: ship },
  };
  const water = (x, z) => {
    for (let k = 0; k < 200; k++) {
      const a = k * 2.4,
        r = k * 60,
        X = x + cos(a) * r,
        Z = z + sin(a) * r;
      if ([0, 1, 2, 3, 4, 5, 6, 7].every((i) => rawH(X + cos(i * 0.785) * 450, Z + sin(i * 0.785) * 450) < -8)) return [X, Z];
    }
    return [x, z];
  };
  function spawn(type, x, y, z, h = PI, x2 = {}) {
    const t = TYPES[type],
      e = {
        type,
        t,
        pos: V(x, y, z),
        h,
        p: 0,
        b: 0,
        sp: t.sp,
        hp: t.hp,
        max: t.hp,
        r: t.r,
        fwd: V(),
        vel: V(),
        q: new T.Quaternion(),
        mesh: t.make(),
        cd: rnd(5, 10),
        gcd: 0,
        st: 'attack',
        tm: rnd(2, 5),
        aim: V(),
        main: true,
        ...x2,
      };
    if (type == 'ship') {
      [e.pos.x, e.pos.z] = water(x, z);
      e.pos.y = 0;
    }
    dirOf(e.h, 0, e.fwd);
    e.mesh.position.copy(e.pos);
    if (MODELS[type]) useModel(e.mesh, type);
    scene.add(e.mesh);
    foes.push(e);
    return e;
  }
  const say = (w, t) => msgs.push([w, t]);
  // 시나리오: 앞 임무를 끝내야 다음 임무가 열린다 (서버 ace3d_start 도 본다). story = 출격 전 브리핑
  const escort = { main: false };
  const cityCheck = () => foes.some((e) => e.type == 'bomber' && hypot(e.pos.x - CITY.x, e.pos.z - CITY.z) < 900) && '폭격기가 도시에 도달했습니다';
  const MISSIONS = [
    {
      ...MISSION[0],
      d: '침범한 적 전투기 편대를 모두 격추',
      story: '해 질 무렵, 국적을 밝히지 않은 전투기 편대가 하늬 제도 영공을 넘었다. 경고 방송에도 응답이 없다. 요격 편대 적란운의 첫 실전이다.',
      sky: 'dusk',
      start: [0, 1300, 6500, 0],
      goal: '적기 전부 격추',
      waves: [
        () => {
          for (let i = 0; i < 3; i++) spawn('fighter', -700 + i * 700, 1500 + i * 120, -1200);
          say('관제소', '1번기, 적기 3대가 정면에서 접근 중입니다. 교전을 허가합니다.');
        },
        () => {
          const a = rnd(0, 6);
          for (let i = 0; i < 3; i++) spawn('fighter', P.pos.x + sin(a) * 5200 + i * 400, 1700, P.pos.z + cos(a) * 5200, a);
          say('관제소', '적 증원 3대 확인. 레이더를 보십시오.');
        },
        () => {
          for (let i = 0; i < 3; i++) spawn('fighter', P.pos.x - 700 + i * 700, 2600, P.pos.z - 5500);
          say('관제소', '마지막 편대입니다. 고도가 높으니 주의하십시오.');
        },
      ],
    },
    {
      ...MISSION[1],
      d: '폭격기 4대가 도시에 닿기 전에 저지',
      story: '어제의 편대는 정찰이었다. 오늘은 폭격기 4대가 호위기를 달고 수도로 곧장 날아온다. 한 대라도 도시 상공에 들어오면 끝이다.',
      sky: 'noon',
      start: [0, 1500, 4600, 0],
      goal: '폭격기 전부 격추',
      waves: [
        () => {
          for (let i = 0; i < 4; i++) spawn('bomber', -1100 + i * 720, 1500 + (i % 2) * 160, -9800 - (i % 2) * 500);
          for (let i = 0; i < 3; i++) spawn('fighter', -900 + i * 900, 2000, -7600, PI, escort);
          say('관제소', '폭격기 4대가 도시로 향합니다. 호위기보다 폭격기를 먼저 노리십시오.');
        },
      ],
      check: cityCheck,
    },
    {
      ...MISSION[2],
      d: '폭격기를 띄운 적 함대를 찾아 격침',
      story: '폭격기는 서쪽 바다의 함대에서 떴다. 새벽안개가 걷히기 전에 호위함 4척을 가라앉혀 다음 공습을 막는다. 함대의 대공 미사일을 조심할 것.',
      sky: 'dawn',
      start: [0, 1200, 9500, 0.6],
      goal: '호위함 전부 격침',
      waves: [
        () => {
          for (let i = 0; i < 4; i++) spawn('ship', -5600 + (i % 2) * 1100, 0, 1500 + floor(i / 2) * 1300, rnd(0, 6));
          for (let i = 0; i < 3; i++) spawn('fighter', -5600 + i * 600, 1500, 2300, PI, escort);
          say('관제소', '적 함대를 확인했습니다. 플레어를 아끼지 마십시오.');
        },
      ],
    },
    {
      ...MISSION[3],
      d: '유인 편대를 뚫고 폭격기 본대를 저지',
      story: '함대를 잃은 적이 남은 전력을 모두 띄웠다. 전투기 편대가 먼저 우리를 끌어내고, 그 뒤로 폭격기 본대가 온다. 속지 말고 둘 다 막아라.',
      sky: 'dusk',
      start: [0, 1500, 5200, 0],
      goal: '전투기 4대 격추 후 폭격기 3대 격추',
      waves: [
        () => {
          for (let i = 0; i < 4; i++) spawn('fighter', -1200 + i * 800, 1600 + (i % 2) * 300, -2200);
          say('관제소', '전투기 4대가 먼저 들어옵니다. 빨리 정리하십시오.');
        },
        () => {
          for (let i = 0; i < 3; i++) spawn('bomber', -800 + i * 800, 1600, -9500 - (i % 2) * 400);
          for (let i = 0; i < 2; i++) spawn('fighter', -500 + i * 1000, 2100, -7800, PI, escort);
          say('관제소', '북쪽에서 폭격기 3대! 본대입니다. 도시로 향하고 있습니다.');
        },
      ],
      check: cityCheck,
    },
    {
      ...MISSION[4],
      d: '폭풍 속 적 주력 함대와 호위기를 모두 격파',
      story: '적 주력 함대가 폭풍을 틈타 동쪽 해협으로 들어왔다. 시야가 나쁘고 대공 미사일이 겹겹이다. 함정 6척과 호위기를 남김없이 정리한다.',
      sky: 'storm',
      start: [2000, 1300, 9800, -0.5],
      goal: '함정 6척과 전투기 4대 격파',
      waves: [
        () => {
          for (let i = 0; i < 3; i++) spawn('ship', 5200 + i * 2300, 0, 3000 + (i % 2) * 2300, rnd(0, 6));
          for (let i = 0; i < 2; i++) spawn('fighter', 6000 + i * 800, 1500, 3000);
          say('관제소', '전위 함대 3척입니다. 낮게 들어가 한 척씩 잡으십시오.');
        },
        () => {
          for (let i = 0; i < 3; i++) spawn('ship', 9800 + (i % 2) * 1800, 0, -1500 - i * 2300, rnd(0, 6));
          for (let i = 0; i < 2; i++) spawn('fighter', P.pos.x - 500 + i * 1000, 2200, P.pos.z - 5200);
          say('관제소', '북동쪽에 본대 3척, 그리고 요격기 2대가 올라옵니다.');
        },
      ],
    },
    {
      ...MISSION[5],
      d: '탈취된 시제기를 모는 에이스 흑풍과 결전',
      story:
        '함대가 무너지자 마지막 카드가 나왔다. 우리 차세대 전진익 시제기를 탈취해 검게 칠한 에이스, 흑풍. 이 기체를 되찾거나, 떨어뜨리거나. 여기서 끝낸다.',
      sky: 'ember',
      start: [0, 1500, 6500, 0],
      goal: '전투기 4대와 흑풍 격추',
      gap: 6,
      waves: [
        () => {
          for (let i = 0; i < 4; i++) spawn('fighter', -1200 + i * 800, 1700 + (i % 2) * 400, -1500);
          say('관제소', '친위 편대 4대입니다. 흑풍은 아직 보이지 않습니다.');
        },
        () => {
          ctx.music('boss');
          spawn('ace', P.pos.x, 2600, P.pos.z - 6000);
          for (let i = 0; i < 2; i++) spawn('fighter', P.pos.x - 900 + i * 1800, 2300, P.pos.z - 6500, PI, escort);
          say('관제소', '고속 접근하는 기체 하나… 검은 동체, 흑풍입니다!');
          say('흑풍', '내 편대를 혼자 잡았나. 이 날개의 주인이 누군지 보여 주지.');
        },
      ],
    },
  ];

  function clearAll() {
    for (const e of foes) scene.remove(e.mesh);
    for (const m of mis) scene.remove(m.mesh);
    for (const f of flares) scene.remove(f.s);
    for (const w of wrecks) scene.remove(w.e.mesh);
    wrecks = [];
    WM.on = false;
    foes = [];
    mis = [];
    flares = [];
    tgt = null;
    lock = 0;
    msgs = [];
    msgT = 0;
    $('radio').textContent = '';
    for (const b of bul) b.l = 0;
    smoke.clear();
    fire.clear();
  }
  /* ---------- 훈련 비행: 기록 없이 조작을 차례로 익힌다 ---------- */
  const TRAIN = { n: '훈련 비행', limit: 900, sky: 'noon', start: [0, 1400, 7000, 0], goal: '교관의 안내 따르기', train: true, waves: [() => {}] };
  const drone = () => {
    const d = dirOf(P.hd, 0, V());
    spawn('fighter', P.pos.x + d.x * 1700, 1400, P.pos.z + d.z * 1700, P.hd, { main: false, drone: true });
    pick();
  };
  // [안내, 덧붙임, 끝난 조건, 들어갈 때]
  const STEPS = [
    ['좌우로 크게 선회해 보세요', '방향키 ← → 또는 왼쪽 스틱', (g) => g.turned > 1.4],
    ['기수를 올렸다 내려 보세요', '방향키 ↑ ↓ 또는 스틱 위아래 (설정에서 방향을 바꿀 수 있어요)', (g) => g.pitched > 0.9],
    ['가속과 감속을 해 보세요', 'W · S 또는 가속 · 감속 버튼', (g) => g.fast && g.slow],
    ['표적기를 미사일로 격추하세요', '네모가 빨갛게 바뀌면(락온) F 또는 미사일 버튼', (g) => g.kills >= 1, drone],
    ['이번에는 기총으로 맞혀 보세요', '뒤를 잡고 빨간 원에 기수를 맞춘 뒤 Space 또는 기총 버튼', (g) => g.hits >= 4, drone],
    ['플레어를 써 보세요', '적 미사일 경보가 울릴 때 C 또는 플레어 버튼', (g) => g.flare < 8],
    ['특수 무기를 써 보세요', '표적기를 앞에 두고 G 또는 특수 버튼', (g) => g.spA < SPECIALS[g.sp].ammo, () => foes.length || drone()],
  ];
  function stepTrain(dt) {
    if (G.end) return;
    G.turned += abs(P.ix) * dt;
    G.pitched += abs(P.iy) * dt;
    if (P.sp > 270) G.fast = 1;
    if (P.sp < 160) G.slow = 1;
    // 표적이 필요한 단계인데 표적기가 없으면 (다른 무기로 잡았다) 2초 뒤 새로 띄운다
    if (G.step >= 3 && G.step != 5 && !foes.length && (G.dr = (G.dr ?? 0) + dt) > 2) {
      G.dr = 0;
      drone();
    }
    if (!STEPS[G.step][2](G)) return;
    snd.tone(1320, 0.25, 0.1, 'sine');
    G.turned = G.pitched = 0;
    if (++G.step >= STEPS.length) return finish(true);
    STEPS[G.step][3]?.();
  }
  function train() {
    snd.init();
    if (touch) ctx.enterLandscape();
    start(-1, TRAIN);
    G.run = null;
    G.diff = opt.diff;
    say('교관', '훈련을 시작합니다. 화면 위의 안내를 차례로 따라 하세요.');
  }
  let busy = false;
  /** 서버에 판을 열고 시작한다 (버튼 터치 안에서 부른다: 전체 화면 · 가로 잠금 · 소리 켜기) */
  let saving = null;
  async function sortie(i) {
    if (busy) return;
    busy = true;
    snd.init();
    if (touch) ctx.enterLandscape();
    // 서버가 판을 여는 동안: 단추에 도는 고리를 보이고 다시 눌리지 않게 (style.css body.wait)
    document.body.classList.add('wait');
    try {
      await saving;
      const run = await ctx.api.start(i, opt.diff);
      start(i);
      G.run = run;
      G.diff = opt.diff;
    } catch (e) {
      ctx.toast(ctx.friendly(e));
    } finally {
      busy = false;
      document.body.classList.remove('wait');
    }
  }
  function start(i, m = MISSIONS[i]) {
    clearAll();
    setSky(m.sky);
    const [x, y, z, h] = m.start;
    P.pos.set(x, y, z);
    P.h = P.hd = h;
    P.p = P.b = P.ro = 0;
    P.q.setFromEuler(eul.set(0, h, 0));
    P.sp = 210;
    P.hp = 100;
    P.ix = P.iy = P.iz = 0;
    P.mesh.visible = true;
    G = {
      mode: 'play',
      i,
      m,
      left: m.limit,
      wave: 0,
      score: 0,
      kills: 0,
      shots: 0,
      hits: 0,
      rails: [0, 0],
      ammo: PLN.ammo,
      sp: opt.sp,
      spA: SPECIALS[opt.sp].ammo,
      spCd: 0,
      step: 0,
      turned: 0,
      pitched: 0,
      flare: 8,
      fcd: 0,
      gun: 0,
      out: 0,
      hurt: 0,
      end: 0,
      warn: 0,
      next: 0,
    };
    eMisCd = 5;
    shake = 0;
    WM.on = i >= 2;
    WM.cd = 6;
    WM.pos.copy(P.pos).add(V(40, 0, 60).applyQuaternion(P.q));
    WM.q.copy(P.q);
    m.waves[0]();
    if (i == 2) say('2번기', '2번기 합류했습니다. 지금부터 옆을 지키겠습니다.');
    pick();
    cam.quaternion.copy(P.q);
    cam.position.copy(P.pos).add(V(0, 6, 26).applyQuaternion(P.q));
    show('menu', false);
    show('brief', false);
    show('panel', false);
    show('pauseB', true);
    show('touch', touch);
    document.body.classList.add('in-game');
    ctx.music('main');
    held.clear();
    document.activeElement?.blur();
  }
  function menu() {
    clearAll();
    G = { mode: 'menu' };
    setSky('dusk');
    show('panel', false);
    show('brief', false);
    show('menu', true);
    show('pauseB', false);
    show('touch', false);
    document.body.classList.remove('in-game');
    ctx.music('main');
    P.mesh.visible = true;
    P.pos.set(-2500, 900, 5200);
    P.sp = 190;
    P.h = P.hd = 0.9;
    P.p = P.ro = 0;
    P.hp = 100;
    ui();
  }
  function panel(t, s, bs) {
    $('pT').textContent = t;
    $('stats').textContent = s;
    show('rk', false);
    $('panel').querySelectorAll('.cf').forEach((e) => e.remove());
    $('pB').replaceChildren(
      ...bs.map(([n, f], i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn' + (i ? '' : ' primary');
        b.textContent = n;
        b.onclick = f;
        return b;
      }),
    );
    show('panel', true);
    show('touch', false);
    show('pauseB', false);
    // 끝난 화면에서는 초점을 옮기지 않는다: 기총(Space)을 누른 채 끝나면 단추가 눌린다
    if (G.mode === 'pause') $('pB').firstChild.focus();
  }
  function pause() {
    if (G.mode == 'pause') {
      G.mode = 'play';
      show('panel', false);
      show('pauseB', true);
      show('touch', touch);
      document.activeElement?.blur();
      return;
    }
    if (G.mode != 'play') return;
    G.mode = 'pause';
    held.clear();
    panel('일시정지', G.m.n, [
      ['계속하기', pause],
      ['다시 시작', () => (G.m.train ? train() : sortie(G.i))],
      ['임무 선택', menu],
    ]);
  }
  function finish(win, why) {
    if (G.end) return;
    G.end = 2.6;
    G.win = win;
    G.why = why;
    if (win) say(...(G.m.train ? ['교관', '훈련 종료. 잘했습니다.'] : ['관제소', '임무 완료. 훌륭한 비행이었습니다. 귀환하십시오.']));
  }
  /** 결과 창의 등급 도장 + 점수 오르기 + (S · A) 색종이. 화면만 — 기록은 result 가 보낸다 */
  function stamp(g, rank, s) {
    const L = $('rkL'),
      S = $('rkS');
    L.textContent = rank;
    L.dataset.r = rank;
    $('rk').setAttribute('aria-label', `등급 ${rank} ${s.toLocaleString()}점`);
    show('rk', true);
    if (calm) {
      S.textContent = `${s.toLocaleString()}점`;
      return;
    }
    const t0 = performance.now(),
      D = 900;
    const up = (t) => {
      if (G !== g || g.mode != 'over') return;
      const k = min(1, (t - t0) / D);
      S.textContent = `${Math.round(s * (1 - (1 - k) ** 3)).toLocaleString()}점`;
      if (k < 1) requestAnimationFrame(up);
    };
    S.textContent = '0점';
    requestAnimationFrame(up);
    const at = snd.c ? snd.c.currentTime : 0;
    snd.noise(0.14, 0.35, 900, 160, at + 0.42);
    if (rank == 'S' || rank == 'A') {
      [660, 880, 1320].forEach((f, n) => snd.tone(f, 0.22, 0.09, 'triangle', at + 0.5 + n * 0.11));
      const box = $('panel'),
        cols = ['#ffd23f', '#ff5a8a', '#4aa8ff', '#6fdc8c', '#fff'];
      for (let n = 0; n < (rank == 'S' ? 36 : 22); n++) {
        const c = document.createElement('i');
        c.className = 'cf';
        c.style.cssText = `left:${rnd(4, 96)}%;background:${cols[n % cols.length]};animation-duration:${rnd(1.5, 2.6)}s;animation-delay:${rnd(0.35, 0.9)}s;--dx:${rnd(-60, 60)}px;--r:${rnd(-540, 540)}deg`;
        c.onanimationend = () => c.remove();
        box.appendChild(c);
      }
    }
  }
  async function result() {
    const g = G,
      w = g.win,
      i = g.i;
    g.mode = 'over';
    show('touch', false);
    show('pauseB', false);
    if (g.m.train) {
      if (w) {
        opt.trained = true;
        save();
      }
      return panel(
        w ? '훈련 완료' : '훈련 중단',
        w ? '기본 조작을 모두 익혔어요. 이제 첫 임무에 출격해 보세요.' : g.why,
        w
          ? [
              ['첫 임무 브리핑', () => (menu(), openBrief(0))],
              ['임무 선택', menu],
            ]
          : [
              ['다시 훈련', train],
              ['임무 선택', menu],
            ],
      );
    }
    const r = { won: w, time: min(MISSION[i].limit, Math.ceil(g.m.limit - g.left)), kills: g.kills, base: g.score, hp: Math.ceil(P.hp) },
      s = scoreOf(i, g.diff, r);
    const rank = w ? rankOf(i, g.diff, s) : '';
    let line = w ? `격추 ${g.kills} · 기총 명중률 ${g.shots ? Math.round((g.hits / g.shots) * 100) : 0}%` : g.why;
    const last = i == MISSIONS.length - 1,
      again = ['다시 출격', () => sortie(i)],
      bs = w && !last ? [['다음 임무', () => (menu(), openBrief(i + 1))], again, ['임무 선택', menu]] : [again, ['임무 선택', menu]];
    if (w && last) line += '\n\n흑풍이 떨어지고 하늬 제도의 하늘이 조용해졌다. 작전 종료.';
    panel(w ? (last ? '작전 완료' : '임무 완료') : '임무 실패', line + '\n기록하는 중…', bs);
    if (w) stamp(g, rank, s);
    // 보내는 중에 다음 판을 열면 서버가 이 판을 지운다 → sortie 가 이 약속을 기다린다
    saving = ctx.api.finish(g.run, r);
    const f = await saving;
    if (f?.info) ctx.info = f.info;
    if (G !== g) {
      if (f?.info && G?.mode === 'menu') ui(); // 답이 오기 전에 임무 선택으로 나갔다: 방금 열린 임무의 자물쇠를 푼다
      return;
    }
    $('stats').textContent =
      line +
      (f
        ? (f.newBest ? '\n최고 기록!' : '') + (f.place ? `\n전체 ${f.place}위` : '') + (f.gotCoin ? '\n해피코인 +1' : '')
        : '\n기록을 보내지 못했어요. 다음에 들어올 때 다시 보낼게요');
  }

  /* ---------- 조작 ---------- */
  const held = new Set(),
    once = {};
  let stick = { x: 0, y: 0 };
  const KEY = {
    ArrowLeft: 'l',
    ArrowRight: 'r',
    ArrowUp: 'u',
    ArrowDown: 'd',
    KeyW: 'acc',
    KeyS: 'brk',
    KeyQ: 'yl',
    KeyE: 'yr',
    Space: 'gun',
    KeyF: 'mis',
    KeyR: 'tgt',
    KeyC: 'flr',
    KeyG: 'spc',
    KeyV: 'cam',
    KeyP: 'pause',
    Escape: 'pause',
  };
  addEventListener('keydown', (e) => {
    const k = KEY[e.code];
    if (!k || G.mode == 'menu' || G.mode == 'over') return;
    if (G.mode == 'pause') {
      if (k == 'pause') pause();
      return;
    }
    e.preventDefault();
    if (k == 'pause') {
      if (!e.repeat) pause();
      return;
    }
    if (!e.repeat) once[k] = 1;
    held.add(k);
  });
  addEventListener('keyup', (e) => held.delete(KEY[e.code]));
  addEventListener('blur', () => {
    held.clear();
    if (G.mode == 'play') pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && G.mode == 'play') pause();
  });
  addEventListener('contextmenu', (e) => e.preventDefault());
  for (const [k, n, r, b, s] of [
    ['gun', '기총', 116, 26, 84],
    ['mis', '미사일', 24, 92, 84],
    ['acc', '가속', 24, 186, 62],
    ['brk', '감속', 24, 20, 62],
    ['tgt', '타깃', 118, 122, 62],
    ['flr', '플레어', 210, 30, 62],
    ['spc', '특수', 196, 104, 62],
  ]) {
    const e = document.createElement('button');
    e.textContent = n;
    e.style.cssText = `right:calc(${r}px + env(safe-area-inset-right));bottom:${b}px;width:${s}px;height:${s}px`;
    $('touch').append(e);
    e.onpointerdown = (v) => {
      v.preventDefault();
      e.setPointerCapture(v.pointerId);
      held.add(k);
      once[k] = 1;
      e.classList.add('on');
    };
    e.onpointerup = e.onpointercancel = () => {
      held.delete(k);
      e.classList.remove('on');
    };
  }
  {
    const s = $('stick'),
      k = $('knob'),
      mv = (e) => {
        const r = s.getBoundingClientRect();
        let x = (e.clientX - r.left - 68) / 52,
          y = (e.clientY - r.top - 68) / 52;
        const l = max(1, hypot(x, y));
        x /= l;
        y /= l;
        stick = { x, y };
        k.style.transform = `translate(${x * 46}px,${y * 46}px)`;
      };
    let on = null;
    s.onpointerdown = (e) => {
      e.preventDefault();
      on = e.pointerId;
      s.setPointerCapture(on);
      mv(e);
    };
    s.onpointermove = (e) => e.pointerId === on && mv(e);
    s.onpointerup = s.onpointercancel = () => {
      on = null;
      stick = { x: 0, y: 0 };
      k.style.transform = '';
    };
  }
  const padWas = {};
  function input() {
    let x = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0) + stick.x,
      y = (held.has('d') ? 1 : 0) - (held.has('u') ? 1 : 0) + stick.y,
      z = (held.has('yr') ? 1 : 0) - (held.has('yl') ? 1 : 0),
      a = (held.has('acc') ? 1 : 0) - (held.has('brk') ? 1 : 0),
      gun = held.has('gun');
    const g = navigator.getGamepads?.()?.[0];
    if (g) {
      const dz = (v) => (abs(v) < 0.14 ? 0 : v),
        bt = (i) => g.buttons[i]?.value || 0;
      x += dz(g.axes[0]);
      y += dz(g.axes[1]);
      a += bt(7) - bt(6);
      z += bt(5) - bt(4);
      gun ||= bt(0) > 0.5;
      [
        [1, 'mis'],
        [3, 'tgt'],
        [2, 'flr'],
        [11, 'cam'],
        [12, 'spc'],
        [9, 'pause'],
      ].forEach(([i, k]) => {
        const d = bt(i) > 0.5;
        if (d && !padWas[k]) k == 'pause' ? pause() : (once[k] = 1);
        padWas[k] = d;
      });
    }
    if (opt.inv) y = -y;
    return { x: clamp(x, -1, 1), y: clamp(y, -1, 1), z: clamp(z, -1, 1), a: clamp(a, -1, 1), gun };
  }

  /* ---------- 타깃 ---------- */
  const angTo = (from, fwd, to) => {
    tv3.copy(to).sub(from).normalize();
    return Math.acos(clamp(tv3.dot(fwd), -1, 1));
  };
  function pick(next) {
    if (!foes.length) {
      tgt = null;
      return;
    }
    const s = foes
      .map((e) => [e, angTo(P.pos, P.fwd, e.pos) * 2500 + e.pos.distanceTo(P.pos) * 0.5 - (e.main ? 600 : 0)])
      .sort((a, b) => a[1] - b[1])
      .map((a) => a[0]);
    if (next && tgt) {
      const i = foes.indexOf(tgt);
      tgt = s[0] !== tgt ? s[0] : foes[(i + 1) % foes.length];
    } else tgt = s[0];
    lock = 0;
  }
  function leadPos(from, e, sp, o) {
    const t = from.distanceTo(e.pos) / sp;
    return o.copy(e.pos).addScaledVector(e.vel, t);
  }

  /* ---------- 미사일 ---------- */
  const misG = new T.CylinderGeometry(0.22, 0.22, 4, 8).rotateX(PI / 2),
    misMt = mat(0xf4efe6, 0.1, 0.5);
  /** 특수 무기 발사. 쏠 수 없으면(조준한 적이 없음) false */
  function special() {
    const from = (x) => V(x, -1.4, -2).applyQuaternion(P.q).add(P.pos);
    if (G.sp == 0) {
      const ts = foes
        .map((e) => [e, angTo(P.pos, P.fwd, e.pos)])
        .filter(([e, a]) => a < 0.6 && e.pos.distanceTo(P.pos) < 3600)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 4);
      ts.forEach(([e], i) => fireM(true, from((i - (ts.length - 1) / 2) * 2.6), P.fwd, e));
      return ts.length > 0;
    }
    if (G.sp == 1) {
      if (!tgt || lock < 1) return false;
      const m = fireM(true, from(0), P.fwd, tgt);
      m.dmg = tgt.type == 'ship' || tgt.type == 'bomber' ? 240 : 90;
      m.l = 10;
      return true;
    }
    for (let i = 0; i < 6; i++) shoot(from((i - 2.5) * 1.7), tv.randomDirection().multiplyScalar(0.012).add(P.fwd).normalize(), 950, false, 45);
    G.shots += 6;
    snd.noise(0.5, 0.4, 2500, 300);
    return true;
  }
  function fireM(own, from, dir, t) {
    const mesh = new T.Group();
    mesh.add(new T.Mesh(misG, misMt));
    const g = glow(0xffb060, 9);
    g.position.z = 2.6;
    mesh.add(g);
    scene.add(mesh);
    const m = { own, pos: from.clone(), dir: dir.clone(), sp: own ? P.sp + 110 : 260, tgt: t, l: own ? 8 : 9, mesh, s: 0 };
    mis.push(m);
    snd.noise(1.1, own ? 0.4 : 0.15, 3000, 250, 0, 'bandpass');
    return m;
  }
  function hurt(d, why) {
    if (G.end || G.m.train) return;
    P.hp -= d * DIFF[opt.diff].dmg * PLN.dmg;
    G.hurt = 1;
    shake = max(shake, 0.9);
    if (P.hp <= 0) {
      P.hp = 0;
      die(why);
    }
  }
  function die(why) {
    if (P.mesh.visible) {
      boom(P.pos, 2, P.vel);
      P.mesh.visible = false;
    }
    finish(false, why);
    G.win = false;
    G.why = why;
  }
  /* 격추된 기체: 바로 사라지지 않고 불붙어 떨어지다 터진다. 함선은 기울며 가라앉는다 (화면만 — 판정은 이미 끝났다) */
  let wrecks = [];
  const RISE = V(0, 20, 0);
  function wreck(e) {
    if (e.type == 'ship') {
      boom(tv.copy(e.pos).setY(20), 2.4);
      wrecks.push({ e, l: 8, ship: true });
      return;
    }
    boom(e.pos, e.type == 'bomber' ? 1.6 : 1.1, e.vel);
    wrecks.push({ e, l: rnd(2.5, 4.5), spin: rnd(2, 4) * (random() < 0.5 ? -1 : 1), vel: e.vel.clone() });
  }
  function stepWrecks(dt) {
    for (let i = wrecks.length; i--;) {
      const w = wrecks[i],
        e = w.e;
      w.l -= dt;
      if (w.ship) {
        e.pos.y -= 2.4 * dt;
        e.mesh.position.copy(e.pos);
        e.mesh.rotation.z += 0.06 * dt;
        e.mesh.rotation.x += 0.035 * dt;
        if (random() < 0.6)
          smoke.add(
            tv
              .randomDirection()
              .multiplyScalar(16)
              .add(e.pos)
              .setY(max(e.pos.y, 0) + 14),
            RISE,
            3.5,
            12,
            60,
            [0.1, 0.09, 0.09],
            0.6,
          );
        if (random() < 0.15)
          fire.add(
            tv
              .randomDirection()
              .multiplyScalar(18)
              .add(e.pos)
              .setY(max(e.pos.y, 0) + 10),
            RISE,
            0.6,
            14,
            30,
            [2.6, 1.2, 0.3],
            0.9,
          );
        if (w.l < 0) {
          scene.remove(e.mesh);
          wrecks.splice(i, 1);
        }
        continue;
      }
      w.vel.y -= 75 * dt;
      e.pos.addScaledVector(w.vel, dt);
      e.mesh.position.copy(e.pos);
      e.mesh.rotateZ(w.spin * dt);
      e.mesh.rotateX(-0.5 * dt);
      fire.add(e.pos, Z, 0.35, 10, 3, [2.6, 1.2, 0.3], 0.9);
      smoke.add(e.pos, Z, 2.8, 6, 34, [0.1, 0.09, 0.09], 0.6);
      if (w.l < 0 || e.pos.y < ground(e.pos.x, e.pos.z) + 4) {
        boom(e.pos, e.type == 'fighter' ? 1.5 : e.type == 'ace' ? 2.4 : 2.8);
        scene.remove(e.mesh);
        wrecks.splice(i, 1);
      }
    }
  }
  function hit(e, d) {
    if (e.hp <= 0) return;
    e.hp -= d;
    if (e.hp > 0) return;
    const i = foes.indexOf(e);
    foes.splice(i, 1);
    wreck(e);
    G.kills++;
    G.score += e.t.score;
    // 연속 격추(4초 안)는 글자가 더 크게 튄다 — 화면만, 점수는 그대로
    G.streak = G.streakT > 0 ? G.streak + 1 : 1;
    G.streakT = 4;
    G.pop = [G.streak > 1 ? `격추 ×${G.streak}  +${e.t.score}` : `격추  +${e.t.score}`, 1.6, 1.6, G.streak];
    G.km = 0.45;
    if (!calm) shake = max(shake, e.type == 'fighter' ? 0.3 : 0.5);
    snd.tone(880, 0.09, 0.09, 'square', 0, 1320);
    if (G.streak > 1) snd.tone(1320, 0.12, 0.08, 'square', snd.c ? snd.c.currentTime + 0.08 : 0, 1760);
    if (random() < 0.45) say('관제소', ['격추 확인.', '명중, 훌륭합니다.', '적 하나 제거.'][floor(random() * 3)]);
    if (tgt === e) pick();
  }

  /* ---------- 갱신 ---------- */
  function stepPlayer(dt) {
    const I = G.mode == 'play' ? input() : { x: sin(time * 0.23) * 0.35, y: sin(time * 0.4) * 0.12 + (900 - P.pos.y) * 0.002, z: 0, a: 0 },
      k = damp(7, dt);
    if (!P.mesh.visible) {
      snd.engine(0, false);
      return;
    }
    P.ix = lerp(P.ix, I.x, k);
    P.iy = lerp(P.iy, I.y, k);
    P.iz = lerp(P.iz, I.z, k);
    const want = I.a > 0 ? lerp(210, 345 * PLN.top, I.a) : I.a < 0 ? lerp(210, 95, -I.a) : 210;
    P.sp += clamp(want - P.sp, -75 * dt, 62 * dt) - P.fwd.y * 22 * dt;
    P.sp = clamp(P.sp, 80, 390 * PLN.top);
    const ag = clamp(1.25 - abs(P.sp - 190) / 420, 0.6, 1.2) * PLN.turn;
    if (opt.easy || G.mode == 'menu') {
      // 간편: 방향 h · 기수 p · 기울기 b (+ 덤 롤 r). 기수를 계속 당기면 p 가 90도를 넘어 뒤집힌 채 한 바퀴 돈다 (루프).
      // 뒤집혀 있을 때는 좌우 · 당기기가 화면에서 보는 쪽 그대로 듣게 부호를 맞춘다
      const cr = cos(P.ro),
        up = clamp(cos(P.p) * cr * 4, -1, 1);
      P.h = wrap(P.h - (P.ix * 0.72 * ag + P.iz * 0.22) * up * dt);
      P.p = wrap(P.p + P.iy * 0.85 * ag * (cr < 0 ? -1 : 1) * dt);
      if (!I.y) {
        // 손을 떼면 바로 선다: 뒤집혀 있으면 같은 자세를 '반대 방향 + 반 바퀴 롤'로 바꿔 적고(화면은 그대로), 그 롤을 푼다
        if (cos(P.p) < 0) {
          P.h = wrap(P.h + PI);
          P.p = wrap(PI - P.p);
          P.ro = wrap(P.ro + PI);
        }
        P.p *= 1 - damp(0.25, dt);
        P.ro -= clamp(P.ro, -2.6 * dt, 2.6 * dt);
      }
      P.b = lerp(P.b, -P.ix * 1.25, damp(5, dt));
      P.q.setFromEuler(eul.set(P.p, P.h, P.b + P.ro));
    } else {
      const r = (x, y, z, a) => P.q.multiply(tq.setFromAxisAngle(tv.set(x, y, z), a));
      r(0, 0, 1, -P.ix * 2.7 * dt);
      r(1, 0, 0, P.iy * 1.05 * ag * dt);
      r(0, 1, 0, -P.iz * 0.35 * dt);
      P.q.normalize();
      eul.setFromQuaternion(P.q);
      P.h = eul.y;
      P.p = eul.x;
      P.b = eul.z;
      P.ro = 0;
    }
    P.fwd.copy(F0).applyQuaternion(P.q);
    // 나침반 · 레이더 · 자세 눈금이 쓰는 방향: 실제로 날아가는 쪽 (루프 중에는 h 와 반대일 수 있다). 수직에 가까우면 앞의 값 그대로
    if (hypot(P.fwd.x, P.fwd.z) > 0.2) P.hd = atan2(-P.fwd.x, -P.fwd.z);
    P.vel.copy(P.fwd).multiplyScalar(P.sp);
    P.pos.addScaledVector(P.vel, dt);
    if (P.pos.y > 6500) P.pos.y = 6500;
    P.mesh.position.copy(P.pos);
    P.mesh.quaternion.copy(P.q);
    const ab = clamp((P.sp - 150) / 200, 0, 1);
    for (const f of P.mesh.userData.fl) f.scale.setScalar(1.8 + ab * 1.5 + random() * 0.4 + (I.a > 0 ? 0.7 : 0));
    if (abs(P.iy) > 0.75 || (abs(P.ix) > 0.85 && opt.easy))
      for (const s of [-7.1, 7.1]) {
        tv.set(s, -0.1, 4.5).applyQuaternion(P.q).add(P.pos);
        smoke.add(tv, Z, 0.9, 1.6, 4, [0.9, 0.92, 0.95], 0.32);
      }
    if (P.hp < 40 && G.mode == 'play' && random() < 0.6) smoke.add(P.pos, Z, 2, 4, 22, [0.12, 0.11, 0.11], 0.5);
    snd.engine((P.sp - 80) / 300, G.mode == 'play');
    if (G.mode != 'play') return;
    const alt = P.pos.y - ground(P.pos.x, P.pos.z);
    G.alt = alt;
    tv.copy(P.pos).addScaledVector(P.vel, 2.6);
    G.pull = tv.y < ground(tv.x, tv.z) + 30;
    if (alt < 5) {
      P.hp = 0;
      die('지면에 충돌했습니다');
    }
    /* 락온 */
    if (tgt) {
      const d = tgt.pos.distanceTo(P.pos),
        a = angTo(P.pos, P.fwd, tgt.pos);
      const was = lock;
      if (d < 3200 && a < 0.38) lock = min(1, lock + dt / (0.55 + d / 4200));
      else lock = max(0, lock - dt * 2.5);
      if (lock >= 1 && was < 1) snd.tone(1500, 0.3, 0.1, 'sine');
    } else lock = 0;
    G.spCd = max(0, G.spCd - dt);
    if (once.spc && !G.end) {
      if (G.spA > 0 && !G.spCd && special()) {
        G.spA--;
        G.spCd = SPECIALS[G.sp].cd;
      } else snd.tone(220, 0.12, 0.1);
    }
    if (once.tgt) pick(true);
    if (once.cam) camMode = 1 - camMode;
    for (let i = 0; i < 2; i++) G.rails[i] = max(0, G.rails[i] - dt);
    if (once.mis && !G.end) {
      const i = G.rails.indexOf(0);
      if (i >= 0 && G.ammo > 0) {
        G.rails[i] = 3.2;
        G.ammo--;
        tv.set(i ? 4.2 : -4.2, -1.2, -2)
          .applyQuaternion(P.q)
          .add(P.pos);
        fireM(true, tv, P.fwd, lock >= 1 ? tgt : null);
      } else snd.tone(220, 0.12, 0.1);
    }
    G.fcd = max(0, G.fcd - dt);
    if (once.flr && G.flare > 0 && !G.fcd) {
      G.flare--;
      G.fcd = 1.2;
      for (let i = 0; i < 8; i++) {
        const s = glow(0xffe0a0, 16);
        s.position.copy(P.pos);
        scene.add(s);
        flares.push({
          s,
          l: 2.4,
          v: V()
            .randomDirection()
            .multiplyScalar(35)
            .addScaledVector(P.vel, 0.55)
            .add(V(0, -25, 0)),
        });
      }
      for (const m of mis) if (!m.own && m.tgt === P && random() < 0.88) m.tgt = null;
      snd.noise(0.5, 0.3, 5000, 800, 0, 'bandpass');
    }
    G.gun -= dt;
    if (I.gun && !G.end)
      while (G.gun <= 0) {
        G.gun += 0.05;
        tv2.copy(P.fwd);
        if (tgt) {
          leadPos(P.pos, tgt, 1300, tv).sub(P.pos);
          if (tv.length() < 1700 && tv.normalize().dot(P.fwd) > 0.9985) tv2.copy(tv);
        }
        tv2.add(tv.randomDirection().multiplyScalar(0.0025)).normalize();
        shoot(tv.set(0.9, -0.2, -9).applyQuaternion(P.q).add(P.pos), tv2, 1300, false, 5);
        G.shots++;
        snd.noise(0.07, 0.22, 1800, 300);
      }
    else G.gun = max(0, G.gun);
    const r = hypot(P.pos.x, P.pos.z);
    if (r > 15500) {
      G.out += dt;
      if (G.out > 12) finish(false, '작전 구역을 벗어났습니다');
    } else G.out = 0;
  }

  function stepFoe(e, dt) {
    const D = DIFF[opt.diff],
      d = e.pos.distanceTo(P.pos);
    e.cd -= dt;
    e.gcd -= dt;
    e.tm -= dt;
    if (e.type == 'ship') {
      dirOf(e.h, 0, e.fwd);
      e.vel.copy(e.fwd).multiplyScalar(0);
      e.mesh.rotation.set(sin(time * 0.7 + e.cd) * 0, e.h, sin(time * 0.6 + e.max) * 0.015);
      if (!G.end) {
        if (d < 3600 && e.cd < 0 && eMisCd <= 0) {
          e.cd = rnd(12, 18) * D.cd;
          eMisCd = 5 * D.cd;
          tv.copy(e.pos).setY(30);
          tv2.copy(P.pos).sub(tv).normalize();
          fireM(false, tv, tv2.setY(tv2.y + 0.5).normalize(), P);
        }
        if (d < 1500 && e.gcd < 0) {
          e.gcd = 0.14;
          tv.copy(e.pos).setY(28);
          tv2
            .copy(P.pos)
            .addScaledVector(P.vel, d / 900)
            .sub(tv)
            .normalize()
            .add(tv3.randomDirection().multiplyScalar(0.04))
            .normalize();
          shoot(tv, tv2, 900, true, 1.5);
        }
      }
      return;
    }
    let turn = e.t.turn * (e.type == 'bomber' ? 1 : D.turn),
      sp = e.t.sp;
    if (e.drone) {
      // 훈련 표적기: 쏘지 않고 천천히 크게 돈다
      e.cd = e.gcd = 9;
      e.aim
        .copy(e.pos)
        .addScaledVector(dirOf(e.h + 0.3, 0, tv), 2000)
        .setY(1400);
      sp = 120;
    } else if (e.type == 'bomber') {
      e.aim.set(CITY.x, e.pos.y, CITY.z);
    } else {
      const inc = mis.find((m) => m.own && m.tgt === e && m.pos.distanceTo(e.pos) < 1300);
      if (inc) {
        if (e.st != 'evade') {
          e.st = 'evade';
          e.tm = 2.5;
          e.side = random() < 0.5 ? -1 : 1;
          if (random() < (e.type == 'ace' ? 0.5 : 0.08)) {
            inc.tgt = null;
            for (let i = 0; i < 5; i++) {
              const s = glow(0xffe0a0, 16);
              s.position.copy(e.pos);
              scene.add(s);
              flares.push({ s, l: 2, v: V().randomDirection().multiplyScalar(40).addScaledVector(e.vel, 0.5) });
            }
          }
        }
      } else if (e.tm < 0) {
        if (e.st == 'attack' && (d < 420 || random() < 0.35)) {
          e.st = 'break';
          e.tm = rnd(2.5, 5);
          dirOf(e.h + rnd(-1.6, 1.6), rnd(-0.2, 0.4), tv);
          e.aim.copy(e.pos).addScaledVector(tv, 3500);
        } else {
          e.st = 'attack';
          e.tm = rnd(5, 9);
        }
      }
      if (e.st == 'attack') {
        e.aim.copy(P.pos).addScaledVector(P.vel, min(d / 700, 1.5));
        if (d < 300) {
          e.st = 'break';
          e.tm = 3;
          dirOf(e.h + (random() < 0.5 ? -1 : 1), 0.25, tv);
          e.aim.copy(e.pos).addScaledVector(tv, 3000);
        }
      } else if (e.st == 'evade') {
        dirOf(e.h + e.side * 1.5, -0.15, tv);
        e.aim.copy(e.pos).addScaledVector(tv, 900);
        turn *= 1.25;
      }
      if (d > 4500) sp *= 1.25;
      if (e.st == 'attack' && P.mesh.visible && !G.end) {
        const a = angTo(e.pos, e.fwd, P.pos);
        if (a < 0.35 && d > 550 && d < 2600 && e.cd < 0 && eMisCd <= 0) {
          e.cd = rnd(9, 15) * D.cd * (e.type == 'ace' ? 0.6 : 1);
          eMisCd = (e.type == 'ace' ? 4.5 : 6) * D.cd;
          fireM(false, tv.copy(e.pos).addScaledVector(e.fwd, 12), e.fwd, P);
        }
        if (a < 0.09 && d < 800 && e.gcd < 0) {
          e.gcd = 0.11;
          tv2
            .copy(P.pos)
            .addScaledVector(P.vel, d / 1100)
            .sub(e.pos)
            .normalize()
            .add(tv3.randomDirection().multiplyScalar(0.022))
            .normalize();
          shoot(tv.copy(e.pos).addScaledVector(e.fwd, 12), tv2, 1100, true, 1.5);
        }
      }
    }
    tv.copy(e.aim).sub(e.pos);
    let th = atan2(-tv.x, -tv.z),
      tp = atan2(tv.y, hypot(tv.x, tv.z));
    tv2.copy(e.pos).addScaledVector(e.fwd, 900);
    const g = max(ground(tv2.x, tv2.z), ground(e.pos.x, e.pos.z));
    if (min(e.pos.y, tv2.y) < g + 260) tp = max(tp, 0.55);
    if (e.pos.y > 5000) tp = min(tp, -0.1);
    if (hypot(e.pos.x, e.pos.z) > 15000 && e.type != 'bomber') th = atan2(e.pos.x, e.pos.z);
    const dh = wrap(th - e.h),
      st = clamp(dh * 1.8, -1, 1);
    e.h = wrap(e.h + st * turn * dt);
    e.p += clamp(clamp(tp, -0.9, 0.9) - e.p, -turn * dt, turn * dt);
    e.b = lerp(e.b, st * 1.25 * (e.type == 'bomber' ? 0.3 : 1), damp(3, dt));
    e.sp = lerp(e.sp, sp, damp(1, dt));
    e.q.setFromEuler(eul.set(e.p, e.h, e.b));
    dirOf(e.h, e.p, e.fwd);
    e.vel.copy(e.fwd).multiplyScalar(e.sp);
    e.pos.addScaledVector(e.vel, dt);
    e.mesh.position.copy(e.pos);
    e.mesh.quaternion.copy(e.q);
    if (e.pos.y < ground(e.pos.x, e.pos.z) + 8) e.pos.y = ground(e.pos.x, e.pos.z) + 8;
    if (e.hp < e.max * 0.6 && random() < 0.5) smoke.add(e.pos, Z, 2.2, 5, 28, [0.12, 0.11, 0.11], 0.5);
    else if (random() < 0.4) smoke.add(tv.copy(e.pos).addScaledVector(e.fwd, -10), Z, 1.4, 2, 5, [0.9, 0.92, 0.95], 0.25);
    if (d < 18 && P.mesh.visible) {
      hit(e, 999);
      hurt(70, '적기와 충돌했습니다');
    }
  }

  function stepMis(dt) {
    for (let i = mis.length; i--;) {
      const m = mis[i];
      m.l -= dt;
      m.sp = min(m.own ? 620 : 395, m.sp + (m.own ? 300 : 140) * dt);
      if (m.tgt && (m.tgt === P ? P.hp <= 0 : m.tgt.hp <= 0)) m.tgt = null;
      if (m.tgt) {
        const t = m.tgt,
          ty = t.type == 'ship' ? 14 : 0;
        tv.copy(t.pos).addScaledVector(t.vel, min(1.2, (m.pos.distanceTo(t.pos) / m.sp) * 0.8));
        tv.y += ty;
        tv.sub(m.pos).normalize();
        const a = Math.acos(clamp(tv.dot(m.dir), -1, 1)),
          r = (m.own ? 1.75 : 0.78 * DIFF[opt.diff].turn) * dt;
        if (a > 1.5 && m.pos.distanceTo(t.pos) < 700) m.tgt = null;
        else if (a > 1e-4) m.dir.lerp(tv, min(1, r / a)).normalize();
      }
      const od = m.sp * dt;
      m.pos.addScaledVector(m.dir, od);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(F0, m.dir);
      m.s += od;
      while (m.s > 9) {
        m.s -= 9;
        smoke.add(tv.copy(m.pos).addScaledVector(m.dir, -m.s - 3), Z, rnd(1.8, 2.6), 2.6, 11, [0.93, 0.92, 0.9], 0.55);
      }
      let dead = m.l < 0 || m.pos.y < ground(m.pos.x, m.pos.z) + 1;
      if (m.own) {
        for (const e of foes) {
          tv.copy(e.pos);
          if (e.type == 'ship') tv.y += 12;
          if (tv.distanceTo(m.pos) < e.r + od * 0.6 + 4) {
            boom(m.pos, 0.8);
            hit(e, m.dmg ?? 60);
            dead = 2;
            break;
          }
        }
      } else if (P.mesh.visible && P.pos.distanceTo(m.pos) < 14 + od * 0.5) {
        boom(m.pos, 0.8);
        hurt(26, '미사일에 격추당했습니다');
        dead = 2;
      }
      if (dead) {
        if (dead === true) boom(m.pos, 0.5);
        scene.remove(m.mesh);
        mis.splice(i, 1);
      }
    }
  }

  function stepBul(dt) {
    const m = new T.Matrix4(),
      o = V(1, 1, 1);
    bul.forEach((b, i) => {
      if (b.l <= 0) {
        bulM.setMatrixAt(i, zero);
        return;
      }
      b.l -= dt;
      const L = b.v.length() * dt,
        seg = (c, r) => {
          tv.copy(c).sub(b.p);
          tv2.copy(b.v).normalize();
          const t = clamp(tv.dot(tv2), 0, L);
          return tv.addScaledVector(tv2, -t).length() < r;
        };
      if (b.foe) {
        if (P.mesh.visible && seg(P.pos, 8)) {
          b.l = 0;
          hurt(b.d, '기총에 격추당했습니다');
        }
      } else
        for (const e of foes) {
          tv3.copy(e.pos);
          if (e.type == 'ship') tv3.y += 12;
          if (seg(tv3, e.r)) {
            b.l = 0;
            G.hits++;
            fire.add(tv3.lerp(b.p, 0.1), e.vel, 0.25, 14, 5, [3, 2, 1], 1);
            hit(e, b.d);
            // 맞았다는 표시 (안 떨어진 적): 조준점에 ✕ + 짧은 소리
            if (e.hp > 0 && !(G.hm > 0.06)) {
              G.hm = 0.16;
              snd.tone(2100, 0.03, 0.05, 'square');
            }
            break;
          }
        }
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < ground(b.p.x, b.p.z)) {
        if (!b.foe || random() < 0.3) smoke.add(b.p, V(0, 25, 0), 0.8, 6, 20, [0.9, 0.92, 0.94], 0.6);
        b.l = 0;
      }
      bulM.setMatrixAt(i, b.l > 0 ? m.compose(b.p, b.q, o) : zero);
    });
    bulM.instanceMatrix.needsUpdate = true;
  }

  function stepGame(dt) {
    if (G.end) {
      G.end -= dt;
      if (G.end <= 0) {
        result();
        return;
      }
    } else {
      G.left -= dt;
      if (G.left <= 0) finish(false, '제한 시간이 지났습니다');
    }
    eMisCd -= dt;
    for (const e of [...foes]) if (e.hp > 0) stepFoe(e, dt);
    if (G.mode != 'play') return;
    const bad = G.m.check?.();
    if (bad) finish(false, bad);
    if (G.m.train) stepTrain(dt);
    else if (!G.end && !foes.some((e) => e.main)) {
      if (G.next > 0) {
        G.next -= dt;
        if (G.next <= 0) {
          G.wave++;
          // 다음 편대 전 보급: 기체 +30, 플레어 다시 채움
          P.hp = min(100, P.hp + 30);
          G.flare = 8;
          G.pop = ['보급 완료  기체 +30 · 플레어 8', 2.2];
          G.m.waves[G.wave]();
          pick();
        }
      } else if (G.wave + 1 < G.m.waves.length) G.next = G.m.gap ?? 2;
      else finish(true);
    }
    const inc = mis.filter((m) => !m.own && m.tgt === P);
    G.inc = inc.length ? min(...inc.map((m) => m.pos.distanceTo(P.pos))) : 0;
    G.warn -= dt;
    if (G.inc && G.warn <= 0) {
      G.warn = clamp(G.inc / 3500, 0.09, 0.5);
      snd.tone(980, 0.07, 0.13);
    }
    if (G.pull && !G.end && floor(time * 3) != floor((time - dt) * 3)) snd.tone(520, 0.12, 0.1);
    if (lock > 0 && lock < 1 && floor(time * 7) != floor((time - dt) * 7)) snd.tone(1150, 0.05, 0.06, 'sine');
    G.hurt = max(0, G.hurt - dt * 1.8);
    if (G.pop && (G.pop[1] -= dt) < 0) G.pop = null;
    G.hm = max(0, (G.hm || 0) - dt);
    G.km = max(0, (G.km || 0) - dt);
    G.streakT = max(0, (G.streakT || 0) - dt);
    msgT -= dt;
    if (msgT <= 0) {
      const m = msgs.shift(),
        r = $('radio');
      if (m) {
        const b = document.createElement('b');
        b.textContent = m[0] + '  ';
        r.replaceChildren(b, m[1]);
        r.classList.toggle('train', !!G.m.train); // 훈련: 안내 판 아래로 (style.css)
        msgT = 2.2 + m[1].length * 0.07;
        snd.tone(1800, 0.04, 0.05);
      } else r.textContent = '';
    }
  }

  const cq = new T.Quaternion();
  function stepCam(dt) {
    if (G.mode == 'menu') {
      const a = time * 0.09 + 0.55;
      P.mesh.visible = true;
      tv.set(sin(a) * 24, 4 + sin(time * 0.2) * 3, cos(a) * 24);
      cam.position.copy(P.pos).add(tv);
      cam.up.set(0, 1, 0);
      tv2.copy(P.pos);
      cam.lookAt(tv2);
      const as = innerWidth / innerHeight;
      if (as > 1) cam.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight);
      else cam.clearViewOffset();
      cam.fov = 50;
    } else {
      cam.clearViewOffset();
      if (P.mesh.visible || !G.end) {
        if (opt.easy) cq.setFromEuler(eul.set(P.p, P.h, P.b * 0.45 + P.ro));
        else cq.copy(P.q);
        cam.quaternion.slerp(cq, damp(camMode ? 30 : 6.5, dt));
        if (camMode) cam.position.set(0, 1.4, -5.5).applyQuaternion(P.q).add(P.pos);
        else cam.position.copy(P.pos).add(tv.set(0, 5.4, 24 + P.sp * 0.02).applyQuaternion(cam.quaternion));
      } else {
        cam.position.addScaledVector(P.vel, 0.0);
        tv.copy(P.pos);
      }
      cam.fov = lerp(cam.fov, 60 + clamp((P.sp - 210) / 12, -4, 12), damp(3, dt));
      shake = max(0, shake - dt * 1.6);
      if (shake) cam.position.add(tv.randomDirection().multiplyScalar(shake * 1.1));
    }
    const g = ground(cam.position.x, cam.position.z) + 3;
    if (cam.position.y < g) cam.position.y = g;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    sky.position.copy(cam.position);
    sunL.target.position.copy(cam.position);
    sunL.position.copy(cam.position).addScaledVector(skyMat.uniforms.dir.value, 1000);
    sea.position.set(cam.position.x, 0, cam.position.z);
    const k = 220 / SEA;
    seaTex.offset.set((cam.position.x * k + time * 0.012) % 1, (-cam.position.z * k + time * 0.008) % 1);
    for (const c of clouds) {
      const d = c.position.distanceTo(cam.position);
      c.material.opacity = 0.8 * clamp((d - 150) / 700, 0, 1) * clamp(1.15 - d / 17000, 0, 1);
    }
  }

  function tick(dt) {
    time += dt;
    stepPlayer(dt);
    if (G.mode == 'play') {
      stepGame(dt);
    }
    if (G.mode == 'play' || G.mode == 'over' || G.mode == 'menu') {
      stepMis(dt);
      stepBul(dt);
      stepWrecks(dt);
      stepWing(dt);
      for (let i = flares.length; i--;) {
        const f = flares[i];
        f.l -= dt;
        f.v.y -= 30 * dt;
        f.s.position.addScaledVector(f.v, dt);
        smoke.add(f.s.position, Z, 1.2, 3, 9, [0.95, 0.93, 0.9], 0.35);
        if (f.l < 0) {
          scene.remove(f.s);
          flares.splice(i, 1);
        }
      }
      smoke.step(dt);
      fire.step(dt);
    }
    stepCam(dt);
    for (const k in once) delete once[k];
  }

  /* ---------- HUD ---------- */
  const hc = $('hud'),
    x = hc.getContext('2d');
  let W = 1,
    H = 1,
    hd = 1;
  const HC = '#c9ffd8',
    RED = '#ff5a3c',
    FN = 'Jua,"Malgun Gothic",sans-serif';
  /** 멈춘 동안은 다시 그려야 할 때만 그린다 (멈춘 순간 · 화면 크기 변화 · 탭으로 돌아옴) */
  let dirty = true;
  addEventListener('visibilitychange', () => (dirty = true));
  function resize() {
    dirty = true;
    W = innerWidth;
    H = innerHeight;
    R.setPixelRatio(ratio);
    R.setSize(W, H, false);
    post?.setPixelRatio(ratio);
    post?.setSize(W, H);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    hd = min(devicePixelRatio || 1, 2);
    hc.width = W * hd;
    hc.height = H * hd;
    smoke.u.h.value = fire.u.h.value = H * ratio * 0.85;
  }
  addEventListener('resize', () => {
    resize();
    if (touch && innerHeight > innerWidth && G.mode == 'play') pause();
  });
  const scr = (p) => {
    tv3.copy(p).project(cam);
    tv2.copy(p).applyMatrix4(cam.matrixWorldInverse);
    return { x: ((tv3.x + 1) * W) / 2, y: ((1 - tv3.y) * H) / 2, f: tv2.z < 0, vx: tv2.x, vy: -tv2.y };
  };
  const txt = (s, X, Y, z = 14, a = 'left', c = HC, w = 600) => {
    x.font = `${w} ${z}px ${FN}`;
    x.textAlign = a;
    x.fillStyle = c;
    x.fillText(s, X, Y);
  };
  const ln = (...p) => {
    x.beginPath();
    x.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]);
    x.stroke();
  };
  function hud() {
    x.setTransform(hd, 0, 0, hd, 0, 0);
    x.clearRect(0, 0, W, H);
    if (G.mode != 'play') return;
    const u = clamp(min(W / 900, H / 560), 0.72, 1.25),
      cx = W / 2,
      cy = H / 2;
    x.shadowColor = 'rgba(0,20,10,.75)';
    x.shadowBlur = 3;
    x.strokeStyle = HC;
    x.lineWidth = 1.6;
    x.textBaseline = 'middle';
    if (P.mesh.visible) {
      /* 피치 사다리 */
      const base = cam.position,
        r = min(W, H) * 0.3;
      for (let d = -60; d <= 60; d += 10) {
        const c = scr(tv.copy(base).addScaledVector(dirOf(P.hd, (d * PI) / 180), 1000));
        if (!c.f || hypot(c.x - cx, c.y - cy) > r) continue;
        const w = (d ? 46 : 92) * u,
          a = -P.b * (opt.easy ? 0.55 : 0);
        x.save();
        x.translate(c.x, c.y);
        const e = scr(tv.copy(base).addScaledVector(dirOf(P.hd - 0.05, (d * PI) / 180), 1000));
        x.rotate(atan2(e.y - c.y, e.x - c.x));
        x.globalAlpha = 0.6;
        x.setLineDash(d < 0 ? [6, 5] : []);
        ln(-w - 24 * u, 0, -24 * u, 0);
        ln(24 * u, 0, w + 24 * u, 0);
        if (d) txt(abs(d), w + 30 * u, 0, 12);
        x.restore();
      }
      /* 기수 표시 */
      const n = scr(tv.copy(P.pos).addScaledVector(P.fwd, 1500));
      if (n.f) {
        x.lineWidth = 2;
        ln(n.x - 22 * u, n.y, n.x - 8 * u, n.y, n.x, n.y + 8 * u, n.x + 8 * u, n.y, n.x + 22 * u, n.y);
        x.lineWidth = 1.6;
      }
      /* 속도, 고도 */
      const ty = touch ? cy - H * 0.09 : cy;
      {
        const cy = ty;
        // 좁은 폰: 속도 상자가 왼쪽 레이더(지름 88u + 16, 왼쪽 여백 18)에 가리지 않게
        const sx = max(cx - min(W * 0.27, 300 * u), touch ? 162 * u + 38 : 0),
          ax = cx + min(W * 0.27, 300 * u);
        x.strokeRect(sx - 74 * u, cy - 16 * u, 74 * u, 32 * u);
        txt(floor(P.sp * 3.6), sx - 8 * u, cy + 1, 20 * u, 'right');
        txt('속도 km/h', sx, cy - 28 * u, 13, 'right');
        x.strokeRect(ax, cy - 16 * u, 82 * u, 32 * u);
        txt(floor(P.pos.y), ax + 74 * u, cy + 1, 20 * u, 'right');
        txt('고도 m', ax, cy - 28 * u, 13);
      }
      /* 방위 */
      const hdg = ((((-P.hd * 180) / PI) % 360) + 360) % 360;
      const compass = touch ? min(170 * u, W / 2 - 212) : 170 * u; // 오른쪽 위 무장 글자와 겹치지 않게
      for (let i = -4; i <= 4; i++) {
        const v = Math.round(hdg / 10) * 10 + i * 10,
          X = cx + (v - hdg) * 5.2 * u;
        if (abs(X - cx) > compass) continue;
        const m = ((v % 360) + 360) % 360;
        ln(X, H * 0.055 + 12, X, H * 0.055 + 18);
        txt({ 0: '북', 90: '동', 180: '남', 270: '서' }[m] ?? m / 10, X, H * 0.055 + 2, 13, 'center');
      }
    }
    /* 적 표시 */
    for (const e of foes) {
      const p = scr(tv.copy(e.pos).setY(e.pos.y + (e.type == 'ship' ? 14 : 0))),
        d = e.pos.distanceTo(P.pos),
        T1 = e === tgt,
        s = clamp(((e.r * 2.2) / d) * H, 12, 60) * (T1 ? 1.1 : 1),
        c = T1 ? (lock >= 1 ? RED : HC) : e.main ? '#ffe3b0' : '#d9e6de';
      if (p.f && p.x > 0 && p.x < W && p.y > 0 && p.y < H) {
        x.strokeStyle = c;
        x.lineWidth = T1 ? 2.4 : 1.3;
        x.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
        if (T1) {
          txt(e.t.n, p.x + s + 6, p.y - s + 6, 14, 'left', c);
          txt((d / 1000).toFixed(1) + ' km', p.x + s + 6, p.y - s + 23, 13, 'left', c);
          x.fillStyle = c;
          x.fillRect(p.x - s, p.y + s + 5, (s * 2 * e.hp) / e.max, 3);
          if (lock > 0) {
            const k = s * (1 + (1 - lock) * 2.6);
            x.beginPath();
            x.moveTo(p.x, p.y - k);
            x.lineTo(p.x + k, p.y);
            x.lineTo(p.x, p.y + k);
            x.lineTo(p.x - k, p.y);
            x.closePath();
            x.stroke();
            if (lock >= 1) txt('락온', p.x, p.y + s + 20, 15, 'center', RED);
          }
        } else if (d < 6000) txt(e.t.n, p.x, p.y - s - 9, 13, 'center', c);
      } else if (T1) {
        const a = atan2(p.vy, p.vx),
          q = min(W, H) * 0.27;
        x.save();
        x.translate(cx + cos(a) * q, cy + sin(a) * q);
        x.rotate(a);
        x.fillStyle = c;
        x.beginPath();
        x.moveTo(18, 0);
        x.lineTo(-6, -10);
        x.lineTo(-6, 10);
        x.fill();
        x.restore();
      }
    }
    /* 기총 조준점 */
    if (tgt && P.mesh.visible) {
      const d = tgt.pos.distanceTo(P.pos);
      if (d < 1600) {
        leadPos(P.pos, tgt, 1300, tv);
        const p = scr(tv);
        if (p.f) {
          x.strokeStyle = d < 1100 ? RED : HC;
          x.lineWidth = 2;
          x.beginPath();
          x.arc(p.x, p.y, 15 * u, 0, 7);
          x.stroke();
          x.fillStyle = x.strokeStyle;
          x.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
        }
      }
    }
    for (const m of mis)
      if (!m.own && m.tgt === P) {
        const p = scr(m.pos);
        if (p.f) {
          x.strokeStyle = RED;
          x.lineWidth = 2;
          x.beginPath();
          x.arc(p.x, p.y, 9, 0, 7);
          x.stroke();
        }
      }
    /* 왼쪽 위 */
    const mm = floor(max(0, G.left) / 60),
      ss = String(floor(max(0, G.left) % 60)).padStart(2, '0');
    txt(`남은 시간 ${mm}:${ss}`, 16, 24, 17, 'left', G.left < 30 ? RED : HC);
    txt(`점수 ${G.score.toLocaleString()}`, 16, 46, 15);
    txt(`${G.m.goal}  (남은 목표 ${foes.filter((e) => e.main).length})`, 16, 67, 13);
    /* 레이더 */
    const rr = touch ? 44 * u + 8 : 72 * u,
      rx = touch ? rr + 18 : rr + 18,
      ry = touch ? rr + 84 : H - rr - 18;
    x.fillStyle = 'rgba(20,40,30,.35)';
    x.strokeStyle = HC;
    x.lineWidth = 1.4;
    x.beginPath();
    x.arc(rx, ry, rr, 0, 7);
    x.fill();
    x.stroke();
    x.globalAlpha = 0.4;
    ln(rx, ry, rx - rr * 0.6, ry - rr * 0.8);
    ln(rx, ry, rx + rr * 0.6, ry - rr * 0.8);
    x.globalAlpha = 1;
    const blip = (p, c, s, sq) => {
      const dx = p.x - P.pos.x,
        dz = p.z - P.pos.z,
        ch = cos(P.hd),
        sh = sin(P.hd);
      let X = dx * ch - dz * sh,
        Y = dx * sh + dz * ch;
      const l = hypot(X, Y),
        k = (min(l / 7000, 1) * rr * 0.93) / (l || 1);
      x.fillStyle = c;
      X = rx + X * k;
      Y = ry + Y * k;
      if (sq) x.fillRect(X - s, Y - s, s * 2, s * 2);
      else {
        x.beginPath();
        x.arc(X, Y, s, 0, 7);
        x.fill();
      }
    };
    for (const e of foes)
      blip(e.pos, e === tgt ? ((time * 4) % 2 < 1 ? '#fff' : RED) : e.main ? RED : '#ffb27a', e === tgt ? 4 : 3, e.type == 'ship');
    for (const m of mis) blip(m.pos, m.own ? HC : '#fff', 1.6);
    if (WM.on) blip(WM.pos, '#7fd0ff', 3);
    x.fillStyle = HC;
    x.beginPath();
    x.moveTo(rx, ry - 6);
    x.lineTo(rx + 4, ry + 5);
    x.lineTo(rx - 4, ry + 5);
    x.fill();
    /* 무장 */
    const bx = touch ? W - 124 : W - 16,
      by = touch ? 22 : H - 104;
    txt(`미사일 ${G.ammo}`, bx, by, 17, 'right', G.ammo ? HC : RED);
    for (let i = 0; i < 2; i++) {
      x.strokeStyle = HC;
      x.strokeRect(bx - 104 + i * 54, by + 14, 50, 6);
      x.fillStyle = G.rails[i] ? '#ffb27a' : HC;
      x.fillRect(bx - 104 + i * 54, by + 14, 50 * (1 - G.rails[i] / 3.2), 6);
    }
    txt(`${SPECIALS[G.sp].s} ${G.spA} · 플레어 ${G.flare}`, bx, by + 38, 15, 'right', G.spCd ? '#ffb27a' : HC);
    const hc2 = P.hp < 40 ? RED : HC;
    txt(`기체 ${Math.ceil(P.hp)}%`, bx, by + 60, 17, 'right', hc2);
    x.fillStyle = hc2;
    x.fillRect(bx - (104 * P.hp) / 100, by + 73, (104 * P.hp) / 100, 5);
    if (G.m.train && !G.end) {
      const st = STEPS[G.step],
        // 폰: 레이더 · 속도 · 고도 · 기체 막대를 덮지 않게 속도 상자와 고도 상자 사이에, 조금 낮게
        L = touch ? max(cx - min(W * 0.27, 300 * u), 162 * u + 38) + 6 : 0,
        R = touch ? cx + min(W * 0.27, 300 * u) - 6 : W,
        w = min(R - L - (touch ? 0 : 40), touch ? 360 : 560),
        mx = (L + R) / 2,
        y = touch ? max(H * 0.31, 128) : H * 0.31;
      // 좁으면 설명을 낱말에서 두 줄로
      x.font = `600 13px ${FN}`;
      const rows = [''];
      for (const word of st[1].split(' ')) {
        const next = rows[rows.length - 1] ? `${rows[rows.length - 1]} ${word}` : word;
        if (x.measureText(next).width > w - 16 && rows[rows.length - 1]) rows.push(word);
        else rows[rows.length - 1] = next;
      }
      x.fillStyle = 'rgba(42,26,16,.62)';
      x.fillRect(mx - w / 2, y - 24, w, 46 + rows.length * 16);
      txt(`${G.step + 1}/${STEPS.length}  ${st[0]}`, mx, y - 4, w < 300 ? 15 : 19, 'center', '#ffe066');
      rows.forEach((row, i) => txt(row, mx, y + 22 + i * 16, 13, 'center', '#fff'));
    }
    /* 경고 */
    const bl = (time * 5) % 2 < 1.3;
    if (G.inc && bl) {
      txt('미사일 경보', cx, H * 0.7, 24 * u, 'center', RED);
      x.strokeStyle = RED;
      x.lineWidth = 3;
      ln(cx - 90 * u, H * 0.7 + 18 * u, cx + 90 * u, H * 0.7 + 18 * u);
    }
    if (G.pull && !G.end && bl) txt('기수를 올리세요', cx, H * 0.36, 24 * u, 'center', RED);
    if (G.out) txt(`작전 구역 이탈: ${Math.ceil(12 - G.out)}초 안에 복귀`, cx, H * 0.3, 20 * u, 'center', RED);
    if (G.pop) {
      // 격추 글자: 처음 0.2초 동안 크게 튀었다가 제 크기로, 연속 격추는 금색으로 더 크게
      const [s, l, l0, n = 0] = G.pop,
        k = l0 ? max(0, 1 - (l0 - l) / 0.2) : 0,
        z = 20 * u * (1 + min(n - 1, 3) * (n > 1 ? 0.12 : 0)) * (1 + k * (calm ? 0 : 0.7));
      x.globalAlpha = min(1, l / 0.3);
      txt(s, cx, H * 0.62, z, 'center', n > 1 ? '#ffe066' : '#fff');
      x.globalAlpha = 1;
    }
    /* 명중 · 격추 표시 (기수 표시 위의 ✕) */
    if (G.hm > 0 || G.km > 0) {
      const q = scr(tv.copy(P.pos).addScaledVector(P.fwd, 1500)),
        cx = q.f ? q.x : W / 2,
        cy = q.f ? q.y : H / 2,
        kill = G.km > 0,
        a = kill ? G.km / 0.45 : G.hm / 0.16,
        r = (kill ? 20 + (1 - a) * 12 : 11) * u,
        g = r * 0.4;
      x.globalAlpha = min(1, a * 1.6);
      x.strokeStyle = kill ? RED : '#fff';
      x.lineWidth = kill ? 3.5 : 2.2;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) ln(cx + sx * g, cy + sy * g, cx + sx * r, cy + sy * r);
      x.globalAlpha = 1;
    }
    x.shadowBlur = 0;
    if (G.hurt) {
      x.fillStyle = `rgba(255,60,30,${G.hurt * 0.3})`;
      x.fillRect(0, 0, W, H);
    }
  }

  /* ---------- 메뉴 ---------- */
  const open = (i) => i == 0 || ctx.info.all || ctx.info.best[i - 1] > 0;
  /** 출격 전 브리핑: 이야기 · 목표 · 제한 시간. 하늘을 그 임무의 것으로 미리 보여 준다 */
  let briefI = 0;
  function openBrief(i) {
    const m = MISSIONS[i];
    briefI = i;
    setSky(m.sky);
    $('bN').textContent = `임무 ${i + 1} / ${MISSIONS.length}`;
    $('bT').textContent = m.n;
    $('bS').textContent = m.story;
    $('bG').textContent = `목표: ${m.goal}`;
    $('bL').textContent =
      `제한 시간 ${floor(m.limit / 60)}분${m.limit % 60 ? ` ${m.limit % 60}초` : ''} · 난이도 ${DIFF[opt.diff].n}${i >= 2 ? ' · 2번기 동행' : ''}`;
    loadout();
    show('menu', false);
    show('brief', true);
  }
  /** 브리핑의 기체 · 특수 무기 고르기 */
  function loadout() {
    const seg = (box, list, cur, ok, pickIt) =>
      $(box).replaceChildren(
        ...list.map((o, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'small' + (i == cur ? ' sel' : '') + (ok(i) ? '' : ' locked');
          b.textContent = ok(i) ? o.n : `🔒 ${o.n}`;
          // 잠긴 것도 눌린다: 왜 안 되는지 한 줄로 알려 준다
          b.setAttribute('aria-disabled', String(!ok(i)));
          b.onclick = () => {
            if (!ok(i)) return ctx.toast(`${o.n}: ${MISSIONS[o.need]?.n ?? '앞'} 임무를 완료하면 열려요`);
            pickIt(i);
            save();
            setPlane();
            loadout();
          };
          return b;
        }),
      );
    seg('bP', PLANES, opt.plane, planeOpen, (i) => (opt.plane = i));
    seg(
      'bW',
      SPECIALS,
      opt.sp,
      () => true,
      (i) => (opt.sp = i),
    );
    $('bD').textContent = `${PLN.n}: ${PLN.d}\n${SPECIALS[opt.sp].n}: ${SPECIALS[opt.sp].d}`;
  }
  $('trainBtn').onclick = train;
  $('goBtn').onclick = () => sortie(briefI);
  $('briefBack').onclick = menu;
  function ui() {
    const best = ctx.info.best;
    $('missions').replaceChildren(
      ...MISSIONS.map((m, i) => {
        const b = document.createElement('button'),
          t = document.createElement('b'),
          d = document.createElement('small'),
          s = document.createElement('span'),
          ok = open(i);
        b.type = 'button';
        b.className = 'mission' + (ok ? '' : ' locked') + (best[i] ? ' done' : '');
        b.disabled = !ok;
        t.textContent = `${i + 1}. ${m.n}`;
        d.textContent = ok ? m.d : '';
        s.textContent = !ok ? '🔒 앞 임무 먼저' : best[i] ? `완료 · ${best[i].toLocaleString()}` : '출격 가능';
        b.append(t, d, s);
        b.onclick = () => openBrief(i);
        return b;
      }),
    );
    $('coins').textContent = `⭐ ${ctx.info.siaCoins.toLocaleString()}`;
    $('oMode').textContent = '조종: ' + (opt.easy ? '간편' : '정식 (롤·피치)');
    $('oInv').textContent = opt.inv ? '위로 밀면 상승' : '아래로 당기면 상승';
    $('trainBtn').classList.toggle('hot', !opt.trained);
    $('oGfx').textContent = '그래픽: ' + (post ? '높음' : '낮음');
    $('oGfx').classList.toggle('hidden', !canPost);
    $('oDiff').textContent = `난이도: ${DIFF[opt.diff].n} (점수 ×${MUL[opt.diff]})`;
  }
  const set = (f) => () => {
    f();
    save();
    ui();
  };
  $('oMode').onclick = set(() => (opt.easy = !opt.easy));
  $('oInv').onclick = set(() => (opt.inv = !opt.inv));
  $('oGfx').onclick = set(() => {
    opt.gfx = !post;
    buildPost();
    resize();
    fr = 0;
    slow = 0;
  });
  $('oDiff').onclick = set(() => (opt.diff = (opt.diff + 1) % 3));
  $('pauseB').onclick = pause;
  /* 메뉴 · 브리핑 · 멈춤 · 결과 창의 단추 누르는 소리 (전투 중 조종 단추에는 없다) */
  for (const id of ['menu', 'brief', 'panel'])
    $(id).addEventListener('click', (e) => {
      if (!e.target.closest('button')) return;
      snd.init();
      snd.tone(880, 0.05, 0.07, 'sine', 0, 1175);
    });

  /* ---------- 실행 ---------- */
  let last = 0,
    slow = 0,
    fr = 0;
  function draw() {
    if (post) post.render();
    else R.render(scene, cam);
    hud();
  }
  function loop(t) {
    requestAnimationFrame(loop);
    const raw = (t - last) / 1000;
    last = t;
    const dt = min(raw, 0.05);
    const paused = G.mode == 'pause';
    if (!paused) tick(dt);
    snd.music(G.mode == 'play' && ctx.synthMusic());
    if (G.mode != 'play') snd.engine(0, false);
    // 멈춤 화면은 한 장만 (3D 장면을 매 프레임 다시 그리지 않는다)
    if (!paused || dirty) {
      draw();
      dirty = !paused;
    }
    // 느린 기기 재기도 멈춘 동안은 쉰다
    if (!paused && raw < 0.2) {
      slow = lerp(slow, raw, 0.03);
      if (++fr > 60 && slow > 0.027) {
        // 느린 기기: 먼저 후처리를 끄고(직접 '높음'을 고른 사람은 그대로), 그래도 느리면 그리는 크기를 줄인다
        if (post && opt.gfx == null) {
          autoLow = true;
          buildPost();
          resize();
          ui();
          ctx.toast('화면이 느려서 그래픽을 낮췄어요');
        } else if (ratio > 0.5) {
          ratio = max(0.5, ratio * 0.82);
          resize();
        }
        fr = 0;
        slow = 0;
      }
    }
  }
  buildPost();
  resize();
  menu();
  tick(0.016);
  draw();
  // 시험용 (?local=1&test=1): 화면 돌리기를 멈추고 손으로 한 칸씩
  if (ctx.test)
    window.__t = {
      hit,
      train,
      WM,
      tick,
      draw,
      start: (i) => {
        start(i);
        G.run = 'local';
        G.diff = opt.diff;
      },
      menu,
      held,
      once,
      P,
      cam,
      scene,
      get foes() {
        return foes;
      },
      get mis() {
        return mis;
      },
      get G() {
        return G;
      },
      get tgt() {
        return tgt;
      },
      opt,
    };
  else
    requestAnimationFrame((t) => {
      last = t;
      loop(t);
    });

  return { refresh: ui, isMenu: () => G.mode === 'menu' };
}
