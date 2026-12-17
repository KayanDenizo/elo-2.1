// A mesa do modo RPG: o mapa com a grade, as peças e a névoa.
//
// O mestre monta as cenas (cada uma com um mapa, que é uma imagem qualquer,
// inclusive as que você já usa em outras mesas), escolhe a que vai "para a
// mesa" e todo mundo vê a mesma. Cada jogador anda com a peça da própria
// ficha; o mestre anda com todas, esconde peças e pinta a névoa.
//
// Personagens sem ficha (monstros, NPCs, objetos) vêm da biblioteca do
// mestre, no jeito do Owlbear: sobe a imagem uma vez e arrasta para o mapa
// quantas vezes quiser. Soltar imagens do computador no mapa também serve.
//
// Arrastar o fundo move a mesa, a roda (ou pinça) aproxima, clique duplo
// aponta um lugar para todo mundo ("olha aqui").
import {
  ArrowsOut,
  CloudFog,
  Copy,
  Eye,
  EyeSlash,
  GridFour,
  ImageSquare,
  MapTrifold,
  Minus,
  PaintBrush,
  Plus,
  Trash,
  UploadSimple,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import type { ID } from '../../../shared/protocol.ts';
import { barOf, fogBits, fogEncode, inkOn, RPG, type RpgCast, type RpgRoll, type RpgScene, type RpgSheet, type RpgToken } from '../../../shared/rpg.ts';
import { pickImage, pickImages } from '../../lib/image.ts';
import { uploadImage } from '../../lib/actions.ts';
import {
  addCast,
  addToken,
  castHidden,
  createScene,
  deleteScene,
  isGm,
  loadRpg,
  moveToken,
  openRpgSide,
  pingAt,
  removeCast,
  removeToken,
  renameCast,
  rpgOf,
  saveScene,
  sceneList,
  setCastHidden,
  showScene,
  useRpg,
} from '../../lib/rpg.ts';
import { nameOf, onServerEvent, openModal, toast, useStore } from '../../lib/store.ts';
import { BackButton } from '../shell/BackButton.tsx';
import { IconButton, useDismiss } from '../ui/index.tsx';
import { RpgRollCard } from './RpgRollCard.tsx';
import { Portrait, RpgSideButton } from './RpgSide.tsx';

type View = { x: number; y: number; z: number };
const Z_MIN = 0.15;
const Z_MAX = 4;

export function RpgTable({ serverId }: { serverId: ID }) {
  const cfg = useStore((s) => rpgOf(s, serverId));
  const gm = useStore((s) => isGm(s, serverId));
  const data = useRpg((st) => st.data[serverId]);
  const look = useRpg((st) => st.look[serverId]);
  useEffect(() => void loadRpg(serverId), [serverId]);
  const scenes = useMemo(() => (data ? sceneList(data) : []), [data]);
  const sceneId = gm && look && data?.scenes[look] ? look : (cfg?.scene ?? null);
  const scene = sceneId ? (data?.scenes[sceneId] ?? null) : null;
  const live = scene && scene.id === cfg?.scene;

  if (!cfg?.on) {
    return (
      <div className="empty-main">
        <p className="label">modo RPG desligado</p>
        <p>A mesa volta quando o mestre ligar o modo de novo.</p>
      </div>
    );
  }

  return (
    <div className="mesa">
      <header className="chat-head mesa-head">
        <BackButton />
        <MapTrifold size={20} weight="bold" className="chat-head-icon" />
        <h1 className="chat-title">Mesa</h1>
        {scene && (
          <>
            <i className="chat-head-sep" />
            {gm ? (
              <select
                className="mesa-scene-pick"
                value={scene.id}
                onChange={(e) => useRpg.setState((st) => ({ look: { ...st.look, [serverId]: e.target.value } }))}
                aria-label="Cena"
              >
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.id === cfg.scene ? ' · na mesa' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <p className="chat-topic">{scene.name}</p>
            )}
            {gm && !live && (
              <button className="mesa-live-btn" onClick={() => void showScene(serverId, scene.id)}>
                Mostrar para o grupo
              </button>
            )}
            {gm && live && <span className="mesa-live mono">na mesa</span>}
          </>
        )}
        <span className="grow" />
        {gm && (
          <IconButton
            label="Nova cena"
            tipSide="bottom"
            onClick={() => {
              const name = `Cena ${scenes.length + 1}`;
              void createScene(serverId, name);
            }}
          >
            <Plus size={19} weight="bold" />
          </IconButton>
        )}
        <RpgSideButton serverId={serverId} />
      </header>
      {!data?.loaded ? (
        <div className="empty-main">
          <p>Abrindo a mesa…</p>
        </div>
      ) : !scene ? (
        <div className="empty-main">
          <p className="label">mesa vazia</p>
          <p>{gm ? 'Crie uma cena com o + lá em cima.' : 'O mestre ainda não pôs nada na mesa.'}</p>
        </div>
      ) : (
        <Board key={scene.id} scene={scene} serverId={serverId} gm={gm} />
      )}
      <RollFeed serverId={serverId} />
    </div>
  );
}

// ================================================================= mesa ===
function Board({ scene, serverId, gm }: { scene: RpgScene; serverId: ID; gm: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const sheets = useRpg((st) => st.data[serverId]?.sheets);
  const me = useStore((s) => s.me?.id);
  const cell = scene.grid.cell;
  const worldW = Math.max(scene.map?.width ?? 0, scene.grid.cols * cell);
  const worldH = Math.max(scene.map?.height ?? 0, scene.grid.rows * cell);
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [drag, setDrag] = useState<{ id: ID; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<ID | null>(null);
  const [paint, setPaint] = useState<null | 'open' | 'close'>(null);
  const [fogDraft, setFogDraft] = useState<Uint8Array | null>(null);
  const [dropping, setDropping] = useState(false);
  const [ask, setAsk] = useState<{ file: File; cx: number; cy: number; left: number; top: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const pinch = useRef<{ d: number; z: number; cx: number; cy: number; vx: number; vy: number } | null>(null);

  // encaixa a mesa inteira na tela
  const fit = () => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const z = Math.max(Z_MIN, Math.min(Z_MAX, Math.min((r.width - 40) / worldW, (r.height - 40) / worldH)));
    setView({ z, x: (r.width - worldW * z) / 2, y: (r.height - worldH * z) / 2 });
  };
  useEffect(fit, [scene.id, worldW, worldH]);

  const toWorld = (clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.z, y: (clientY - r.top - v.y) / v.z };
  };
  const toCell = (clientX: number, clientY: number) => {
    const w = toWorld(clientX, clientY);
    return { cx: Math.floor(w.x / cell), cy: Math.floor(w.y / cell) };
  };

  const zoomAt = (clientX: number, clientY: number, z: number, base = viewRef.current) => {
    const r = box.current!.getBoundingClientRect();
    const nz = Math.max(Z_MIN, Math.min(Z_MAX, z));
    const px = clientX - r.left;
    const py = clientY - r.top;
    setView({ z: nz, x: px - ((px - base.x) / base.z) * nz, y: py - ((py - base.y) / base.z) * nz });
  };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, viewRef.current.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ------------------------------------------------------------ névoa ----
  const cells = scene.grid.cols * scene.grid.rows;
  const bits = useMemo(() => fogDraft ?? fogBits(scene.fog.open, cells), [fogDraft, scene.fog.open, cells]);
  const fogCanvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = fogCanvas.current;
    const g = c?.getContext('2d');
    if (!c || !g || !scene.fog.on) return;
    const img = g.createImageData(scene.grid.cols, scene.grid.rows);
    for (let i = 0; i < cells; i++) {
      const open = (bits[i >> 3]! & (1 << (i & 7))) !== 0;
      img.data[i * 4 + 3] = open ? 0 : 255;
    }
    g.putImageData(img, 0, 0);
  }, [bits, scene.fog.on, scene.grid.cols, scene.grid.rows]);
  const paintCell = (clientX: number, clientY: number) => {
    const { cx, cy } = toCell(clientX, clientY);
    if (cx < 0 || cy < 0 || cx >= scene.grid.cols || cy >= scene.grid.rows) return;
    // pincel de 3×3 casas: pintar casa por casa cansa
    setFogDraft((prev) => {
      const next = new Uint8Array(prev ?? fogBits(scene.fog.open, cells));
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= scene.grid.cols || y >= scene.grid.rows) continue;
          const i = y * scene.grid.cols + x;
          if (paint === 'open') next[i >> 3]! |= 1 << (i & 7);
          else next[i >> 3]! &= ~(1 << (i & 7));
        }
      return next;
    });
  };
  const commitFog = (all?: 'open' | 'close') => {
    let next = fogDraft;
    if (all) next = new Uint8Array(Math.ceil(cells / 8)).fill(all === 'open' ? 255 : 0);
    if (!next) return;
    void saveScene(scene, { fog: { on: true, open: fogEncode(next) } }).then(() => setFogDraft(null));
  };

  // ---------------------------------------------------------- ponteiro ---
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.mesa-token, .mesa-tools, .mesa-pop')) return;
    box.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setPicked(null);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), z: viewRef.current.z, cx: (a!.x + b!.x) / 2, cy: (a!.y + b!.y) / 2, vx: viewRef.current.x, vy: viewRef.current.y };
      pan.current = null;
      return;
    }
    if (paint && gm && scene.fog.on && e.button === 0) {
      paintCell(e.clientX, e.clientY);
      return;
    }
    pan.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const p = pinch.current;
      zoomAt(p.cx, p.cy, (p.z * d) / p.d, { x: p.vx, y: p.vy, z: p.z });
      return;
    }
    if (paint && gm && scene.fog.on && !pan.current) return paintCell(e.clientX, e.clientY);
    const p = pan.current;
    if (p) setView((v) => ({ ...v, x: p.vx + e.clientX - p.x, y: p.vy + e.clientY - p.y }));
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!pointers.current.size) {
      if (paint && gm && fogDraft) commitFog();
      pan.current = null;
    }
  };
  const onDouble = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.mesa-token, .mesa-tools, .mesa-pop')) return;
    const w = toWorld(e.clientX, e.clientY);
    void pingAt(scene, Math.max(0, w.x / cell), Math.max(0, w.y / cell));
  };

  // -------------------------------------------------------------- peças --
  const canMove = (t: RpgToken) => gm || Boolean(t.sheetId && sheets?.[t.sheetId]?.ownerId === me);
  // debaixo da névoa, o jogador não vê a peça (a própria ele sempre vê)
  const fogged = (t: RpgToken) => {
    if (gm || !scene.fog.on || canMove(t)) return false;
    const cx = Math.floor(t.x + t.size / 2);
    const cy = Math.floor(t.y + t.size / 2);
    if (cx < 0 || cy < 0 || cx >= scene.grid.cols || cy >= scene.grid.rows) return false;
    const i = cy * scene.grid.cols + cx;
    return (bits[i >> 3]! & (1 << (i & 7))) === 0;
  };
  const startToken = (e: RPointerEvent<HTMLButtonElement>, t: RpgToken) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setPicked(t.id);
    if (!canMove(t)) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const start = toWorld(e.clientX, e.clientY);
    const ox = start.x / cell - t.x;
    const oy = start.y / cell - t.y;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const w = toWorld(ev.clientX, ev.clientY);
      moved = true;
      setDrag({ id: t.id, x: w.x / cell - ox, y: w.y / cell - oy });
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setDrag(null);
      if (!moved || ev.type === 'pointercancel') return;
      const w = toWorld(ev.clientX, ev.clientY);
      const x = Math.max(0, Math.min(scene.grid.cols - t.size, Math.round(w.x / cell - ox)));
      const y = Math.max(0, Math.min(scene.grid.rows - t.size, Math.round(w.y / cell - oy)));
      if (x !== t.x || y !== t.y) void moveToken(scene, t, { x, y });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  // ---------------------------------------- personagens: soltar no mapa --
  /** o meio do que está na tela, em casas */
  const center = () => {
    const r = box.current!.getBoundingClientRect();
    const w = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    return { x: w.x / cell, y: w.y / cell };
  };
  /** põe a peça com o meio dela no ponto (em casas) */
  const placeCast = (item: RpgCast, x: number, y: number) =>
    addToken(scene, {
      castId: item.id,
      x: Math.max(0, Math.min(scene.grid.cols - item.size, Math.round(x - item.size / 2))),
      y: Math.max(0, Math.min(scene.grid.rows - item.size, Math.round(y - item.size / 2))),
      hidden: castHidden(),
    });
  const castFiles = async (files: File[], x: number, y: number) => {
    toast(files.length > 1 ? `Subindo ${files.length} imagens…` : 'Subindo a imagem…', 'info');
    const items = await addCast(serverId, files);
    // várias de uma vez: lado a lado a partir de onde soltou; na borda, desce uma linha
    let cx = x;
    let cy = y;
    for (const item of items) {
      if (cx !== x && cx + item.size / 2 > scene.grid.cols) {
        cx = x;
        cy += item.size;
      }
      await placeCast(item, cx, cy);
      cx += item.size;
    }
  };
  const isOurs = (e: React.DragEvent) => e.dataTransfer.types.includes(CAST_DRAG) || e.dataTransfer.types.includes('Files');
  const onDragOver = (e: React.DragEvent) => {
    if (!gm || !isOurs(e) || (e.target as HTMLElement).closest('.mesa-pop')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dropping) setDropping(true);
  };
  const onDrop = (e: React.DragEvent) => {
    setDropping(false);
    if (!gm || !isOurs(e) || (e.target as HTMLElement).closest('.mesa-pop')) return;
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    const x = w.x / cell;
    const y = w.y / cell;
    const castId = e.dataTransfer.getData(CAST_DRAG);
    if (castId) {
      const item = useRpg.getState().data[serverId]?.cast.find((c) => c.id === castId);
      if (item) void placeCast(item, x, y);
      return;
    }
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    // uma imagem só numa cena sem mapa: pode ser o mapa, então pergunta
    if (files.length === 1 && !scene.map) {
      const r = box.current!.getBoundingClientRect();
      setAsk({ file: files[0]!, cx: x, cy: y, left: e.clientX - r.left, top: e.clientY - r.top });
      return;
    }
    void castFiles(files, x, y);
  };
  const useAsMap = async (file: File) => {
    try {
      toast('Subindo o mapa…', 'info');
      const up = await uploadImage(file);
      await saveScene(scene, { map: up.id });
    } catch (err: any) {
      toast(err.message || 'Não deu para subir o mapa.', 'error');
    }
  };

  const pings = useRpg((st) => st.pings);
  const mySheet = useMemo(() => Object.values(sheets ?? {}).find((s) => s.ownerId === me && !scene.tokens.some((t) => t.sheetId === s.id)), [sheets, me, scene.tokens]);
  const pickedToken = scene.tokens.find((t) => t.id === picked) ?? null;

  const gridStyle = {
    '--cell': `${cell}px`,
    width: worldW,
    height: worldH,
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
  } as CSSProperties;

  return (
    <div
      className={`mesa-board${paint && scene.fog.on ? ' is-painting' : ''}${dropping ? ' is-dropping' : ''}`}
      ref={box}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={onDouble}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={onDrop}
    >
      <div className="mesa-world" style={gridStyle}>
        {scene.map ? <img className="mesa-map" src={scene.map.url} alt="" draggable={false} width={scene.map.width} height={scene.map.height} /> : <div className="mesa-blank" />}
        {scene.grid.show && <div className="mesa-grid" style={{ width: scene.grid.cols * cell, height: scene.grid.rows * cell }} />}
        {scene.fog.on && (
          <canvas ref={fogCanvas} className={`mesa-fog${gm ? ' is-gm' : ''}`} width={scene.grid.cols} height={scene.grid.rows} style={{ width: scene.grid.cols * cell, height: scene.grid.rows * cell }} />
        )}
        {scene.tokens.filter((t) => !fogged(t)).map((t) => {
          const at = drag?.id === t.id ? drag : t;
          const sheet = t.sheetId ? sheets?.[t.sheetId] : undefined;
          return (
            <Token
              key={t.id}
              token={t}
              sheet={sheet}
              serverId={serverId}
              x={at.x * cell}
              y={at.y * cell}
              size={t.size * cell}
              dragging={drag?.id === t.id}
              picked={picked === t.id}
              movable={canMove(t)}
              onDown={(e) => startToken(e, t)}
            />
          );
        })}
        {pings
          .filter((p) => p.sceneId === scene.id)
          .map((p) => (
            <Ping key={p.key} x={p.x * cell} y={p.y * cell} userId={p.userId} serverId={serverId} scale={1 / view.z} />
          ))}
      </div>

      <div className="mesa-tools" onPointerDown={(e) => e.stopPropagation()}>
        <div className="mesa-zoom">
          <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + box.current!.clientWidth / 2, box.current!.getBoundingClientRect().top + box.current!.clientHeight / 2, view.z / 1.25)} aria-label="Afastar">
            <Minus size={14} weight="bold" />
          </button>
          <span className="mono">{Math.round(view.z * 100)}%</span>
          <button onClick={() => zoomAt(box.current!.getBoundingClientRect().left + box.current!.clientWidth / 2, box.current!.getBoundingClientRect().top + box.current!.clientHeight / 2, view.z * 1.25)} aria-label="Aproximar">
            <Plus size={14} weight="bold" />
          </button>
          <button onClick={fit} aria-label="Ver a mesa inteira" data-tip="Ver a mesa inteira">
            <ArrowsOut size={14} weight="bold" />
          </button>
        </div>
        {!gm && mySheet && (
          <button className="mesa-tool is-primary" onClick={() => void addToken(scene, { sheetId: mySheet.id })}>
            <UserCircle size={15} weight="bold" />
            Pôr {mySheet.name} na mesa
          </button>
        )}
        {gm && (
          <GmTools
            scene={scene}
            serverId={serverId}
            paint={paint}
            setPaint={setPaint}
            commitFog={commitFog}
            place={(item) => {
              const c = center();
              void placeCast(item, c.x, c.y);
            }}
          />
        )}
      </div>

      {ask && (
        <div className="mesa-dropask" style={{ left: ask.left, top: ask.top }} onPointerDown={(e) => e.stopPropagation()}>
          <span className="label">Usar a imagem como</span>
          <button
            className="mesa-tool is-primary"
            onClick={() => {
              setAsk(null);
              void useAsMap(ask.file);
            }}
          >
            <ImageSquare size={15} weight="bold" />
            Mapa da cena
          </button>
          <button
            className="mesa-tool"
            onClick={() => {
              setAsk(null);
              void castFiles([ask.file], ask.cx, ask.cy);
            }}
          >
            <UserCircle size={15} weight="bold" />
            Personagem
          </button>
          <button className="mesa-dropask-x" onClick={() => setAsk(null)} aria-label="Cancelar">
            <X size={13} weight="bold" />
          </button>
        </div>
      )}

      {pickedToken && (gm || canMove(pickedToken)) && <TokenPop scene={scene} token={pickedToken} gm={gm} serverId={serverId} onClose={() => setPicked(null)} />}
      <p className="mesa-help">{gm ? 'arraste o fundo para mover · roda para aproximar · clique duplo aponta · solte imagens aqui para virar personagem' : 'arraste o fundo para mover · roda para aproximar · clique duplo aponta'}</p>
    </div>
  );
}

