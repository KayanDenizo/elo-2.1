import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/martian-mono/wdth.css';
import '../../src/styles/tokens.css';
import './site.css';

import { setStatic, sound, stationSound } from './audio.ts';
import { mountCall } from './call.ts';
import { crew, startScript, watchVisitor } from './crew.ts';
import { mountDock } from './dock.ts';
import { initDownloads } from './download.ts';
import { mountRadio } from './radio.ts';
import { latestRelease, mountReleases, releaseDay, releaseOf } from './releases.ts';
import { createScene } from './scene.ts';
import { detuneFor, FMAX, FMIN, MAIN, nearest, type Station } from './stations.ts';

declare const __SITE_SERVER__: string;

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
const root = document.documentElement;

const scene = createScene($<HTMLCanvasElement>('#scene'), reduced);
if (!scene) root.classList.add('no-webgl');

// ===================================================================== dial
const tuner = $('#tuner');
const input = $<HTMLInputElement>('#tunerInput');
const tag = $('#needleTag');
const roFreq = $('#roFreq');
const roStation = $('#roStation');
const roLine = $('#roLine');
const readout = $('#readout');
const live = $('#live');

let freq = MAIN.f;
let locked: Station | null = MAIN;
let touched = false;
let hunts = 0;

function showStation(s: Station | null, dist: number) {
  readout.classList.toggle('is-noise', !s);
  readout.style.setProperty('--signal', String(Math.max(0, 1 - dist / 0.6)));
  if (!s) {
    roStation.textContent = 'chiado';
    roLine.textContent = 'Procurando estação… os pontinhos verdes da escala marcam onde tem alguma coisa.';
    return;
  }
  roStation.textContent = s.name;
  roLine.innerHTML = '';
  if (s.on) {
    const on = document.createElement('span');
    on.className = 'readout-on';
    on.textContent = s.on;
    roLine.append(on, ' ');
  }
  roLine.append(s.line);
}

function tune(f: number, fromUser: boolean) {
  freq = f;
  const { station, dist } = nearest(f);
  const det = detuneFor(dist);
  scene?.setTune(f, det);
  setStatic(det);
  roFreq.textContent = f.toFixed(1);
  const on = det < 0.35 ? station : null;
  if (on !== locked) {
    locked = on;
    showStation(on, dist);
    if (on) {
      stationSound(on.sound);
      scene?.flash();
      live.textContent = `${on.f.toFixed(1)} FM, ${on.name}. ${on.line}`;
      if (fromUser && !on.main) {
        hunts++;
        if (hunts === 4) crew.react('hunt', 'teo', 'Tá procurando a rádio do vizinho? Tem mais uma lá no 106.');
      }
    }
  } else if (!on) {
    readout.style.setProperty('--signal', String(Math.max(0, 1 - dist / 0.6)));
  }
  input.setAttribute('aria-valuetext', `${f.toFixed(1)} FM${on ? `, ${on.name}` : ', chiado'}`);
  placeTag();
}

input.addEventListener('input', () => {
  if (!touched) {
    touched = true;
    tag.classList.add('is-gone');
  }
  tune(Number(input.value), true);
});
// soltou perto de uma estação: a agulha "cai" nela, como um rádio com trava
input.addEventListener('change', () => {
  const { station, dist } = nearest(Number(input.value));
  if (dist < 0.45 && dist > 0.001) {
    input.value = String(station.f);
    tune(station.f, true);
  }
});

let tunerBox = { left: 0, top: 0, width: 0, height: 0 };
function placeTuner() {
  if (!scene) return;
  tunerBox = scene.tunerRect();
  Object.assign(tuner.style, {
    left: `${tunerBox.left}px`,
    top: `${tunerBox.top}px`,
    width: `${tunerBox.width}px`,
    height: `${tunerBox.height}px`,
  });
  // a agulha passa ~31% da altura da janela para baixo; a etiqueta e o
  // resto da primeira dobra começam depois dela
  const needleBottom = tunerBox.top + tunerBox.height * 1.31;
  $('#inicio').style.setProperty('--foot-top', `${Math.round(needleBottom + 84)}px`);
  placeTag();
}
function placeTag() {
  if (!scene) return;
  const x = tunerBox.left + ((freq - FMIN) / (FMAX - FMIN)) * tunerBox.width;
  tag.style.transform = `translate(${x.toFixed(1)}px, ${(tunerBox.top + tunerBox.height * 1.31 + 6).toFixed(1)}px)`;
}
scene?.onLayout(placeTuner);
placeTuner();

// abertura: a agulha varre a escala e cai na Sintonia
if (scene && !reduced) {
  const from = 88.2;
  const t0 = performance.now() + 500;
  const dur = 2300;
  const sweep = (now: number) => {
    if (touched) return;
    const k = Math.min(1, Math.max(0, (now - t0) / dur));
    const e = 1 - Math.pow(1 - k, 3);
    const f = from + (MAIN.f - from) * e;
    input.value = f.toFixed(1);
    tune(f, false);
    if (k < 1) requestAnimationFrame(sweep);
    else tag.classList.add('is-in');
  };
  tune(from, false);
  requestAnimationFrame(sweep);
} else {
  tune(MAIN.f, false);
  tag.classList.add('is-in');
}

