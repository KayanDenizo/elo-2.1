// Os sons do servidor: os da sala (entrar, sair, mutar, desmutar e a entrada
// e saída de cada efeito) e os efeitos sonoros que alguém toca na sala.
//
// Quem entra ouve, nesta ordem: o efeito que a pessoa escolheu como som de
// entrada neste servidor → o som do efeito dela (Sandevistan, Vergil…) que o
// servidor escolheu → o "entrou" do servidor → o da Sintonia. Cada aparelho
// toca sozinho a partir do que já sabe (o servidor só avisa quem entrou), então
// todo mundo do servidor ouve o mesmo som.
import { create } from 'zustand';
import type { BoardSound, ID, ServerSoundSlot } from '../../shared/protocol.ts';
import { apiBase } from './api.ts';
import { send } from './socket.ts';
import { settings } from './settings.ts';
import { loadSoundFile, play, playSoundFile, soundAllowed } from './sounds.ts';
import { get, onServerEvent, toast } from './store.ts';
import { useVoice } from './voice/engine.ts';

export type RoomSound = 'join' | 'leave' | 'selfJoin' | 'selfLeave' | 'mute' | 'unmute';

/** Endereço completo de um arquivo do servidor (/uploads/…). */
export const soundUrl = (url: string) => (/^https?:/.test(url) ? url : `${apiBase()}${url}`);

/** O arquivo que toca para `sound` de `userId` neste servidor; null = o da Sintonia. */
export function customSound(serverId: ID | null | undefined, sound: RoomSound, userId?: ID | null): string | null {
  const s = get();
  const server = serverId ? s.servers[serverId] : null;
  if (!server || !settings().serverSounds) return null;
  const entering = sound === 'join' || sound === 'selfJoin';
  const leaving = sound === 'leave' || sound === 'selfLeave';
  if (entering && userId) {
    const pick = s.members[server.id]?.[userId]?.entrySound;
    const fx = pick ? server.soundboard?.find((b) => b.id === pick) : null;
    if (fx) return fx.url;
  }
  const sounds = server.sounds ?? {};
  if (entering || leaving) {
    const effect = (userId && s.users[userId]?.voiceEffect) || 'portal';
    const slot = `${effect}${entering ? 'Join' : 'Leave'}` as ServerSoundSlot;
    if (effect !== 'portal' && sounds[slot]) return sounds[slot]!.url;
    return sounds[entering ? 'join' : 'leave']?.url ?? null;
  }
  return sounds[sound]?.url ?? null;
}

/** Toca um som da sala, com o do servidor se ele tiver escolhido um. */
export function roomSound(sound: RoomSound, userId?: ID | null, serverId: ID | null = useVoice.getState().serverId) {
  if (!soundAllowed(sound)) return;
  const effect = (userId && get().users[userId]?.voiceEffect) || 'portal';
  const url = customSound(serverId, sound, userId);
  if (!url) return play(sound, effect);
  void playSoundFile(soundUrl(url), 0.85).then((r) => r === 'fail' && play(sound, effect));
}

/** Baixa antes os sons do servidor, para o primeiro "entrou" não chegar atrasado. */
export function warmServerSounds(serverId: ID | null | undefined) {
  const server = serverId ? get().servers[serverId] : null;
  if (!server || !settings().serverSounds) return;
  const urls = new Set<string>();
  for (const v of Object.values(server.sounds ?? {})) if (v) urls.add(v.url);
  const picks = new Set(Object.values(get().members[server.id] ?? {}).map((m) => m.entrySound));
  for (const b of server.soundboard ?? []) if (picks.has(b.id)) urls.add(b.url);
  for (const url of urls) void loadSoundFile(soundUrl(url));
}

// ------------------------------------------------------ efeitos sonoros ---
/** Quem acabou de tocar um efeito (o balãozinho em cima da pessoa na sala). */
export const useSoundFlash = create<Record<ID, { emoji: string; name: string; key: number }>>(() => ({}));

/** Toca um efeito para a sala inteira. */
export function playBoardSound(sound: BoardSound) {
  send({ op: 'soundboard.play', soundId: sound.id });
}

export function startSoundboard() {
  const timers = new Map<ID, ReturnType<typeof setTimeout>>();
  onServerEvent((e) => {
    if (e.t !== 'soundboard.play') return;
    const v = useVoice.getState();
    if (v.channelId !== e.channelId) return;
    const s = get();
    const server = v.serverId ? s.servers[v.serverId] : undefined;
    const sound = server?.soundboard?.find((b) => b.id === e.soundId);
    if (!sound) return;
    // o balão aparece mesmo com o som desligado: dá para saber quem tocou
    useSoundFlash.setState({ [e.userId]: { emoji: sound.emoji, name: sound.name, key: Date.now() } });
    clearTimeout(timers.get(e.userId));
    timers.set(
      e.userId,
      setTimeout(() => {
        const next = { ...useSoundFlash.getState() };
        delete next[e.userId];
        useSoundFlash.setState(next, true);
      }, 2600),
    );
    // quem eu bloqueei ou silenciei, e eu com o fone desligado: não ouço
    const st = settings();
    if (!st.soundboard || v.deafened || s.blocked.includes(e.userId) || st.locallyMuted[e.userId]) return;
    void playSoundFile(soundUrl(sound.url), st.soundboardVolume, 4000).then((r) => {
      if (r === 'fail' && e.userId === s.me?.id) toast('Não consegui tocar esse som.', 'error');
    });
  });
}
