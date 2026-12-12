// Caixinha de novidades: mostra uma vez por versão o que mudou, e só para quem
// já usava antes (conta nova não precisa saber o que mudou). A lista mora em
// shared/releases.ts — versão nova se escreve lá.
import type { Me } from '../../shared/protocol.ts';
import { RELEASES, type Release } from '../../shared/releases.ts';
import { newer } from './updates.ts';

export { RELEASES, type Release, type ReleaseItem } from '../../shared/releases.ts';

const KEY = 'sintonia.seenVersion';

/** O que esta pessoa ainda não viu (vazio = nada a mostrar). */
export function pendingReleases(me: Me): Release[] {
  const seen = localStorage.getItem(KEY);
  return RELEASES.filter((r) => !newer(r.version, __APP_VERSION__) && r.at > me.createdAt && (!seen || newer(r.version, seen)));
}

/** A versão que está aberta agora (ou a mais nova antes dela, se ela não tiver texto próprio). */
export const currentRelease = (): Release => RELEASES.find((r) => !newer(r.version, __APP_VERSION__)) ?? RELEASES[0]!;

export const markReleasesSeen = () => localStorage.setItem(KEY, __APP_VERSION__);
