// O bloco da campanha no alto da lista de canais, com o modo RPG ligado:
// o nome da campanha, a Mesa e as Fichas.
import { MapTrifold, UserCircle } from '@phosphor-icons/react';
import type { ID } from '../../../shared/protocol.ts';
import { mesaOf, openMesa, rpgOf, useRpg } from '../../lib/rpg.ts';
import { useStore } from '../../lib/store.ts';
import { Sigil } from './RpgAtmosphere.tsx';
import { toggleRpgSide } from './RpgSide.tsx';

export function RpgNav({ serverId }: { serverId: ID }) {
  const cfg = useStore((s) => rpgOf(s, serverId));
  const atMesa = useStore((s) => s.view.kind === 'server' && s.view.channelId === mesaOf(serverId));
  const sideOpen = useRpg((st) => st.side?.serverId === serverId);
  const count = useRpg((st) => {
    const d = st.data[serverId];
    return d?.loaded ? Object.keys(d.sheets).length : null;
  });
  if (!cfg?.on) return null;
  return (
    <section className="ch-section rpg-nav">
      <header className="rpg-nav-head">
        <Sigil size={30} className="rpg-nav-sigil" />
        <span className="rpg-nav-text">
          <b>{cfg.title || 'Campanha'}</b>
          <small className="mono">modo RPG{cfg.template.name ? ` · ${cfg.template.name}` : ''}</small>
        </span>
      </header>
      <ul className="ch-list">
        <li>
          <button className={`ch-row${atMesa ? ' is-active' : ''}`} onClick={() => openMesa(serverId)}>
            <MapTrifold size={17} weight="bold" className="ch-icon" />
            <span className="ch-name">Mesa</span>
          </button>
        </li>
        <li>
          <button className={`ch-row${sideOpen ? ' is-on' : ''}`} onClick={() => toggleRpgSide(serverId)} aria-pressed={sideOpen}>
            <UserCircle size={17} weight="bold" className="ch-icon" />
            <span className="ch-name">Fichas</span>
            {count !== null && <span className="ch-count mono">{count}</span>}
          </button>
        </li>
      </ul>
    </section>
  );
}
