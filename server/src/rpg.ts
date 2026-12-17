// ============================================================================
// Modo RPG — as rotas. O modo fica em servers.rpg; as fichas e as cenas da
// mesa, em tabelas próprias.
//
// Quem pode o quê:
//   • ligar, desligar e montar o modelo: quem edita o servidor ou o mestre;
//   • mestre (permissão "Mestre do RPG", e dono e admins): mexe em qualquer
//     ficha, vê o que está escondido, monta as cenas e mexe nas peças;
//   • jogador: cria até RPG.sheetsPerPlayer fichas suas, mexe nelas (se não
//     estiverem travadas), usa as ações e anda com as peças das fichas dele.
//
// O que está escondido não sai daqui: ficha escondida só chega ao mestre e ao
// dono; dos jogadores, só a cena que está na mesa, sem as peças escondidas.
// ============================================================================
import type { Hono } from 'hono';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import {
  actionsOf,
  barOf,
  defaultConfig,
  freshNumbers,
  parseFormula,
  planRoll,
  readChatDice,
  restBars,
  rollPlan,
  rpgRollText,
  RPG,
  sheetLookup,
  skillOf,
  statOf,
  type RpgAction,
  type RpgCast,
  type RpgConfig,
  type RpgRoll,
  type RpgScene,
  type RpgSheet,
  type RpgTemplate,
  type RpgToken,
} from '../../shared/rpg.ts';
import type { Channel, Member } from '../../shared/protocol.ts';
import { hasPerm, type PermKey } from '../../shared/perms.ts';
import { allow } from './auth.ts';
import { toAttachment, type Store } from './db.ts';
import { body, fail, type Env } from './http.ts';
import type { Hub } from './hub.ts';
import { newId } from './ids.ts';

interface Deps {
  store: Store;
  hub: Hub;
  requireMember: (serverId: string, userId: string, perm?: PermKey) => Member;
}

// ----------------------------------------------------------- validação ----
const key = z.string().trim().min(1).max(40).regex(/^[\w-]+$/, 'Identificador inválido.');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida.');
const name = (what: string) => z.string().trim().min(1, `Dê um nome ${what}.`).max(RPG.nameMax, `No máximo ${RPG.nameMax} caracteres.`);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const formula = z
  .string()
  .trim()
  .max(RPG.formulaMax)
  .refine((f) => !f || parseFormula(f), 'Não entendi a fórmula. Escreva como 1d20+{FOR}+2.');

const action = z.object({
  id: key,
  name: name('à ação'),
  roll: formula.default(''),
  costs: z.array(z.object({ bar: key, amount: int(0, RPG.barMax) })).max(RPG.costs).default([]),
  note: z.string().trim().max(RPG.actionNoteMax).default(''),
});

const unique = (list: { id: string }[]) => new Set(list.map((x) => x.id)).size === list.length;

const template = z
  .object({
    name: z.string().trim().max(RPG.nameMax).default(''),
    test: formula.refine(Boolean, 'O teste precisa de uma fórmula.'),
    bars: z
      .array(z.object({ id: key, name: name('à barra'), color: hex, max: int(0, RPG.barMax), rest: z.enum(['full', 'half', 'none']) }))
      .max(RPG.bars, `No máximo ${RPG.bars} barras.`),
    stats: z
      .array(
        z.object({
          id: key,
          name: name('ao atributo'),
          short: z
            .string()
            .trim()
            .min(1, 'Dê uma sigla ao atributo.')
            .max(RPG.shortMax, `Sigla de até ${RPG.shortMax} letras.`)
            .regex(/^[\p{L}\d]+$/u, 'A sigla é só letras.'),
          value: int(RPG.statMin, RPG.statMax),
        }),
      )
      .max(RPG.stats, `No máximo ${RPG.stats} atributos.`),
    skills: z.array(z.object({ id: key, name: name('à perícia'), stat: key.nullable() })).max(RPG.skills, `No máximo ${RPG.skills} perícias.`),
    actions: z.array(action).max(RPG.actions, `No máximo ${RPG.actions} ações.`),
    info: z.array(z.object({ id: key, name: name('ao campo') })).max(RPG.info, `No máximo ${RPG.info} campos no topo.`).default([]),
  })
  .superRefine((t, ctx) => {
    const bad = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (![t.bars, t.stats, t.skills, t.actions, t.info].every(unique)) bad('Tem dois itens com o mesmo identificador.');
    if (new Set(t.stats.map((s) => s.short.toUpperCase())).size !== t.stats.length) bad('Dois atributos com a mesma sigla.');
    if (t.skills.some((s) => s.stat && !t.stats.some((x) => x.id === s.stat))) bad('Uma perícia usa um atributo que não existe.');
    if (t.actions.some((a) => a.costs.some((c) => !t.bars.some((b) => b.id === c.bar)))) bad('Uma ação gasta de uma barra que não existe.');
    // as fórmulas só podem usar o que existe na ficha
    const blank = freshNumbers(t as RpgTemplate);
    const look = sheetLookup(t as RpgTemplate, blank);
    const testLook = sheetLookup(t as RpgTemplate, blank, { ATR: 1, BON: 0 });
    const problem = (f: string, l: typeof look) => {
      const terms = f ? parseFormula(f) : null;
      const plan = terms && planRoll(terms, l);
      return typeof plan === 'string' ? plan : null;
    };
    const p = problem(t.test, testLook) ?? t.actions.map((a) => a.roll && problem(a.roll, look)).find(Boolean);
    if (p) bad(p);
  });

