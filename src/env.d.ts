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

interface EloUpdateCheck {
  ok: boolean;
  /** unsupported: dev ou fora do Windows · insecure: servidor sem HTTPS · none: nada publicado */
  reason?: 'unsupported' | 'insecure' | 'none' | string;
  current: string;
  latest?: string | null;
  available?: boolean;
  notes?: string;
}

type EloUpdateEvent =
  | { kind: 'progress'; percent: number }
  | { kind: 'downloaded'; version: string }
  | { kind: 'error'; message: string };

interface EloDesktopBridge {
  platform: string;
  capabilities(): Promise<{ platform: string; appAudio: boolean; version: string; updates?: boolean; hostname?: string }>;
  checkUpdate(serverUrl: string): Promise<EloUpdateCheck>;
  downloadUpdate(): Promise<boolean>;
  installUpdate(): Promise<boolean>;
  onUpdateEvent(callback: (event: EloUpdateEvent) => void): () => void;
  spotifyAuth(
    authorizeUrl: string,
    state: string,
  ): Promise<{ ok: true; code: string; redirectUri: string } | { ok: false; reason: string }>;
  getSources(): Promise<EloSource[]>;
  selectSource(id: string, systemLoopback: boolean): Promise<boolean>;
  startAppAudio(sourceId: string, mode: 'app' | 'system'): Promise<EloAppAudioStart>;
  stopAppAudio(): Promise<boolean>;
  onAppAudioChunk(callback: (chunk: Uint8Array) => void): () => void;
  onAppAudioEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  startRadioAudio(): Promise<EloAppAudioStart>;
  stopRadioAudio(): Promise<boolean>;
  onRadioAudioChunk(callback: (chunk: Uint8Array) => void): () => void;
  onRadioAudioEnded(callback: (info: { code: number | null; reason?: string }) => void): () => void;
  flashFrame(): void;
}

interface Window {
  eloDesktop?: EloDesktopBridge;
}

declare const __APP_VERSION__: string;
