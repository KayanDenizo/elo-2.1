/// <reference types="vite/client" />

interface EloSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  thumbnail: string | null;
  icon: string | null;
}

interface EloAppAudioStart {
  ok: boolean;
  reason?: string;
  format?: 'f32' | 's16';
  rate?: number;
  channels?: number;
  mode?: 'include' | 'exclude';
}

interface EloDesktopBridge {
  platform: string;
  capabilities(): Promise<{ platform: string; appAudio: boolean; version: string }>;
  getSources(): Promise<EloSource[]>;
  selectSource(id: string, systemLoopback: boolean): Promise<boolean>;
  startAppAudio(sourceId: string, mode: 'app' | 'system'): Promise<EloAppAudioStart>;
  stopAppAudio(): Promise<boolean>;
  onAppAudioChunk(callback: (chunk: Uint8Array) => void): () => void;
  onAppAudioEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  flashFrame(): void;
}

interface Window {
  eloDesktop?: EloDesktopBridge;
}

declare const __APP_VERSION__: string;