// ===================================================================== som
const soundBtn = $<HTMLButtonElement>('#soundToggle');
soundBtn.addEventListener('click', () => sound.set(!sound.on));
sound.subscribe((on) => {
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.querySelector('use')!.setAttribute('href', on ? '#i-sound' : '#i-sound-off');
  soundBtn.title = on ? 'Desligar o som da página' : 'Ligar o som da página';
  setStatic(on ? detuneFor(nearest(freq).dist) : 0);
  if (on && locked) stationSound(locked.sound);
});

// ===================================================================== seções
const levels = { call: 0, radio: 0 };
mountCall($('#stage'), (lv) => (levels.call = lv));
mountRadio($('#radio'), (lv) => (levels.radio = lv));
for (const el of document.querySelectorAll('.js-version')) el.textContent = `Versão ${latestRelease.version}`;
const fine = document.querySelector('.fineprint.mouse');
if (fine) fine.lastChild!.textContent = `, de ${releaseDay(latestRelease.at)}.`;
mountReleases($('#log'));
mountDock($('#dock'), $('#call'));
// no celular, a versão que roda ali mesmo vem primeiro (a primeira dobra já sai certa pelo CSS)
if (touch) {
  const web = $<HTMLAnchorElement>('#presetWeb');
  web.removeAttribute('target');
  web.parentElement!.prepend(web);
  web.parentElement!.querySelectorAll('.preset').forEach((p, i) => {
    p.classList.toggle('is-main', i === 0);
    p.querySelector('.preset-key')!.textContent = String(i + 1);
  });
}
initDownloads((published) => {
  // servido pela Fly: vale a versão que dá para baixar, não a mais nova escrita
  const r = releaseOf(published);
  for (const el of document.querySelectorAll('.js-version')) el.textContent = `Versão ${published}`;
  if (r && fine) fine.lastChild!.textContent = `, de ${releaseDay(r.at)}.`;
  if (published !== latestRelease.version) mountReleases($('#log'), published);
});
startScript();

// Quem já entrou pela versão web (mesmo endereço, mesmo localStorage): o
// botão do topo vira atalho para o app em vez de "Baixar".
try {
  const s = JSON.parse(localStorage.getItem('elo:session') || 'null') as { token?: string } | null;
  if (s?.token && location.origin === new URL(__SITE_SERVER__).origin) {
    for (const top of document.querySelectorAll<HTMLAnchorElement>('.top-actions .btn')) {
      top.textContent = 'Abrir a Sintonia';
      top.href = '/app/';
    }
  }
} catch {
  /* localStorage bloqueado: fica o "Baixar" */
}
watchVisitor();


// ===================================================================== rolagem: cor da seção, agulha do topo
const sections = ['inicio', 'call', 'radio', 'novidades', 'baixar'].map((id) => $(`#${id}`));
const ACCENTS = ['#8be04e', '#45d4c8', '#ffb020', '#b5beb6', '#8be04e'];
const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.band-dial a')];
const navNeedle = $('.band-needle');
let current = -1;

function onScroll() {
  const y = window.scrollY;
  scene?.setScroll(y);
  const mid = y + window.innerHeight * 0.42;
  let i = 0;
  for (let k = 0; k < sections.length; k++) if (sections[k].offsetTop <= mid) i = k;
  if (i !== current) {
    current = i;
    scene?.setAccent(ACCENTS[i]);
    navLinks.forEach((a, k) => (k === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  }
  // agulha do topo: anda entre os rótulos conforme a rolagem
  const a = sections[i];
  const b = sections[i + 1];
  const span = b ? b.offsetTop - a.offsetTop : 1;
  const k = b ? Math.max(0, Math.min(1, (mid - a.offsetTop) / span)) : 0;
  const la = navLinks[i];
  const lb = navLinks[i + 1] ?? la;
  const xa = la.offsetLeft + la.offsetWidth / 2;
  const xb = lb.offsetLeft + lb.offsetWidth / 2;
  navNeedle.style.transform = `translateX(${(xa + (xb - xa) * k).toFixed(1)}px)`;
  root.classList.toggle('is-scrolled', y > 8);
}
let ticking = false;
window.addEventListener(
  'scroll',
  () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      onScroll();
    });
  },
  { passive: true },
);
window.addEventListener('resize', onScroll);
document.fonts?.ready.then(onScroll);
onScroll();

// fim da página sem ter baixado
new IntersectionObserver((es) => {
  if (es[0].isIntersecting && !root.classList.contains('did-download')) crew.react('footer', 'bia', `Chegou no fim e ainda não ${touch ? 'entrou' : 'baixou'}? Tô vendo, hein.`);
}).observe($('.foot'));

// ===================================================================== mouse → paralaxe do dial
window.addEventListener(
  'pointermove',
  (e) => scene?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1),
  { passive: true },
);

// ===================================================================== voz → chão 3D
function levelLoop() {
  requestAnimationFrame(levelLoop);
  scene?.setLevel(Math.max(levels.call, levels.radio));
}
requestAnimationFrame(levelLoop);

// ===================================================================== para quem abre o console
console.log(
  '%csintonia%c\nTá fuçando? Por dentro é Electron + React no app, Node + Hono + SQLite no servidor,\ne a voz vai direto entre os PCs por WebRTC. Este site é Vite + three.js, sem framework.\nAperta M em qualquer lugar pra mutar.',
  'font: 800 22px Archivo Variable, sans-serif; color: #8be04e',
  'font: 12px Martian Mono Variable, monospace; color: #b5beb6',
);