const configBody = z.object({
  on: z.boolean().optional(),
  title: z.string().trim().max(RPG.titleMax, `No máximo ${RPG.titleMax} caracteres.`).optional(),
  template: template.optional(),
  rolls: key.nullable().optional(),
});

const sheetBody = z.object({
  name: name('ao personagem'),
  color: hex,
  /** id do upload novo, o id da foto que já está, ou null */
  portrait: key.nullable(),
  ownerId: key.nullable(),
  hidden: z.boolean(),
  locked: z.boolean(),
  bars: z.record(key, z.object({ cur: int(-RPG.barMax, RPG.barMax), max: int(0, RPG.barMax) })).refine((r) => Object.keys(r).length <= 40),
  stats: z.record(key, int(RPG.statMin, RPG.statMax)).refine((r) => Object.keys(r).length <= 40),
  skills: z.record(key, int(RPG.statMin, RPG.statMax)).refine((r) => Object.keys(r).length <= 80),
  actions: z.array(action).max(RPG.actions, `No máximo ${RPG.actions} ações próprias.`),
  conditions: z.array(z.string().trim().min(1).max(RPG.conditionMax)).max(RPG.conditions, `No máximo ${RPG.conditions} condições.`),
  notes: z.string().max(RPG.noteMax, `Anotações de até ${RPG.noteMax} caracteres.`),
  info: z.record(key, z.string().trim().max(RPG.infoMax, `Cada campo do topo tem até ${RPG.infoMax} caracteres.`)).refine((r) => Object.keys(r).length <= 20),
});

const rollBody = z.object({
  sheetId: key.nullable().default(null),
  what: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('action'), id: key }),
    z.object({ kind: z.literal('skill'), id: key }),
    z.object({ kind: z.literal('stat'), id: key }),
    z.object({ kind: z.literal('formula'), formula: z.string().trim().min(1).max(RPG.formulaMax), label: z.string().trim().max(RPG.labelMax).default('') }),
  ]),
  /** onde cai a rolagem (o canal aberto); sem ele, o canal das rolagens */
  channelId: key.nullable().default(null),
  /** só o mestre: rola sem ninguém ver */
  secret: z.boolean().default(false),
});

const gridBody = z.object({ cell: int(RPG.cellMin, RPG.cellMax), cols: int(1, RPG.gridMax), rows: int(1, RPG.gridMax), show: z.boolean() });
const sceneBody = z.object({
  name: name('à cena').optional(),
  map: key.nullable().optional(),
  grid: gridBody.optional(),
  fog: z.object({ on: z.boolean(), open: z.string().max(Math.ceil((RPG.gridMax * RPG.gridMax) / 6) + 8).regex(/^[A-Za-z0-9+/=]*$/) }).optional(),
});
const tokenBody = z.object({
  sheetId: key.nullable().optional(),
  /** a peça sai deste personagem da biblioteca (só o mestre) */
  castId: key.optional(),
  name: name('à peça').optional(),
  color: hex.optional(),
  x: z.number().min(-2).max(RPG.gridMax + 2).optional(),
  y: z.number().min(-2).max(RPG.gridMax + 2).optional(),
  size: z.number().min(0.5).max(RPG.tokenSizeMax).optional(),
  hidden: z.boolean().optional(),
});

const blankScene = (serverId: string, name: string, position: number): RpgScene => ({
  id: newId(),
  serverId,
  name,
  map: null,
  grid: { cell: 64, cols: 24, rows: 16, show: true },
  fog: { on: false, open: '' },
  tokens: [],
  position,
  updatedAt: Date.now(),
});

const roundHalf = (n: number) => Math.round(n * 2) / 2;

