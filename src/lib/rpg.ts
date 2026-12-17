// Modo RPG no app: as fichas e as cenas de cada servidor (carregadas quando o
// modo está ligado e alguém abre o servidor), o painel do grupo e as chamadas
// ao servidor. Quem decide o que pode é o servidor; aqui só se esconde botão.
import { create } from 'zustand';
import type { ID, Message, Server } from '../../shared/protocol.ts';
import { rpgRollText, RPG, type RpgCast, type RpgConfig, type RpgRoll, type RpgScene, type RpgSheet, type RpgToken } from '../../shared/rpg.ts';
import { uploadImage } from './actions.ts';
import { api } from './api.ts';
import { canI } from './perms.ts';
import { get, onServerEvent, setState, toast, type State } from './store.ts';

export interface RpgData {
  sheets: Record<ID, RpgSheet>;
  scenes: Record<ID, RpgScene>;
  /** a biblioteca de personagens (só o mestre recebe) */
  cast: RpgCast[];
  loaded: boolean;
}

export interface RpgPing {
  key: number;
  sceneId: ID;
  x: number;
  y: number;
  userId: ID;
}

interface RpgUi {
  data: Record<ID, RpgData>;
  /** o painel ao lado: o grupo (sheetId null) ou uma ficha aberta */
  side: { serverId: ID; sheetId: ID | null } | null;
  /** a ficha que está sendo editada */
  editing: ID | null;
  /** a cena que o mestre está olhando (sem nada = a que está na mesa) */
  look: Record<ID, ID>;
  pings: RpgPing[];
}

export const useRpg = create<RpgUi>(() => ({ data: {}, side: null, editing: null, look: {}, pings: [] }));

const EMPTY: RpgData = { sheets: {}, scenes: {}, cast: [], loaded: false };
const NONE: RpgSheet[] = [];

export const rpgOf = (s: State, serverId: ID | null | undefined): RpgConfig | null => (serverId ? (s.servers[serverId]?.rpg ?? null) : null);
export const rpgOn = (s: State, serverId: ID | null | undefined) => Boolean(rpgOf(s, serverId)?.on);
export const isGm = (s: State, serverId: ID | null | undefined) => Boolean(serverId && canI(s, serverId, 'rpgMaster'));
export const dataOf = (serverId: ID | null | undefined): RpgData => (serverId && useRpg.getState().data[serverId]) || EMPTY;

/** A mesa mora num "canal" de mentira: o app abre ela como abre um canal. */
export const MESA = 'mesa:';
export const mesaOf = (serverId: ID) => `${MESA}${serverId}`;
export const isMesa = (channelId: ID | null | undefined): channelId is string => Boolean(channelId?.startsWith(MESA));

export function openMesa(serverId: ID) {
  setState({ view: { kind: 'server', serverId, channelId: mesaOf(serverId) } });
}

/** As fichas do servidor na ordem da lista: as dos jogadores primeiro, depois as do mestre. */
export function sheetList(data: RpgData): RpgSheet[] {
  const all = Object.values(data.sheets);
  if (!all.length) return NONE;
  return all.sort((a, b) => Number(!a.ownerId) - Number(!b.ownerId) || Number(a.hidden) - Number(b.hidden) || a.createdAt - b.createdAt);
}

export const sceneList = (data: RpgData) => Object.values(data.scenes).sort((a, b) => a.position - b.position);