function Token({
  token,
  sheet,
  serverId,
  x,
  y,
  size,
  dragging,
  picked,
  movable,
  onDown,
}: {
  token: RpgToken;
  sheet?: RpgSheet;
  serverId: ID;
  x: number;
  y: number;
  size: number;
  dragging: boolean;
  picked: boolean;
  movable: boolean;
  onDown: (e: RPointerEvent<HTMLButtonElement>) => void;
}) {
  const cfg = useStore((s) => rpgOf(s, serverId));
  const first = cfg?.template.bars[0];
  const bar = sheet && first ? barOf(sheet, first) : null;
  const look = sheet ?? { name: token.name, color: token.color, portrait: token.image ?? null };
  // personagem da biblioteca: a arte inteira, sem moldura redonda (como no Owlbear)
  const art = !sheet && token.image;
  const style = { left: x, top: y, width: size, height: size, '--who': token.color, '--who-ink': inkOn(token.color) } as CSSProperties;
  return (
    <button
      className={`mesa-token${art ? ' is-art' : ''}${token.hidden ? ' is-hidden' : ''}${dragging ? ' is-dragging' : ''}${picked ? ' is-picked' : ''}${movable ? ' is-movable' : ''}`}
      style={style}
      onPointerDown={onDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (sheet) openRpgSide(serverId, sheet.id);
      }}
      aria-label={token.name}
    >
      {art ? <img className="mesa-token-art" src={token.image!.url} alt="" draggable={false} /> : <Portrait sheet={look} size={size} />}
      <span className="mesa-token-name">{token.name}</span>
      {bar && first && bar.max > 0 && (
        <span className="mesa-token-bar" style={{ '--bar': first.color } as CSSProperties}>
          <i style={{ width: `${Math.max(0, Math.min(1, bar.cur / bar.max)) * 100}%` }} />
        </span>
      )}
    </button>
  );
}