// --------------------------------------------------------------- rotas ----
export function mountRpg(app: Hono<Env>, { store, hub, requireMember }: Deps) {
  const isGm = (serverId: string, userId: string) => hasPerm(store.permsOf(serverId, userId), 'rpgMaster');

  function requireRpg(serverId: string, userId: string) {
    requireMember(serverId, userId);
    const cfg = store.rpgOf(serverId);
    if (!cfg?.on) fail(400, 'rpg_off', 'O modo RPG está desligado neste servidor.');
    return cfg!;
  }
  function requireGm(serverId: string, userId: string) {
    const cfg = requireRpg(serverId, userId);
    if (!isGm(serverId, userId)) fail(403, 'forbidden', 'Só o mestre faz isso.');
    return cfg;
  }

  // ------------------------------------------------ quem vê o quê --------
  const canSeeSheet = (s: RpgSheet, userId: string) => !s.hidden || s.ownerId === userId || isGm(s.serverId, userId);

  function sceneFor(scene: RpgScene, cfg: RpgConfig, userId: string): RpgScene | null {
    if (isGm(scene.serverId, userId)) return scene;
    if (scene.id !== cfg.scene) return null;
    return { ...scene, tokens: scene.tokens.filter((t) => !t.hidden) };
  }

  function sendSheet(sheet: RpgSheet) {
    for (const u of store.memberIds(sheet.serverId)) {
      hub.toUser(u, canSeeSheet(sheet, u) ? { t: 'rpg.sheet', serverId: sheet.serverId, sheet } : { t: 'rpg.sheet.delete', serverId: sheet.serverId, id: sheet.id });
    }
  }

  function sendScene(scene: RpgScene, cfg = store.rpgOf(scene.serverId)!) {
    for (const u of store.memberIds(scene.serverId)) {
      const out = sceneFor(scene, cfg, u);
      hub.toUser(u, out ? { t: 'rpg.scene', serverId: scene.serverId, scene: out } : { t: 'rpg.scene.delete', serverId: scene.serverId, id: scene.id });
    }
  }

  function sendToken(scene: RpgScene, token: RpgToken) {
    const cfg = store.rpgOf(scene.serverId)!;
    for (const u of store.memberIds(scene.serverId)) {
      if (isGm(scene.serverId, u)) hub.toUser(u, { t: 'rpg.token', serverId: scene.serverId, sceneId: scene.id, token });
      else if (scene.id === cfg.scene)
        hub.toUser(u, token.hidden ? { t: 'rpg.token.delete', serverId: scene.serverId, sceneId: scene.id, id: token.id } : { t: 'rpg.token', serverId: scene.serverId, sceneId: scene.id, token });
    }
  }

  const publish = (serverId: string, cfg: RpgConfig) => {
    const server = store.setRpg(serverId, cfg);
    hub.toServer(serverId, { t: 'server.update', server });
    return server;
  };

  // ---------------------------------------------------- imagens ---------
  /** Foto ou mapa: o id que já estava continua; um upload novo é preso ao servidor e o antigo, solto. */
  function takeImage(serverId: string, userId: string, wanted: string | null, current: { id: string } | null) {
    if (wanted === (current?.id ?? null)) return { keep: true as const };
    let image: { id: string; url: string; width: number; height: number } | null = null;
    if (wanted) {
      const row = store.unusedUpload(wanted, userId);
      if (!row) fail(400, 'bad_attachment', 'Essa imagem não está mais disponível. Envie de novo.');
      const a = toAttachment(row!);
      if (!a.mime.startsWith('image/')) fail(400, 'not_image', 'Isso não é uma imagem.');
      store.claimRpgImage(a.id, serverId);
      image = { id: a.id, url: a.url, width: a.width ?? 1, height: a.height ?? 1 };
    }
    if (current) store.claimRpgImage(current.id, null);
    return { keep: false as const, image };
  }

  /** A arte de um personagem só é solta quando nada mais usa: nem a biblioteca, nem peça de cena nenhuma. */
  const freeArt = (serverId: string, imageIds: (string | undefined)[]) => {
    const cast = store.rpgCast(serverId);
    const scenes = store.rpgScenes(serverId);
    for (const id of new Set(imageIds.filter(Boolean) as string[])) {
      const used = cast.some((x) => x.image.id === id) || scenes.some((s) => s.tokens.some((t) => t.image?.id === id));
      if (!used) store.claimRpgImage(id, null);
    }
  };

  // ----------------------------------------------------- o modo ---------
  app.get('/servers/:id/rpg', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const cfg = requireRpg(id, me.id);
    return c.json({
      sheets: store.rpgSheets(id).filter((s) => canSeeSheet(s, me.id)),
      scenes: store.rpgScenes(id).map((s) => sceneFor(s, cfg, me.id)).filter(Boolean),
      cast: isGm(id, me.id) ? store.rpgCast(id) : [],
    });
  });

  app.put('/servers/:id/rpg', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireMember(id, me.id);
    if (!hasPerm(store.permsOf(id, me.id), 'manageServer') && !isGm(id, me.id)) fail(403, 'forbidden', 'Só quem edita o servidor ou o mestre mexe no modo RPG.');
    if (!allow(`rpg-mode:${me.id}`, 10, 0.2)) fail(429, 'slow_down', 'Calma! Espere um pouco para mudar de novo.');
    const input = await body(c, configBody);
    const cfg: RpgConfig = store.rpgOf(id) ?? defaultConfig();
    if (input.title !== undefined) cfg.title = input.title;
    if (input.template) cfg.template = input.template as RpgTemplate;
    if (input.rolls !== undefined) {
      const ch = input.rolls ? store.channel(input.rolls) : null;
      if (input.rolls && (!ch || ch.serverId !== id || ch.type === 'tasks')) fail(400, 'bad_channel', 'Escolha um canal de texto deste servidor.');
      cfg.rolls = input.rolls;
    }
    if (input.on !== undefined && input.on !== cfg.on) {
      cfg.on = input.on;
      cfg.at = Date.now();
      // primeira vez: a mesa já vem com uma cena em branco
      if (cfg.on && !store.rpgScenes(id).length) {
        const scene = store.saveRpgScene(blankScene(id, 'Mesa', 0));
        cfg.scene = scene.id;
      }
    }
    return c.json(publish(id, cfg));
  });

  // ---------------------------------------------------- fichas ----------
  function requireSheet(sheetId: string, userId: string) {
    const sheet = store.rpgSheet(sheetId);
    if (!sheet || !store.member(sheet.serverId, userId) || !canSeeSheet(sheet, userId)) fail(404, 'not_found', 'Essa ficha não existe mais.');
    const cfg = requireRpg(sheet!.serverId, userId);
    return { sheet: sheet!, cfg, gm: isGm(sheet!.serverId, userId) };
  }

  /** O que o jogador pode mexer: a ficha dele, destravada. O mestre, tudo. */
  function requireEdit(sheetId: string, userId: string) {
    const out = requireSheet(sheetId, userId);
    if (!out.gm && (out.sheet.ownerId !== userId || out.sheet.locked)) {
      fail(403, 'forbidden', out.sheet.ownerId === userId ? 'O mestre travou essa ficha.' : 'Essa ficha não é sua.');
    }
    return out;
  }

  function cleanOwner(serverId: string, ownerId: string | null) {
    if (ownerId && !store.member(serverId, ownerId)) fail(400, 'not_member', 'Essa pessoa não está no servidor.');
    return ownerId;
  }

  app.post('/servers/:id/rpg/sheets', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const cfg = requireRpg(id, me.id);
    if (!allow(`rpg-sheet:${me.id}`, 10, 0.2)) fail(429, 'slow_down', 'Calma! Muitas fichas de uma vez.');
    const gm = isGm(id, me.id);
    const input = await body(c, sheetBody.partial({ color: true, portrait: true, ownerId: true, hidden: true, locked: true, bars: true, stats: true, skills: true, actions: true, conditions: true, notes: true, info: true }));
    if (store.rpgSheetCount(id) >= RPG.sheetsPerServer) fail(400, 'too_many', `O servidor já tem ${RPG.sheetsPerServer} fichas.`);
    const ownerId = gm ? cleanOwner(id, input.ownerId === undefined ? me.id : input.ownerId) : me.id;
    if (!gm && store.rpgSheetCount(id, me.id) >= RPG.sheetsPerPlayer) fail(400, 'too_many', `Cada jogador tem até ${RPG.sheetsPerPlayer} fichas. Peça ao mestre para criar outra.`);
    const fresh = freshNumbers(cfg.template);
    const now = Date.now();
    const pic = takeImage(id, me.id, input.portrait ?? null, null);
    const sheet = store.saveRpgSheet({
      id: newId(),
      serverId: id,
      ownerId,
      name: input.name,
      color: input.color ?? '#bcb4a4',
      portrait: pic.keep ? null : pic.image && { id: pic.image.id, url: pic.image.url },
      hidden: gm ? (input.hidden ?? false) : false,
      locked: gm ? (input.locked ?? false) : false,
      bars: { ...fresh.bars, ...input.bars },
      stats: { ...fresh.stats, ...input.stats },
      skills: { ...fresh.skills, ...input.skills },
      actions: (input.actions ?? []) as RpgAction[],
      conditions: input.conditions ?? [],
      notes: input.notes ?? '',
      info: input.info ?? {},
      createdAt: now,
      updatedAt: now,
    });
    sendSheet(sheet);
    return c.json(sheet, 201);
  });

  app.patch('/rpg/sheets/:id', async (c) => {
    const me = c.get('user');
    if (!allow(`rpg-edit:${me.id}`, 30, 3)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const { sheet, gm } = requireEdit(c.req.param('id'), me.id);
    const input = await body(c, sheetBody.partial());
    const next: RpgSheet = { ...sheet };
    if (input.name !== undefined) next.name = input.name;
    if (input.color !== undefined) next.color = input.color;
    if (input.bars) next.bars = { ...sheet.bars, ...input.bars };
    if (input.stats) next.stats = { ...sheet.stats, ...input.stats };
    if (input.skills) next.skills = { ...sheet.skills, ...input.skills };
    if (input.actions) next.actions = input.actions as RpgAction[];
    if (input.conditions) next.conditions = input.conditions;
    if (input.notes !== undefined) next.notes = input.notes;
    if (input.info) next.info = { ...sheet.info, ...input.info };
    if (gm) {
      if (input.hidden !== undefined) next.hidden = input.hidden;
      if (input.locked !== undefined) next.locked = input.locked;
      if (input.ownerId !== undefined) next.ownerId = cleanOwner(sheet.serverId, input.ownerId);
    }
    if (input.portrait !== undefined) {
      const pic = takeImage(sheet.serverId, me.id, input.portrait, sheet.portrait);
      if (!pic.keep) next.portrait = pic.image && { id: pic.image.id, url: pic.image.url };
    }
    for (const b of Object.values(next.bars)) b.cur = Math.min(b.cur, b.max);
    const saved = store.saveRpgSheet(next);
    // a ficha escondida que era de alguém e mudou de dono: quem perdeu deixa de ver
    sendSheet(saved);
    if (input.name !== undefined || input.color !== undefined) syncTokens(saved);
    return c.json(saved);
  });

  /** Nome e cor das peças acompanham a ficha. */
  function syncTokens(sheet: RpgSheet) {
    for (const scene of store.rpgScenes(sheet.serverId)) {
      if (!scene.tokens.some((t) => t.sheetId === sheet.id)) continue;
      scene.tokens = scene.tokens.map((t) => (t.sheetId === sheet.id ? { ...t, name: sheet.name, color: sheet.color } : t));
      sendScene(store.saveRpgScene(scene));
    }
  }

  app.delete('/rpg/sheets/:id', (c) => {
    const me = c.get('user');
    const { sheet, gm } = requireSheet(c.req.param('id'), me.id);
    if (!gm && sheet.ownerId !== me.id) fail(403, 'forbidden', 'Essa ficha não é sua.');
    store.deleteRpgSheet(sheet.id);
    if (sheet.portrait) store.claimRpgImage(sheet.portrait.id, null);
    hub.toServer(sheet.serverId, { t: 'rpg.sheet.delete', serverId: sheet.serverId, id: sheet.id });
    // as peças dela saem da mesa
    for (const scene of store.rpgScenes(sheet.serverId)) {
      if (!scene.tokens.some((t) => t.sheetId === sheet.id)) continue;
      scene.tokens = scene.tokens.filter((t) => t.sheetId !== sheet.id);
      sendScene(store.saveRpgScene(scene));
    }
    return c.json({ ok: true });
  });

  /** Dano, cura, gasto: soma (delta) ou põe um valor (cur/max) numa barra. */
  app.post('/rpg/sheets/:id/bar', async (c) => {
    const me = c.get('user');
    if (!allow(`rpg-edit:${me.id}`, 30, 3)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const { sheet, cfg } = requireEdit(c.req.param('id'), me.id);
    const input = await body(
      c,
      z.object({ bar: key, delta: int(-RPG.barMax, RPG.barMax).optional(), cur: int(-RPG.barMax, RPG.barMax).optional(), max: int(0, RPG.barMax).optional() }),
    );
    const bar = cfg.template.bars.find((b) => b.id === input.bar);
    if (!bar) fail(404, 'not_found', 'Essa barra não existe mais no modelo.');
    const now = barOf(sheet, bar!);
    const max = input.max ?? now.max;
    const cur = Math.max(0, Math.min(max, input.cur ?? now.cur + (input.delta ?? 0)));
    const saved = store.saveRpgSheet({ ...sheet, bars: { ...sheet.bars, [bar!.id]: { cur, max } } });
    sendSheet(saved);
    return c.json(saved);
  });

  /** O descanso do mestre: as fichas escolhidas (ou todas as que aparecem) recuperam como o modelo manda. */
  app.post('/servers/:id/rpg/rest', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const cfg = requireGm(id, me.id);
    const input = await body(c, z.object({ sheetIds: z.array(key).max(RPG.sheetsPerServer).nullable().default(null) }));
    const list = store.rpgSheets(id).filter((s) => (input.sheetIds ? input.sheetIds.includes(s.id) : !s.hidden));
    for (const s of list) sendSheet(store.saveRpgSheet({ ...s, bars: restBars(cfg.template, s) }));
    return c.json({ rested: list.length });
  });

  // ----------------------------------------------------- rolagens -------
  /** Onde a rolagem cai: o canal pedido, o das rolagens ou o primeiro de texto que a pessoa vê. */
  function rollChannel(serverId: string, userId: string, cfg: RpgConfig, wanted: string | null): Channel {
    if (!hasPerm(store.permsOf(serverId, userId), 'send')) fail(403, 'forbidden', 'Seu cargo não deixa escrever.');
    const ok = (ch: Channel | null): ch is Channel => Boolean(ch && ch.serverId === serverId && ch.type !== 'tasks' && store.canSee(ch, userId));
    for (const cid of [wanted, cfg.rolls]) {
      const ch = cid ? store.channel(cid) : null;
      if (ok(ch)) return ch;
    }
    const first = store.channelsOf(serverId).find((ch) => ch.type === 'text' && store.canSee(ch, userId));
    if (!first) fail(400, 'no_channel', 'Não tem canal de texto para mandar a rolagem.');
    return first!;
  }

  const rand = (sides: number) => randomInt(1, sides + 1);

  app.post('/servers/:id/rpg/roll', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const cfg = requireRpg(id, me.id);
    if (!allow(`msg:${me.id}`, 8, 2)) fail(429, 'slow_down', 'Calma! Você está rolando rápido demais.');
    const input = await body(c, rollBody);
    const gm = isGm(id, me.id);
    if (input.secret && !gm) fail(403, 'forbidden', 'Só o mestre rola escondido.');
    let sheet: RpgSheet | null = null;
    if (input.sheetId) {
      sheet = requireSheet(input.sheetId, me.id).sheet;
      if (sheet.serverId !== id) fail(404, 'not_found', 'Essa ficha não existe mais.');
      if (!gm && sheet.ownerId !== me.id) fail(403, 'forbidden', 'Essa ficha não é sua.');
    }
    const t = cfg.template;
    const what = input.what;
    let formula = '';
    let label = '';
    let extra: Record<string, number> = {};
    // no teste, {ATR} e {BON} aparecem com o nome de verdade: "+3 FOR +2 Luta"
    let names: { ATR?: string; BON?: string } = {};
    let action: RpgAction | null = null;
    if (what.kind === 'formula') {
      formula = what.formula;
      label = what.label;
    } else {
      if (!sheet) fail(400, 'no_sheet', 'Escolha a ficha.');
      if (what.kind === 'action') {
        action = actionsOf(t, sheet!).find((a) => a.id === what.id) ?? null;
        if (!action) fail(404, 'not_found', 'Essa ação não existe mais.');
        formula = action!.roll;
        label = action!.name;
      } else if (what.kind === 'skill') {
        const skill = t.skills.find((s) => s.id === what.id);
        if (!skill) fail(404, 'not_found', 'Essa perícia não existe mais.');
        const stat = t.stats.find((s) => s.id === skill!.stat);
        extra = { ATR: stat ? statOf(sheet!, stat) : 0, BON: skillOf(sheet!, skill!) };
        names = { ATR: stat?.short, BON: skill!.name };
        formula = t.test;
        label = skill!.name;
      } else {
        const stat = t.stats.find((s) => s.id === what.id);
        if (!stat) fail(404, 'not_found', 'Esse atributo não existe mais.');
        extra = { ATR: statOf(sheet!, stat!), BON: 0 };
        names = { ATR: stat!.short };
        formula = t.test;
        label = stat!.name;
      }
    }

    // a conta antes de gastar: fórmula errada não come a energia
    let rolled: Pick<RpgRoll, 'ask' | 'groups' | 'mods' | 'total' | 'crit'> = { ask: '', groups: [], mods: [], total: 0, crit: null };
    if (formula) {
      const terms = parseFormula(formula);
      if (!terms) fail(400, 'bad_formula', 'Não entendi a fórmula.');
      const plan = planRoll(terms!, sheetLookup(t, sheet, extra));
      if (typeof plan === 'string') fail(400, 'bad_formula', plan);
      rolled = rollPlan(plan as Exclude<typeof plan, string>, rand);
      if (what.kind === 'skill' || what.kind === 'stat') rolled = renameTest(rolled, names);
    }

    const spent: RpgRoll['spent'] = [];
    if (action && sheet && action.costs.length) {
      const bars = { ...sheet.bars };
      for (const cost of action.costs) {
        const bar = t.bars.find((b) => b.id === cost.bar);
        if (!bar || !cost.amount) continue;
        const now = bars[bar.id] ?? barOf(sheet, bar);
        if (now.cur < cost.amount) fail(400, 'not_enough', `${sheet.name} não tem ${bar.name} que chegue: tem ${now.cur}, a ação gasta ${cost.amount}.`);
        bars[bar.id] = { ...now, cur: now.cur - cost.amount };
        spent.push({ name: bar.name, color: bar.color, amount: cost.amount, left: now.cur - cost.amount });
      }
      sheet = store.saveRpgSheet({ ...sheet, bars });
      sendSheet(sheet);
    }

    const roll: RpgRoll = { kind: 'rpg', label: label.slice(0, RPG.labelMax), who: sheet?.name ?? null, color: sheet?.color ?? null, spent, ...rolled };
    if (input.secret) return c.json({ roll, message: null });
    const ch = rollChannel(id, me.id, cfg, input.channelId);
    const message = store.createMessage(ch.id, me.id, rpgRollText(roll), undefined, { roll });
    hub.toChannel(ch.id, { t: 'message.create', message, author: store.publicUser(me.id)! });
    return c.json({ roll, message });
  });

  // ------------------------------------------------------ a mesa --------
  function requireScene(sceneId: string, userId: string, gmOnly = true) {
    const scene = store.rpgScene(sceneId);
    if (!scene || !store.member(scene.serverId, userId)) fail(404, 'not_found', 'Essa cena não existe mais.');
    const cfg = gmOnly ? requireGm(scene!.serverId, userId) : requireRpg(scene!.serverId, userId);
    if (!sceneFor(scene!, cfg, userId)) fail(404, 'not_found', 'Essa cena não está na mesa.');
    return { scene: scene!, cfg };
  }

  app.post('/servers/:id/rpg/scenes', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireGm(id, me.id);
    const input = await body(c, z.object({ name: name('à cena') }));
    const all = store.rpgScenes(id);
    if (all.length >= RPG.scenes) fail(400, 'too_many', `No máximo ${RPG.scenes} cenas.`);
    const scene = store.saveRpgScene(blankScene(id, input.name, (all.at(-1)?.position ?? -1) + 1));
    sendScene(scene);
    return c.json(scene, 201);
  });

  app.patch('/rpg/scenes/:id', async (c) => {
    const me = c.get('user');
    const { scene } = requireScene(c.req.param('id'), me.id);
    if (!allow(`rpg-scene:${me.id}`, 30, 3)) fail(429, 'slow_down', 'Calma! Muitas mudanças de uma vez.');
    const input = await body(c, sceneBody);
    const next: RpgScene = { ...scene };
    if (input.name !== undefined) next.name = input.name;
    if (input.grid) next.grid = input.grid;
    if (input.map !== undefined) {
      const pic = takeImage(scene.serverId, me.id, input.map, scene.map);
      if (!pic.keep) next.map = pic.image;
    }
    // com mapa, a grade cobre a imagem inteira
    if (next.map && (input.map !== undefined || input.grid)) {
      next.grid = {
        ...next.grid,
        cols: Math.min(RPG.gridMax, Math.max(1, Math.ceil(next.map.width / next.grid.cell))),
        rows: Math.min(RPG.gridMax, Math.max(1, Math.ceil(next.map.height / next.grid.cell))),
      };
    }
    if (input.fog) next.fog = input.fog;
    const saved = store.saveRpgScene(next);
    sendScene(saved);
    return c.json(saved);
  });

  app.delete('/rpg/scenes/:id', (c) => {
    const me = c.get('user');
    const { scene, cfg } = requireScene(c.req.param('id'), me.id);
    store.deleteRpgScene(scene.id);
    if (scene.map) store.claimRpgImage(scene.map.id, null);
    freeArt(scene.serverId, scene.tokens.map((t) => t.image?.id));
    hub.toServer(scene.serverId, { t: 'rpg.scene.delete', serverId: scene.serverId, id: scene.id });
    if (cfg.scene === scene.id) publish(scene.serverId, { ...cfg, scene: store.rpgScenes(scene.serverId)[0]?.id ?? null });
    return c.json({ ok: true });
  });

  /** Põe a cena na mesa: é ela que os jogadores veem. */
  app.put('/servers/:id/rpg/scene', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    const cfg = requireGm(id, me.id);
    const { sceneId } = await body(c, z.object({ sceneId: key }));
    const scene = store.rpgScene(sceneId);
    if (!scene || scene.serverId !== id) fail(404, 'not_found', 'Essa cena não existe mais.');
    const old = cfg.scene ? store.rpgScene(cfg.scene) : null;
    const next = { ...cfg, scene: sceneId };
    publish(id, next);
    sendScene(scene!, next);
    if (old && old.id !== sceneId) sendScene(old, next);
    return c.json({ ok: true });
  });

  /** Peça nova. O jogador só põe a peça de uma ficha dele (uma por cena). */
  app.post('/rpg/scenes/:id/tokens', async (c) => {
    const me = c.get('user');
    const { scene } = requireScene(c.req.param('id'), me.id, false);
    const gm = isGm(scene.serverId, me.id);
    const input = await body(c, tokenBody);
    if (scene.tokens.length >= RPG.tokens) fail(400, 'too_many', `No máximo ${RPG.tokens} peças por cena.`);
    const sheet = input.sheetId ? store.rpgSheet(input.sheetId) : null;
    if (input.sheetId && (!sheet || sheet.serverId !== scene.serverId || !canSeeSheet(sheet, me.id))) fail(404, 'not_found', 'Essa ficha não existe mais.');
    if (!gm) {
      if (!sheet || sheet.ownerId !== me.id) fail(403, 'forbidden', 'Você só põe na mesa a peça da sua ficha.');
      if (scene.tokens.some((t) => t.sheetId === sheet!.id)) fail(400, 'already', 'Sua peça já está na mesa.');
    }
    const cast = input.castId && !sheet ? store.rpgCast(scene.serverId).find((x) => x.id === input.castId) : null;
    if (input.castId && !sheet && (!gm || !cast)) fail(404, 'not_found', 'Esse personagem não está mais na biblioteca.');
    if (!input.sheetId && !input.name && !cast) fail(400, 'invalid', 'Dê um nome à peça.', 'name');
    const size = input.size ?? cast?.size ?? 1;
    const token: RpgToken = {
      id: newId(),
      sheetId: sheet?.id ?? null,
      name: sheet?.name ?? input.name ?? cast!.name,
      color: sheet?.color ?? input.color ?? cast?.color ?? '#bcb4a4',
      x: Math.max(0, Math.min(scene.grid.cols - size, roundHalf(input.x ?? Math.floor(scene.grid.cols / 2)))),
      y: Math.max(0, Math.min(scene.grid.rows - size, roundHalf(input.y ?? Math.floor(scene.grid.rows / 2)))),
      size,
      hidden: gm ? (input.hidden ?? false) : false,
      image: cast ? { id: cast.image.id, url: cast.image.url } : null,
      castId: cast?.id ?? null,
    };
    const saved = store.saveRpgScene({ ...scene, tokens: [...scene.tokens, token] });
    sendToken(saved, token);
    return c.json(token, 201);
  });

  app.patch('/rpg/scenes/:sid/tokens/:tid', async (c) => {
    const me = c.get('user');
    if (!allow(`rpg-move:${me.id}`, 40, 8)) fail(429, 'slow_down', 'Calma! Muitas peças andando de uma vez.');
    const { scene } = requireScene(c.req.param('sid'), me.id, false);
    const token = scene.tokens.find((t) => t.id === c.req.param('tid'));
    if (!token || (token.hidden && !isGm(scene.serverId, me.id))) fail(404, 'not_found', 'Essa peça não está mais na mesa.');
    const gm = isGm(scene.serverId, me.id);
    const input = await body(c, tokenBody);
    const mine = token!.sheetId && store.rpgSheet(token!.sheetId)?.ownerId === me.id;
    const onlyMoves = Object.keys(input).every((k) => k === 'x' || k === 'y');
    if (!gm && !(mine && onlyMoves)) fail(403, 'forbidden', 'Você só anda com a sua peça.');
    const next: RpgToken = { ...token! };
    if (input.x !== undefined) next.x = Math.max(0, Math.min(scene.grid.cols - 1, roundHalf(input.x)));
    if (input.y !== undefined) next.y = Math.max(0, Math.min(scene.grid.rows - 1, roundHalf(input.y)));
    if (input.size !== undefined) next.size = input.size;
    if (input.hidden !== undefined) next.hidden = input.hidden;
    if (input.name !== undefined && !next.sheetId) next.name = input.name;
    if (input.color !== undefined && !next.sheetId) next.color = input.color;
    const saved = store.saveRpgScene({ ...scene, tokens: scene.tokens.map((t) => (t.id === next.id ? next : t)) });
    sendToken(saved, next);
    return c.json(next);
  });

  app.delete('/rpg/scenes/:sid/tokens/:tid', (c) => {
    const me = c.get('user');
    const { scene } = requireScene(c.req.param('sid'), me.id);
    const tid = c.req.param('tid');
    const gone = scene.tokens.find((t) => t.id === tid);
    if (!gone) fail(404, 'not_found', 'Essa peça não está mais na mesa.');
    store.saveRpgScene({ ...scene, tokens: scene.tokens.filter((t) => t.id !== tid) });
    freeArt(scene.serverId, [gone!.image?.id]);
    hub.toServer(scene.serverId, { t: 'rpg.token.delete', serverId: scene.serverId, sceneId: scene.id, id: tid });
    return c.json({ ok: true });
  });

  // ------------------------------------------ biblioteca de personagens --
  /** A lista vai só para quem é mestre: monstro novo não estraga surpresa. */
  const sendCast = (serverId: string, cast: RpgCast[]) => {
    for (const u of store.memberIds(serverId)) if (isGm(serverId, u)) hub.toUser(u, { t: 'rpg.cast', serverId, cast });
  };
  const castBody = z.object({
    name: name('ao personagem'),
    /** id do upload da imagem */
    image: key,
    color: hex.optional(),
    size: z.number().min(0.5).max(RPG.tokenSizeMax).optional(),
  });

  app.post('/servers/:id/rpg/cast', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireGm(id, me.id);
    if (!allow(`rpg-cast:${me.id}`, 40, 2)) fail(429, 'slow_down', 'Calma! Muitas imagens de uma vez.');
    const input = await body(c, castBody);
    const cast = store.rpgCast(id);
    if (cast.length >= RPG.cast) fail(400, 'too_many', `A biblioteca guarda até ${RPG.cast} personagens. Tire alguns antes.`);
    const pic = takeImage(id, me.id, input.image, null);
    if (pic.keep || !pic.image) fail(400, 'bad_attachment', 'Essa imagem não está mais disponível. Envie de novo.');
    const item: RpgCast = { id: newId(), name: input.name, image: pic.image!, color: input.color ?? '#bcb4a4', size: input.size ?? 1 };
    const next = [...cast, item];
    store.setRpgCast(id, next);
    sendCast(id, next);
    return c.json(item, 201);
  });

  app.patch('/servers/:id/rpg/cast/:cid', async (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireGm(id, me.id);
    const input = await body(c, castBody.omit({ image: true }).partial());
    const cast = store.rpgCast(id);
    const item = cast.find((x) => x.id === c.req.param('cid'));
    if (!item) fail(404, 'not_found', 'Esse personagem não está mais na biblioteca.');
    const changed = { ...item!, ...input };
    const next = cast.map((x) => (x.id === changed.id ? changed : x));
    store.setRpgCast(id, next);
    sendCast(id, next);
    return c.json(changed);
  });

  app.delete('/servers/:id/rpg/cast/:cid', (c) => {
    const me = c.get('user');
    const id = c.req.param('id');
    requireGm(id, me.id);
    const cast = store.rpgCast(id);
    const item = cast.find((x) => x.id === c.req.param('cid'));
    if (!item) fail(404, 'not_found', 'Esse personagem não está mais na biblioteca.');
    const next = cast.filter((x) => x.id !== item!.id);
    store.setRpgCast(id, next);
    // as peças que já estão nas cenas continuam com a imagem
    freeArt(id, [item!.image.id]);
    sendCast(id, next);
    return c.json({ ok: true });
  });

  /** "Olha aqui": um aviso no mapa para quem está vendo a cena. */
  app.post('/rpg/scenes/:id/ping', async (c) => {
    const me = c.get('user');
    const { scene, cfg } = requireScene(c.req.param('id'), me.id, false);
    if (!allow(`rpg-ping:${me.id}`, 6, 1)) return c.json({ ok: false });
    const { x, y } = await body(c, z.object({ x: z.number().min(0).max(RPG.gridMax), y: z.number().min(0).max(RPG.gridMax) }));
    const ev = { t: 'rpg.ping', serverId: scene.serverId, sceneId: scene.id, x, y, userId: me.id } as const;
    for (const u of store.memberIds(scene.serverId)) if (sceneFor(scene, cfg, u)) hub.toUser(u, ev);
    return c.json({ ok: true });
  });
}

