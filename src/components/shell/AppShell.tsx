import { useEffect, useRef } from 'react';
import { useBack } from '../../lib/back.ts';
import { useDevice } from '../../lib/device.ts';
import { usePresence } from '../../lib/motion.ts';
import { goBack, inPage, openServer, rememberedServer, setState, useStore, type View } from '../../lib/store.ts';
import { ChatView } from '../chat/ChatView.tsx';
import { closeSearch, openSearch, scopeOf, SearchPanel, useSearchHere } from '../chat/Search.tsx';
import { closePins, PinsPanel, usePinsHere } from '../chat/Pins.tsx';
import { isMesa } from '../../lib/rpg.ts';
import { closeRpgSide } from '../../lib/rpg.ts';
import { RpgAtmosphere } from '../rpg/RpgAtmosphere.tsx';
import { RpgSidePanel, useRpgSideHere } from '../rpg/RpgSide.tsx';
import { RpgTable } from '../rpg/RpgTable.tsx';
import { DmView } from '../dm/DmView.tsx';
import { HomeView } from '../home/HomeView.tsx';
import { PaneGrip, usePaneStyle } from '../ui/PaneGrip.tsx';
import { VoiceStage } from '../voice/VoiceStage.tsx';
import { TasksView } from '../tasks/TasksView.tsx';
import { useDismiss } from '../ui/index.tsx';
import { MemberList } from './MemberList.tsx';
import { OnAirBar } from './OnAirBar.tsx';
import { ServerRail } from './ServerRail.tsx';
import { HomeSidebar, ServerSidebar } from './Sidebar.tsx';

let restored = false;
/** Duração da troca de página no celular (igual ao phone.css). */
const PAGE_MS = 240;

export function AppShell() {
  const view = useStore((s) => s.view);
  const memberList = useStore((s) => s.memberList);
  const phone = useDevice((s) => s.phone);
  const narrow = useDevice((s) => s.narrow);
  const touch = useDevice((s) => s.touch);

  // Volta para o último servidor aberto quando o app reabre.
  useEffect(() => {
    if (restored) return;
    restored = true;
    const last = rememberedServer();
    if (last && useStore.getState().servers[last]) openServer(last);
  }, []);

  useEffect(() => {
    const s = useStore.getState();
    // Celular e tablet em pé: a sala abre no palco, com o chat e a rádio fechados.
    if (phone || (touch && narrow)) setState({ voiceChatOpen: false, radioOpen: false });
    // A janela cresceu e a lista estava sozinha na tela: abre um canal ao lado.
    if (!phone && s.view.kind === 'server' && !s.view.channelId) openServer(s.view.serverId);
  }, [phone, touch && narrow]);

  // No celular a conversa é uma página por cima da lista; ao sair, continua
  // montada até terminar de deslizar.
  const page = usePresence(!phone || inPage(view) ? view : null, PAGE_MS);
  useBack(phone && inPage(view), goBack);

  const channel = useStore((s) => (view.kind === 'server' && view.channelId ? s.channels[view.channelId] : null));
  const mesa = view.kind === 'server' && isMesa(view.channelId);
  const hasMembers = view.kind === 'server' && channel?.type !== 'voice' && !mesa;
  // a busca aberta ocupa o lugar dos membros (ou vira gaveta, em tela estreita)
  const searching = useSearchHere();
  const pinsOpen = usePinsHere();
  const rpgSide = useRpgSideHere();
  const side = searching ? 'search' : pinsOpen ? 'pins' : rpgSide ? 'rpg' : null;
  const beside = ((hasMembers && memberList) || side) && !narrow;

  // Ctrl+F: busca no servidor ou na conversa aberta
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
      if (!scopeOf(useStore.getState().view)) return;
      e.preventDefault();
      openSearch();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const panes = usePaneStyle();

  return (
    <div className={`shell${beside ? ' with-members' : ''}${phone && page.item && !page.leaving ? ' is-covered' : ''}`} style={panes}>
      <ServerRail />
      {view.kind === 'server' ? <ServerSidebar serverId={view.serverId} /> : <HomeSidebar />}
      {page.item && (
        <main className={`main${page.leaving ? ' is-leaving' : ''}`} data-swipe-back={phone || undefined}>
          {phone && <OnAirBar view={page.item} />}
          <Page view={page.item} />
        </main>
      )}
      {beside && (side === 'search' ? <SearchPanel /> : side === 'pins' ? <PinsPanel /> : side === 'rpg' ? <RpgSidePanel /> : view.kind === 'server' && <MemberList serverId={view.serverId} />)}
      {hasMembers && narrow && <MembersDrawer serverId={view.serverId} />}
      {side && narrow && <SideDrawer side={side} />}
      {!phone && <PaneGrip pane="sidebar" label="Largura da lista de canais" />}
      {beside && <PaneGrip pane="members" label="Largura da lista de membros" />}
      <RpgAtmosphere />
    </div>
  );
}

function Page({ view }: { view: View }) {
  const channel = useStore((s) => (view.kind === 'server' && view.channelId ? s.channels[view.channelId] : null));
  return (
    // A chave troca a cada canal: o conteúdo novo entra com um fade curto.
    <div className="view view-fade" key={view.kind === 'home' ? 'home' : view.kind === 'dm' ? view.threadId : (view.channelId ?? view.serverId)}>
      {view.kind === 'home' ? (
        <HomeView />
      ) : view.kind === 'dm' ? (
        <DmView threadId={view.threadId} />
      ) : isMesa(view.channelId) ? (
        <RpgTable serverId={view.serverId} />
      ) : channel?.type === 'voice' ? (
        <VoiceStage channelId={channel.id} />
      ) : channel?.type === 'tasks' ? (
        <TasksView channelId={channel.id} />
      ) : channel ? (
        <ChatView channelId={channel.id} />
      ) : (
        <div className="empty-main">
          <p className="label">sem canais</p>
          <p>Esse servidor ainda não tem canal de texto.</p>
        </div>
      )}
    </div>
  );
}

/** A busca, as fixadas ou as fichas em tela estreita: entram pela direita, por cima. */
function SideDrawer({ side }: { side: 'search' | 'pins' | 'rpg' }) {
  const { item, leaving } = usePresence(true, PAGE_MS);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, side === 'search' ? closeSearch : side === 'pins' ? closePins : closeRpgSide);
  if (!item) return null;
  return (
    <div className={`drawer${leaving ? ' is-leaving' : ''}`}>
      <div ref={ref} className="drawer-panel is-search" role="dialog" aria-label={side === 'search' ? 'Busca' : side === 'pins' ? 'Mensagens fixadas' : 'Fichas'} data-swipe-back>
        {side === 'search' ? <SearchPanel /> : side === 'pins' ? <PinsPanel /> : <RpgSidePanel />}
      </div>
    </div>
  );
}

/** Onde a coluna de membros não cabe, ela entra pela direita, por cima. */
function MembersDrawer({ serverId }: { serverId: string }) {
  const open = useStore((s) => s.membersOpen);
  const { item, leaving } = usePresence(open ? true : null, PAGE_MS);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => setState({ membersOpen: false });
  useDismiss(ref, open, close);
  // trocou de canal (ou saiu): não reabre sozinha depois
  useEffect(() => close, []);
  if (!item) return null;
  return (
    <div className={`drawer${leaving ? ' is-leaving' : ''}`}>
      <div ref={ref} className="drawer-panel" role="dialog" aria-label="Membros" data-swipe-back>
        <MemberList serverId={serverId} />
      </div>
    </div>
  );
}
