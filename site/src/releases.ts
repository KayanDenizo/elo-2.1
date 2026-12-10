// "O que mudou": as notas de versão vêm direto de shared/releases.ts, a
// mesma lista que abre a caixinha de novidades no app. Versão nova lá =
// versão nova aqui, sem escrever duas vezes.

import { RELEASES } from '../../shared/releases.ts';
import { blip } from './audio.ts';
import { crew } from './crew.ts';

const KIND: Record<string, string> = { new: 'novo', better: 'melhorou', fix: 'consertado' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tz = { timeZone: 'America/Sao_Paulo' } as const;
const dayLong = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', ...tz });
const dayShort = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', ...tz });

export const latestRelease = RELEASES[0];
export const releaseDay = (at: number) => dayLong.format(at);
export const releaseOf = (version: string) => RELEASES.find((r) => r.version === version);

/** a é mais nova que b? (3.10.0 > 3.9.2) */
function newer(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

/**
 * `upTo`: a versão que já dá para baixar (do latest.yml). Versão escrita no
 * shared/releases.ts mas ainda não publicada não aparece no site.
 */
export function mountReleases(root: HTMLElement, upTo?: string) {
  const list = RELEASES.filter((r) => !upTo || !newer(r.version, upTo)).reverse(); // mais antiga à esquerda, como uma escala
  const id = (v: string) => v.replace(/\./g, '-');
  const plural = (n: number) => (n === 1 ? '1 mudança' : `${n} mudanças`);

  root.innerHTML = `
    <div class="log-dial" role="tablist" aria-label="Versões">
      <i class="log-needle" aria-hidden="true"></i>
      ${list
        .map(
          (r) => `<button type="button" role="tab" class="log-tab" id="tab-${id(r.version)}" aria-controls="rel-${id(r.version)}" aria-selected="false" tabindex="-1">
            <b>${esc(r.version)}</b><span>${esc(dayShort.format(r.at).replace('.', ''))}</span>
          </button>`,
        )
        .join('')}
    </div>
    ${list
      .map(
        (r) => `<div class="log-panel" role="tabpanel" id="rel-${id(r.version)}" aria-labelledby="tab-${id(r.version)}" tabindex="0" hidden>
          <div class="log-head">
            <p class="log-ver">${esc(r.version)}</p>
            <p class="log-meta">${esc(dayLong.format(r.at))}<br />${plural(r.items.length)}</p>
          </div>
          <ul class="log-items">
            ${r.items
              .map(
                (it) => `<li class="k-${it.kind}">
                  <span class="kind">${KIND[it.kind] ?? it.kind}</span>
                  <h3>${esc(it.title)}</h3>
                  <p>${esc(it.text)}</p>
                </li>`,
              )
              .join('')}
          </ul>
        </div>`,
      )
      .join('')}
  `;

  const tabs = [...root.querySelectorAll<HTMLButtonElement>('.log-tab')];
  const panels = [...root.querySelectorAll<HTMLElement>('.log-panel')];
  const needle = root.querySelector<HTMLElement>('.log-needle')!;
  let cur = tabs.length - 1;

  const dial = root.querySelector<HTMLElement>('.log-dial')!;
  function place() {
    const t = tabs[cur];
    needle.style.transform = `translateX(${(t.offsetLeft + t.offsetWidth / 2).toFixed(1)}px)`;
    // tela estreita: a escala rola de lado e a versão escolhida fica à vista
    dial.scrollLeft = t.offsetLeft - (dial.clientWidth - t.offsetWidth) / 2;
  }

  function select(i: number, focus = false, byHand = false) {
    cur = Math.max(0, Math.min(tabs.length - 1, i));
    tabs.forEach((t, k) => {
      t.setAttribute('aria-selected', String(k === cur));
      t.tabIndex = k === cur ? 0 : -1;
    });
    panels.forEach((p, k) => {
      p.hidden = k !== cur;
      if (k === cur) {
        p.classList.remove('is-tuning');
        void p.offsetWidth;
        p.classList.add('is-tuning');
      }
    });
    place();
    if (focus) tabs[cur].focus();
    if (byHand) {
      blip(cur === tabs.length - 1);
      if (list[cur].version === '3.6.3') crew.react('news-363', 'duda', 'Esse do botão direito pra apagar canal fui eu que pedi.');
      if (cur === 0) crew.react('news-old', 'teo', 'A 3.5.0! Época que nem dava pra recuperar a senha.');
    }
  }

  root.querySelector('.log-dial')!.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('.log-tab');
    if (t) select(tabs.indexOf(t), false, true);
  });
  root.querySelector('.log-dial')!.addEventListener('keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k === 'ArrowRight') select(cur + 1, true, true);
    else if (k === 'ArrowLeft') select(cur - 1, true, true);
    else if (k === 'Home') select(0, true, true);
    else if (k === 'End') select(tabs.length - 1, true, true);
    else return;
    e.preventDefault();
  });
  new ResizeObserver(place).observe(root);
  select(cur);
}