function Ping({ x, y, userId, serverId, scale }: { x: number; y: number; userId: ID; serverId: ID; scale: number }) {
  const who = useStore((s) => nameOf(s, userId, serverId));
  return (
    <span className="mesa-ping" style={{ left: x, top: y, '--s': scale } as CSSProperties}>
      <i />
      <i />
      <b>{who}</b>
    </span>
  );
}

// ------------------------------------------------------------- o mestre --
function GmTools({
  scene,
  serverId,
  paint,
  setPaint,
  commitFog,
  place,
}: {
  scene: RpgScene;
  serverId: ID;
  paint: null | 'open' | 'close';
  setPaint: (p: null | 'open' | 'close') => void;
  commitFog: (all?: 'open' | 'close') => void;
  place: (item: RpgCast) => void;
}) {
  const [open, setOpen] = useState<null | 'grid' | 'pieces'>(null);
  const pop = useRef<HTMLDivElement>(null);
  useDismiss(pop, open !== null, () => setOpen(null));

  const changeMap = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      toast('Subindo o mapa…', 'info');
      const up = await uploadImage(file);
      await saveScene(scene, { map: up.id });
    } catch (err: any) {
      toast(err.message || 'Não deu para subir o mapa.', 'error');
    }
  };

  return (
    <>
      <button className="mesa-tool" onClick={changeMap} data-tip="Imagem do mapa (a de outra mesa também serve)">
        <ImageSquare size={15} weight="bold" />
        Mapa
      </button>
      <button className={`mesa-tool${open === 'grid' ? ' is-on' : ''}`} onClick={() => setOpen(open === 'grid' ? null : 'grid')}>
        <GridFour size={15} weight="bold" />
        Grade
      </button>
      <button className={`mesa-tool${open === 'pieces' ? ' is-on' : ''}`} onClick={() => setOpen(open === 'pieces' ? null : 'pieces')}>
        <UserCircle size={15} weight="bold" />
        Personagens
      </button>
      <button
        className={`mesa-tool${scene.fog.on ? ' is-on' : ''}`}
        onClick={() => {
          setPaint(null);
          void saveScene(scene, { fog: { on: !scene.fog.on, open: scene.fog.open } });
        }}
        data-tip="A névoa esconde o mapa dos jogadores até você abrir"
      >
        <CloudFog size={15} weight="bold" />
        Névoa
      </button>
      {scene.fog.on && (
        <span className="mesa-fogbar">
          <button className={paint === 'open' ? 'is-on' : ''} onClick={() => setPaint(paint === 'open' ? null : 'open')} data-tip="Pintar para abrir">
            <PaintBrush size={14} weight="bold" />
            abrir
          </button>
          <button className={paint === 'close' ? 'is-on' : ''} onClick={() => setPaint(paint === 'close' ? null : 'close')} data-tip="Pintar para cobrir">
            <PaintBrush size={14} weight="fill" />
            cobrir
          </button>
          <button onClick={() => commitFog('open')}>tudo aberto</button>
          <button onClick={() => commitFog('close')}>tudo coberto</button>
        </span>
      )}
      <button
        className="mesa-tool is-icon is-danger"
        aria-label="Apagar cena"
        data-tip="Apagar esta cena"
        onClick={() =>
          openModal({
            kind: 'confirm',
            title: `Apagar a cena ${scene.name}?`,
            body: 'O mapa, as peças e a névoa desta cena somem. As fichas continuam.',
            confirm: 'Apagar cena',
            danger: true,
            onConfirm: () => deleteScene(scene),
          })
        }
      >
        <Trash size={15} weight="bold" />
      </button>
      {open && (
        <div className={`mesa-pop${open === 'pieces' ? ' is-wide' : ''}`} ref={pop}>
          {open === 'grid' ? <GridPop scene={scene} /> : <PiecesPop scene={scene} serverId={serverId} place={place} />}
        </div>
      )}
    </>
  );
}

