// ============================================================================
// Três elos de corrente entrelaçados — "elo" é literalmente isso.
// Three.js puro: tubo sobre uma curva "estádio" (duas meias-luas + retas),
// metal com reflexo de ambiente, balanço lento e paralaxe com o mouse.
// Pausa quando a aba some e respeita "reduzir movimento".
// ============================================================================

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { shift, themeColor } from '../../lib/theme.ts';

class StadiumCurve extends THREE.Curve<THREE.Vector3> {
  readonly r: number;
  readonly l: number;
  constructor(radius: number, straight: number) {
    super();
    this.r = radius;
    this.l = straight;
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    const { r, l } = this;
    const arc = Math.PI * r;
    const perim = 2 * l + 2 * arc;
    let d = (t % 1) * perim;
    if (d < l) return target.set(-l / 2 + d, -r, 0);
    d -= l;
    if (d < arc) {
      const a = -Math.PI / 2 + d / r;
      return target.set(l / 2 + Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    d -= arc;
    if (d < l) return target.set(l / 2 - d, r, 0);
    d -= l;
    const a = Math.PI / 2 + d / r;
    return target.set(-l / 2 + Math.cos(a) * r, Math.sin(a) * r, 0);
  }
}

export function LinkScene({ className = '', animate = true }: { className?: string; animate?: boolean }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return; // sem WebGL: a tela continua de pé, só sem os elos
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

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0.2, 9.5);

    // Geometria: raio da curva, reta, espessura do arame.
    const R = 0.62;
    const L = 1.15;
    const T = 0.2;
    const pitch = L + 2 * R - 2 * T - 0.04; // passo que faz os elos se tocarem por dentro
    const geo = new THREE.TubeGeometry(new StadiumCurve(R, L), 220, T, 28, true);

    const brass = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#7fd145'),
      metalness: 1,
      roughness: 0.27,
      clearcoat: 0.35,
      clearcoatRoughness: 0.4,
    });
    const steel = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#3f4742'),
      metalness: 1,
      roughness: 0.34,
      clearcoat: 0.2,
    });

    const chain = new THREE.Group();
    const links: THREE.Mesh[] = [];
    for (let i = -1; i <= 1; i++) {
      const mesh = new THREE.Mesh(geo, i === 0 ? brass : steel);
      mesh.position.x = i * pitch;
      mesh.rotation.x = i === 0 ? 0 : Math.PI / 2;
      chain.add(mesh);
      links.push(mesh);
    }
    chain.rotation.set(0.32, -0.5, -0.18);
    scene.add(chain);

    const key = new THREE.DirectionalLight('#eef7ee', 2.2);
    key.position.set(3, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#8be04e', 3.2);
    rim.position.set(-5, -1, -4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight('#45d4c8', 0.5);
    fill.position.set(4, -3, 2);
    scene.add(fill);

    // o elo do meio e as luzes seguem o tema (Configurações > Aparência)
    const paint = () => {
      const brand = themeColor('--brand', '#8be04e');
      brass.color.set(shift(brand, -0.035));
      rim.color.set(brand);
      fill.color.set(themeColor('--phosphor', '#45d4c8'));
    };
    paint();
    window.addEventListener('sintonia:theme', paint);

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Em telas estreitas, recua a câmera para a corrente caber.
      camera.position.z = w / h < 1 ? 12.5 : 9.5;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      pointer.tx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.ty = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove);

    const reduce = !animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = new THREE.Timer();
    let raf = 0;

    const frame = () => {
      timer.update();
      const t = timer.getElapsed();
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      chain.rotation.y = -0.5 + Math.sin(t * 0.18) * 0.35 + pointer.x * 0.25;
      chain.rotation.x = 0.32 + pointer.y * 0.15;
      chain.position.y = Math.sin(t * 0.6) * 0.06;
      // cada elo balança em torno do eixo da corrente, fora de fase
      links[0].rotation.x = Math.PI / 2 + Math.sin(t * 0.7) * 0.22;
      links[1].rotation.x = Math.sin(t * 0.7 + 1.2) * 0.16;
      links[2].rotation.x = Math.PI / 2 + Math.sin(t * 0.7 + 2.4) * 0.22;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };

    if (reduce) renderer.render(scene, camera);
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
      window.removeEventListener('sintonia:theme', paint);
      ro.disconnect();
      geo.dispose();
      brass.dispose();
      steel.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [animate]);

  return <div ref={host} className={`link-scene ${className}`} aria-hidden="true" />;
}
