// ============================================================================
// O rádio 3D da tela de entrada e do início (no lugar da corrente dos tempos
// de "Elo"). Um radinho de mesa: a janela do dial do ícone em vidro de
// verdade, a agulha procurando estação, o botão de sintonia girando junto,
// a grade do alto-falante, o LED de "no ar" e a antena mandando ondas.
// Tudo nas cores do tema (Configurações > Aparência).
// Pausa quando a aba some e respeita "reduzir movimento".
// ============================================================================

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { reducedMotion } from '../../lib/motion.ts';
import { luminance, mix, shift, themeColor } from '../../lib/theme.ts';

// corpo do rádio
const W = 4.2;
const H = 2.6;
const D = 1.0;
// janela do dial (a pílula do ícone)
const WIN_W = 3.3;
const WIN_H = 0.95;
const WIN_Y = 0.5;
/** curso da agulha, de -SPAN a +SPAN */
const SPAN = WIN_W / 2 - WIN_H * 0.55;
/** onde tem "estação" (fração do curso, -1..1); a 0.38 é a Sintonia */
const STATIONS = [-0.8, -0.46, -0.12, 0.38, 0.72];
const HOME = 0.38;

function stadium(w: number, h: number) {
  const r = h / 2;
  const l = w - h;
  const s = new THREE.Shape();
  s.moveTo(-l / 2, -r);
  s.lineTo(l / 2, -r);
  s.absarc(l / 2, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(-l / 2, r);
  s.absarc(-l / 2, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
  return s;
}

/**
 * `zoom` aproxima a câmera (a tela de entrada tem mais espaço que o início).
 * `station` segura a agulha numa estação; sem ela, o rádio procura sozinho.
 * `interactive` deixa mexer nele: arrastar gira o rádio (e ele volta devagar),
 * a rodinha do mouse gira o botão de sintonia e um clique pula de estação.
 */
export function RadioScene({
  className = '',
  animate = true,
  zoom = 1,
  station = null,
  interactive = false,
}: {
  className?: string;
  animate?: boolean;
  zoom?: number;
  station?: number | null;
  interactive?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const held = useRef(station);
  held.current = station;

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return; // sem WebGL: a tela continua de pé, só sem o rádio
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0.45, 11);

    const radio = new THREE.Group();
    radio.scale.setScalar(0.72); // sobra espaço em cima para a antena e as ondas
    scene.add(radio);
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

    // ----------------------------------------------------------- corpo
    const bodyMat = keep(new THREE.MeshPhysicalMaterial({ roughness: 0.46, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.28 }));
    radio.add(new THREE.Mesh(keep(new RoundedBoxGeometry(W, H, D, 6, 0.3)), bodyMat));

    // ----------------------------------------------------------- janela do dial
    // fundo escuro com a escala: opaco, para o vidro refratar ele
    const scaleCanvas = document.createElement('canvas');
    const scaleTex = keep(new THREE.CanvasTexture(scaleCanvas));
    scaleTex.colorSpace = THREE.SRGBColorSpace;
    scaleTex.anisotropy = 4;
    const scalePlane = new THREE.Mesh(keep(new THREE.PlaneGeometry(WIN_W, WIN_H)), keep(new THREE.MeshBasicMaterial({ map: scaleTex, alphaTest: 0.5, toneMapped: false })));
    scalePlane.position.set(0, WIN_Y, D / 2 + 0.006);
    radio.add(scalePlane);

    const glassGeo = keep(
      new THREE.ExtrudeGeometry(stadium(WIN_W - 0.08, WIN_H - 0.08), {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.07,
        bevelSize: 0.05,
        bevelSegments: 8,
        curveSegments: 48,
      }),
    );
    glassGeo.translate(0, WIN_Y, D / 2 + 0.08); // de z = D/2 + 0.01 a D/2 + 0.27
    const glassMat = keep(
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        roughness: 0.05,
        transmission: 1,
        thickness: 0.3,
        ior: 1.45,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.2,
      }),
    );
    radio.add(new THREE.Mesh(glassGeo, glassMat));

    // o aro claro do ícone
    const rimPts = stadium(WIN_W + 0.04, WIN_H + 0.04)
      .getSpacedPoints(200)
      .slice(0, -1)
      .map((p) => new THREE.Vector3(p.x, p.y + WIN_Y, D / 2 + 0.07));
    const rimMat = keep(new THREE.MeshStandardMaterial({ metalness: 0.6, roughness: 0.3 }));
    radio.add(new THREE.Mesh(keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 220, 0.032, 10, true)), rimMat));

    // a agulha, por cima do vidro (como no ícone)
    const needleMat = keep(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1, emissiveIntensity: 0.8 }));
    const needle = new THREE.Mesh(keep(new RoundedBoxGeometry(0.075, WIN_H + 0.38, 0.07, 3, 0.03)), needleMat);
    needle.position.set(HOME * SPAN, WIN_Y, D / 2 + 0.31);
    radio.add(needle);

    // ----------------------------------------------------------- alto-falante
    const grilleCanvas = document.createElement('canvas');
    const grilleTex = keep(new THREE.CanvasTexture(grilleCanvas));
    grilleTex.colorSpace = THREE.SRGBColorSpace;
    grilleTex.anisotropy = 4;
    const GR_W = 1.8;
    const GR_H = 0.92;
    const grille = new THREE.Mesh(keep(new THREE.PlaneGeometry(GR_W, GR_H)), keep(new THREE.MeshBasicMaterial({ map: grilleTex, alphaTest: 0.5, toneMapped: false })));
    grille.position.set(-1.0, -0.62, D / 2 + 0.004);
    radio.add(grille);

    // ----------------------------------------------------------- botão de sintonia
    const knob = new THREE.Group();
    knob.position.set(1.3, -0.62, D / 2);
    radio.add(knob);
    const metalMat = keep(new THREE.MeshStandardMaterial({ metalness: 0.92, roughness: 0.28 }));
    const knobBase = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.4, 0.43, 0.26, 48)), metalMat);
    knobBase.rotation.x = Math.PI / 2;
    knobBase.position.z = 0.13;
    knob.add(knobBase);
    const ridgeGeo = keep(new THREE.BoxGeometry(0.05, 0.07, 0.24));
    const ridges = new THREE.InstancedMesh(ridgeGeo, metalMat, 36);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * 0.415, Math.sin(a) * 0.415, 0.13), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a), new THREE.Vector3(1, 1, 1));
      ridges.setMatrixAt(i, m4);
    }
    knob.add(ridges);
    const cap = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.34, 0.37, 0.06, 48)), metalMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.29;
    knob.add(cap);
    const marker = new THREE.Mesh(keep(new THREE.BoxGeometry(0.055, 0.17, 0.025)), needleMat);
    marker.position.set(0, 0.2, 0.325);
    knob.add(marker);

    // ----------------------------------------------------------- LED de "no ar"
    const ledMat = keep(new THREE.MeshStandardMaterial({ roughness: 0.2, emissiveIntensity: 1 }));
    const led = new THREE.Mesh(keep(new THREE.SphereGeometry(0.055, 20, 12)), ledMat);
    led.position.set(0.28, -1.0, D / 2 + 0.02);
    radio.add(led);

    // ----------------------------------------------------------- antena
    const antenna = new THREE.Group();
    antenna.position.set(1.55, H / 2 - 0.08, -0.12);
    antenna.rotation.set(-0.12, 0, -0.42);
    radio.add(antenna);
    const hinge = new THREE.Mesh(keep(new THREE.SphereGeometry(0.1, 20, 12)), metalMat);
    antenna.add(hinge);
    let y = 0;
    for (const [r0, r1, len] of [
      [0.05, 0.046, 0.78],
      [0.036, 0.033, 0.72],
      [0.026, 0.024, 0.66],
    ]) {
      const seg = new THREE.Mesh(keep(new THREE.CylinderGeometry(r1, r0, len, 16)), metalMat);
      seg.position.y = y + len / 2;
      antenna.add(seg);
      y += len - 0.04;
    }
    const tip = new THREE.Mesh(keep(new THREE.SphereGeometry(0.065, 20, 12)), metalMat);
    tip.position.y = y + 0.04;
    antenna.add(tip);

    // as ondas saem da ponta da antena
    const WAVES = 4;
    const waveGeo = keep(new THREE.TorusGeometry(1, 0.022, 6, 72, Math.PI * 0.5));
    const waves = Array.from({ length: WAVES }, (_, i) => {
      const mat = keep(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      const w = new THREE.Mesh(waveGeo, mat);
      w.position.y = tip.position.y;
      w.rotation.z = Math.PI / 4; // arco centrado no eixo da antena
      w.userData.alt = i % 2;
      antenna.add(w);
      return w;
    });

    // ----------------------------------------------------------- luzes
    const key = new THREE.DirectionalLight('#ffffff', 1.6);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rimLight = new THREE.DirectionalLight('#ffffff', 2.4);
    rimLight.position.set(-5, -1, -4);
    scene.add(rimLight);
    const fill = new THREE.DirectionalLight('#ffffff', 0.5);
    fill.position.set(4, -3, 2);
    scene.add(fill);

    // ----------------------------------------------------------- tema
    const xOf = (frac: number) => frac * SPAN;
    function drawScale(win: string, major: string, minor: string, dot: string) {
      const cw = 1600;
      const ch = Math.round((cw * WIN_H) / WIN_W);
      scaleCanvas.width = cw;
      scaleCanvas.height = ch;
      const ctx = scaleCanvas.getContext('2d')!;
      const k = cw / WIN_W;
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = win;
      ctx.beginPath();
      ctx.roundRect(3, 3, cw - 6, ch - 6, ch / 2 - 3);
      ctx.fill();
      const mid = ch * 0.52;
      ctx.lineCap = 'round';
      for (let i = 0; i <= 40; i++) {
        const x = cw / 2 + xOf(-1 + i / 20) * k;
        const big = i % 4 === 0;
        ctx.strokeStyle = big ? major : minor;
        ctx.lineWidth = big ? 7 : 4;
        const len = big ? 110 : i % 2 === 0 ? 66 : 38;
        ctx.beginPath();
        ctx.moveTo(x, mid - len / 2);
        ctx.lineTo(x, mid + len / 2);
        ctx.stroke();
        if (big) {
          ctx.fillStyle = minor;
          ctx.font = '600 40px "Martian Mono Variable", ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(String(88 + i / 2), x, mid - 92);
        }
      }
      for (const s of STATIONS) {
        ctx.fillStyle = dot;
        ctx.beginPath();
        ctx.arc(cw / 2 + xOf(s) * k, mid + 96, s === HOME ? 12 : 8, 0, Math.PI * 2);
        ctx.fill();
      }
      scaleTex.needsUpdate = true;
    }
    function drawGrille(panel: string, hole: string) {
      const cw = 720;
      const ch = Math.round((cw * GR_H) / GR_W);
      grilleCanvas.width = cw;
      grilleCanvas.height = ch;
      const ctx = grilleCanvas.getContext('2d')!;
      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = panel;
      ctx.beginPath();
      ctx.roundRect(2, 2, cw - 4, ch - 4, 46);
      ctx.fill();
      ctx.fillStyle = hole;
      const gap = 32;
      for (let y = gap; y < ch - gap / 2; y += gap) {
        const off = (Math.round(y / gap) % 2) * (gap / 2);
        for (let x = gap + off; x < cw - gap / 2; x += gap) {
          ctx.beginPath();
          ctx.arc(x, y, 10, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      grilleTex.needsUpdate = true;
    }

    const brandC = new THREE.Color();
    const liveC = new THREE.Color();
    function paint() {
      const brand = themeColor('--brand', '#8be04e');
      const live = themeColor('--phosphor', '#45d4c8');
      const ink0 = themeColor('--ink-0', '#0a0c0b');
      const ink2 = themeColor('--ink-2', '#151917');
      const ink4 = themeColor('--ink-4', '#252b27');
      const paper1 = themeColor('--paper-1', '#e4ede5');
      const paper3 = themeColor('--paper-3', '#7f897f');
      const dark = luminance(ink2) < 0.25;
      const bodyHex = dark ? shift(ink4, 0.03) : shift(ink2, 0.04);
      bodyMat.color.set(bodyHex);
      rimMat.color.set(dark ? paper1 : mix(paper1, ink2, 0.75));
      metalMat.color.set(dark ? mix(paper1, ink4, 0.35) : mix(paper1, ink2, 0.7));
      brandC.set(brand);
      liveC.set(live);
      needleMat.color.copy(brandC);
      needleMat.emissive.copy(brandC);
      ledMat.color.copy(liveC);
      ledMat.emissive.copy(liveC);
      rimLight.color.set(brand);
      fill.color.set(live);
      for (const w of waves) (w.material as THREE.MeshBasicMaterial).color.copy(w.userData.alt ? liveC : brandC);
      drawScale(dark ? ink0 : shift(paper1, 0.08), dark ? paper1 : ink0, dark ? paper3 : mix(ink0, ink2, 0.3), brand);
      drawGrille(dark ? mix(bodyHex, ink0, 0.45) : shift(bodyHex, -0.08), dark ? ink0 : shift(bodyHex, -0.3));
    }
    paint();

    // ----------------------------------------------------------- tamanho
    const reduce = !animate || reducedMotion();
    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // tela estreita: recua a câmera para o rádio (e a antena) caberem
      camera.position.z = (w / h < 1 ? 14.5 : 11) / zoom;
      camera.updateProjectionMatrix();
    };
    // com movimento reduzido não há laço de animação: redesenha ao mudar de tamanho
    const ro = new ResizeObserver(() => {
      resize();
      if (reduce) still();
    });
    ro.observe(el);
    resize();

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      pointer.tx = Math.max(-1.5, Math.min(1.5, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
      pointer.ty = Math.max(-1.5, Math.min(1.5, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
    };
    window.addEventListener('pointermove', onMove);

    // ----------------------------------------------------------- na mão
    // giro que a pessoa deu (somado à pose de sempre) e a velocidade dele
    const spin = { y: 0, x: 0, vy: 0, vx: 0, grab: false, moved: 0, px: 0, py: 0 };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      spin.grab = true;
      spin.moved = 0;
      spin.px = e.clientX;
      spin.py = e.clientY;
      spin.vy = spin.vx = 0;
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-grabbing');
    };
    const onDrag = (e: PointerEvent) => {
      if (!spin.grab) return;
      const dx = e.clientX - spin.px;
      const dy = e.clientY - spin.py;
      spin.px = e.clientX;
      spin.py = e.clientY;
      spin.moved += Math.abs(dx) + Math.abs(dy);
      spin.vy = dx * 0.011;
      spin.vx = dy * 0.006;
      spin.y += spin.vy;
      spin.x = Math.max(-0.55, Math.min(0.55, spin.x + spin.vx));
      if (reduce) still();
    };
    const onUp = () => {
      if (!spin.grab) return;
      spin.grab = false;
      el.classList.remove('is-grabbing');
      if (spin.moved < 5) hop();
    };
    // rodinha: o botão de sintonia. Perto de uma estação, a agulha "cai" nela.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const step = Math.max(-0.12, Math.min(0.12, (e.deltaY + e.deltaX) * 0.0009));
      let want = Math.max(-1, Math.min(1, target + step));
      const near = STATIONS.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
      if (Math.abs(near - want) < 0.03) want = near;
      tune(want);
    };
    if (interactive) {
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onDrag);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
      el.addEventListener('wheel', onWheel, { passive: false });
    }

    // ----------------------------------------------------------- movimento
    const timer = new THREE.Timer();
    let raf = 0;
    let frac = HOME;
    let target = HOME;
    let nextAt = 3.5;
    let locked = true;
    let flash = 0;
    let wavePower = 1;
    let last = 0;

    const onStation = (f: number) => STATIONS.some((s) => Math.abs(s - f) < 0.001);
    /** a pessoa mexeu no botão: a procura sozinha espera um pouco */
    const tune = (want: number) => {
      target = want;
      locked = false;
      nextAt = timer.getElapsed() + 7;
      if (reduce) {
        frac = want;
        still();
      }
    };
    /** clique: a próxima estação para a direita (da última, volta para a primeira) */
    const hop = () => tune(STATIONS.find((s) => s > target + 0.001) ?? STATIONS[0]);

    const pose = (t: number) => {
      radio.rotation.y = -0.4 + Math.sin(t * 0.2) * 0.12 + pointer.x * 0.22 + spin.y;
      radio.rotation.x = 0.1 + pointer.y * 0.1 + spin.x;
      radio.position.y = -1.0 + Math.sin(t * 0.6) * 0.05;
    };

    const frame = () => {
      timer.update();
      const t = timer.getElapsed();
      const dt = Math.min(0.05, t - last);
      last = t;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      // solto, o giro perde força e o rádio volta de frente (pela volta mais curta)
      if (!spin.grab) {
        spin.y += spin.vy;
        spin.vy *= Math.exp(-dt * 3.2);
        if (Math.abs(spin.vy) < 0.004) {
          const rest = Math.round(spin.y / (Math.PI * 2)) * Math.PI * 2;
          spin.y += (rest - spin.y) * (1 - Math.exp(-dt * 2.2));
        }
        spin.x += (0 - spin.x) * (1 - Math.exp(-dt * 2.6));
      }

      const hold = held.current;
      if (hold !== null) {
        const want = STATIONS[hold % STATIONS.length];
        if (want !== target) locked = false;
        target = want;
        nextAt = t + 2.5;
      }
      // a agulha procura estação: anda, para, "pega" o sinal e fica um tempo
      else if (t > nextAt) {
        const options = STATIONS.filter((s) => s !== target);
        target = options[Math.floor(Math.random() * options.length)];
        nextAt = t + 3.2 + Math.random() * 2.4;
        locked = false;
      }
      frac += (target - frac) * (1 - Math.exp(-dt * (hold !== null ? 7 : 2.4)));
      // só "pega" sinal parando numa estação; entre elas fica o chiado (ondas fracas)
      if (!locked && Math.abs(target - frac) < 0.004 && onStation(target)) {
        locked = true;
        flash = 1;
      }
      flash = Math.max(0, flash - dt * 1.8);
      needle.position.x = xOf(frac);
      knob.rotation.z = -frac * 2.6; // o botão gira junto com a agulha
      needleMat.emissiveIntensity = (locked ? 0.95 : 0.55) + flash * 1.2;
      ledMat.emissiveIntensity = locked ? 0.8 + Math.sin(t * 3) * 0.35 : 0.25;
      wavePower += ((locked ? 1 : 0.18) - wavePower) * (1 - Math.exp(-dt * 3));
      for (let i = 0; i < WAVES; i++) {
        const p = (t * 0.42 + i / WAVES) % 1;
        const w = waves[i];
        w.scale.setScalar(0.22 + p * 1.5);
        (w.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - p, 1.3) * 0.9 * wavePower;
      }
      pose(t);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };

    const still = () => {
      // sem movimento: uma foto do rádio sintonizado, com as ondas no meio do caminho
      for (let i = 0; i < WAVES; i++) {
        const p = (i + 0.5) / WAVES;
        waves[i].scale.setScalar(0.22 + p * 1.5);
        (waves[i].material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - p, 1.6) * 0.75;
      }
      ledMat.emissiveIntensity = 1;
      pose(0);
      renderer.render(scene, camera);
    };

    const onTheme = () => {
      paint();
      if (reduce) still();
    };
    window.addEventListener('sintonia:theme', onTheme);

    if (reduce) still();
    else raf = requestAnimationFrame(frame);

    const onVisibility = () => {
      if (reduce) return;
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('sintonia:theme', onTheme);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onDrag);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      ro.disconnect();
      for (const d of disposables) d.dispose();
      ridges.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [animate, zoom, interactive]);

  return <div ref={host} className={`radio-scene${interactive ? ' is-interactive' : ''} ${className}`} aria-hidden="true" />;
}