/** A ficha da pessoa (a mexida por último, se tiver mais de uma). */
export function mySheet(serverId: ID, userId: ID | undefined): RpgSheet | null {
  if (!userId) return null;
  return (
    Object.values(dataOf(serverId).sheets)
      .filter((s) => s.ownerId === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
  );
}

// ------------------------------------------------------------ estado ----
function patch(serverId: ID, fn: (d: RpgData) => Partial<RpgData>) {
  useRpg.setState((st) => {
    const d = st.data[serverId] ?? EMPTY;
    return { data: { ...st.data, [serverId]: { ...d, ...fn(d) } } };
  });
}
const without = <T,>(rec: Record<ID, T>, id: ID) => {
  const { [id]: _, ...rest } = rec;
  return rest;
};
export const putSheet = (sheet: RpgSheet) => patch(sheet.serverId, (d) => ({ sheets: { ...d.sheets, [sheet.id]: sheet } }));
export const putScene = (scene: RpgScene) => patch(scene.serverId, (d) => ({ scenes: { ...d.scenes, [scene.id]: scene } }));
function putToken(serverId: ID, sceneId: ID, token: RpgToken) {
  patch(serverId, (d) => {
    const scene = d.scenes[sceneId];
    if (!scene) return {};
    const has = scene.tokens.some((t) => t.id === token.id);
    const tokens = has ? scene.tokens.map((t) => (t.id === token.id ? token : t)) : [...scene.tokens, token];
    return { scenes: { ...d.scenes, [sceneId]: { ...scene, tokens } } };
  });
}

const loading = new Set<ID>();
export async function loadRpg(serverId: ID, force = false) {
  if (loading.has(serverId) || (!force && dataOf(serverId).loaded)) return;
  loading.add(serverId);
  try {
    const r = await api<{ sheets: RpgSheet[]; scenes: RpgScene[]; cast?: RpgCast[] }>('GET', `/servers/${serverId}/rpg`);
    patch(serverId, () => ({
      loaded: true,
      sheets: Object.fromEntries(r.sheets.map((s) => [s.id, s])),
      scenes: Object.fromEntries(r.scenes.map((s) => [s.id, s])),
      cast: r.cast ?? [],
    }));
  } catch {
    // modo desligado ou sem rede: tenta de novo na próxima vez que abrir
  } finally {
    loading.delete(serverId);
  }
}

let pingKey = 0;
onServerEvent((e) => {
  switch (e.t) {
    case 'ready':
      // reconectou: o que estava aqui pode estar velho
      useRpg.setState({ data: {} });
      break;
    case 'roles.update':
    case 'member.update':
      // o mestre pode ter mudado: o que cada um enxerga também
      if (dataOf(e.t === 'roles.update' ? e.serverId : e.member.serverId).loaded) void loadRpg(e.t === 'roles.update' ? e.serverId : e.member.serverId, true);
      break;
    case 'rpg.sheet':
      putSheet(e.sheet);
      break;
    case 'rpg.sheet.delete':
      patch(e.serverId, (d) => ({ sheets: without(d.sheets, e.id) }));
      useRpg.setState((st) => ({ side: st.side?.sheetId === e.id ? { ...st.side, sheetId: null } : st.side, editing: st.editing === e.id ? null : st.editing }));
      break;
    case 'rpg.scene':
      putScene(e.scene);
      break;
    case 'rpg.scene.delete':
      patch(e.serverId, (d) => ({ scenes: without(d.scenes, e.id) }));
      break;
    case 'rpg.token':
      putToken(e.serverId, e.sceneId, e.token);
      break;
    case 'rpg.token.delete':
      patch(e.serverId, (d) => {
        const scene = d.scenes[e.sceneId];
        return scene ? { scenes: { ...d.scenes, [e.sceneId]: { ...scene, tokens: scene.tokens.filter((t) => t.id !== e.id) } } } : {};
      });
      break;
    case 'rpg.cast':
      patch(e.serverId, () => ({ cast: e.cast }));
      break;
    case 'rpg.ping': {
      const ping = { key: ++pingKey, sceneId: e.sceneId, x: e.x, y: e.y, userId: e.userId };
      useRpg.setState((st) => ({ pings: [...st.pings.slice(-8), ping] }));
      setTimeout(() => useRpg.setState((st) => ({ pings: st.pings.filter((p) => p.key !== ping.key) })), 2600);
      break;
    }
  }
});

// -------------------------------------------------------- o painel ------
export const closeRpgSide = () => useRpg.setState({ side: null, editing: null });
export function openRpgSide(serverId: ID, sheetId: ID | null = null) {
  useRpg.setState({ side: { serverId, sheetId }, editing: null });
  void loadRpg(serverId);
}

// ---------------------------------------------------- servidor ----------
async function run<T>(p: Promise<T>, fallback: string): Promise<T | null> {
  try {
    return await p;
  } catch (err: any) {
    toast(err?.message || fallback, 'error');
    return null;
  }
}

export const setRpgMode = (serverId: ID, body: Partial<Pick<RpgConfig, 'on' | 'title' | 'template' | 'rolls'>>) =>
  api<Server>('PUT', `/servers/${serverId}/rpg`, body);

export async function createSheet(serverId: ID, body: Partial<RpgSheet> & { name: string; portrait?: ID | null }) {
  const sheet = await run(api<RpgSheet>('POST', `/servers/${serverId}/rpg/sheets`, body), 'Não deu para criar a ficha.');
  if (sheet) putSheet(sheet);
  return sheet;
}

export async function saveSheet(id: ID, body: Record<string, unknown>) {
  const sheet = await run(api<RpgSheet>('PATCH', `/rpg/sheets/${id}`, body), 'Não deu para salvar a ficha.');
  if (sheet) putSheet(sheet);
  return sheet;
}

export async function deleteSheet(sheet: RpgSheet) {
  const ok = await run(api('DELETE', `/rpg/sheets/${sheet.id}`), 'Não deu para apagar a ficha.');
  if (ok) patch(sheet.serverId, (d) => ({ sheets: without(d.sheets, sheet.id) }));
}

/** Dano, cura e ajuste: `delta` soma, `cur`/`max` põem o valor. */
export async function changeBar(sheet: RpgSheet, bar: string, change: { delta?: number; cur?: number; max?: number }) {
  // mexe já na tela; o servidor confirma (ou desfaz) logo depois
  const now = sheet.bars[bar];
  if (now && change.delta !== undefined) putSheet({ ...sheet, bars: { ...sheet.bars, [bar]: { ...now, cur: Math.max(0, Math.min(now.max, now.cur + change.delta)) } } });
  const out = await run(api<RpgSheet>('POST', `/rpg/sheets/${sheet.id}/bar`, { bar, ...change }), 'Não deu para mudar a barra.');
  putSheet(out ?? sheet);
}

export async function restGroup(serverId: ID, sheetIds: ID[] | null = null) {
  const r = await run(api<{ rested: number }>('POST', `/servers/${serverId}/rpg/rest`, { sheetIds }), 'Não deu para descansar agora.');
  if (r) toast(r.rested ? (sheetIds?.length === 1 ? 'Descansou.' : 'O grupo descansou.') : 'Ninguém para descansar.', 'ok');
}

export type RollWhat =
  | { kind: 'action'; id: ID }
  | { kind: 'skill'; id: ID }
  | { kind: 'stat'; id: ID }
  | { kind: 'formula'; formula: string; label?: string };

/** O canal aberto agora, se for deste servidor (a rolagem cai nele). */
function hereChannel(serverId: ID): ID | null {
  const s = get();
  if (s.view.kind !== 'server' || s.view.serverId !== serverId || isMesa(s.view.channelId)) return null;
  const ch = s.view.channelId ? s.channels[s.view.channelId] : null;
  return ch && ch.type !== 'tasks' ? ch.id : null;
}

export async function rpgRoll(serverId: ID, what: RollWhat, sheetId: ID | null, opts: { secret?: boolean } = {}) {
  const r = await run(
    api<{ roll: RpgRoll; message: Message | null }>('POST', `/servers/${serverId}/rpg/roll`, {
      sheetId,
      what,
      channelId: hereChannel(serverId),
      secret: Boolean(opts.secret),
    }),
    'Não deu para rolar agora.',
  );
  if (r && opts.secret) toast(`Só você viu · ${rpgRollText(r.roll)}`, 'info');
  return r;
}

// ------------------------------------------------------------ mesa ------
export async function createScene(serverId: ID, name: string) {
  const scene = await run(api<RpgScene>('POST', `/servers/${serverId}/rpg/scenes`, { name }), 'Não deu para criar a cena.');
  if (scene) {
    putScene(scene);
    useRpg.setState((st) => ({ look: { ...st.look, [serverId]: scene.id } }));
  }
  return scene;
}

export async function saveScene(scene: RpgScene, body: Record<string, unknown>) {
  const out = await run(api<RpgScene>('PATCH', `/rpg/scenes/${scene.id}`, body), 'Não deu para salvar a cena.');
  if (out) putScene(out);
  return out;
}

export async function deleteScene(scene: RpgScene) {
  const ok = await run(api('DELETE', `/rpg/scenes/${scene.id}`), 'Não deu para apagar a cena.');
  if (ok) patch(scene.serverId, (d) => ({ scenes: without(d.scenes, scene.id) }));
}

export const showScene = (serverId: ID, sceneId: ID) => run(api('PUT', `/servers/${serverId}/rpg/scene`, { sceneId }), 'Não deu para trocar a cena.');

export async function addToken(scene: RpgScene, body: Partial<RpgToken>) {
  const token = await run(api<RpgToken>('POST', `/rpg/scenes/${scene.id}/tokens`, body), 'Não deu para pôr a peça.');
  if (token) putToken(scene.serverId, scene.id, token);
  return token;
}

export async function moveToken(scene: RpgScene, token: RpgToken, body: Partial<RpgToken>) {
  putToken(scene.serverId, scene.id, { ...token, ...body });
  const out = await run(api<RpgToken>('PATCH', `/rpg/scenes/${scene.id}/tokens/${token.id}`, body), 'Não deu para mexer na peça.');
  putToken(scene.serverId, scene.id, out ?? token);
}

export async function removeToken(scene: RpgScene, token: RpgToken) {
  const ok = await run(api('DELETE', `/rpg/scenes/${scene.id}/tokens/${token.id}`), 'Não deu para tirar a peça.');
  if (ok) patch(scene.serverId, (d) => ({ scenes: { ...d.scenes, [scene.id]: { ...scene, tokens: scene.tokens.filter((t) => t.id !== token.id) } } }));
}

export const pingAt = (scene: RpgScene, x: number, y: number) => api('POST', `/rpg/scenes/${scene.id}/ping`, { x, y }).catch(() => {});

// ------------------------------------------- biblioteca de personagens --
/** "goblin_arqueiro-02.png" → "Goblin arqueiro 02" */
export function castName(file: string) {
  const base = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, RPG.nameMax) || 'Personagem';
}

