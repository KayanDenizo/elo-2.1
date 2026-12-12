// ============================================================================
// A sala de voz de mentira: o Téo transmitindo um Breakout (que dá para
// tomar dele), a Bia e a Duda falando em balões da própria cor, e você com
// um teste de microfone de verdade. Botão direito em alguém abre o menu com
// o volume até 200% e o desafio de pedra, papel e tesoura.
// ============================================================================

import { blip, radioClick, startMic, sound, type Mic } from './audio.ts';
import { crew, PEOPLE, type FriendId } from './crew.ts';
import { openRps } from './rps.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const BARS = '<i></i><i></i><i></i><i></i><i></i>';

function tileHtml(id: FriendId | 'voce') {
  const p = PEOPLE[id];
  const you = id === 'voce';
  return `
    <article class="tile${you ? ' is-you' : ''}" data-id="${id}" style="--c:${p.color}" tabindex="0" aria-label="${esc(p.name)}">
      <div class="tile-av" aria-hidden="true"><span>${esc(p.name[0])}</span></div>
      <div class="tile-meta">
        <strong>${esc(p.name)}</strong>
        <span class="tile-status">${you ? 'microfone desligado' : 'na call'}</span>
      </div>
      <div class="bars" aria-hidden="true">${BARS}</div>
      <span class="tile-vol" hidden></span>
      ${
        you
          ? `<div class="you-ctl">
              <button class="btn btn-small btn-mic" type="button" data-act="mic"><svg class="ic"><use href="#i-mic" /></svg><span>Testar meu microfone</span></button>
              <button class="icon-btn" type="button" data-act="mute" aria-pressed="false" title="Mutar (tecla M)"><svg class="ic"><use href="#i-mic" /></svg><span class="sr-only">Mutar</span></button>
            </div>`
          : `<button class="icon-btn tile-more" type="button" aria-haspopup="menu" aria-label="Opções de ${esc(p.name)}"><svg class="ic"><use href="#i-more" /></svg></button>`
      }
      <p class="say" aria-live="off"></p>
    </article>`;
}

