// ============================================================================
// Ponte da página principal para a sobreposição no jogo (só no app desktop).
//
// A janela da sobreposição não tem áudio, WebSocket nem estado próprio: tudo
// que ela mostra sai daqui, pelo processo principal do Electron.
//   · estado: quem está na sala, mudo, ensurdecido, ao vivo (quando muda);
//   · níveis: o volume de cada um, ~15 vezes por segundo, só o que mudou;
//   · mensagens novas do chat da sala.
// ============================================================================

import { settings, useSettings, type Settings } from './settings.ts';
import { get, nameOf, onServerEvent, useStore, voiceIn } from './store.ts';
import { useVoice } from './voice/engine.ts';
import { levelOf } from './voice/levels.ts';

const CONFIG_KEYS: (keyof Settings)[] = ['overlay', 'overlayWhen', 'overlayCorner', 'overlayPos', 'overlayOnlySpeaking', 'overlayChat'];

function config(): EloOverlayConfig {
  const s = settings();
  return {
    enabled: s.overlay,
    when: s.overlayWhen,
    corner: s.overlayCorner,
    pos: s.overlayPos,
    onlySpeaking: s.overlayOnlySpeaking,
    chat: s.overlayChat,
  };
}

function currentState(): EloOverlayState {
  const v = useVoice.getState();
  const s = get();
  if (!v.channelId || v.status === 'idle') return { channel: null, server: null, participants: [] };
  const ch = s.channels[v.channelId];
  const dm = s.dms[v.channelId];
  return {
    channel: ch?.name ?? (dm ? `Ligação com ${nameOf(s, dm.userId)}` : null),
    server: ch ? (s.servers[ch.serverId]?.name ?? null) : null,
    participants: voiceIn(s, v.channelId).map((st) => {
      const u = s.users[st.userId];
      const me = st.sessionId === s.sessionId;
      return {
        id: st.sessionId,
        name: nameOf(s, st.userId, st.serverId),
        accent: u?.accent ?? '#7f897f',
        avatar: u?.avatar ?? null,
        me,
        // O meu estado local muda antes de o servidor confirmar: usa ele.
        muted: me ? v.muted : st.muted,
        deafened: me ? v.deafened : st.deafened,
        streaming: st.streaming,
      };
    }),
  };
}

export function startOverlayBridge() {
  const bridge = window.eloDesktop;
  if (!bridge?.overlayConfig) return;

  bridge.overlayConfig(config());
  useSettings.subscribe((s, prev) => {
    if (CONFIG_KEYS.some((k) => s[k] !== prev[k])) bridge.overlayConfig(config());
  });
  // Arrastou a sobreposição (ou voltou ao canto): guarda para a próxima vez.
  bridge.onOverlayMoved?.((pos) => useSettings.getState().set({ overlayPos: pos }));

  let state: EloOverlayState = { channel: null, server: null, participants: [] };

  // ------------------------------------------------------------ níveis ---
  let timer: ReturnType<typeof setInterval> | null = null;
  const sent: Record<string, number> = {};
  function tick() {
    const out: Record<string, number> = {};
    let any = false;
    for (const p of state.participants) {
      const raw = p.muted ? 0 : levelOf(p.me ? 'self' : `voice:${p.id}`);
      const level = Math.round(raw * 100) / 100;
      if (Math.abs((sent[p.id] ?? 0) - level) >= 0.03 || (level === 0 && sent[p.id] !== 0)) {
        out[p.id] = level;
        sent[p.id] = level;
        any = true;
      }
    }
    if (any) bridge!.overlayLevels(out);
  }
  function syncLevelTimer() {
    const need = state.participants.length > 0 && settings().overlay;
    if (need && !timer) timer = setInterval(tick, 66);
    if (!need && timer) {
      clearInterval(timer);
      timer = null;
      for (const k of Object.keys(sent)) delete sent[k];
    }
  }
  // ------------------------------------------------------------ estado ---
  let lastState = '';
  const pushState = () => {
    state = currentState();
    const json = JSON.stringify(state);
    if (json === lastState) return;
    lastState = json;
    bridge.overlayState(state);
    syncLevelTimer();
  };
  useStore.subscribe((s, prev) => {
    // O store muda a cada mensagem e "digitando…": só recalcula o que importa.
    if (s.voice !== prev.voice || s.users !== prev.users || s.members !== prev.members || s.channels !== prev.channels || s.sessionId !== prev.sessionId) pushState();
  });
  useVoice.subscribe((v, prev) => {
    if (v.channelId !== prev.channelId || v.status !== prev.status || v.muted !== prev.muted || v.deafened !== prev.deafened) pushState();
  });
  pushState();

  useSettings.subscribe((s, prev) => s.overlay !== prev.overlay && syncLevelTimer());

  // ---------------------------------------------------- chat da sala -----
  onServerEvent((e) => {
    if (e.t !== 'message.create') return;
    const mine = useVoice.getState().channelId;
    if (!mine || e.message.channelId !== mine || e.message.authorId === get().me?.id) return;
    if (get().blocked.includes(e.message.authorId)) return;
    bridge.overlayMessage({
      id: e.message.id,
      name: nameOf(get(), e.author.id, get().channels[mine]?.serverId, e.author.displayName),
      accent: e.author.accent,
      avatar: e.author.avatar,
      text: e.message.gif ? 'mandou um GIF' : e.message.content.slice(0, 160),
    });
  });
}

/** Mostra a sobreposição por alguns segundos, para ver como fica sem abrir um jogo. */
export function previewOverlay() {
  window.eloDesktop?.overlayPreview();
}

/** Liga/desliga o modo de mover (o mesmo que Shift+" com a sobreposição na tela). */
export function editOverlay() {
  window.eloDesktop?.overlayEdit?.();
}