function GridPop({ scene }: { scene: RpgScene }) {
  const [name, setName] = useState(scene.name);
  const g = scene.grid;
  const set = (patch: Partial<RpgScene['grid']>) => void saveScene(scene, { grid: { ...g, ...patch } });
  return (
    <div className="mesa-form">
      <label>
        <span className="label">Nome da cena</span>
        <input className="input" value={name} maxLength={RPG.nameMax} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== scene.name && void saveScene(scene, { name: name.trim() })} />
      </label>
      <label>
        <span className="label">Tamanho da casa {scene.map ? '(em pixels do mapa)' : ''}</span>
        <input className="input mono" type="number" min={RPG.cellMin} max={RPG.cellMax} defaultValue={g.cell} key={g.cell} onBlur={(e) => set({ cell: Math.max(RPG.cellMin, Math.min(RPG.cellMax, Math.round(Number(e.target.value) || g.cell))) })} />
      </label>
      {!scene.map && (
        <div className="mesa-form-row">
          <label>
            <span className="label">Colunas</span>
            <input className="input mono" type="number" min={1} max={RPG.gridMax} defaultValue={g.cols} key={`c${g.cols}`} onBlur={(e) => set({ cols: Math.max(1, Math.min(RPG.gridMax, Math.round(Number(e.target.value) || g.cols))) })} />
          </label>
          <label>
            <span className="label">Linhas</span>
            <input className="input mono" type="number" min={1} max={RPG.gridMax} defaultValue={g.rows} key={`r${g.rows}`} onBlur={(e) => set({ rows: Math.max(1, Math.min(RPG.gridMax, Math.round(Number(e.target.value) || g.rows))) })} />
          </label>
        </div>
      )}
      <label className="mesa-check">
        <input type="checkbox" checked={g.show} onChange={(e) => set({ show: e.target.checked })} />
        <span>Mostrar a grade</span>
      </label>
      {scene.map && (
        <button className="link-btn" onClick={() => void saveScene(scene, { map: null })}>
          Tirar o mapa
        </button>
      )}
    </div>
  );
}

