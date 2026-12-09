// Pedra, papel e tesoura contra alguém da call, como no app: as duas jogadas
// só aparecem quando as duas chegam ("o servidor é o juiz"). A Duda tenta
// espiar uma vez, e não consegue.

import { blip, stationSound } from './audio.ts';
import { crew, pauseScript, PEOPLE, type FriendId } from './crew.ts';

type Move = 'pedra' | 'papel' | 'tesoura';
const MOVES: Move[] = ['pedra', 'papel', 'tesoura'];
const BEATS: Record<Move, Move> = { pedra: 'tesoura', papel: 'pedra', tesoura: 'papel' };
const VERB: Record<Move, string> = { pedra: 'Pedra quebra tesoura', papel: 'Papel embrulha pedra', tesoura: 'Tesoura corta papel' };
const ICON: Record<Move, string> = { pedra: '#i-rock', papel: '#i-paper', tesoura: '#i-scissors' };
const LABEL: Record<Move, string> = { pedra: 'Pedra', papel: 'Papel', tesoura: 'Tesoura' };

let isOpen = false;

export function openRps(slot: HTMLElement, rival: FriendId = 'duda') {
  if (isOpen) return;
  isOpen = true;
  pauseScript(true);
  const them = PEOPLE[rival];
  let bestOf = 3;
  let me = 0;
  let opp = 0;
  let round = 0;
  let peeked = false;

  slot.innerHTML = `
    <div class="rps glass" role="dialog" aria-label="Pedra, papel e tesoura contra ${them.name}" style="--c:${them.color}">
      <div class="rps-head">
        <p class="rps-score"><span>Você</span><b id="rpsScore">0 × 0</b><span>${them.name}</span></p>
        <div class="rps-format" role="radiogroup" aria-label="Formato">
          <button type="button" role="radio" aria-checked="false" data-n="1">Rodada única</button>
          <button type="button" role="radio" aria-checked="true" data-n="3">Melhor de 3</button>
          <button type="button" role="radio" aria-checked="false" data-n="5">Melhor de 5</button>
        </div>
        <button class="icon-btn rps-close" type="button" aria-label="Fechar o jogo">×</button>
      </div>
      <div class="rps-board">
        <div class="rps-card" id="rpsMe"><span>?</span></div>
        <span class="rps-vs">×</span>
        <div class="rps-card is-them" id="rpsThem"><span>?</span></div>
      </div>
      <p class="rps-msg" id="rpsMsg" aria-live="polite">Escolhe a sua jogada.</p>
      <div class="rps-picks" id="rpsPicks">
        ${MOVES.map((m) => `<button type="button" class="rps-pick" data-m="${m}"><svg class="ic-lg"><use href="${ICON[m]}" /></svg><span>${LABEL[m]}</span></button>`).join('')}
      </div>
    </div>`;

  const $ = <T extends HTMLElement>(s: string) => slot.querySelector<T>(s)!;
  const msg = $('#rpsMsg');
  const meCard = $('#rpsMe');
  const themCard = $('#rpsThem');
  const picks = $('#rpsPicks');
  const fmt = $('.rps-format');
  const score = $('#rpsScore');

  const face = (el: HTMLElement, m: Move | null, text?: string) => {
    el.classList.toggle('is-shown', !!m);
    el.innerHTML = m ? `<svg class="ic-xl"><use href="${ICON[m]}" /></svg><span>${LABEL[m]}</span>` : `<span>${text ?? '?'}</span>`;
  };
  const enable = (on: boolean) => {
    for (const b of picks.querySelectorAll('button')) b.disabled = !on;
  };

  fmt.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-n]');
    if (!b || round > 0) return;
    bestOf = Number(b.dataset.n);
    for (const x of fmt.querySelectorAll('button')) x.setAttribute('aria-checked', String(x === b));
  });

  function close() {
    slot.innerHTML = '';
    isOpen = false;
    pauseScript(false);
  }
  $('.rps-close').addEventListener('click', close);

  picks.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-m]');
    if (!b || b.disabled) return;
    play(b.dataset.m as Move);
  });

  function play(mine: Move) {
    round++;
    fmt.classList.add('is-locked');
    enable(false);
    blip();
    face(meCard, null, 'enviada');
    face(themCard, null, 'pensando…');
    msg.textContent = `Sua jogada foi pro servidor. Esperando ${them.name === 'Duda' ? 'a Duda' : them.name === 'Bia' ? 'a Bia' : 'o Téo'}…`;
    const theirs = MOVES[Math.floor(Math.random() * 3)];
    let wait = 900 + Math.random() * 500;
    if (round === 2 && !peeked && rival === 'duda') {
      peeked = true;
      setTimeout(() => {
        msg.textContent = 'A Duda tentou espiar a sua jogada. Não deu: o servidor só mostra quando as duas chegam.';
        crew.say('duda', 'Ah, qual é. Nem uma espiadinha?');
      }, wait);
      wait += 2600;
    }
    setTimeout(() => reveal(mine, theirs), wait);
  }

  function reveal(mine: Move, theirs: Move) {
    face(meCard, mine);
    face(themCard, theirs);
    const need = Math.ceil(bestOf / 2);
    if (mine === theirs) {
      msg.textContent = 'Empate. De novo.';
    } else if (BEATS[mine] === theirs) {
      me++;
      msg.textContent = `${VERB[mine]}. Ponto seu.`;
    } else {
      opp++;
      msg.textContent = `${VERB[theirs]}. Ponto ${them.name === 'Téo' ? 'do' : 'da'} ${them.name}.`;
    }
    score.textContent = `${me} × ${opp}`;
    if (me >= need || opp >= need) {
      const won = me > opp;
      stationSound('judge');
      msg.textContent += won ? ' Você ganhou.' : ` ${them.name} ganhou.`;
      crew.say(rival, won ? 'Foi sorte. Revanche?' : 'Eu avisei.');
      picks.innerHTML = `<button type="button" class="btn btn-small" id="rpsAgain">Revanche</button><button type="button" class="btn btn-small btn-ghost" id="rpsDone">Fechar</button>`;
      $('#rpsAgain').addEventListener('click', () => {
        close();
        openRps(slot, rival);
      });
      $('#rpsDone').addEventListener('click', close);
      return;
    }
    enable(true);
  }

  (picks.querySelector('button') as HTMLButtonElement).focus({ preventScroll: true });
  slot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
