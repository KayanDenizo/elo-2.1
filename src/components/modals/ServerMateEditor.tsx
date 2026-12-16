// Configurações do servidor → Xeque-mate: o dono escolhe a música (um trecho
// de 8 s, recortado aqui e mandado como WAV) e as imagens das duas cenas do
// edit (a lousa e a mesa), marcando onde fica o rosto de quem ganhou. Sem
// nada escolhido, vale o da Sintonia.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { ID, MateFace, Server } from '../../../shared/protocol.ts';
import { uploadImage } from '../../lib/actions.ts';
import { api, apiBase, apiUpload } from '../../lib/api.ts';
import { clipWav, decodeFile, MATE_MUSIC_MAX_BYTES } from '../../lib/mateMusic.ts';
import { playClip, stopEditTrack } from '../../lib/sounds.ts';
import { setState, toast, useStore } from '../../lib/store.ts';
import { Portrait, type Scene } from '../voice/EditPortrait.tsx';
import { EDIT_MS } from '../voice/MateEdit.tsx';
import { Avatar, Button, Slider } from '../ui/index.tsx';

const CLIP = 8;
const mmss = (v: number) => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
const applied = (server: Server) => setState((s) => ({ servers: { ...s.servers, [server.id]: { ...s.servers[server.id]!, mate: server.mate } } }));

export function ServerMateEditor({ serverId }: { serverId: ID }) {
  return (
    <div className="form-stack mate-editor">
      <p className="field-hint">
        No xeque-mate, a tela vira um edit: o gráfico de Elo subindo e depois duas cenas em preto e branco, com a foto de quem ganhou no rosto e a frase. Aqui você escolhe a música e as imagens desse edit para todo mundo deste servidor.
      </p>
      <MusicPart serverId={serverId} />
      <ImagePart serverId={serverId} scene="wall" />
      <ImagePart serverId={serverId} scene="table" />
    </div>
  );
}

// -------------------------------------------------------------- música ---
function MusicPart({ serverId }: { serverId: ID }) {
  const current = useStore((s) => s.servers[serverId]?.mate?.music ?? null);
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ name: string; buf: AudioBuffer } | null>(null);
  const [start, setStart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      stopEditTrack();
      clearTimeout(timer.current);
    },
    [],
  );

  const choose = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MATE_MUSIC_MAX_BYTES) return toast(`Esse arquivo passa de ${MATE_MUSIC_MAX_BYTES / 1024 / 1024} MB. Escolha uma música menor.`, 'error');
    setBusy(true);
    const buf = await decodeFile(file);
    setBusy(false);
    if (!buf) return toast('Não consegui tocar esse arquivo. Tente um MP3, M4A, OGG ou WAV.', 'error');
    setPicked({ name: file.name, buf });
    setStart(0);
  };
  const listen = async () => {
    if (playing) {
      stopEditTrack();
      return setPlaying(false);
    }
    let buf = picked?.buf ?? null;
    if (!buf && current) {
      setBusy(true);
      buf = await fetch(`${apiBase()}${current.url}`)
        .then((r) => r.blob())
        .then(decodeFile)
        .catch(() => null);
      setBusy(false);
    }
    if (!buf) return;
    playClip(buf, picked ? start : 0);
    setPlaying(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPlaying(false), EDIT_MS);
  };
  const save = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const q = new URLSearchParams({ name: picked.name.slice(0, 120) });
      applied(await apiUpload<Server>(`/servers/${serverId}/mate/music?${q}`, clipWav(picked.buf, start, CLIP)));
      setPicked(null);
      toast('Música do xeque-mate salva. Todo mundo do servidor vai ouvir.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  const reset = async () => {
    setBusy(true);
    try {
      applied(await api<Server>('DELETE', `/servers/${serverId}/mate/music`));
      toast('Voltou para a trilha da Sintonia.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  return (
    <section className="mate-part">
      <h3 className="label">Música</h3>
      <p className="field-hint">
        {picked ? (
          <>
            Escolhida: <strong>{picked.name}</strong>. Marque de onde começa (toca 8 segundos) e salve.
          </>
        ) : current ? (
          <>
            Tocando: <strong>{current.name}</strong>
          </>
        ) : (
          'Tocando a trilha da Sintonia.'
        )}
      </p>
      {picked && picked.buf.duration > CLIP + 1 && (
        <Slider label="Começa em" value={start} min={0} max={Math.floor(picked.buf.duration - CLIP)} step={0.5} format={mmss} onChange={setStart} />
      )}
      <input ref={input} type="file" accept="audio/*" hidden onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ''))} />
      <div className="row-gap">
        <Button variant="ghost" loading={busy && !picked} onClick={() => input.current?.click()}>
          {picked || current ? 'Trocar a música' : 'Escolher a música'}
        </Button>
        {(picked || current) && (
          <Button variant="ghost" onClick={listen}>
            {playing ? 'Parar' : 'Ouvir'}
          </Button>
        )}
        {picked && (
          <Button variant="primary" loading={busy} onClick={save}>
            Salvar
          </Button>
        )}
        {!picked && current && (
          <Button variant="quiet" loading={busy} onClick={reset}>
            Voltar para a da Sintonia
          </Button>
        )}
      </div>
      <p className="field-hint">A música fica guardada no servidor da Sintonia, só para este servidor. Escolha uma que você possa compartilhar.</p>
    </section>
  );
}