/** o que vai no arrastar de um personagem da biblioteca para o mapa */
const CAST_DRAG = 'application/x-sintonia-cast';

function PiecesPop({ scene, serverId, place }: { scene: RpgScene; serverId: ID; place: (item: RpgCast) => void }) {
  const [tab, setTab] = useState<'cast' | 'sheets' | 'loose'>('cast');
  return (
    <div className="mesa-form">
      <div className="mesa-tabs" role="tablist">
        {(
          [
            ['cast', 'Biblioteca'],
            ['sheets', 'Fichas'],
            ['loose', 'Sem imagem'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'cast' ? <CastLibrary serverId={serverId} place={place} /> : tab === 'sheets' ? <SheetPieces scene={scene} serverId={serverId} /> : <LoosePiece scene={scene} />}
    </div>
  );
}

/**
 * A biblioteca de personagens do mestre, no jeito do Owlbear: sobe as imagens
 * uma vez e arrasta para qualquer cena quantas vezes quiser.
 */
function CastLibrary({ serverId, place }: { serverId: ID; place: (item: RpgCast) => void }) {
  const cast = useRpg((st) => st.data[serverId]?.cast);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [hidden, setHidden] = useState(castHidden);
  const [over, setOver] = useState(false);
  const upload = async (files: File[]) => {
    if (!files.length || busy) return;
    await addCast(serverId, files, (done, total) => setBusy(done < total ? { done, total } : null));
    setBusy(null);
  };
  const list = cast ?? [];
  return (
    <div
      className={`mesa-cast${over ? ' is-over' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        void upload([...e.dataTransfer.files]);
      }}
    >
      <div className="mesa-form-row">
        <button className="mesa-tool is-primary" onClick={() => void pickImages().then(upload)} disabled={Boolean(busy) || list.length >= RPG.cast}>
          <UploadSimple size={15} weight="bold" />
          {busy ? `Subindo ${busy.done + 1} de ${busy.total}…` : 'Subir imagens'}
        </button>
        <label className="mesa-check">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => {
              setHidden(e.target.checked);
              setCastHidden(e.target.checked);
            }}
          />
          entram escondidos
        </label>
      </div>
      {list.length ? (
        <ul className="mesa-cast-grid">
          {list.map((item) => (
            <CastCard key={item.id} item={item} serverId={serverId} place={place} />
          ))}
        </ul>
      ) : (
        <p className="mesa-cast-empty">
          Suba as imagens dos personagens, monstros e objetos. Pode ser várias de uma vez, ou arrastar do computador para cá. Depois é só arrastar para o mapa.
        </p>
      )}
      {list.length > 0 && <p className="field-hint">Arraste para o mapa ou clique para pôr no meio da tela. Só você vê esta lista.</p>}
    </div>
  );
}

function CastCard({ item, serverId, place }: { item: RpgCast; serverId: ID; place: (item: RpgCast) => void }) {
  const [name, setName] = useState(item.name);
  useEffect(() => setName(item.name), [item.name]);
  return (
    <li className="mesa-cast-card">
      <button
        className="mesa-cast-pic"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(CAST_DRAG, item.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => place(item)}
        aria-label={`Pôr ${item.name} na mesa`}
      >
        <img src={item.image.url} alt="" draggable={false} />
      </button>
      <input
        className="mesa-cast-name"
        value={name}
        maxLength={RPG.nameMax}
        aria-label="Nome do personagem"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => (name.trim() ? void renameCast(serverId, item, name) : setName(item.name))}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <button
        className="mesa-cast-x"
        aria-label={`Tirar ${item.name} da biblioteca`}
        data-tip="Tirar da biblioteca"
        onClick={() =>
          openModal({
            kind: 'confirm',
            title: `Tirar ${item.name} da biblioteca?`,
            body: 'As peças dele que já estão nas cenas continuam lá.',
            confirm: 'Tirar',
            danger: true,
            onConfirm: () => removeCast(serverId, item),
          })
        }
      >
        <X size={11} weight="bold" />
      </button>
    </li>
  );
}

function SheetPieces({ scene, serverId }: { scene: RpgScene; serverId: ID }) {
  const sheets = useRpg((st) => st.data[serverId]?.sheets);
  const out = useMemo(() => Object.values(sheets ?? {}).filter((s) => !scene.tokens.some((t) => t.sheetId === s.id)), [sheets, scene.tokens]);
  return out.length ? (
    <ul className="mesa-sheets">
      {out.map((s) => (
        <li key={s.id}>
          <button onClick={() => void addToken(scene, { sheetId: s.id, hidden: s.hidden })}>
            <Portrait sheet={s} size={24} />
            <span>{s.name}</span>
            <Plus size={13} weight="bold" />
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <p className="field-hint">Todas as fichas já estão na mesa.</p>
  );
}

function LoosePiece({ scene }: { scene: RpgScene }) {
  const [name, setName] = useState('');
  const loose = () => {
    const n = name.trim();
    if (!n) return;
    setName('');
    void addToken(scene, { name: n, color: '#bcb4a4', hidden: true });
  };
  return (
    <>
      <p className="field-hint">Uma peça só com o nome, para quando não tem imagem. Começa escondida.</p>
      <div className="mesa-form-row">
        <input className="input" value={name} maxLength={RPG.nameMax} placeholder="Zumbi, Porta, Baú…" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loose()} />
        <button className="mesa-tool is-primary" onClick={loose} disabled={!name.trim()}>
          Pôr
        </button>
      </div>
    </>
  );
}

function TokenPop({ scene, token, gm, serverId, onClose }: { scene: RpgScene; token: RpgToken; gm: boolean; serverId: ID; onClose: () => void }) {
  const cast = useRpg((st) => st.data[serverId]?.cast);
  const source = token.castId ? cast?.find((c) => c.id === token.castId) : undefined;
  const [name, setName] = useState(token.name);
  useEffect(() => setName(token.name), [token.name]);
  const rename = () => {
    const n = name.trim();
    if (n && n !== token.name) void moveToken(scene, token, { name: n });
    else setName(token.name);
  };
  return (
    <div className="mesa-tokenpop" onPointerDown={(e) => e.stopPropagation()}>
      {gm && !token.sheetId ? (
        <input
          className="mesa-tokenpop-name"
          value={name}
          maxLength={RPG.nameMax}
          aria-label="Nome da peça"
          onChange={(e) => setName(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      ) : (
        <b>{token.name}</b>
      )}
      {token.sheetId && (
        <button onClick={() => openRpgSide(serverId, token.sheetId!)} data-tip="Abrir a ficha">
          Ficha
        </button>
      )}
      {gm && (
        <>
          <button onClick={() => void moveToken(scene, token, { size: Math.max(0.5, token.size - 0.5) })} aria-label="Diminuir" data-tip="Diminuir">
            <Minus size={13} weight="bold" />
          </button>
          <span className="mono">{token.size}×</span>
          <button onClick={() => void moveToken(scene, token, { size: Math.min(RPG.tokenSizeMax, token.size + 0.5) })} aria-label="Aumentar" data-tip="Aumentar">
            <Plus size={13} weight="bold" />
          </button>
          {source && (
            <button
              onClick={() => void addToken(scene, { castId: source.id, x: Math.min(scene.grid.cols - token.size, token.x + token.size), y: token.y, size: token.size, hidden: token.hidden })}
              aria-label="Outro igual"
              data-tip="Pôr outro igual do lado"
            >
              <Copy size={14} weight="bold" />
            </button>
          )}
          <button onClick={() => void moveToken(scene, token, { hidden: !token.hidden })} data-tip={token.hidden ? 'Mostrar para o grupo' : 'Esconder do grupo'} aria-label={token.hidden ? 'Mostrar' : 'Esconder'}>
            {token.hidden ? <EyeSlash size={14} weight="bold" /> : <Eye size={14} weight="bold" />}
          </button>
          <button
            className="is-danger"
            onClick={() => {
              onClose();
              void removeToken(scene, token);
            }}
            aria-label="Tirar da mesa"
            data-tip="Tirar da mesa"
          >
            <Trash size={14} weight="bold" />
          </button>
        </>
      )}
      <button onClick={onClose} aria-label="Fechar">
        <X size={13} weight="bold" />
      </button>
    </div>
  );
}

// ----------------------------------------------------- rolagens no canto --
/** As rolagens que chegam enquanto a mesa está aberta, no canto de baixo. */
function RollFeed({ serverId }: { serverId: ID }) {
  const [list, setList] = useState<{ key: string; roll: RpgRoll; at: number }[]>([]);
  useEffect(() => {
    const off = onServerEvent((e) => {
      if (e.t !== 'message.create' || e.message.roll?.kind !== 'rpg') return;
      const ch = useStore.getState().channels[e.message.channelId];
      if (ch?.serverId !== serverId) return;
      const item = { key: e.message.id, roll: e.message.roll, at: Date.now() };
      setList((l) => [...l.slice(-3), item]);
      setTimeout(() => setList((l) => l.filter((x) => x.key !== item.key)), 14_000);
    });
    return () => {
      off();
    };
  }, [serverId]);
  if (!list.length) return null;
  return (
    <ol className="mesa-feed" aria-live="polite">
      {list.map((x) => (
        <li key={x.key}>
          <RpgRollCard roll={x.roll} fresh />
        </li>
      ))}
    </ol>
  );
}
