// ============================================================================
// A cena 3D do site, num canvas fixo atrás da página inteira.
//
//  - o dial: a janela do ícone da Sintonia feita de vidro de verdade
//    (transmissão + refração), com a escala lá dentro e a agulha verde por
//    cima, igual ao ícone. Ele rola junto com a primeira dobra.
//  - a palavra "sintonia" gigante no fundo, vista através do vidro. Fora de
//    estação ela chia: treme, racha em RGB e pega estática.
//  - o chão: cristas de onda de voz em perspectiva. Sobe quando alguém fala
//    (os amigos da call, a rádio, o seu microfone).
//
// Tudo em sRGB nos shaders próprios, convertido para linear só no fim, para
// as cores baterem com as do app (tokens.css).
// ============================================================================

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FMAX, FMIN, STATIONS } from './stations.ts';

const srgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

const INK0 = '#0a0c0b';
const INK1 = '#141815';
const PAPER = '#e4ede5';
const BRAND = '#8be04e';

// proporção da janela do dial (largura / altura), a mesma do ícone
const DIAL_RATIO = 2.5;
// trecho da janela onde a escala de frequência cabe (unidades do dial, altura 1)
const SPAN = DIAL_RATIO / 2 - 0.45;
const freqX = (f: number) => -SPAN + ((f - FMIN) / (FMAX - FMIN)) * SPAN * 2;

const CHUNK = /* glsl */ `
  uniform vec2 uView;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
  // vinheta e grão em coordenada de tela: fundo e chão escurecem igual
  vec3 finish(vec3 c, float t, float extraGrain) {
    vec2 s = gl_FragCoord.xy / uView;
    vec2 q = (s - 0.5) * vec2(uView.x / uView.y, 1.0);
    c *= mix(1.0, 0.62, smoothstep(0.35, 1.25, length(q)));
    float n = hash(floor(gl_FragCoord.xy) + fract(t * 7.31) * 91.7);
    c += (n - 0.5) * (0.028 + extraGrain);
    return c;
  }
`;

export interface SceneApi {
  /** agulha + quanto está fora de estação (0 = sintonizado, 1 = só chiado) */
  setTune(freq: number, detune: number): void;
  /** energia de voz/música, 0..1 */
  setLevel(level: number): void;
  setAccent(hex: string): void;
  setScroll(y: number): void;
  setPointer(x: number, y: number): void;
  flash(): void;
  /** onde a escala de frequência do dial aparece na tela, com a página no topo (px) */
  tunerRect(): { left: number; top: number; width: number; height: number };
  onLayout(cb: () => void): void;
}

