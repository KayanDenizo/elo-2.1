// A rádio da sala, em miniatura: fila compartilhada, tocar a seguir, repetir,
// pular, e dois VU de ponteiro que seguem o som de verdade. As músicas são
// inventadas e tocadas pelo próprio navegador (audio.ts).

import { createDeck, sound, type Song } from './audio.ts';
import { crew } from './crew.ts';

const SONGS: Song[] = [
  { title: 'Interferência', artist: 'Quarto 7', bpm: 92, root: 57, wave: 'triangle', chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 10]] },
  { title: 'Ônibus das 23h', artist: 'Fita Crepe', bpm: 84, root: 52, wave: 'sine', chords: [[0, 3, 7, 14], [-4, 0, 3, 7], [3, 7, 10, 15], [-2, 2, 5, 9]] },
  { title: 'Câmbio, desligo', artist: 'Os Antenados', bpm: 104, root: 60, wave: 'triangle', chords: [[0, 4, 7, 11], [-3, 0, 4, 9], [2, 5, 9, 12], [-1, 2, 5, 7]] },
  { title: 'Sinal fraco', artist: 'Maré Baixa', bpm: 76, root: 55, wave: 'sine', chords: [[0, 4, 7, 11], [-3, 0, 4, 7], [-7, -3, 0, 4], [-5, -1, 2, 5]] },
  { title: 'Volume 200%', artist: 'DJ Duda', bpm: 116, root: 53, wave: 'square', chords: [[0, 3, 7, 12], [-4, 0, 3, 8], [-2, 2, 5, 10], [-5, -1, 2, 7]] },
];
const DUR = 40; // segundos de cada música na demonstração

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function mountRadio(root: HTMLElement, onLevel: (lv: number) => void) {
  const deck = createDeck();
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const playBtn = $<HTMLButtonElement>('#deckPlay');
  const skipBtn = $<HTMLButtonElement>('#deckSkip');
  const repBtn = $<HTMLButtonElement>('#deckRepeat');
  const queueEl = $('#queue');
  const trackEl = $('#deckTrack');
  const artistEl = $('#deckArtist');
  const prog = $('#deckProgress');
  const needles = [...root.querySelectorAll<HTMLElement>('.vu-needle')];

  let order = SONGS.map((_, i) => i);
  let playing = false;
  let repeat = false;
  let skips = 0;
  let elapsed = 0;
  let last = performance.now();
  let visible = false;
  const vu = [0, 0];

  function render() {
    const cur = SONGS[order[0]];
    trackEl.textContent = cur.title;
    artistEl.textContent = cur.artist;
    queueEl.innerHTML = order
      .slice(1)
      .map((i, k) => {
        const s = SONGS[i];
        return `<li data-i="${i}">
          <span class="q-n">${k + 2}</span>
          <span class="q-song"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></span>
          ${k === 0 ? '<span class="q-next">a seguir</span>' : `<button type="button" class="link-btn" data-next="${i}">Tocar a seguir</button>`}
        </li>`;
      })
      .join('');
  }

  function start() {
    if (!sound.on) sound.set(true); // deu play: quer ouvir
    deck.play(SONGS[order[0]]);
    playing = true;
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.querySelector('use')!.setAttribute('href', '#i-pause');
    playBtn.querySelector('.sr-only')!.textContent = 'Pausar';
    root.classList.add('is-playing');
  }
  function stop() {
    deck.stop();
    playing = false;
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.querySelector('use')!.setAttribute('href', '#i-play');
    playBtn.querySelector('.sr-only')!.textContent = 'Tocar';
    root.classList.remove('is-playing');
  }
  function next(byHand: boolean) {
    order = [...order.slice(1), order[0]];
    elapsed = 0;
    render();
    if (playing) deck.play(SONGS[order[0]]);
    if (byHand) {
      skips++;
      if (skips === 3) crew.react('skip3', 'bia', 'Pular tudo também não, né? Quem é a DJ aqui?');
    }
  }

  playBtn.addEventListener('click', () => (playing ? stop() : start()));
  skipBtn.addEventListener('click', () => next(true));
  repBtn.addEventListener('click', () => {
    repeat = !repeat;
    repBtn.setAttribute('aria-pressed', String(repeat));
  });
  queueEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-next]');
    if (!b) return;
    const i = Number(b.dataset.next);
    order = [order[0], i, ...order.slice(1).filter((x) => x !== i)];
    render();
    queueEl.querySelector<HTMLElement>('.q-next')?.closest('li')?.classList.add('is-moved');
  });
  sound.subscribe((on) => {
    if (!on && playing) stop();
  });

  new IntersectionObserver((es) => (visible = es[0].isIntersecting)).observe(root);

  function frame(now: number) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let lv: [number, number] = [0, 0];
    if (playing) {
      elapsed += dt;
      if (elapsed >= DUR) {
        if (repeat) {
          elapsed = 0;
          deck.play(SONGS[order[0]]);
        } else next(false);
      }
      lv = deck.levels();
    }
    if (!visible) return;
    prog.style.transform = `scaleX(${(elapsed / DUR).toFixed(4)})`;
    // balística de VU: sobe rápido, cai devagar
    for (let c = 0; c < 2; c++) {
      const target = Math.pow(lv[c], 0.6);
      vu[c] += (target - vu[c]) * (target > vu[c] ? 0.35 : 0.08);
      needles[c].style.transform = `rotate(${(-50 + vu[c] * 100).toFixed(2)}deg)`;
    }
    onLevel(playing ? (vu[0] + vu[1]) / 2 : 0);
  }

  render();
  requestAnimationFrame(frame);
}
