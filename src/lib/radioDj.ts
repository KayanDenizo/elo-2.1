// ============================================================================
// "Ser o DJ": o Spotify de UMA pessoa toca a fila e o som vai pela chamada.
//
//   clico "Ser o DJ" ──music.dj──▶ servidor ──music.state{dj: eu}──▶ todos
//   meu app vê dj === eu ──▶ liga a captura do Spotify ──▶ trilha "rádio"
//   spotify.ts vê dj === eu ──▶ toca a fila no Spotify DESTE PC
//
// Tudo reage ao estado do servidor: se ele tirar o DJ (saí da sala, caí), a
// captura desliga sozinha. Se a conexão cair e voltar, o servidor esqueceu
// quem era o DJ — o app pede de volta uma vez.
//
// DJ automático: quem dá play numa sala SEM DJ e pode ser o DJ (app desktop,
// Spotify Premium conectado) vira o DJ sozinho. Sem isso, cada um ouvia só no
// próprio Spotify — e quem não tem Premium não ouvia nada.
// ============================================================================

import type { ID } from '../../shared/protocol.ts';
import { settings } from './settings.ts';
import { send } from './socket.ts';
import { useSpotify } from './spotify.ts';
import { get as getStore, toast, useStore } from './store.ts';
import { useVoice, voice } from './voice/engine.ts';

/** Sala em que eu QUERO ser o DJ. */
let wantDj: ID | null = null;
/** O servidor já me confirmou como DJ nessa sala (só então vale pedir de volta após uma queda). */
let confirmed = false;
let starting = false;

function forget() {
  wantDj = null;
  confirmed = false;
}

/** Confere tudo o que dá para conferir antes de pedir para ser o DJ. */
export async function becomeDj(channelId: ID) {
  const bridge = window.eloDesktop;
  if (!bridge?.startRadioAudio) return toast('Ser o DJ funciona no app desktop da Sintonia (Windows).', 'error');
  const caps = await bridge.capabilities();
  if (!caps.appAudio) return toast('Ser o DJ precisa do Windows 10 (versão 2004) ou mais novo.', 'error');
  const sp = useSpotify.getState();
  if (!sp.tokens) return toast('Conecte o seu Spotify primeiro.', 'error');
  if (sp.profile?.premium === false) {
    return toast('Ser o DJ precisa do Spotify Premium: é ele que deixa a Sintonia tocar a fila no seu Spotify.', 'error');
  }
  wantDj = channelId;
  confirmed = false;
  send({ op: 'music.dj', channelId, on: true });
}

/**
 * Dei play (ou pus música) numa sala sem DJ: viro o DJ sem perguntar, se der,
 * para todo mundo ouvir pela chamada. Se não der, nada muda (cada um no seu
 * Spotify, como antes). Chamar ANTES de mandar o play.
 */
export async function autoDj(channelId: ID) {
  const s = getStore();
  if (s.music[channelId]?.dj || wantDj === channelId) return;
  const v = useVoice.getState();
  if (v.status !== 'connected' || v.channelId !== channelId) return;
  const bridge = window.eloDesktop;
  if (!bridge?.startRadioAudio || !settings().spotifyListen) return;
  const sp = useSpotify.getState();
  if (!sp.tokens || sp.profile?.premium === false) return;
  try {
    if (!(await bridge.capabilities()).appAudio) return;
  } catch {
    return;
  }
  // Pode ter mudado enquanto perguntava ao Windows.
  if (getStore().music[channelId]?.dj || useVoice.getState().channelId !== channelId) return;
  wantDj = channelId;
  confirmed = false;
  send({ op: 'music.dj', channelId, on: true });
  toast('Você virou o DJ: o som do seu Spotify vai pela chamada para todo mundo. Use fone.');
}

export function stopDj(channelId: ID) {
  forget();
  voice.stopRadio();
  send({ op: 'music.dj', channelId, on: false });
}

function startCapture(channelId: ID) {
  if (starting) return;
  starting = true;
  voice
    .startRadio((reason) => {
      // O capturador morreu no meio: quase sempre é o Spotify que foi fechado.
      toast(`O som do Spotify parou de chegar${reason ? ` (${reason})` : ''}. Você deixou de ser o DJ.`, 'error');
      stopDj(channelId);
    })
    .catch((err: Error) => {
      toast(err.message || 'Não deu para pegar o som do Spotify.', 'error');
      stopDj(channelId);
    })
    .finally(() => {
      starting = false;
      reconcile();
    });
}

function reconcile() {
  const v = useVoice.getState();
  const channelId = v.status === 'connected' ? v.channelId : null;
  const me = getStore().me?.id;
  const dj = channelId ? (getStore().music[channelId]?.dj ?? null) : null;
  const iAmDj = Boolean(channelId && me && dj === me);

  if (wantDj && wantDj !== v.channelId) forget(); // saí da sala (ou fui para outra)
  if (dj && dj !== me && wantDj === channelId) forget(); // outra pessoa é o DJ
  if (iAmDj && wantDj === channelId) confirmed = true;

  if (iAmDj && channelId && !voice.isSendingRadio) startCapture(channelId);
  if (!iAmDj && voice.isSendingRadio && !starting) voice.stopRadio();
}

export function startDj() {
  useStore.subscribe((s, prev) => {
    if (s.music !== prev.music || s.me !== prev.me) reconcile();
  });
  useVoice.subscribe((s, prev) => {
    if (s.channelId === prev.channelId && s.status === prev.status) return;
    // Voltei para a sala depois de uma queda: o servidor esqueceu o DJ.
    const back = s.status === 'connected' && prev.status !== 'connected';
    if (back && confirmed && wantDj === s.channelId && s.channelId) {
      const dj = getStore().music[s.channelId]?.dj ?? null;
      if (!dj) send({ op: 'music.dj', channelId: s.channelId, on: true });
    }
    reconcile();
  });
}