export function createScene(canvas: HTMLCanvasElement, reduced: boolean): SceneApi | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(INK0, 1);
  const r = renderer as unknown as { transmissionResolutionScale?: number };
  if ('transmissionResolutionScale' in r) r.transmissionResolutionScale = 0.66;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  camera.position.set(0, 0, 10);
  scene.add(camera);

  const key = new THREE.DirectionalLight('#ffffff', 1.4);
  key.position.set(-3, 5, 6);
  scene.add(key);

  const view = new THREE.Vector2(1, 1);
  const accent = srgb(BRAND);
  const accentTarget = srgb(BRAND);

  // ------------------------------------------------------------------ fundo
  const BACK_D = 13; // distância do fundo até a câmera
  const wordTex = new THREE.CanvasTexture(document.createElement('canvas'));
  wordTex.colorSpace = THREE.NoColorSpace;
  wordTex.anisotropy = 4;
  let wordAspect = 4.6;

  const backMat = new THREE.ShaderMaterial({
    uniforms: {
      uView: { value: view },
      uTime: { value: 0 },
      uDetune: { value: 0 },
      uWord: { value: wordTex },
      uWordRect: { value: new THREE.Vector4(0.5, 0.56, 0.9, 0.2) },
      uWordAlpha: { value: 1 },
      uInk0: { value: srgb(INK0) },
      uInk1: { value: srgb(INK1) },
      uPaper: { value: srgb(PAPER) },
      uAccent: { value: accent },
      uGlowY: { value: 0.56 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      ${CHUNK}
      uniform float uTime, uDetune, uWordAlpha, uGlowY;
      uniform sampler2D uWord;
      uniform vec4 uWordRect;
      uniform vec3 uInk0, uInk1, uPaper, uAccent;
      varying vec2 vUv;
      void main() {
        float aspect = uView.x / uView.y;
        vec3 c = mix(uInk0, uInk1, smoothstep(0.45, 1.0, vUv.y));
        // brilho baixo e largo atrás do dial, na cor da seção
        vec2 g = (vUv - vec2(0.5, uGlowY)) * vec2(aspect, 1.0);
        c += uAccent * 0.07 * exp(-dot(g, g) * 2.2);

        // a palavra
        vec2 w = (vUv - (uWordRect.xy - uWordRect.zw * 0.5)) / uWordRect.zw;
        if (uWordAlpha > 0.002 && w.y > -0.3 && w.y < 1.3) {
          float band = floor(w.y * 22.0);
          float tick = floor(uTime * 15.0);
          float jit = (hash(vec2(band, tick)) - 0.5) * 0.10 * uDetune * uDetune;
          float wav = sin(w.y * 38.0 + uTime * 11.0) * 0.010 * uDetune;
          vec2 p = vec2(w.x + jit + wav, w.y);
          float split = 0.016 * uDetune;
          float a = texture2D(uWord, p).a;
          float ar = texture2D(uWord, p + vec2(split, 0.003 * uDetune)).a;
          float ab = texture2D(uWord, p - vec2(split, 0.0)).a;
          vec3 ink = vec3(uPaper.r * ar, uPaper.g * a, uPaper.b * ab);
          float fade = uWordAlpha * (1.0 - 0.45 * uDetune);
          // chiado por cima das letras quando fora de estação
          float snow = hash(floor(gl_FragCoord.xy * 0.5) + floor(uTime * 24.0) * 13.0);
          ink = mix(ink, vec3(snow) * max(a, max(ar, ab)), 0.55 * uDetune);
          c = mix(c, ink, clamp(max(a, max(ar, ab)), 0.0, 1.0) * fade);
        }
        // faixa de estática rolando (só fora de estação)
        float roll = exp(-pow((fract(vUv.y * 1.3 - uTime * 0.45) - 0.5) * 26.0, 2.0));
        c += vec3(0.05) * roll * uDetune * uWordAlpha;
        c = finish(c, uTime, 0.10 * uDetune * uWordAlpha);
        gl_FragColor = vec4(toLinear(c), 1.0);
        #include <colorspace_fragment>
      }
    `,
    depthWrite: false,
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backMat);
  back.position.z = -BACK_D;
  back.renderOrder = -10;
  camera.add(back);

  function drawWord() {
    const c = wordTex.image as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const size = 340;
    const setFont = () => {
      ctx.font = `800 ${size}px "Archivo Variable", "Archivo", system-ui, sans-serif`;
      const x = ctx as CanvasRenderingContext2D & { fontStretch?: string; letterSpacing?: string };
      if ('fontStretch' in x) x.fontStretch = 'expanded';
      if ('letterSpacing' in x) x.letterSpacing = `${-0.035 * size}px`;
    };
    setFont();
    const m = ctx.measureText('sintonia');
    const asc = m.actualBoundingBoxAscent || size * 0.74;
    const desc = m.actualBoundingBoxDescent || size * 0.02;
    const pad = 40;
    c.width = Math.ceil(m.width + pad * 2);
    c.height = Math.ceil(asc + desc + pad * 2);
    setFont(); // mudar o tamanho do canvas zera o contexto
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('sintonia', pad, pad + asc);
    wordAspect = c.width / c.height;
    wordTex.needsUpdate = true;
    layout();
  }

  // ------------------------------------------------------------------ dial
  const dial = new THREE.Group();
  scene.add(dial);

  const stadium = (h: number, l: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(-l / 2, -h);
    sh.lineTo(l / 2, -h);
    sh.absarc(l / 2, 0, h, -Math.PI / 2, Math.PI / 2, false);
    sh.lineTo(-l / 2, h);
    sh.absarc(-l / 2, 0, h, Math.PI / 2, (Math.PI * 3) / 2, false);
    return sh;
  };
  const shape = stadium(0.5, DIAL_RATIO - 1);
  const glassGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.085,
    bevelSegments: 10,
    curveSegments: 64,
  });
  glassGeo.translate(0, 0, -0.17);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    metalness: 0,
    roughness: 0.05,
    transmission: 1,
    thickness: 0.7,
    ior: 1.48,
    attenuationColor: new THREE.Color('#a9e07a'),
    attenuationDistance: 1.6,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    specularIntensity: 1,
    envMapIntensity: 1.15,
  });
  const gm = glassMat as unknown as { dispersion?: number };
  if ('dispersion' in gm) gm.dispersion = 0.25;
  const glass = new THREE.Mesh(glassGeo, glassMat);
  dial.add(glass);

  // o aro claro do ícone, em volta do vidro
  const rimPts = stadium(0.615, DIAL_RATIO - 1)
    .getSpacedPoints(240)
    .slice(0, -1)
    .map((p) => new THREE.Vector3(p.x, p.y, 0));
  const rimGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 260, 0.03, 12, true);
  const rim = new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({ color: PAPER, metalness: 0.55, roughness: 0.28 }));
  dial.add(rim);

  // a escala, impressa na face da frente do vidro (nítida; a palavra
  // atrás é que aparece refratada)
  const scaleCanvas = document.createElement('canvas');
  const scaleTex = new THREE.CanvasTexture(scaleCanvas);
  scaleTex.colorSpace = THREE.SRGBColorSpace;
  scaleTex.anisotropy = 4;
  const scalePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(DIAL_RATIO, 1),
    new THREE.MeshBasicMaterial({ map: scaleTex, alphaTest: 0.5, toneMapped: false }),
  );
  scalePlane.position.z = 0.302;
  dial.add(scalePlane);

  function drawScale() {
    const W = 2000;
    const H = W / DIAL_RATIO;
    scaleCanvas.width = W;
    scaleCanvas.height = H;
    const ctx = scaleCanvas.getContext('2d');
    if (!ctx) return;
    const k = W / DIAL_RATIO; // px por unidade do dial
    ctx.clearRect(0, 0, W, H);
    // A janela é transparente: a palavra aparece através do vidro. Cada risco
    // e número ganha um contorno escuro para continuar legível em cima dela.
    const X = (f: number) => W / 2 + freqX(f) * k;
    const mid = H * 0.52;
    const HALO = '#070908';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const ticks: { x: number; len: number; major: boolean }[] = [];
    for (let f = 88; f <= 108.001; f += 0.5) {
      const major = Math.abs(f % 2) < 0.01;
      const half = Math.abs(f % 1) < 0.01;
      ticks.push({ x: X(f), len: major ? 120 : half ? 70 : 40, major });
    }
    const line = (x: number, len: number) => {
      ctx.beginPath();
      ctx.moveTo(x, mid - len / 2);
      ctx.lineTo(x, mid + len / 2);
      ctx.stroke();
    };
    ctx.strokeStyle = HALO;
    for (const t of ticks) {
      ctx.lineWidth = (t.major ? 7 : 4) + 12;
      line(t.x, t.len);
    }
    for (const t of ticks) {
      ctx.strokeStyle = t.major ? '#e4ede5' : '#9aa49b';
      ctx.lineWidth = t.major ? 7 : 4;
      line(t.x, t.len);
    }
    ctx.font = '600 46px "Martian Mono Variable", "Martian Mono", ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (let f = 88; f <= 108.001; f += 2) {
      ctx.lineWidth = 12;
      ctx.strokeStyle = HALO;
      ctx.strokeText(String(f), X(f), mid - 100);
      ctx.fillStyle = '#e4ede5';
      ctx.fillText(String(f), X(f), mid - 100);
    }
    // as estações: pontinhos verdes embaixo da escala
    for (const s of STATIONS) {
      const r = s.main ? 14 : 10;
      ctx.fillStyle = HALO;
      ctx.beginPath();
      ctx.arc(X(s.f), mid + 105, r + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = s.main ? BRAND : '#6fb23f';
      ctx.beginPath();
      ctx.arc(X(s.f), mid + 105, r, 0, Math.PI * 2);
      ctx.fill();
    }
    scaleTex.needsUpdate = true;
  }

  // a agulha, na frente do vidro (como no ícone, ela passa por cima do aro)
  const needleMat = new THREE.MeshStandardMaterial({
    color: BRAND,
    emissive: new THREE.Color(BRAND),
    emissiveIntensity: 0.85,
    roughness: 0.3,
    metalness: 0.1,
  });
  const needle = new THREE.Mesh(new RoundedBoxGeometry(0.085, 1.62, 0.085, 4, 0.04), needleMat);
  needle.position.z = 0.38;
  dial.add(needle);

  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: accent }, uPower: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uPower; varying vec2 vUv;
      void main(){
        vec2 d = (vUv - 0.5) * vec2(3.2, 1.25);
        float a = exp(-dot(d, d) * 5.0) * 0.5 * uPower;
        gl_FragColor = vec4(pow(uColor, vec3(2.2)) * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 2.1), glowMat);
  glow.position.z = 0.34;
  dial.add(glow);

  // ------------------------------------------------------------------ chão
  const RIDGES = 30;
  const PTS = 180;
  const X0 = -18;
  const X1 = 18;
  const Z_NEAR = 1.5;
  const Z_FAR = -15;
  const floor = new THREE.Group();
  scene.add(floor);

  const ridgeUniforms = {
    uView: { value: view },
    uTime: { value: 0 },
    uAmp: { value: 0.3 },
    uInk0: { value: srgb(INK0) },
    uLine: { value: srgb('#7f897f') },
    uAccent: { value: accent },
  };
  const RIDGE_VS = /* glsl */ `
    attribute float aTop;
    attribute float aSeed;
    uniform float uTime, uAmp;
    varying float vH;
    varying float vFar;
    float ridge(float x, float s) {
      float env = exp(-x * x * 0.075);
      float w = sin(x * 1.25 + uTime * 0.85 + s * 6.1) * 0.5
              + sin(x * 2.7 - uTime * 1.35 + s * 2.3) * 0.3
              + sin(x * 5.9 + uTime * 2.1 + s * 9.7) * 0.2;
      float b = 0.5 + 0.5 * w;
      return env * b * b * b * uAmp + 0.035 * sin(x * 0.6 + s * 4.0 + uTime * 0.25);
    }
    void main() {
      vec3 p = position;
      float h = ridge(p.x, aSeed);
      p.y = aTop * h - (1.0 - aTop) * 0.8;
      vH = h;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vFar = smoothstep(9.0, 26.0, -mv.z);
      gl_Position = projectionMatrix * mv;
    }
  `;
  // corpo de cada crista: opaco, na cor do fundo, esconde as de trás
  const fillMat = new THREE.ShaderMaterial({
    uniforms: ridgeUniforms,
    vertexShader: RIDGE_VS,
    fragmentShader: /* glsl */ `
      ${CHUNK}
      uniform float uTime; uniform vec3 uInk0;
      void main(){ gl_FragColor = vec4(toLinear(finish(uInk0, uTime, 0.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const lineMat = new THREE.ShaderMaterial({
    uniforms: ridgeUniforms,
    vertexShader: RIDGE_VS,
    fragmentShader: /* glsl */ `
      ${CHUNK}
      uniform float uTime; uniform vec3 uInk0, uLine, uAccent;
      varying float vH; varying float vFar;
      void main(){
        vec3 c = mix(uLine * 0.55, uAccent, smoothstep(0.12, 0.75, vH));
        c = mix(c, uInk0, vFar * 0.85);
        gl_FragColor = vec4(toLinear(finish(c, uTime, 0.0)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  {
    const fillPos: number[] = [];
    const fillTop: number[] = [];
    const fillSeed: number[] = [];
    const fillIdx: number[] = [];
    const linePos: number[] = [];
    const lineSeed: number[] = [];
    const lineTop: number[] = [];
    for (let r = 0; r < RIDGES; r++) {
      const z = Z_NEAR + ((Z_FAR - Z_NEAR) * r) / (RIDGES - 1);
      const seed = ((r * 0.6180339) % 1) * 10;
      const base = fillPos.length / 3;
      for (let i = 0; i < PTS; i++) {
        const x = X0 + ((X1 - X0) * i) / (PTS - 1);
        fillPos.push(x, 0, z, x, 0, z);
        fillTop.push(1, 0);
        fillSeed.push(seed, seed);
        if (i < PTS - 1) {
          const a = base + i * 2;
          fillIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          const x2 = X0 + ((X1 - X0) * (i + 1)) / (PTS - 1);
          linePos.push(x, 0, z, x2, 0, z);
          lineSeed.push(seed, seed);
          lineTop.push(1, 1);
        }
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fillPos, 3));
    fg.setAttribute('aTop', new THREE.Float32BufferAttribute(fillTop, 1));
    fg.setAttribute('aSeed', new THREE.Float32BufferAttribute(fillSeed, 1));
    fg.setIndex(fillIdx);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    lg.setAttribute('aTop', new THREE.Float32BufferAttribute(lineTop, 1));
    lg.setAttribute('aSeed', new THREE.Float32BufferAttribute(lineSeed, 1));
    const fills = new THREE.Mesh(fg, fillMat);
    const lines = new THREE.LineSegments(lg, lineMat);
    fills.frustumCulled = false;
    lines.frustumCulled = false;
    floor.add(fills, lines);
  }

  // ------------------------------------------------------------------ layout
  const st = {
    scroll: 0,
    freq: 103.6,
    detune: 0,
    detuneShown: 0,
    level: 0,
    amp: 0.3,
    px: 0,
    py: 0,
    rx: 0,
    ry: 0,
    flash: 0,
    dialScale: 1,
    dialY: 0,
    // a agulha fica um pouco à frente da escala: sem compensar a
    // perspectiva, ela "erra" o número da escala nas pontas
    needleK: 1,
    wordFrac: 0.9,
    centerFrac: 0.44,
    // no celular o dial cobriria a palavra inteira: ela sobe para cima dele
    wordTop: 0.44,
  };
  const layoutCbs: (() => void)[] = [];
  let dirty = true;

  function visAt(dist: number) {
    const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return { h, w: h * camera.aspect };
  }

  // O tamanho é o do quadro, que no celular vale a tela com a barra do navegador
  // recolhida (100lvh): assim o dial não pula quando ela some ou volta na rolagem.
  const size = () => ({ W: canvas.clientWidth || window.innerWidth, H: canvas.clientHeight || window.innerHeight });
  let laid = '';
  function relayout() {
    const { W, H } = size();
    if (laid !== `${W}x${H}`) layout();
  }

  function layout() {
    const { W, H } = size();
    laid = `${W}x${H}`;
    renderer.setSize(W, H, false);
    view.set(W * renderer.getPixelRatio(), H * renderer.getPixelRatio());
    camera.aspect = W / H;
    camera.updateProjectionMatrix();

    const b = visAt(BACK_D);
    back.scale.set(b.w, b.h, 1);

    const v = visAt(10);
    const portrait = W / H < 0.9;
    const dialW = portrait ? v.w * 0.86 : Math.min(v.w * 0.5, 5.4);
    st.dialScale = dialW / DIAL_RATIO;
    st.needleK = (10 - 0.38 * st.dialScale) / (10 - 0.302 * st.dialScale);
    dial.scale.setScalar(st.dialScale);

    // a palavra: um pouco mais larga que o dial, sem passar da tela
    const dialFrac = dialW / v.w;
    st.wordFrac = Math.min(0.94, portrait ? 0.92 : dialFrac * 1.72);
    const wh = (st.wordFrac / wordAspect) * camera.aspect;
    // altura da janela do dial + agulha, em fração da tela
    const dialHalf = ((0.81 * dialW) / DIAL_RATIO / v.h);
    // em pé, o conjunto encosta no topo: sobra tela para o botão logo abaixo
    st.centerFrac = portrait ? 92 / H + wh + 0.02 + dialHalf : 0.43;
    st.dialY = (0.5 - st.centerFrac) * v.h;
    st.wordTop = portrait ? st.centerFrac - dialHalf - wh / 2 - 0.02 : st.centerFrac;
    backMat.uniforms.uWordRect.value.set(0.5, 1 - st.wordTop, st.wordFrac, wh);
    applyScroll();
    dirty = true;
    for (const cb of layoutCbs) cb();
  }

  function applyScroll() {
    const { H } = size();
    const v = visAt(10);
    const hp = st.scroll / H;
    dial.position.y = st.dialY + (st.scroll / H) * v.h;
    dial.visible = hp < 1.35;
    const rect = backMat.uniforms.uWordRect.value as THREE.Vector4;
    rect.y = 1 - st.wordTop + hp;
    backMat.uniforms.uGlowY.value = 1 - st.centerFrac + hp * 0.6;
    backMat.uniforms.uWordAlpha.value = 1 - THREE.MathUtils.smoothstep(hp, 0.7, 1.2);
    const lower = THREE.MathUtils.smoothstep(hp, 0.25, 1.05);
    floor.position.y = THREE.MathUtils.lerp(-2.35, -1.25, lower);
    camera.rotation.x = -0.085 * lower;
    dirty = true;
  }

  // ------------------------------------------------------------------ loop
  let t = 0;
  let last = performance.now();
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    if (!reduced) t += dt;

    // a agulha corre atrás do valor (dá a sensação de botão físico)
    const nx = freqX(st.freq) * st.needleK;
    needle.position.x += (nx - needle.position.x) * k(reduced ? 60 : 18);
    glow.position.x = needle.position.x;
    st.detuneShown += (st.detune - st.detuneShown) * k(14);
    st.flash = Math.max(0, st.flash - dt * 2.2);
    backMat.uniforms.uDetune.value = st.detuneShown;
    glowMat.uniforms.uPower.value = 1.15 - st.detuneShown * 0.8 + st.flash * 1.4;
    needleMat.emissiveIntensity = 0.55 + (1 - st.detuneShown) * 0.45 + st.flash * 0.8;

    // nível de voz: sobe rápido, desce devagar
    const target = 0.26 + st.level * 1.5;
    st.amp += (target - st.amp) * k(target > st.amp ? 12 : 2.5);
    ridgeUniforms.uAmp.value = st.amp;

    accent.lerp(accentTarget, k(3));

    // parallax do dial com o mouse + flutuação leve
    st.rx += (st.py * -0.1 - st.rx) * k(4);
    st.ry += (st.px * 0.16 - st.ry) * k(4);
    dial.rotation.x = st.rx + (reduced ? 0 : Math.sin(t * 0.55) * 0.025);
    dial.rotation.y = st.ry + (reduced ? 0 : Math.sin(t * 0.37) * 0.03);

    backMat.uniforms.uTime.value = t;
    ridgeUniforms.uTime.value = t;

    const moving =
      !reduced ||
      Math.abs(nx - needle.position.x) > 1e-4 ||
      Math.abs(st.detune - st.detuneShown) > 1e-3 ||
      Math.abs(target - st.amp) > 1e-3 ||
      st.flash > 0;
    if (moving || dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
  }

  window.addEventListener('resize', relayout);
  drawScale();
  drawWord();
  Promise.all([
    document.fonts.load('800 100px "Archivo Variable"'),
    document.fonts.load('500 40px "Martian Mono Variable"'),
  ])
    .catch(() => {})
    .then(() => {
      drawScale();
      drawWord();
    });
  layout();
  requestAnimationFrame(frame);

  const project = new THREE.Vector3();
  return {
    setTune(freq, detune) {
      st.freq = freq;
      st.detune = detune;
      dirty = true;
    },
    setLevel(level) {
      st.level = Math.max(0, Math.min(1, level));
    },
    setAccent(hex) {
      accentTarget.copy(srgb(hex));
      dirty = true;
    },
    setScroll(y) {
      st.scroll = y;
      applyScroll();
    },
    setPointer(x, y) {
      st.px = x;
      st.py = y;
    },
    flash() {
      st.flash = 1;
    },
    tunerRect() {
      // projeta as pontas da escala com a página no topo, sem inclinação
      const { W, H } = size();
      const toScreen = (x: number, y: number) => {
        project.set(x * st.dialScale, st.dialY + y * st.dialScale, needle.position.z * st.dialScale).project(camera);
        return { x: ((project.x + 1) / 2) * W, y: ((1 - project.y) / 2) * H };
      };
      const saved = camera.rotation.x;
      camera.rotation.x = 0;
      camera.updateMatrixWorld();
      const a = toScreen(freqX(FMIN) * st.needleK, 0.5);
      const b = toScreen(freqX(FMAX) * st.needleK, -0.5);
      camera.rotation.x = saved;
      camera.updateMatrixWorld();
      return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
    },
    onLayout(cb) {
      layoutCbs.push(cb);
    },
  };
}