export function mountCall(stage: HTMLElement, onLevel: (lv: number) => void) {
  stage.innerHTML = `
    <div class="stream glass" data-id="teo" style="--c:${PEOPLE.teo.color}">
      <canvas class="stream-cv" width="640" height="360" tabindex="0" aria-label="Transmissão do Téo: Breakout. Clique ou use as setas para jogar."></canvas>
      <div class="stream-top">
        <span class="chip"><span class="dot-av" style="--c:${PEOPLE.teo.color}">T</span> Téo<span class="hide-sm"> está transmitindo</span> <span class="bars bars-stream" aria-hidden="true">${BARS}</span><span class="tile-vol" hidden></span></span>
        <span class="stream-right">
          <span class="chip chip-live">AO VIVO <b>1080p60</b></span>
          <button class="icon-btn tile-more" type="button" aria-haspopup="menu" aria-label="Opções do Téo"><svg class="ic"><use href="#i-more" /></svg></button>
        </span>
      </div>
      <div class="stream-bottom">
        <span class="chip chip-soft">som: só o do jogo</span>
        <span class="stream-hint"><span class="mouse">clica</span><span class="touch">arrasta o dedo</span> no jogo pra tomar o controle</span>
      </div>
      <p class="say say-stream" aria-live="off"></p>
    </div>
    <div class="tiles">
      ${tileHtml('bia')}
      ${tileHtml('duda')}
      ${tileHtml('voce')}
    </div>
    <div class="rps-slot" id="rpsSlot"></div>
  `;

  const vol: Record<FriendId, number> = { bia: 100, teo: 100, duda: 100 };
  const nodeOf = (id: FriendId | 'voce') => stage.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  const sayTimers = new Map<string, number>();

  // --------------------------------------------------------------- falas
  crew.onSay((who, text, ms) => {
    const el = nodeOf(who);
    const say = el.querySelector<HTMLElement>('.say')!;
    if (crew.isSilenced(who)) return;
    say.textContent = text;
    say.classList.add('is-on');
    clearTimeout(sayTimers.get(who));
    sayTimers.set(
      who,
      window.setTimeout(() => say.classList.remove('is-on'), ms + 400),
    );
  });

  crew.onAct((a) => {
    if (a === 'teo-180') setVol('teo', 180, false);
    if (a === 'duda-drop') {
      const el = nodeOf('duda');
      const st = el.querySelector('.tile-status')!;
      el.classList.add('is-connecting');
      st.textContent = 'conectando…';
      setTimeout(() => {
        st.textContent = 'religou sozinho';
        el.classList.remove('is-connecting');
        setTimeout(() => (st.textContent = 'na call'), 3500);
      }, 2600);
    }
    if (a === 'duda-challenge') showChallenge();
    if (a === 'notice-you') nodeOf('voce').classList.add('is-noticed');
  });

  function showChallenge() {
    const el = nodeOf('duda');
    if (el.querySelector('.accept')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-small accept';
    b.textContent = 'Aceitar desafio';
    b.addEventListener('click', () => {
      b.remove();
      openRps(stage.querySelector('#rpsSlot')!);
    });
    el.appendChild(b);
  }

  // --------------------------------------------------------------- volume
  function setVol(id: FriendId, v: number, byYou = true) {
    vol[id] = v;
    const el = nodeOf(id);
    const badge = el.querySelector<HTMLElement>('.tile-vol')!;
    badge.hidden = v === 100;
    badge.textContent = `${v}%`;
    el.style.setProperty('--vol', String(v / 100));
    if (!byYou) return;
    if (id === 'teo' && v >= 200) crew.react('teo-200', 'teo', 'AGORA EU TÔ ALTO DEMAIS?');
    if (v === 0) crew.react(`zero-${id}`, id, 'Sinto que alguém me abaixou pra zero.');
  }

  // --------------------------------------------------------------- menu do botão direito
  const menu = document.createElement('div');
  menu.className = 'ctx glass';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.appendChild(menu);
  let menuFor: FriendId | null = null;

  function openMenu(id: FriendId, x: number, y: number) {
    menuFor = id;
    const p = PEOPLE[id];
    menu.style.setProperty('--c', p.color);
    menu.innerHTML = `
      <p class="ctx-title"><span class="dot-av" style="--c:${p.color}">${esc(p.name[0])}</span>${esc(p.name)}</p>
      <label class="ctx-vol" for="ctxVol">
        <span>Volume da voz <output id="ctxOut">${vol[id]}%</output></span>
        <span class="ctx-range"><input id="ctxVol" type="range" min="0" max="200" step="5" value="${vol[id]}" /><i class="ctx-100" aria-hidden="true"></i></span>
      </label>
      <button type="button" role="menuitem" data-m="rps">Desafiar pra pedra, papel e tesoura</button>
      <button type="button" role="menuitem" data-m="mute">${crew.isSilenced(id) ? 'Voltar a ouvir' : 'Silenciar só pra mim'}</button>
    `;
    menu.hidden = false;
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(x, window.innerWidth - r.width - 12)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - r.height - 12)}px`;
    const input = menu.querySelector<HTMLInputElement>('#ctxVol')!;
    const out = menu.querySelector<HTMLOutputElement>('#ctxOut')!;
    input.addEventListener('input', () => {
      out.textContent = `${input.value}%`;
      setVol(id, Number(input.value));
    });
    input.focus();
  }
  function closeMenu() {
    if (menu.hidden) return;
    menu.hidden = true;
    const el = menuFor ? nodeOf(menuFor).querySelector<HTMLElement>('.tile-more') : null;
    menuFor = null;
    el?.focus({ preventScroll: true });
  }
  menu.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-m]');
    if (!b || !menuFor) return;
    const id = menuFor;
    if (b.dataset.m === 'rps') {
      closeMenu();
      openRps(stage.querySelector('#rpsSlot')!, id);
    } else if (b.dataset.m === 'mute') {
      const on = !crew.isSilenced(id);
      crew.silence(id, on);
      nodeOf(id).classList.toggle('is-silenced', on);
      if (on) nodeOf(id).querySelector('.say')!.classList.remove('is-on');
      closeMenu();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target as Node)) closeMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
  });
  window.addEventListener('scroll', () => closeMenu(), { passive: true });

  stage.addEventListener('contextmenu', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    const id = el?.dataset.id as FriendId | 'voce' | undefined;
    if (!id || id === 'voce') return;
    e.preventDefault();
    openMenu(id, e.clientX, e.clientY);
    crew.react('found-ctx', 'bia', 'Achou o menu! Puxa meu volume aí.');
  });
  stage.addEventListener('click', (e) => {
    const more = (e.target as HTMLElement).closest<HTMLElement>('.tile-more');
    if (!more) return;
    const id = more.closest<HTMLElement>('[data-id]')!.dataset.id as FriendId;
    const r = more.getBoundingClientRect();
    openMenu(id, r.left, r.bottom + 6);
  });

  // --------------------------------------------------------------- você
  const you = nodeOf('voce');
  const youStatus = you.querySelector('.tile-status')!;
  const micBtn = you.querySelector<HTMLButtonElement>('[data-act="mic"]')!;
  const muteBtn = you.querySelector<HTMLButtonElement>('[data-act="mute"]')!;
  let mic: Mic | null = null;
  let muted = false;

  async function toggleMic() {
    if (mic) {
      mic.stop();
      mic = null;
      micBtn.querySelector('span')!.textContent = 'Testar meu microfone';
      youStatus.textContent = 'microfone desligado';
      return;
    }
    try {
      mic = await startMic();
      micBtn.querySelector('span')!.textContent = 'Desligar microfone';
      youStatus.textContent = muted ? 'mutado' : 'fala alguma coisa';
      crew.react('mic-on', 'bia', 'Agora sim, tô vendo sua barrinha subir.');
    } catch {
      youStatus.textContent = 'sem permissão pro microfone';
      crew.react('mic-denied', 'bia', 'Tá mutado? O navegador não deixou ligar.');
    }
  }
  function toggleMute(fromKey = false) {
    muted = !muted;
    radioClick(muted);
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.querySelector('use')!.setAttribute('href', muted ? '#i-mic-off' : '#i-mic');
    you.classList.toggle('is-muted', muted);
    if (mic) youStatus.textContent = muted ? 'mutado' : 'fala alguma coisa';
    else youStatus.textContent = muted ? 'mutado' : 'microfone desligado';
    if (fromKey && muted) crew.react('mute-key', 'teo', sound.on ? 'Mutou, né? Ouvi o clique.' : 'Mutou, né? Vi o ícone.');
  }
  micBtn.addEventListener('click', toggleMic);
  muteBtn.addEventListener('click', () => toggleMute());
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'm' && e.key !== 'M') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, [contenteditable]')) return;
    toggleMute(true);
  });

  // --------------------------------------------------------------- breakout
  const cv = stage.querySelector<HTMLCanvasElement>('.stream-cv')!;
  const game = createBreakout(cv, {
    onTake: () => {
      blip(true);
      crew.react('takeover', 'teo', 'Ei! Devolve meu jogo!', 40000);
    },
    onGiveBack: () => crew.react('giveback', 'teo', 'Valeu. Agora deixa comigo.', 40000),
    onMiss: (byYou) => {
      if (byYou) crew.react('miss', 'teo', 'Perdeu a bola, né? Clássico.', 30000);
    },
  });

  // --------------------------------------------------------------- animação das barrinhas
  const bars = new Map<string, HTMLElement[]>();
  for (const el of stage.querySelectorAll<HTMLElement>('[data-id]')) {
    bars.set(el.dataset.id!, [...el.querySelectorAll<HTMLElement>('.bars i')]);
  }
  let visible = false;
  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    game.setActive(visible);
  }).observe(stage);

  function frame() {
    requestAnimationFrame(frame);
    const t = performance.now();
    let mx = 0;
    for (const id of ['bia', 'teo', 'duda'] as FriendId[]) {
      const lv = crew.level(id, t) * Math.min(1.6, vol[id] / 100);
      mx = Math.max(mx, lv);
      if (!visible) continue;
      const el = nodeOf(id);
      el.classList.toggle('is-speaking', lv > 0.05);
      paintBars(bars.get(id)!, lv, t);
    }
    let mine = 0;
    if (mic) mine = muted ? 0 : mic.level();
    if (visible) {
      you.classList.toggle('is-speaking', mine > 0.08);
      paintBars(bars.get('voce')!, mine, t);
    }
    onLevel(Math.max(mx * 0.75, mine));
  }
  requestAnimationFrame(frame);
}

function paintBars(els: HTMLElement[], lv: number, t: number) {
  for (let i = 0; i < els.length; i++) {
    const wob = 0.55 + 0.45 * Math.sin(t / 90 + i * 1.7);
    const h = lv <= 0.01 ? 0.12 : Math.min(1, 0.15 + lv * wob * (1 - Math.abs(i - 2) * 0.16));
    els[i].style.transform = `scaleY(${h.toFixed(3)})`;
  }
}

// ============================================================================
// Breakout da transmissão do Téo
// ============================================================================

interface BreakoutHooks {
  onTake(): void;
  onGiveBack(): void;
  onMiss(byYou: boolean): void;
}

function createBreakout(cv: HTMLCanvasElement, hooks: BreakoutHooks) {
  const ctx = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  const COLS = 11;
  const ROWS = 5;
  const COLORS = ['#8be04e', '#45d4c8', '#ffb020', '#ff7a86', '#b5beb6'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bw = (W - 60) / COLS;
  const bh = 16;
  let bricks: boolean[] = [];
  const ball = { x: W / 2, y: H - 60, vx: 170, vy: -230, r: 6 };
  const pad = { x: W / 2, w: 92, h: 10, y: H - 26 };
  let you = false;
  let lastInput = 0;
  let aimErr = 0;
  let active = false;
  let raf = 0;
  let last = 0;

  const reset = () => {
    bricks = Array.from({ length: COLS * ROWS }, () => true);
  };
  const serve = () => {
    ball.x = pad.x;
    ball.y = pad.y - 20;
    ball.vx = (Math.random() > 0.5 ? 1 : -1) * (140 + Math.random() * 60);
    ball.vy = -240;
  };
  reset();

  function take() {
    if (!you) hooks.onTake();
    you = true;
    lastInput = performance.now();
    cv.closest('.stream')?.classList.add('is-yours');
  }
  cv.addEventListener('pointerdown', (e) => {
    take();
    move(e);
  });
  cv.addEventListener('pointermove', (e) => {
    if (you) move(e);
  });
  function move(e: PointerEvent) {
    const r = cv.getBoundingClientRect();
    pad.x = ((e.clientX - r.left) / r.width) * W;
    lastInput = performance.now();
  }
  cv.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    take();
    pad.x += e.key === 'ArrowLeft' ? -38 : 38;
  });

  function step(dt: number) {
    const now = performance.now();
    if (you && now - lastInput > 6000) {
      you = false;
      cv.closest('.stream')?.classList.remove('is-yours');
      hooks.onGiveBack();
    }
    if (!you) {
      // o Téo joga bem, mas não perfeito
      if (Math.random() < 0.01) aimErr = (Math.random() - 0.5) * 70;
      const target = ball.x + aimErr;
      pad.x += (target - pad.x) * Math.min(1, dt * 7);
    }
    pad.x = Math.max(pad.w / 2, Math.min(W - pad.w / 2, pad.x));

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.x < ball.r || ball.x > W - ball.r) {
      ball.vx *= -1;
      ball.x = Math.max(ball.r, Math.min(W - ball.r, ball.x));
    }
    if (ball.y < ball.r) {
      ball.vy = Math.abs(ball.vy);
    }
    // raquete
    if (ball.vy > 0 && ball.y + ball.r >= pad.y && ball.y < pad.y + pad.h && Math.abs(ball.x - pad.x) < pad.w / 2 + ball.r) {
      const hit = (ball.x - pad.x) / (pad.w / 2);
      const speed = Math.min(420, Math.hypot(ball.vx, ball.vy) * 1.02);
      const ang = hit * 1.05;
      ball.vx = Math.sin(ang) * speed;
      ball.vy = -Math.cos(ang) * speed;
    }
    if (ball.y > H + 20) {
      hooks.onMiss(you);
      serve();
    }
    // tijolos
    for (let i = 0; i < bricks.length; i++) {
      if (!bricks[i]) continue;
      const bx = 30 + (i % COLS) * bw;
      const by = 70 + Math.floor(i / COLS) * (bh + 6);
      if (ball.x > bx - ball.r && ball.x < bx + bw + ball.r && ball.y > by - ball.r && ball.y < by + bh + ball.r) {
        bricks[i] = false;
        ball.vy *= -1;
        break;
      }
    }
    if (!bricks.some(Boolean)) reset();
  }

  function draw() {
    ctx.fillStyle = '#0b0f0d';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(228,237,229,0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let i = 0; i < bricks.length; i++) {
      if (!bricks[i]) continue;
      const bx = 30 + (i % COLS) * bw;
      const by = 70 + Math.floor(i / COLS) * (bh + 6);
      ctx.fillStyle = COLORS[Math.floor(i / COLS) % COLORS.length];
      ctx.beginPath();
      ctx.roundRect(bx + 2, by, bw - 4, bh, 4);
      ctx.fill();
    }
    ctx.fillStyle = '#e4ede5';
    ctx.beginPath();
    ctx.roundRect(pad.x - pad.w / 2, pad.y, pad.w, pad.h, 5);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
    ctx.fill();
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.033, (now - last) / 1000 || 0);
    last = now;
    step(dt);
    draw();
  }

  draw();
  return {
    setActive(on: boolean) {
      if (on === active) return;
      active = on;
      cancelAnimationFrame(raf);
      if (on && !reduced) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      } else if (on && reduced) {
        // sem animação automática: só anda enquanto a pessoa joga
        const manual = (now: number) => {
          raf = requestAnimationFrame(manual);
          if (!you) return draw();
          const dt = Math.min(0.033, (now - last) / 1000 || 0);
          last = now;
          step(dt);
          draw();
        };
        raf = requestAnimationFrame(manual);
      }
    },
  };
}
