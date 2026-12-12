// Celular: estou em voz e fui olhar outra conversa. Uma faixa no alto mostra a
// sala, deixa mutar e leva de volta para ela.
import { Microphone, MicrophoneSlash, PhoneDisconnect } from '@phosphor-icons/react';
import { useSpeaking } from '../../lib/hooks.ts';
import { nameOf, openChannel, openDm, useStore, voiceIn, type View } from '../../lib/store.ts';
import { useVoice, voice } from '../../lib/voice/engine.ts';
import { Equalizer } from '../voice/RadioPanel.tsx';

export function OnAirBar({ view }: { view: View }) {
  const channelId = useVoice((s) => s.channelId);
  const muted = useVoice((s) => s.muted);
  const channel = useStore((s) => (channelId ? s.channels[channelId] : null));
  const dm = useStore((s) => (channelId ? s.dms[channelId] : null));
  const dmName = useStore((s) => (dm ? nameOf(s, dm.userId) : ''));
  const people = useStore((s) => (channelId ? voiceIn(s, channelId).length : 0));
  const speaking = useSpeaking(channelId ? 'self' : null);
  const here = view.kind === 'dm' ? view.threadId : view.kind === 'server' ? view.channelId : null;
  if (!channelId || here === channelId || (!channel && !dm)) return null;
  return (
    <div className="onair">
      <button className="onair-where" onClick={() => (channel ? openChannel(channel.id) : openDm(channelId))} aria-label={`Voltar para ${channel?.name ?? `a ligação com ${dmName}`}`}>
        <Equalizer on={speaking && !muted} small />
        <strong>{channel?.name ?? dmName}</strong>
        <span>{channel ? `${people} na sala` : 'em ligação'}</span>
      </button>
      <button className={`onair-btn${muted ? ' is-off' : ''}`} onClick={() => voice.setMuted(!muted)} aria-label={muted ? 'Ligar microfone' : 'Silenciar'} aria-pressed={muted}>
        {muted ? <MicrophoneSlash size={19} weight="fill" /> : <Microphone size={19} weight="bold" />}
      </button>
      <button className="onair-btn is-leave" onClick={() => voice.leave()} aria-label={channel ? 'Sair da voz' : 'Desligar'}>
        <PhoneDisconnect size={19} weight="fill" />
      </button>
    </div>
  );
}