// ------------------------------------------------------------- imagens ---
const SCENES: Record<Scene, { slot: 'wall' | 'image'; title: string; drawn: string; start: MateFace }> = {
  wall: { slot: 'wall', title: 'Cena 1: embaixo da lousa', drawn: 'O desenho da Sintonia: sentado no chão, encostado na parede, embaixo da lousa.', start: { x: 35, y: 45, r: 8 } },
  table: { slot: 'image', title: 'Cena 2: na mesa', drawn: 'O desenho da Sintonia: de terno, na mesa, com o tabuleiro na frente.', start: { x: 50, y: 30, r: 12 } },
};

function ImagePart({ serverId, scene }: { serverId: ID; scene: Scene }) {
  const { slot, title, drawn, start } = SCENES[scene];
  const current = useStore((s) => s.servers[serverId]?.mate?.[slot] ?? null);
  const me = useStore((s) => s.me);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [face, setFace] = useState<MateFace>(start);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked.url)), [picked]);

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast('Escolha uma imagem: PNG, JPEG, GIF ou WebP.', 'error');
    setPicked({ file, url: URL.createObjectURL(file) });
    setFace(start);
  };
  const editing = Boolean(picked) || Boolean(current);
  const moveTo = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
    setFace((f) => ({ ...f, x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) }));
  };
  const save = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      const upload = (await uploadImage(picked.file)).id;
      applied(await api<Server>('PUT', `/servers/${serverId}/mate/${slot}`, { upload, face }));
      setPicked(null);
      toast('Imagem do xeque-mate salva.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };
  const reset = async () => {
    setBusy(true);
    try {
      applied(await api<Server>('DELETE', `/servers/${serverId}/mate/${slot}`));
      setPicked(null);
      toast('Voltou para o desenho da Sintonia.', 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(false);
  };

  const image = picked ? { url: picked.url, face } : current ? { url: `${apiBase()}${current.url}`, face: current.face } : null;
  return (
    <section className="mate-part">
      <h3 className="label">{title}</h3>
      <p className="field-hint">
        {picked
          ? 'Clique ou arraste na imagem para marcar onde fica o rosto. A foto de quem ganhar entra ali.'
          : current
            ? 'A sua imagem, com a foto de quem ganhar no rosto.'
            : drawn}
      </p>
      <div
        ref={box}
        className={`mate-preview${picked ? ' is-placing' : ''}`}
        onPointerDown={(e) => {
          if (!picked) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          moveTo(e);
        }}
        onPointerMove={(e) => picked && e.buttons && moveTo(e)}
      >
        <Portrait scene={scene} face={<Avatar user={me ?? undefined} size={64} />} image={image} />
      </div>
      {picked && <Slider label="Tamanho do rosto" value={face.r} min={4} max={30} step={0.5} format={(v) => `${Math.round(v * 2)}%`} onChange={(r) => setFace((f) => ({ ...f, r }))} />}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ''))} />
      <div className="row-gap">
        <Button variant="ghost" onClick={() => input.current?.click()}>
          {editing ? 'Trocar a imagem' : 'Escolher uma imagem'}
        </Button>
        {picked && (
          <Button variant="primary" loading={busy} onClick={save}>
            Salvar
          </Button>
        )}
        {picked && (
          <Button variant="quiet" onClick={() => setPicked(null)}>
            Cancelar
          </Button>
        )}
        {!picked && current && (
          <Button variant="quiet" loading={busy} onClick={reset}>
            Voltar para o desenho
          </Button>
        )}
      </div>
    </section>
  );
}