/** Sobe as imagens e guarda cada uma como um personagem. Volta os que deram certo. */
export async function addCast(serverId: ID, files: File[], onEach?: (done: number, total: number) => void): Promise<RpgCast[]> {
  const out: RpgCast[] = [];
  const images = files.filter((f) => f.type.startsWith('image/'));
  for (const [i, file] of images.entries()) {
    onEach?.(i, images.length);
    try {
      const up = await uploadImage(file);
      const item = await api<RpgCast>('POST', `/servers/${serverId}/rpg/cast`, { name: castName(file.name), image: up.id });
      out.push(item);
      patch(serverId, (d) => ({ cast: d.cast.some((c) => c.id === item.id) ? d.cast : [...d.cast, item] }));
    } catch (err: any) {
      toast(err?.message || `Não deu para subir ${file.name}.`, 'error');
    }
  }
  onEach?.(images.length, images.length);
  return out;
}

/** O mestre escolhe se personagem novo entra na mesa escondido (fica salvo neste aparelho). */
const HIDE_KEY = 'sintonia.rpg.castHidden';
export const castHidden = () => localStorage.getItem(HIDE_KEY) === '1';
export const setCastHidden = (on: boolean) => localStorage.setItem(HIDE_KEY, on ? '1' : '0');

export async function renameCast(serverId: ID, item: RpgCast, name: string) {
  const n = name.trim().slice(0, RPG.nameMax);
  if (!n || n === item.name) return;
  patch(serverId, (d) => ({ cast: d.cast.map((c) => (c.id === item.id ? { ...c, name: n } : c)) }));
  await run(api('PATCH', `/servers/${serverId}/rpg/cast/${item.id}`, { name: n }), 'Não deu para mudar o nome.');
}

export async function removeCast(serverId: ID, item: RpgCast) {
  const ok = await run(api('DELETE', `/servers/${serverId}/rpg/cast/${item.id}`), 'Não deu para tirar o personagem.');
  if (ok) patch(serverId, (d) => ({ cast: d.cast.filter((c) => c.id !== item.id) }));
}
