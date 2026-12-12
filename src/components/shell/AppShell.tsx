import { useEffect } from 'react';
import { openServer, rememberedServer, useStore } from '../../lib/store.ts';
import { ChatView } from '../chat/ChatView.tsx';
import { DmView } from '../dm/DmView.tsx';
import { HomeView } from '../home/HomeView.tsx';
import { PaneGrip, usePaneStyle } from '../ui/PaneGrip.tsx';
import { VoiceStage } from '../voice/VoiceStage.tsx';
import { TasksView } from '../tasks/TasksView.tsx';
import { MemberList } from './MemberList.tsx';
import { ServerRail } from './ServerRail.tsx';
import { HomeSidebar, ServerSidebar } from './Sidebar.tsx';

let restored = false;

export function AppShell() {
  const view = useStore((s) => s.view);
  const channel = useStore((s) => (s.view.kind === 'server' && s.view.channelId ? s.channels[s.view.channelId] : null));
  const memberList = useStore((s) => s.memberList);

  // Volta para o último servidor aberto quando o app reabre.
  useEffect(() => {
    if (restored) return;
    restored = true;
    const last = rememberedServer();
    if (last && useStore.getState().servers[last]) openServer(last);
  }, []);

  const panes = usePaneStyle();
  const showMembers = view.kind === 'server' && memberList && channel?.type !== 'voice';

  return (
    <div className={`shell${showMembers ? ' with-members' : ''}`} style={panes}>
      <ServerRail />
      {view.kind === 'server' ? <ServerSidebar serverId={view.serverId} /> : <HomeSidebar />}
      <main className="main">
        {/* A chave troca a cada canal: o conteúdo novo entra com um fade curto. */}
        <div className="view view-fade" key={view.kind === 'home' ? 'home' : view.kind === 'dm' ? view.threadId : (channel?.id ?? view.serverId)}>
          {view.kind === 'home' ? (
            <HomeView />
          ) : view.kind === 'dm' ? (
            <DmView threadId={view.threadId} />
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
      </main>
      {showMembers && <MemberList serverId={view.serverId} />}
      <PaneGrip pane="sidebar" label="Largura da lista de canais" />
      {showMembers && <PaneGrip pane="members" label="Largura da lista de membros" />}
    </div>
  );
}