// ------------------------------------------------------- dado no chat ----
/**
 * Num servidor com o modo RPG ligado, mensagem que começa com um dado vira
 * rolagem. Os nomes (FOR, Luta…) vêm da ficha mais recente da pessoa.
 */
/** Troca ATR/BON do teste pelo atributo e pela perícia; bônus zero some da conta. */
function renameTest<T extends Pick<RpgRoll, 'ask' | 'mods'>>(r: T, names: { ATR?: string; BON?: string }): T {
  const mods = r.mods
    .filter((m) => !(m.label === 'BON' && (m.value === 0 || !names.BON)))
    .map((m) => (m.label === 'ATR' && names.ATR ? { ...m, label: names.ATR } : m.label === 'BON' && names.BON ? { ...m, label: names.BON.slice(0, 14) } : m));
  const zero = !r.mods.some((m) => m.label === 'BON' && m.value !== 0) || !names.BON;
  let ask = r.ask;
  if (names.ATR) ask = ask.replace(/\bATR\b/g, names.ATR);
  ask = zero ? ask.replace(/\s*[+−-]\s*BON\b/g, '') : ask.replace(/\bBON\b/g, 'bônus');
  return { ...r, ask, mods };
}

export function chatRoll(store: Store, serverId: string, userId: string, content: string): RpgRoll | null {
  const cfg = store.rpgOf(serverId);
  if (!cfg?.on || !content) return null;
  const sheet = store
    .rpgSheets(serverId)
    .filter((s) => s.ownerId === userId)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
  const look = sheetLookup(cfg.template, sheet);
  const read = readChatDice(content, (n) => look(n) !== undefined);
  if (!read) return null;
  const plan = planRoll(parseFormula(read.formula)!, look);
  if (typeof plan === 'string') return null;
  return { kind: 'rpg', label: read.label, who: sheet?.name ?? null, color: sheet?.color ?? null, spent: [], ...rollPlan(plan, (s) => randomInt(1, s + 1)) };
}
